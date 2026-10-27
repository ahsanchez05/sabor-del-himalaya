import { createConfirmationClient, getSupabase, getSupabaseConfig } from '@/lib/supabase'
import { normalizeUsername, type Registration } from './validation'

export type Role = 'customer' | 'owner' | 'operator'
export class AccessError extends Error {
  constructor(
    message: string,
    readonly retryAfter = 0,
  ) {
    super(message)
  }
}

export async function register(input: Registration) {
  const { data, error } = await getSupabase().auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      data: {
        username: normalizeUsername(input.username),
        full_name: input.fullName.trim(),
        delivery_address: input.deliveryAddress.trim(),
      },
    },
  })
  if (error) {
    if (error.status === 429)
      throw new AccessError('Demasiadas solicitudes. Espera antes de volver a intentarlo.')
    throw new AccessError(
      'No se ha podido completar el registro. Revisa los datos o inténtalo más tarde.',
    )
  }
  // La confirmación por correo debe estar habilitada también en el entorno elegido.
  if (data.session) {
    await getSupabase().auth.signOut({ scope: 'local' })
    throw new AccessError(
      'La confirmación por correo no está habilitada. Contacta con el responsable del sitio.',
    )
  }
}

export async function confirmAccount(tokenHash: string, type: string) {
  if (!tokenHash || type !== 'signup')
    throw new AccessError('El enlace no es válido, ya se ha usado o ha caducado.')
  const confirmation = createConfirmationClient()
  try {
    const { error } = await confirmation.auth.verifyOtp({ token_hash: tokenHash, type: 'signup' })
    if (error) throw new AccessError('El enlace no es válido, ya se ha usado o ha caducado.')
  } finally {
    await confirmation.auth.signOut({ scope: 'local' })
  }
}

export async function login(username: string, password: string) {
  const { url, key } = getSupabaseConfig()
  let response: Response
  try {
    response = await fetch(`${url}/functions/v1/login-username`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: normalizeUsername(username), password }),
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw new AccessError('No se ha podido conectar. Comprueba la conexión e inténtalo de nuevo.')
  }
  if (response.status === 429) {
    const seconds = Math.min(900, Math.max(1, Number(response.headers.get('Retry-After')) || 60))
    throw new AccessError(
      `Demasiados intentos. Vuelve a intentarlo en ${seconds} segundos.`,
      seconds,
    )
  }
  if (response.status === 401)
    throw new AccessError('Usuario o contraseña incorrectos, o cuenta sin activar.')
  if (!response.ok) throw new AccessError('El acceso no está disponible. Inténtalo más tarde.')
  const result = await response.json().catch(() => {
    throw new AccessError('No se ha podido iniciar sesión. Inténtalo de nuevo.')
  })
  const tokens = result.data?.session
  if (
    result.error ||
    typeof tokens?.access_token !== 'string' ||
    typeof tokens?.refresh_token !== 'string'
  ) {
    throw new AccessError('No se ha podido iniciar sesión. Inténtalo de nuevo.')
  }
  const { error } = await getSupabase().auth.setSession(tokens)
  if (error) throw new AccessError('No se ha podido iniciar sesión. Inténtalo de nuevo.')
}

export async function loadRoles(): Promise<Role[]> {
  const { data, error } = await getSupabase().rpc('my_roles')
  if (error || data?.error || !Array.isArray(data?.data?.roles)) {
    throw new AccessError('No se han podido consultar tus permisos. Vuelve a iniciar sesión.')
  }
  return data.data.roles.filter((role: unknown): role is Role =>
    ['customer', 'owner', 'operator'].includes(String(role)),
  )
}
