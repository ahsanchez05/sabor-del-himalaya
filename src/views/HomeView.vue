<script setup lang="ts">
import { useAuthStore } from '@/stores/auth'
import { listCategories } from '@/features/catalog/service'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import QueryStatus from '@/components/QueryStatus.vue'
const auth = useAuthStore()
const { data, pending, error, refresh } = useVisibleQuery(() => 'categories', listCategories)
</script>
<template>
  <h1>Inicio</h1>
  <p class="subtitle">Acceso a categorías de la carta</p>
  <section class="notice home-intro">
    <h2>Comida del Himalaya, en tu casa</h2>
    <p>Explora la carta.</p>
    <p v-if="auth.signedIn" role="status">Has iniciado sesión correctamente.</p>
  </section>
  <section class="categories-section" aria-labelledby="categories-title">
    <h2 id="categories-title">Carta - Categorías</h2>
    <QueryStatus :pending="pending" :error="error" :has-data="!!data" @retry="refresh" />
    <p v-if="data && !data.length && !error" role="status">
      La carta está vacía. Todavía no hay productos disponibles.
    </p>
    <ul v-if="data?.length" class="category-grid">
      <li v-for="category in data" :key="category.id" class="category-card">
        <h3>{{ category.name }}</h3>
        <RouterLink :to="`/carta/${category.id}`" :aria-label="`Ver categoría ${category.name}`"
          >Ver categoría <span aria-hidden="true">→</span></RouterLink
        >
      </li>
    </ul>
  </section>
</template>
