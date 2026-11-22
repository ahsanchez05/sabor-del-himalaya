<script setup lang="ts">
import { onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
const auth = useAuthStore()
const cart = useCartStore()
const router = useRouter()
function beforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = ''
}
watch(
  () => cart.locked,
  (locked) => {
    if (locked) window.addEventListener('beforeunload', beforeUnload)
    else window.removeEventListener('beforeunload', beforeUnload)
  },
)
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))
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
        <RouterLink to="/menu">Menú del día</RouterLink>
        <RouterLink
          v-if="auth.signedIn && auth.roles.some((role) => role === 'owner' || role === 'operator')"
          to="/restaurante/pedidos"
          >Pedidos restaurante</RouterLink
        >
        <RouterLink v-if="auth.signedIn && auth.roles.includes('owner')" to="/restaurante/carta"
          >Gestión carta</RouterLink
        >
        <RouterLink v-if="auth.signedIn && auth.roles.includes('owner')" to="/restaurante/menu"
          >Configurar menú</RouterLink
        >
        <RouterLink
          v-if="auth.signedIn && auth.roles.includes('owner')"
          to="/restaurante/facturacion"
          >Facturación</RouterLink
        >
        <RouterLink
          v-if="cart.canOrder && !auth.roles.includes('owner')"
          to="/carrito"
          class="cart-nav-link"
          :aria-label="`Carrito (${cart.count})`"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M2 3h3l3 12h11l3-9H6" />
            <circle cx="9" cy="20" r="1" />
            <circle cx="19" cy="20" r="1" />
          </svg>
          <span>({{ cart.count }})</span>
        </RouterLink>
        <RouterLink v-if="auth.signedIn && !auth.roles.includes('owner')" to="/pedidos"
          >Mis pedidos</RouterLink
        >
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
