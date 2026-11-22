<script setup lang="ts">
import MenuComponents from '@/components/MenuComponents.vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { createRestaurantPanel } from '@/features/restaurant/panel'
import { statusLabels, formatDate } from '@/features/orders/service'
import { formatMoney } from '@/features/catalog/service'
const auth = useAuthStore()
const formatDeadline = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Europe/Madrid',
  }).format(new Date(iso))
const allowed = computed(
  () => auth.signedIn && auth.roles.some((role) => role === 'owner' || role === 'operator'),
)
const panel = reactive(
  createRestaurantPanel(() => (allowed.value ? auth.session?.user.id : undefined)),
)
watch(
  () => `${auth.session?.user.id}:${allowed.value}`,
  () => {
    panel.reset()
    if (allowed.value) void panel.refresh()
  },
  { flush: 'sync' },
)
watch(
  () => panel.detail?.id,
  async (id) => {
    if (!id) return
    await nextTick()
    if (allowed.value && panel.detail?.id === id)
      document.getElementById('restaurant-detail-title')?.focus()
  },
)
let poll: ReturnType<typeof setInterval> | undefined
function refresh() {
  if (!document.hidden && allowed.value) void panel.refresh()
}
function visibility() {
  clearInterval(poll)
  if (!document.hidden) {
    refresh()
    poll = setInterval(refresh, 5000)
  }
}
onMounted(() => {
  visibility()
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('focus', refresh)
})
onUnmounted(() => {
  panel.dispose()
  clearInterval(poll)
  document.removeEventListener('visibilitychange', visibility)
  window.removeEventListener('focus', refresh)
})
</script>
<template>
  <h1>Pedidos del restaurante</h1>
  <p class="subtitle">Actualizar estados y consultar el detalle</p>
  <template v-if="allowed">
    <label class="restaurant-filter"
      >Estado<select
        :value="panel.filter"
        :disabled="panel.busy"
        @change="panel.setFilter(($event.target as HTMLSelectElement).value)"
      >
        <option value="">Todos</option>
        <option v-for="(label, status) in statusLabels" :key="status" :value="status">
          {{ label }}
        </option>
      </select></label
    >
    <p v-if="panel.loading && !panel.page" role="status">Cargando pedidos…</p>
    <div v-if="panel.readError" class="form-error" role="alert">
      <p>{{ panel.readError }}</p>
      <button :disabled="panel.loading || panel.busy" @click="refresh">Reintentar</button>
    </div>
    <p v-if="panel.actionError" class="form-error" role="alert">{{ panel.actionError }}</p>
    <p v-if="panel.notice" role="status">{{ panel.notice }}</p>
    <p v-if="panel.page && !panel.page.orders.length && !panel.readError" role="status">
      No hay pedidos con este filtro.
    </p>
    <ul v-if="panel.page" class="product-list">
      <li v-for="order in panel.page.orders" :key="order.id" class="product-row restaurant-order">
        <div>
          <h2>Pedido #{{ order.id.slice(0, 8) }} · {{ order.customer_name_snapshot }}</h2>
          <p>{{ formatDate(order.confirmed_at) }} · {{ formatMoney(order.total_cents) }}</p>
          <button
            class="detail-link"
            :disabled="panel.busy"
            :aria-label="`Ver detalle de pedido ${order.id}`"
            @click="panel.select(order.id)"
          >
            Ver detalle
          </button>
        </div>
        <span class="order-status">{{ statusLabels[order.status] }}</span>
      </li>
    </ul>
    <div v-if="panel.page" class="cart-actions">
      <button
        v-if="panel.cursor"
        :disabled="panel.busy || panel.loading"
        @click="panel.setCursor(null)"
      >
        Más recientes</button
      ><button
        v-if="panel.page.next_cursor"
        :disabled="panel.busy || panel.loading"
        @click="panel.setCursor(panel.page.next_cursor)"
      >
        Pedidos anteriores
      </button>
    </div>
    <p v-if="panel.loading && panel.selected && !panel.detail" role="status">Cargando detalle…</p>
    <section
      v-if="panel.detail"
      id="restaurant-order-detail"
      class="restaurant-detail"
      aria-labelledby="restaurant-detail-title"
    >
      <h2 id="restaurant-detail-title" tabindex="-1">
        Detalle del pedido #{{ panel.detail.id.slice(0, 8) }}
      </h2>
      <p class="order-id">Identificador: {{ panel.detail.id }}</p>
      <p class="order-status">Estado actual: {{ statusLabels[panel.detail.status] }}</p>
      <section class="delivery-details" aria-labelledby="delivery-title">
        <h3 id="delivery-title">Datos de entrega</h3>
        <p>{{ panel.detail.customer_name_snapshot }}</p>
        <p>{{ panel.detail.delivery_address_snapshot }}</p>
      </section>
      <ul class="product-list">
        <li v-for="item in panel.detail.items" :key="item.id" class="product-row">
          <div>
            <h3>{{ item.product_name_snapshot }} · {{ item.quantity }}</h3>
            <p>{{ formatMoney(item.unit_price_cents) }} por unidad</p>
            <MenuComponents v-if="item.kind === 'menu'" :components="item.components" />
          </div>
          <span class="product-price">{{ formatMoney(item.subtotal_cents) }}</span>
        </li>
      </ul>
      <div class="cart-total">
        <h3>Total</h3>
        <strong>{{ formatMoney(panel.detail.total_cents) }}</strong>
      </div>
      <p
        v-if="panel.detail.status === 'recibido' && !panel.preparationReady"
        class="preparation-notice"
      >
        No se puede iniciar la preparación hasta {{ formatDeadline(panel.detail.editable_until) }}.
        El cliente conserva su plazo para cambios.
      </p>
      <p v-if="panel.detail.status === 'cancelado' || panel.detail.status === 'entregado'">
        Este pedido está finalizado y no admite más cambios de estado.
      </p>
      <div v-if="panel.reviewRequired" class="change-review">
        <p>
          Revisa el estado, los productos y las cantidades actuales. No repetiremos la operación
          automáticamente.
        </p>
        <button :disabled="panel.loading || panel.busy || !!panel.readError" @click="panel.review">
          Revisar estado actualizado
        </button>
      </div>
      <div class="cart-actions">
        <button
          v-if="panel.detail.status === 'recibido' || panel.detail.status === 'en_preparacion'"
          :disabled="!panel.canAdvance"
          @click="panel.advance"
        >
          {{
            panel.busy
              ? 'Actualizando…'
              : panel.detail.status === 'recibido'
                ? 'Iniciar preparación'
                : 'Marcar entregado'
          }}</button
        ><RouterLink :to="`/pedidos/${panel.detail.id}`">Ver seguimiento</RouterLink>
      </div>
    </section>
  </template>
  <p v-else>No tienes permiso para acceder a los pedidos del restaurante.</p>
</template>
