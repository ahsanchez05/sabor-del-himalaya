<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useCartStore } from '@/stores/cart'
import { formatMoney } from '@/features/catalog/service'
import QuantityInput from '@/components/QuantityInput.vue'
const cart = useCartStore()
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
    ><p role="status">Tu carrito está vacío.</p>
    <RouterLink class="button" to="/">Explorar la carta</RouterLink></template
  >
  <template v-else>
    <p v-if="fieldError" class="form-error" role="alert">{{ fieldError }}</p>
    <ul class="cart-list">
      <li v-for="item in cart.items" :key="item.product_id" class="cart-row">
        <div class="cart-line-title">
          <h2>
            <RouterLink :to="`/platos/${item.product_id}`">{{
              cart.quote?.lines.find((line) => line.product_id === item.product_id)
                ?.product_name_snapshot ?? item.name
            }}</RouterLink>
          </h2>
          <p v-if="cart.quote" class="hint">
            Precio unitario:
            {{
              formatMoney(
                cart.quote.lines.find((line) => line.product_id === item.product_id)!
                  .unit_price_cents,
              )
            }}
          </p>
        </div>
        <QuantityInput
          :model-value="item.quantity"
          :label="item.name"
          @update:model-value="change(item.product_id, $event)"
        />
        <span v-if="cart.quote" class="product-price">{{
          formatMoney(
            cart.quote.lines.find((line) => line.product_id === item.product_id)!.subtotal_cents,
          )
        }}</span>
        <button
          class="remove-button"
          :aria-label="`Quitar ${item.name}`"
          @click="cart.remove(item.product_id)"
        >
          Quitar
        </button>
      </li>
    </ul>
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
      <RouterLink to="/">Seguir viendo la carta</RouterLink
      ><button :disabled="cart.pending" @click="refresh">
        {{ cart.error ? 'Reintentar presupuesto' : 'Actualizar presupuesto' }}
      </button>
    </div>
  </template>
</template>
