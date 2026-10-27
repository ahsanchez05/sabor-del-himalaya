import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import type { Session } from '@supabase/supabase-js'
import { getSupabase } from '@/lib/supabase'
import { loadRoles, login, type Role } from '@/features/auth/service'

export const useAuthStore = defineStore('auth', () => {
  const session = shallowRef<Session | null>(null)
  const roles = ref<Role[]>([])
  const error = ref('')
  const ready = ref(false)
  const signedIn = computed(() => !!session.value && roles.value.length > 0)
  let generation = 0
  let initialization: Promise<void> | undefined
  let rolesRequest: { token: string; promise: Promise<Role[]> } | undefined

  async function synchronize(next: Session | null) {
    if (session.value?.access_token !== next?.access_token) {
      ++generation
      roles.value = []
    }
    const current = generation
    session.value = next
    if (!next) return
    try {
      if (rolesRequest?.token !== next.access_token) {
        rolesRequest = { token: next.access_token, promise: loadRoles() }
      }
      const ownRoles = await rolesRequest.promise
      if (current === generation) {
        roles.value = ownRoles
        error.value = ''
      }
    } catch {
      if (current === generation)
        error.value = 'No se han podido consultar tus permisos. Vuelve a iniciar sesión.'
    }
  }

  function initialize() {
    return (initialization ??= (async () => {
      try {
        const client = getSupabase()
        client.auth.onAuthStateChange((_event, next) => {
          // No llamar al SDK dentro del callback: Auth mantiene su bloqueo de sesión.
          if (session.value?.access_token !== next?.access_token) {
            ++generation
            roles.value = []
            rolesRequest = undefined
          }
          session.value = next
          setTimeout(() => {
            if (session.value === next) void synchronize(next)
          }, 0)
        })
        const beforeRead = generation
        const { data, error: sessionError } = await client.auth.getSession()
        if (sessionError) throw sessionError
        await synchronize(beforeRead === generation ? data.session : session.value)
      } catch (cause) {
        error.value =
          cause instanceof Error && cause.message.startsWith('Falta configurar')
            ? cause.message
            : 'No se ha podido recuperar la sesión. Revisa la conexión y la configuración.'
      } finally {
        ready.value = true
      }
    })())
  }

  async function signIn(username: string, password: string) {
    error.value = ''
    await login(username, password)
    const { data } = await getSupabase().auth.getSession()
    await synchronize(data.session)
    if (!signedIn.value) throw new Error(error.value || 'No se ha podido comprobar el acceso.')
  }

  async function signOut() {
    // Borrar el estado privado antes de esperar a la red.
    ++generation
    rolesRequest = undefined
    session.value = null
    roles.value = []
    const { error: signOutError } = await getSupabase().auth.signOut({ scope: 'local' })
    error.value = signOutError ? 'No se ha podido cerrar la sesión. Inténtalo de nuevo.' : ''
    if (signOutError) throw new Error(error.value)
  }

  return { session, roles, ready, error, signedIn, initialize, signIn, signOut }
})
