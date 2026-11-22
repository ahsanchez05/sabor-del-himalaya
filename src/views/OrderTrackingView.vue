<script setup lang="ts">
import MenuComponents from '@/components/MenuComponents.vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import {
  getOrderDetail,
  describeOrderError,
  statusLabels,
  formatDate,
  type OrderStatus,
} from '@/features/orders/service'
import { formatMoney } from '@/features/catalog/service'
import OrderQueryStatus from '@/components/OrderQueryStatus.vue'
const route = useRoute()
const auth = useAuthStore()
const steps: OrderStatus[] = ['recibido', 'en_preparacion', 'entregado']
const { data, pending, error, refresh } = useVisibleQuery(
  () => `${auth.session?.user.id}:${auth.signedIn}:${route.params.orderId}`,
  (signal) => getOrderDetail(String(route.params.orderId), signal),
  { enabled: () => auth.signedIn, describeError: describeOrderError },
)
</script>
<template>
  <h1>Seguimiento del pedido</h1>
  <p class="breadcrumb"><RouterLink to="/pedidos">Mis pedidos</RouterLink></p>
  <OrderQueryStatus :pending="pending" :error="error" :has-data="!!data" @retry="refresh" />
  <template v-if="auth.signedIn && data">
    <p class="subtitle">
      Pedido #{{ data.id.slice(0, 8) }} · {{ formatDate(data.confirmed_at) }} · entrega a domicilio
    </p>
    <p class="order-id">Identificador: {{ data.id }}</p>
    <p class="order-status" role="status">Estado actual: {{ statusLabels[data.status] }}</p>
    <p
      v-if="
        data.customer_id === auth.session?.user.id &&
        auth.roles.includes('customer') &&
        (data.can_modify || data.can_cancel)
      "
    >
      <RouterLink class="button" :to="`/pedidos/${data.id}/cambios`"
        >Modificar o cancelar</RouterLink
      >
    </p>
    <p v-if="data.status === 'cancelado'">Pedido cancelado. Este estado es definitivo.</p>
    <ol v-else class="order-progress" aria-label="Progreso del pedido">
      <li
        v-for="(step, index) in steps"
        :key="step"
        :class="{ reached: steps.indexOf(data.status) >= index }"
        :aria-current="data.status === step ? 'step' : undefined"
      >
        <h2>{{ statusLabels[step] }}</h2>
        <p>
          {{
            steps.indexOf(data.status) < index
              ? 'Pendiente'
              : step === 'recibido'
                ? 'Pedido confirmado'
                : step === 'en_preparacion'
                  ? data.status === 'entregado'
                    ? 'Preparación finalizada'
                    : 'La cocina está trabajando'
                  : 'Pedido entregado'
          }}
        </p>
      </li>
    </ol>
    <section aria-labelledby="order-lines">
      <h2 id="order-lines">Productos del pedido</h2>
      <ul class="product-list">
        <li v-for="item in data.items" :key="item.id" class="product-row">
          <div>
            <h3>{{ item.product_name_snapshot }} · {{ item.quantity }}</h3>
            <p>{{ formatMoney(item.unit_price_cents) }} por unidad</p>
            <MenuComponents v-if="item.kind === 'menu'" :components="item.components" />
          </div>
          <span class="product-price">{{ formatMoney(item.subtotal_cents) }}</span>
        </li>
      </ul>
    </section>
    <div class="cart-total">
      <h2>Total</h2>
      <strong>{{ formatMoney(data.total_cents) }}</strong>
    </div>
    <section class="delivery-details" aria-labelledby="delivery-title">
      <h2 id="delivery-title">Entrega</h2>
      <p>{{ data.customer_name_snapshot }}</p>
      <p>{{ data.delivery_address_snapshot }}</p>
    </section>
  </template>
</template>
