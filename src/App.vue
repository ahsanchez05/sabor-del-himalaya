<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
const auth = useAuthStore()
const cart = useCartStore()
const router = useRouter()
async function signOut() {
  try {
    await auth.signOut()
    await router.push('/login')
  } catch {
    /* El store presenta el error de cierre. */
  }
}
</script>
<template>
  <a class="skip-link" href="#contenido">Saltar al contenido</a>
  <div class="app-shell">
    <header class="site-header">
      <RouterLink class="brand" to="/">SABOR DEL HIMALAYA</RouterLink>
      <nav aria-label="Navegación principal">
        <RouterLink to="/">Carta</RouterLink>
        <RouterLink v-if="cart.canOrder" to="/carrito">Carrito ({{ cart.count }})</RouterLink>
        <template v-if="auth.signedIn"
          ><button class="nav-button" @click="signOut">Cerrar sesión</button></template
        >
        <template v-else
          ><RouterLink to="/login">Iniciar sesión</RouterLink
          ><RouterLink to="/registro">Crear cuenta</RouterLink></template
        >
      </nav>
    </header>
    <main id="contenido" tabindex="-1">
      <p v-if="auth.error" class="form-error" role="alert">{{ auth.error }}</p>
      <RouterView />
    </main>
  </div>
</template>
