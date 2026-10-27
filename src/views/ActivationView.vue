<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { confirmAccount } from '@/features/auth/service'

const route = useRoute()
const router = useRouter()
const callback = route.path === '/auth/callback'
const state = ref<'waiting' | 'verifying' | 'confirmed' | 'invalid'>(
  callback ? 'verifying' : 'waiting',
)
onMounted(async () => {
  if (!callback) return
  const token = typeof route.query.token_hash === 'string' ? route.query.token_hash : ''
  const type = typeof route.query.type === 'string' ? route.query.type : ''
  // US-02: retirar token de URL/historial antes de verificar; no registrar enlaces.
  await router.replace({ path: '/auth/callback', query: {}, hash: '' })
  try {
    await confirmAccount(token, type)
    state.value = 'confirmed'
  } catch {
    state.value = 'invalid'
  }
})
</script>
<template>
  <h1>Activa tu cuenta</h1>
  <p class="subtitle">Confirmación mediante correo electrónico</p>
  <div class="activation-content">
    <section class="notice" role="status" aria-live="polite">
      <span class="mail-icon" aria-hidden="true">✉</span>
      <template v-if="state === 'waiting'">
        <h2>Revisa tu correo</h2>
        <p>Si los datos corresponden a una cuenta nueva, recibirás un enlace de activación.</p>
        <p>Si caduca o no es válido, se mostrará un aviso.</p>
      </template>
      <template v-else-if="state === 'verifying'"
        ><h2>Verificando enlace…</h2>
        <p>Espera mientras confirmamos tu cuenta.</p></template
      >
      <template v-else-if="state === 'confirmed'"
        ><h2>Cuenta activada</h2>
        <p>Ya puedes iniciar sesión con tu usuario y contraseña.</p></template
      >
      <template v-else
        ><h2>Enlace no válido</h2>
        <p>El enlace no es válido, ya se ha usado o ha caducado.</p></template
      >
    </section>
    <RouterLink v-if="state !== 'verifying'" class="button" to="/login"
      >Ir al inicio de sesión</RouterLink
    >
  </div>
</template>
