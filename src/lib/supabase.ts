import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | undefined

export function getSupabaseConfig() {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (!url || !key) throw new Error('Falta configurar la conexión con Supabase en .env.local.')
  const parsed = new URL(url)
  if (
    parsed.protocol !== 'https:' &&
    !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))
  ) {
    throw new Error('La conexión con Supabase requiere HTTPS fuera de local.')
  }
  // Una clave secreta nunca debe llegar a Vite. Admite publicable y anon heredada.
  let publicKey = key.startsWith('sb_publishable_')
  if (!publicKey && key.split('.').length === 3) {
    try {
      const payload = key.split('.')[1]!
      publicKey = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon'
    } catch {
      /* No aceptar claves con formato desconocido. */
    }
  }
  if (!publicKey) throw new Error('Configura únicamente la clave publicable o anon de Supabase.')
  return { url: parsed.origin, key }
}

export function getSupabase() {
  if (!client) {
    const { url, key } = getSupabaseConfig()
    client = createClient(url, key, { auth: { detectSessionInUrl: false } })
  }
  return client
}

// La confirmación no instala una sesión operativa en la aplicación (CU-03).
export function createConfirmationClient() {
  const { url, key } = getSupabaseConfig()
  return createClient(url, key, {
    auth: {
      storageKey: 'sabor-confirmation',
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
}
