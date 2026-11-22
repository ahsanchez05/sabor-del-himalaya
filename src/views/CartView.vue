<script setup lang="ts">
import { useRouter } from 'vue-router'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useCartStore } from '@/stores/cart'
import { formatMoney } from '@/features/catalog/service'
import { lineKey } from '@/features/orders/mixed'
import MenuComponents from '@/components/MenuComponents.vue'
import QuantityInput from '@/components/QuantityInput.vue'
const cart = useCartStore()
const router = useRouter()
function componentsFor(item: (typeof cart.items)[number]) {
  const line = cart.quotedLine(item)
  return line?.kind === 'menu' ? line.components : item.kind === 'menu' ? item.components : []
}
let active = true
async function confirm() {
  const id = await cart.confirm()
  if (id && active) await router.push(`/pedidos/${id}`)
}
const fieldError = ref('')
let timer: ReturnType<typeof setInterval> | undefined
function refresh() {
  if (!document.hidden) void cart.refreshQuote()
}
function visibility() {
  clearInterval(timer)
  if (!document.hidden) {
    refresh()
    timer = setInterval(refresh, 5000)
  }
}
watch(
  () => JSON.stringify(cart.items),
  () => {
    fieldError.value = ''
    refresh()
  },
  { flush: 'post' },
)
function change(id: string, quantity: number) {
  try {
    cart.setQuantity(id, quantity)
    fieldError.value = ''
  } catch (cause) {
    fieldError.value = cause instanceof Error ? cause.message : 'Revisa la cantidad.'
  }
}
onMounted(() => {
  visibility()
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('focus', refresh)
})
onUnmounted(() => {
  active = false
  clearInterval(timer)
  cart.cancelRefresh()
  document.removeEventListener('visibilitychange', visibility)
  window.removeEventListener('focus', refresh)
})
</script>
<template>
  <h1>Carrito</h1>
  <p class="subtitle">Revisa los productos, las cantidades y el importe total</p>
  <template v-if="!cart.canOrder"
    ><p>Inicia sesión con una cuenta activada para realizar pedidos.</p>
    <RouterLink class="button" to="/login">Iniciar sesión</RouterLink></template
  >
  <template v-else-if="!cart.items.length"
    ><p v-if="cart.completedOrderId" role="status">Pedido confirmado.</p>
    <RouterLink v-if="cart.completedOrderId" :to="`/pedidos/${cart.completedOrderId}`"
      >Ver seguimiento</RouterLink
    >
    <p v-else role="status">Tu carrito está vacío.</p>
    <RouterLink class="button" to="/">Explorar la carta</RouterLink></template
  >
  <template v-else>
    <p v-if="fieldError" class="form-error" role="alert">{{ fieldError }}</p>
    <ul class="cart-list">
      <li v-for="item in cart.items" :key="lineKey(item)" class="cart-row">
        <div class="cart-line-title">
          <h2>
            <span v-if="item.kind === 'menu'">Menú del día</span>
            <RouterLink v-else :to="`/platos/${item.product_id}`">{{
              cart.quotedLine(item)?.product_name_snapshot ?? item.name
            }}</RouterLink>
          </h2>
          <MenuComponents v-if="item.kind === 'menu'" :components="componentsFor(item)" />
          <RouterLink v-if="item.kind === 'menu' && !cart.locked" to="/menu"
            >Revisar menú de hoy</RouterLink
          >
          <p v-if="cart.quote" class="hint">
            Precio unitario:
            {{ formatMoney(cart.quotedLine(item)!.unit_price_cents) }}
          </p>
        </div>
        <QuantityInput
          :model-value="item.quantity"
          :disabled="cart.locked"
          :label="item.name"
          @update:model-value="change(lineKey(item), $event)"
        />
        <span v-if="cart.quote" class="product-price">{{
          formatMoney(cart.quotedLine(item)!.subtotal_cents)
        }}</span>
        <button
          class="remove-button"
          :disabled="cart.locked"
          :aria-label="`Quitar ${item.name}`"
          @click="cart.remove(lineKey(item))"
        >
          Quitar
        </button>
      </li>
    </ul>
    <p v-if="cart.locked" role="status">
      Hay una confirmación pendiente de resolver. Conservamos su petición para poder reintentar. Si
      recargas o cierras sesión, consulta Mis pedidos antes de volver a comprar.
    </p>
    <p v-if="cart.pending" role="status">Actualizando presupuesto…</p>
    <p v-if="cart.error" class="form-error" role="alert">{{ cart.error }}</p>
    <p v-if="cart.notice" role="status">{{ cart.notice }}</p>
    <template v-if="cart.quote">
      <div class="cart-total">
        <h2>Total</h2>
        <strong>{{ formatMoney(cart.quote.total_cents) }}</strong>
      </div>
      <section class="delivery-details" aria-labelledby="delivery-title">
        <h2 id="delivery-title">Entrega</h2>
        <p>{{ cart.quote.customer_name_snapshot }}</p>
        <p>{{ cart.quote.delivery_address_snapshot }}</p>
      </section>
    </template>
    <p v-else-if="!cart.pending">
      El importe y la dirección de entrega se mostrarán al obtener el presupuesto.
    </p>
    <div class="cart-actions">
      <button v-if="cart.error" :disabled="cart.pending || cart.locked" @click="refresh">
        Reintentar presupuesto
      </button>
      <button
        :disabled="cart.confirming || cart.pending || (!cart.locked && !cart.quote)"
        @click="confirm"
      >
        {{
          cart.confirming
            ? 'Confirmando…'
            : cart.locked
              ? 'Reintentar confirmación'
              : 'Confirmar pedido'
        }}
      </button>
    </div>
  </template>
</template>
