<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useCartStore } from '@/stores/cart'
import { quoteMixedOrder } from '@/features/cart/mixed-service'
import {
  componentCourses,
  componentLabels,
  type MenuSelectionIds,
  type MenuComponent,
} from '@/features/orders/mixed'
import QuantityInput from '@/components/QuantityInput.vue'
import { useAuthStore } from '@/stores/auth'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import { getTodayMenu, PublicMenuError } from '@/features/menu/public-service'
import { courses, courseLabels } from '@/features/menu/service'
import { formatMoney } from '@/features/catalog/service'
import { productImageUrl } from '@/features/catalog/photos'
import QueryStatus from '@/components/QueryStatus.vue'
import ProductPhoto from '@/components/ProductPhoto.vue'

const auth = useAuthStore()
const cart = useCartStore()
const selection = ref<MenuSelectionIds>({ starter: '', main: '', dessert: '', drink: '' })
const quantity = ref(1)
const message = ref('')
const adding = ref(false)
const canChoose = computed(() => !auth.roles.includes('owner') && (!auth.signedIn || cart.canOrder))
const complete = computed(() => componentCourses.every((c) => !!selection.value[c]))
let generation = 0
let controller: AbortController | undefined
function clearSelection() {
  selection.value = { starter: '', main: '', dessert: '', drink: '' }
}
watch(
  () => auth.session?.user.id,
  () => {
    ++generation
    controller?.abort()
    clearSelection()
    quantity.value = 1
    message.value = ''
    adding.value = false
  },
  { flush: 'sync' },
)
onUnmounted(() => {
  ++generation
  controller?.abort()
})
const { data, pending, error, refresh } = useVisibleQuery(
  () => `today-menu:${auth.session?.user.id ?? 'public'}`,
  getTodayMenu,
  { describeError: () => ({ message: new PublicMenuError().message, clearData: false }) },
)
watch(data, (next, previous) => {
  if (!next) return
  if (
    previous &&
    (next.menu?.id !== previous.menu?.id ||
      next.menu?.version !== previous.menu?.version ||
      next.business_date !== previous.business_date)
  ) {
    if (componentCourses.some((c) => !!selection.value[c]))
      message.value =
        'El menú ha cambiado. Revisa las opciones y elige de nuevo los cuatro componentes.'
    clearSelection()
  } else if (selection.value.drink && !next.drinks.some((d) => d.id === selection.value.drink)) {
    selection.value.drink = ''
    message.value = 'La bebida elegida ya no está disponible. Selecciona otra bebida.'
  }
})
async function add() {
  if (
    !cart.canOrder ||
    auth.roles.includes('owner') ||
    !data.value?.menu ||
    error.value ||
    !complete.value ||
    adding.value ||
    cart.locked
  )
    return
  const current = generation,
    owner = auth.session?.user.id,
    menu = data.value.menu,
    chosen = { ...selection.value }
  const day = data.value.business_date
  const input = {
    kind: 'menu' as const,
    menu_id: menu.id,
    menu_version: menu.version,
    selection: chosen,
    quantity: quantity.value,
  }
  adding.value = true
  message.value = ''
  controller = new AbortController()
  try {
    const components: MenuComponent[] = componentCourses.map((course) => {
      const p =
        course === 'drink'
          ? data.value!.drinks.find((p) => p.id === chosen[course])
          : menu.options[course].find((p) => p.id === chosen[course])
      if (!p) throw new Error('Revisa todas las opciones del menú.')
      return {
        course,
        product_id: p.id,
        name_snapshot: p.name,
        category_name_snapshot: componentLabels[course],
      }
    })
    await quoteMixedOrder([input], AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
    if (current !== generation || owner !== auth.session?.user.id) return
    if (
      data.value?.menu?.id !== menu.id ||
      data.value.menu.version !== menu.version ||
      data.value.business_date !== day ||
      !componentCourses.every((c) => selection.value[c] === chosen[c])
    )
      throw new Error('El menú ha cambiado. Revisa las opciones antes de añadir.')
    cart.addMenu({ ...input, menu_business_date: day, components }, quantity.value)
    message.value = 'Menú añadido al carrito.'
  } catch (cause) {
    if (current === generation)
      message.value =
        cause instanceof Error
          ? cause.message
          : 'No se ha podido añadir el menú. Inténtalo de nuevo.'
  } finally {
    if (current === generation) adding.value = false
  }
}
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
        <fieldset
          v-for="course in courses"
          :key="course"
          :aria-labelledby="`${course}-title`"
          class="daily-menu-group"
          :disabled="adding || cart.locked"
        >
          <legend :id="`${course}-title`">{{ courseLabels[course] }}</legend>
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
              <label v-if="canChoose" class="menu-option"
                ><input
                  v-model="selection[course]"
                  type="radio"
                  :name="`menu-${course}`"
                  :value="product.id"
                  required
                /><span>{{ product.name }}</span></label
              >
              <h3 v-else>{{ product.name }}</h3>
              <p>{{ product.description }}</p>
            </li>
          </ul>
        </fieldset>
      </div>
      <fieldset class="menu-drinks" :disabled="adding || cart.locked">
        <legend id="drinks-title">Bebidas incluidas</legend>
        <p v-if="!data.drinks.length" role="status">
          No hay bebidas de carta disponibles en este momento.
        </p>
        <ul v-else class="category-grid">
          <li v-for="drink in data.drinks" :key="drink.id" class="category-card">
            <label v-if="canChoose" class="menu-option"
              ><input
                v-model="selection.drink"
                type="radio"
                name="menu-drink"
                :value="drink.id"
                required
              /><span>{{ drink.name }}</span></label
            >
            <h3 v-else>{{ drink.name }}</h3>
            <p>{{ drink.description }}</p>
          </li>
        </ul>
      </fieldset>
      <form
        v-if="canChoose"
        class="add-to-cart"
        aria-label="Añadir menú al carrito"
        @submit.prevent="add"
      >
        <p v-if="!complete" id="menu-selection-help" class="hint">
          Selecciona un entrante, un principal, un postre y una bebida.
        </p>
        <template v-if="cart.canOrder">
          <QuantityInput
            v-model="quantity"
            label="menú del día"
            :disabled="adding || cart.locked || !!error"
          />
          <button
            :disabled="!complete || adding || cart.locked || !!error"
            :aria-describedby="!complete ? 'menu-selection-help' : undefined"
            type="submit"
          >
            {{ adding ? 'Comprobando menú…' : 'Añadir menú al carrito' }}
          </button>
        </template>
        <RouterLink v-else class="button" to="/login">Inicia sesión para añadir un menú</RouterLink>
      </form>
      <p v-if="cart.locked && canChoose" role="status">
        Hay una confirmación pendiente de resolver.
        <RouterLink to="/carrito">Vuelve al carrito para comprobarla.</RouterLink>
      </p>
      <p v-if="message" role="status">{{ message }}</p>
      <RouterLink v-if="message === 'Menú añadido al carrito.'" to="/carrito"
        >Ver carrito</RouterLink
      >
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
fieldset {
  min-width: 0;
  border: 0;
  padding: 0;
}
legend {
  font-size: 1.5rem;
  font-weight: 700;
  padding: 0;
  margin-bottom: 16px;
}
.menu-option {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  font-weight: 700;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.menu-option input {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  padding: 0;
  accent-color: var(--green);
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
