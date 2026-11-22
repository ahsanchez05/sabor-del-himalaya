<script setup lang="ts">
import { useAuthStore } from '@/stores/auth'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import { getTodayMenu, PublicMenuError } from '@/features/menu/public-service'
import { courses, courseLabels } from '@/features/menu/service'
import { formatMoney } from '@/features/catalog/service'
import { productImageUrl } from '@/features/catalog/photos'
import QueryStatus from '@/components/QueryStatus.vue'
import ProductPhoto from '@/components/ProductPhoto.vue'

const auth = useAuthStore()
const { data, pending, error, refresh } = useVisibleQuery(
  () => `today-menu:${auth.session?.user.id ?? 'public'}`,
  getTodayMenu,
  { describeError: () => ({ message: new PublicMenuError().message, clearData: false }) },
)
</script>
<template>
  <h1>Menú del día</h1>
  <p class="subtitle">Las opciones de hoy del restaurante</p>
  <QueryStatus
    loading-message="Cargando menú de hoy…"
    :pending="pending"
    :error="error"
    :has-data="!!data && !error"
    @retry="refresh"
  />
  <template v-if="data && !error">
    <p class="hint">{{ data.business_date.split('-').reverse().join('/') }}</p>
    <section v-if="!data.menu" class="notice" aria-labelledby="no-menu-title" role="status">
      <h2 id="no-menu-title">Menú de hoy no disponible</h2>
      <p>El restaurante todavía no ha configurado el menú de hoy. Puedes consultar la carta.</p>
      <RouterLink to="/">Ver carta</RouterLink>
    </section>
    <template v-else>
      <section class="notice menu-intro" aria-labelledby="menu-price-title">
        <h2 id="menu-price-title">Menú completo · {{ formatMoney(1500) }}</h2>
        <p>Un entrante, un principal, un postre y una bebida de carta, incluida sin suplemento.</p>
      </section>
      <div class="daily-menu-groups">
        <section
          v-for="course in courses"
          :key="course"
          :aria-labelledby="`${course}-title`"
          class="daily-menu-group"
        >
          <h2 :id="`${course}-title`">{{ courseLabels[course] }}</h2>
          <ul class="product-list">
            <li
              v-for="product in data.menu.options[course]"
              :key="product.id"
              class="category-card"
            >
              <ProductPhoto
                v-if="product.image_path"
                :src="productImageUrl(product.image_path)"
                :name="product.name"
              />
              <h3>{{ product.name }}</h3>
              <p>{{ product.description }}</p>
            </li>
          </ul>
        </section>
      </div>
      <section class="menu-drinks" aria-labelledby="drinks-title">
        <h2 id="drinks-title">Bebidas incluidas</h2>
        <p v-if="!data.drinks.length" role="status">
          No hay bebidas de carta disponibles en este momento.
        </p>
        <ul v-else class="category-grid">
          <li v-for="drink in data.drinks" :key="drink.id" class="category-card">
            <h3>{{ drink.name }}</h3>
            <p>{{ drink.description }}</p>
          </li>
        </ul>
      </section>
      <p class="hint">La compra de menús todavía no está disponible.</p>
    </template>
  </template>
</template>
<style scoped>
.menu-intro {
  padding: 24px;
  margin: 24px 0;
}
.menu-intro h2 {
  margin: 0 0 12px;
  font-size: 1.8rem;
}
.menu-intro p {
  margin: 0;
}
.daily-menu-groups {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
}
.daily-menu-group {
  min-width: 0;
}
.daily-menu-group h2 {
  margin: 16px 0;
}
.category-card {
  gap: 12px;
}
.category-card p {
  color: var(--muted);
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-line;
}
.menu-drinks {
  margin: 32px 0;
}
@media (max-width: 767px) {
  .daily-menu-groups {
    grid-template-columns: 1fr;
  }
  .menu-intro {
    padding: 20px;
  }
}
</style>
