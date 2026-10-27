<script setup lang="ts">
import { useAuthStore } from '@/stores/auth'
const auth = useAuthStore()
</script>
<template>
  <h1>Inicio</h1>
  <section class="notice home-intro">
    <h2>Comida del Himalaya, en tu casa</h2>
    <p v-if="auth.signedIn" role="status">Has iniciado sesión correctamente.</p>
    <template v-else
      ><p>Crea tu cuenta para poder realizar pedidos.</p>
      <RouterLink class="button" to="/registro">Crear cuenta</RouterLink></template
    >
  </section>
</template>
