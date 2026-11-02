<script setup lang="ts">
import { useRoute } from 'vue-router'
import { getCategoryPage, formatMoney } from '@/features/catalog/service'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import QueryStatus from '@/components/QueryStatus.vue'
const route = useRoute()
const { data, pending, error, refresh } = useVisibleQuery(
  () => String(route.params.categoryId),
  (signal) => getCategoryPage(String(route.params.categoryId), signal),
)
</script>
<template>
  <h1>{{ data ? `Categoría: ${data.category.name}` : 'Categoría' }}</h1>
  <p class="breadcrumb">
    <RouterLink to="/">Carta</RouterLink
    ><template v-if="data"> › {{ data.category.name }} · platos activos</template>
  </p>
  <QueryStatus :pending="pending" :error="error" :has-data="!!data" @retry="refresh" />
  <template v-if="data">
    <p v-if="!data.products.length && !error" role="status">
      No hay productos disponibles en esta categoría.
    </p>
    <ul class="product-list">
      <li v-for="product in data.products" :key="product.id" class="product-row">
        <div>
          <h2>
            <RouterLink :to="`/platos/${product.id}`">{{ product.name }}</RouterLink>
          </h2>
          <p>{{ product.description }}</p>
        </div>
        <span class="product-price">{{ formatMoney(product.price_cents) }}</span>
      </li>
    </ul>
  </template>
</template>
