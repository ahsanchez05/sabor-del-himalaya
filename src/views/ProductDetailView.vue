<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useCartStore } from '@/stores/cart'
import { useAuthStore } from '@/stores/auth'
import QuantityInput from '@/components/QuantityInput.vue'
import { getProductPage, formatMoney } from '@/features/catalog/service'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import QueryStatus from '@/components/QueryStatus.vue'
import ProductPhoto from '@/components/ProductPhoto.vue'
import { productImageUrl } from '@/features/catalog/photos'
const route = useRoute()
const router = useRouter()
const cart = useCartStore()
const auth = useAuthStore()
const quantity = ref(1)
const message = ref('')
watch(
  () => route.params.productId,
  () => {
    quantity.value = 1
    message.value = ''
  },
)
function add() {
  if (!cart.canOrder) {
    void router.push('/login')
    return
  }
  if (!data.value || error.value) return
  try {
    cart.add(data.value.product, quantity.value)
    message.value = 'Producto añadido al carrito.'
  } catch (cause) {
    message.value = cause instanceof Error ? cause.message : 'No se ha podido añadir el producto.'
  }
}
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
    <ProductPhoto :src="productImageUrl(data.product.image_path)" :name="data.product.name" />
    <div>
      <h2>{{ data.product.name }}</h2>
      <p class="product-description">{{ data.product.description }}</p>
      <p class="detail-price">{{ formatMoney(data.product.price_cents) }}</p>
      <form v-if="!auth.roles.includes('owner')" class="add-to-cart" @submit.prevent="add">
        <QuantityInput
          v-model="quantity"
          :label="data.product.name"
          :disabled="!!error || cart.locked"
        />
        <button type="submit" :disabled="!!error || cart.locked">Añadir al carrito</button>
      </form>
      <p v-if="message" role="status">{{ message }}</p>
      <RouterLink v-if="message === 'Producto añadido al carrito.'" to="/carrito"
        >Ver carrito</RouterLink
      >
    </div>
  </article>
</template>
