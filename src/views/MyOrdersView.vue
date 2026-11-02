<script setup lang="ts">
import { ref, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import {
  listMyOrders,
  describeOrderError,
  statusLabels,
  formatDate,
  type Cursor,
} from '@/features/orders/service'
import { formatMoney } from '@/features/catalog/service'
import OrderQueryStatus from '@/components/OrderQueryStatus.vue'
const auth = useAuthStore()
const cursor = ref<Cursor | null>(null)
watch(
  () => auth.session?.user.id,
  () => {
    cursor.value = null
  },
  { flush: 'sync' },
)
const { data, pending, error, refresh } = useVisibleQuery(
  () => `${auth.session?.user.id}:${auth.signedIn}:${JSON.stringify(cursor.value)}`,
  (signal) => listMyOrders(cursor.value, signal),
  { enabled: () => auth.signedIn, describeError: describeOrderError },
)
</script>
<template>
  <h1>Mis pedidos</h1>
  <p class="subtitle">Consulta tus pedidos y su estado actual</p>
  <OrderQueryStatus :pending="pending" :error="error" :has-data="!!data" @retry="refresh" />
  <template v-if="auth.signedIn && data">
    <p v-if="!data.orders.length && !error" role="status">No hay pedidos en esta página.</p>
    <ul class="product-list">
      <li v-for="order in data.orders" :key="order.id" class="product-row">
        <div>
          <h2>
            <RouterLink :to="`/pedidos/${order.id}`">Pedido #{{ order.id.slice(0, 8) }}</RouterLink>
          </h2>
          <p>{{ formatDate(order.confirmed_at) }}</p>
          <p>Estado: {{ statusLabels[order.status] }}</p>
        </div>
        <span class="product-price">{{ formatMoney(order.total_cents) }}</span>
      </li>
    </ul>
    <div class="cart-actions">
      <button v-if="cursor" @click="cursor = null">Más recientes</button
      ><button v-if="data.next_cursor" :disabled="pending" @click="cursor = data.next_cursor">
        Pedidos anteriores
      </button>
    </div>
  </template>
</template>
