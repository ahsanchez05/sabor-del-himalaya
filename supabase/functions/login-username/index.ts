// US-03 / CU-04. Contrato: docs/05_api_y_transacciones.md.
// No registrar cuerpos, credenciales, identidades resueltas ni sesiones.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { isIP } from "node:net";
const encoder = new TextEncoder();
const maxBodyBytes = 16384;
const missingUserId = "00000000-0000-4000-8000-000000000000";
function keyFromEnv(dictionary, legacy) {
  const raw = Deno.env.get(dictionary);
  const key = (raw ? JSON.parse(raw).default : undefined) ?? Deno.env.get(legacy);
  if (typeof key !== "string" || !key) throw new Error("CONFIGURATION");
  return key;
}
function canonicalIp(value) {
  const ip = value?.trim();
  if (!ip || !isIP(ip)) return null;
  if (isIP(ip) === 4) return ip.split(".").map(Number).join(".");
  const canonical = new URL("http://[" + ip + "]/").hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/i.exec(canonical);
  if (!mapped) return canonical;
  const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
  return [
    high >>> 8,
    high & 255,
    low >>> 8,
    low & 255
  ].join(".");
}
async function hash(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (b)=>b.toString(16).padStart(2, "0")).join("");
}
async function readJson(req) {
  if (!req.body) throw new Error("INPUT");
  const reader = req.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while(true){
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBodyBytes) {
        await reader.cancel();
        throw new Error("INPUT");
      }
      chunks.push(value);
    }
  } finally{
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks){
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", {
    fatal: true
  }).decode(bytes));
}
Deno.serve(async (req, info)=>{
  const started = performance.now();
  const origin = req.headers.get("origin");
  const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? "http://localhost:5173,http://localhost:3000").split(",").map((value)=>value.trim()).filter(Boolean);
  const originAllowed = origin !== null && allowedOrigins.includes(origin);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff"
  };
  if (originAllowed) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "authorization, apikey, content-type, x-client-info";
    headers["Access-Control-Expose-Headers"] = "Retry-After";
  }
  const reply = (status, code, message, retry)=>{
    const extra = retry ? {
      "Retry-After": String(retry)
    } : {};
    return new Response(JSON.stringify({
      data: null,
      error: {
        code,
        message
      },
      server_now: new Date().toISOString()
    }), {
      status,
      headers: {
        ...headers,
        ...extra
      }
    });
  };
  const invalidCredentials = async ()=>{
    // Misma ruta de Auth y tiempo mínimo de fallo; no se promete tiempo constante.
    const remaining = 1000 + crypto.getRandomValues(new Uint8Array(1))[0] % 50 - (performance.now() - started);
    if (remaining > 0) await new Promise((resolve)=>setTimeout(resolve, remaining));
    return reply(401, "INVALID_CREDENTIALS", "Usuario o contraseña incorrectos, o cuenta no disponible.");
  };
  if (origin !== null && !originAllowed) return reply(403, "FORBIDDEN", "Origen no permitido.");
  if (req.method === "OPTIONS") {
    return originAllowed ? new Response(null, {
      status: 204,
      headers
    }) : reply(400, "VALIDATION_ERROR", "Origen requerido.");
  }
  if (req.method !== "POST") return new Response(JSON.stringify({
    data: null,
    error: {
      code: "METHOD_NOT_ALLOWED",
      message: "Usa POST."
    }
  }), {
    status: 405,
    headers: {
      ...headers,
      Allow: "POST, OPTIONS"
    }
  });
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return reply(400, "VALIDATION_ERROR", "Envía usuario y contraseña como JSON.");
  }
  let username, password;
  try {
    const body = await readJson(req);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("INPUT");
    const input = body;
    if (Object.keys(input).length !== 2 || typeof input.username !== "string" || typeof input.password !== "string") throw new Error("INPUT");
    username = input.username.trim().toLowerCase();
    password = input.password;
    if (!/^[a-z0-9_]{3,30}$/.test(username) || password.length === 0) throw new Error("INPUT");
  } catch  {
    return reply(400, "VALIDATION_ERROR", "Revisa usuario y contraseña.");
  }
  try {
    // Alojamiento gestionado: solo CF-Connecting-IP; no confiar en XFF/X-Real-IP.
    // Verificar el contrato de entrada antes de habilitar una ruta pública sin JWT.
    // En local, la IP procede del socket del runtime, nunca de cabeceras del cliente.
    const hosted = Boolean(Deno.env.get("DENO_DEPLOYMENT_ID"));
    const clientIp = canonicalIp(hosted ? req.headers.get("cf-connecting-ip") : info.remoteAddr.hostname);
    if (!clientIp) return reply(503, "DEPENDENCY_UNAVAILABLE", "Acceso temporalmente no disponible.");
    const url = Deno.env.get("SUPABASE_URL");
    if (!url) throw new Error("CONFIGURATION");
    const serverKey = keyFromEnv("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
    const publicKey = keyFromEnv("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
    const options = {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      },
      global: {
        fetch: (input, init)=>fetch(input, {
            ...init,
            signal: init?.signal ? AbortSignal.any([
              init.signal,
              AbortSignal.timeout(8000)
            ]) : AbortSignal.timeout(8000)
          })
      }
    };
    // Clientes nuevos por petición; nunca instalar una sesión en el cliente administrativo.
    const admin = createClient(url, serverKey, options);
    const auth = createClient(url, publicKey, options);
    const [userHash, ipHash] = await Promise.all([
      hash("sabor.login.user:" + username),
      hash("sabor.login.ip:" + clientIp)
    ]);
    const limit = await admin.rpc("consume_login_attempt", {
      username_hash: userHash,
      ip_hash: ipHash
    });
    if (limit.error || limit.data?.error || typeof limit.data?.data?.allowed !== "boolean") throw new Error("LIMITER");
    if (!limit.data.data.allowed) {
      const retry = Math.max(1, Math.min(900, Number(limit.data.data.retry_after_seconds) || 900));
      return reply(429, "RATE_LIMITED", "Demasiados intentos. Inténtalo más tarde.", retry);
    }
    const resolved = await admin.rpc("resolve_login_user_id", {
      username
    });
    if (resolved.error) throw new Error("RESOLUTION");
    const exists = typeof resolved.data === "string";
    const identity = await admin.auth.admin.getUserById(exists ? resolved.data : missingUserId);
    if (identity.error && identity.error.status !== 404) throw new Error("IDENTITY");
    const user = identity.data.user;
    const email = exists && user?.email ? user.email : "missing-user@sabor-login.invalid";
    // El servidor solo resuelve email; únicamente Auth comprueba la contraseña.
    const signedIn = await auth.auth.signInWithPassword({
      email,
      password
    });
    if (signedIn.error && (signedIn.error.status ?? 0) >= 500) throw new Error("AUTH_DEPENDENCY");
    if (signedIn.error?.status === 429) return reply(429, "RATE_LIMITED", "Demasiados intentos. Inténtalo más tarde.", 60);
    const session = signedIn.data.session;
    if (signedIn.error || !exists || !user?.email_confirmed_at || user.is_anonymous || !session || session.user.id !== resolved.data) {
      return await invalidCredentials();
    }
    return new Response(JSON.stringify({
      data: {
        session: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          token_type: session.token_type,
          expires_in: session.expires_in,
          expires_at: session.expires_at
        }
      },
      error: null,
      server_now: new Date().toISOString()
    }), {
      status: 200,
      headers
    });
  } catch  {
    return reply(503, "DEPENDENCY_UNAVAILABLE", "Acceso temporalmente no disponible.");
  }
});
