<script setup lang="ts">
import { useRoute } from 'vue-router'
import { getProductPage, formatMoney } from '@/features/catalog/service'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import QueryStatus from '@/components/QueryStatus.vue'
const route = useRoute()
const { data, pending, error, refresh } = useVisibleQuery(
  () => String(route.params.productId),
  (signal) => getProductPage(String(route.params.productId), signal),
)
</script>
<template>
  <h1>Detalle del plato</h1>
  <p class="breadcrumb">
    <RouterLink to="/">Carta</RouterLink
    ><template v-if="data">
      › <RouterLink :to="`/carta/${data.category.id}`">{{ data.category.name }}</RouterLink> ›
      {{ data.product.name }}</template
    >
  </p>
  <QueryStatus :pending="pending" :error="error" :has-data="!!data" @retry="refresh" />
  <article v-if="data" class="product-detail">
    <div class="product-placeholder" aria-hidden="true">Vista del plato</div>
    <div>
      <h2>{{ data.product.name }}</h2>
      <p class="product-description">{{ data.product.description }}</p>
      <p class="detail-price">{{ formatMoney(data.product.price_cents) }}</p>
    </div>
  </article>
</template>
