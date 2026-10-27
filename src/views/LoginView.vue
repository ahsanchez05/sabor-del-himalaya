<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import FormField from '@/components/FormField.vue'
import { AccessError } from '@/features/auth/service'
import { normalizeUsername } from '@/features/auth/validation'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()
const username = ref('')
const password = ref('')
const message = ref('')
const pending = ref(false)
const blocked = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(timer))
async function submit() {
  if (pending.value || blocked.value) return
  message.value = ''
  if (!/^[a-z0-9_]{3,30}$/.test(normalizeUsername(username.value)) || !password.value) {
    message.value = 'Introduce un usuario válido y tu contraseña.'
    return
  }
  pending.value = true
  try {
    await auth.signIn(username.value, password.value)
    password.value = ''
    await router.push('/')
  } catch (cause) {
    message.value = cause instanceof Error ? cause.message : 'No se ha podido iniciar sesión.'
    if (cause instanceof AccessError && cause.retryAfter) {
      blocked.value = true
      timer = setTimeout(() => {
        blocked.value = false
        message.value = ''
      }, cause.retryAfter * 1000)
    }
  } finally {
    pending.value = false
  }
}
</script>
<template>
  <h1>Iniciar sesión</h1>
  <p class="subtitle">Accede para poder realizar pedidos</p>
  <form class="login-form" :aria-busy="pending" @submit.prevent="submit">
    <FormField id="username" label="Usuario"
      ><input
        id="username"
        v-model="username"
        autocomplete="username"
        placeholder="Tu login"
        required
        :readonly="pending"
    /></FormField>
    <FormField id="password" label="Contraseña"
      ><input
        id="password"
        v-model="password"
        type="password"
        autocomplete="current-password"
        placeholder="Tu contraseña"
        required
        :readonly="pending"
    /></FormField>
    <p v-if="message" role="alert" class="form-error">{{ message }}</p>
    <button type="submit" :disabled="pending || blocked">
      {{ pending ? 'Entrando…' : 'Entrar' }}
    </button>
    <RouterLink class="signup-link" to="/registro">¿Aún no tienes cuenta? Crear cuenta</RouterLink>
  </form>
</template>
