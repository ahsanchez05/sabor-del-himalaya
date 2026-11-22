<script setup lang="ts">
import { computed } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import { getDailyRevenue, RevenueError } from '@/features/revenue/service'
import { formatMoney } from '@/features/catalog/service'
import QueryStatus from '@/components/QueryStatus.vue'

const auth = useAuthStore()
const allowed = computed(() => auth.signedIn && auth.roles.includes('owner'))
const { data, pending, error, refresh } = useVisibleQuery(
  () => `revenue:${auth.session?.user.id ?? ''}:${allowed.value}`,
  getDailyRevenue,
  {
    enabled: () => allowed.value,
    describeError: (cause) => ({
      message: cause instanceof RevenueError ? cause.message : new RevenueError().message,
      clearData: true,
    }),
  },
)
const dateLabel = computed(() =>
  data.value
    ? new Intl.DateTimeFormat('es-ES', {
        timeZone: 'Europe/Madrid',
        dateStyle: 'long',
      }).format(new Date(data.value.starts_at))
    : '',
)
</script>
<template>
  <h1>Facturación</h1>
  <p class="subtitle">Resumen de los pedidos confirmados de hoy</p>
  <template v-if="allowed">
    <p>Se excluyen los cancelados. Se incluyen recibidos, en preparación y entregados.</p>
    <QueryStatus
      :pending="pending"
      :error="error"
      :has-data="!!data"
      loading-message="Cargando facturación de hoy…"
      @retry="refresh"
    />
    <section v-if="data && !error" aria-labelledby="revenue-date">
      <h2 id="revenue-date">{{ dateLabel }} · Europe/Madrid</h2>
      <p v-if="data.order_count === 0" role="status">No hay pedidos computables hoy.</p>
      <dl class="revenue-summary">
        <div class="revenue-total">
          <dt>Total del día</dt>
          <dd>{{ formatMoney(data.total_cents) }}</dd>
        </div>
        <div>
          <dt>Pedidos confirmados</dt>
          <dd>{{ data.order_count }}</dd>
        </div>
        <div>
          <dt>Importe medio</dt>
          <dd>{{ formatMoney(data.average_cents) }}</dd>
        </div>
        <div>
          <dt>Pedidos entregados</dt>
          <dd>{{ data.delivered_count }}</dd>
        </div>
      </dl>
      <p class="muted">Los importes reflejan las modificaciones guardadas de los pedidos.</p>
    </section>
  </template>
  <p v-else>No tienes permiso para consultar la facturación.</p>
</template>
<style scoped>
.revenue-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  max-width: 960px;
}
.revenue-summary > div {
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 16px;
}
.revenue-total {
  grid-column: 1 / -1;
  background: #f0f5ef;
}
dt {
  color: var(--muted);
}
dd {
  margin: 8px 0 0;
  font-size: 1.7rem;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.revenue-total dd {
  font-size: 2.5rem;
}
@media (max-width: 767px) {
  .revenue-summary {
    grid-template-columns: 1fr;
  }
}
</style>
