<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import {
  listAdminCatalog,
  describeAdminError,
  retireProduct,
  CatalogAdminError,
  adminAccessErrors,
} from '@/features/catalog/admin-service'
import { formatMoney, type Product } from '@/features/catalog/service'
import QueryStatus from '@/components/QueryStatus.vue'
const auth = useAuthStore()
const allowed = computed(() => auth.signedIn && auth.roles.includes('owner'))
const { data, pending, error, refresh } = useVisibleQuery(
  () => `${auth.session?.user.id}:${allowed.value}`,
  listAdminCatalog,
  { enabled: () => allowed.value, describeError: describeAdminError },
)
const target = shallowRef<Product>()
const busy = ref(false),
  message = ref('')
const dialog = ref<HTMLDialogElement>()
let epoch = 0
watch(
  () => `${auth.session?.user.id}:${allowed.value}`,
  () => {
    ++epoch
    target.value = undefined
    busy.value = false
    message.value = ''
    dialog.value?.close()
  },
  { flush: 'sync' },
)
onUnmounted(() => {
  ++epoch
})
function ask(product: Product) {
  target.value = { ...product }
  dialog.value?.showModal()
}
async function retire() {
  if (!allowed.value || !target.value || busy.value) return
  const generation = epoch,
    selected = target.value
  busy.value = true
  message.value = ''
  try {
    await retireProduct(selected.id, selected.version)
    if (generation !== epoch) return
    message.value = 'Producto retirado de la carta.'
  } catch (cause) {
    if (generation !== epoch) return
    message.value =
      cause instanceof CatalogAdminError
        ? cause.message
        : 'No se ha podido comprobar la retirada. Revisa el estado actual antes de intentarlo de nuevo.'
    if (cause instanceof CatalogAdminError && adminAccessErrors.includes(cause.code))
      data.value = undefined
  } finally {
    if (generation === epoch) {
      busy.value = false
      target.value = undefined
      dialog.value?.close()
      await refresh()
    }
  }
}
</script>
<template>
  <h1>Gestión de carta</h1>
  <p class="subtitle">Platos y bebidas del restaurante</p>
  <template v-if="allowed">
    <div class="admin-toolbar">
      <RouterLink class="button" to="/restaurante/carta/nuevo">+ Nuevo producto</RouterLink>
    </div>
    <QueryStatus :pending="pending" :error="error" :has-data="!!data" @retry="refresh" />
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="data && !data.products.length && !error" role="status">Todavía no hay productos.</p>
    <ul v-if="data" class="product-list">
      <li v-for="product in data.products" :key="product.id" class="product-row admin-product">
        <div>
          <h2>{{ product.name }}</h2>
          <p>
            {{
              data.categories.find((category) => category.id === product.category_id)?.name ??
              'Categoría no disponible'
            }}
            · {{ formatMoney(product.price_cents) }}
          </p>
          <p>{{ product.is_active ? 'En carta' : 'Retirado' }}</p>
        </div>
        <div class="admin-actions">
          <RouterLink
            :to="`/restaurante/carta/${product.id}/editar`"
            :aria-label="`Editar ${product.name}`"
            >Editar</RouterLink
          ><button
            v-if="product.is_active"
            :disabled="busy || !!error"
            :aria-label="`Retirar ${product.name}`"
            @click="ask(product)"
          >
            Retirar
          </button>
        </div>
      </li>
    </ul>
  </template>
  <p v-else>No tienes permiso para gestionar la carta.</p>
  <dialog ref="dialog" aria-labelledby="retire-title" @cancel="busy && $event.preventDefault()">
    <h2 id="retire-title">¿Retirar {{ target?.name }}?</h2>
    <p>Dejará de aparecer en la carta pública. Los pedidos anteriores conservarán sus datos.</p>
    <div class="cart-actions">
      <button :disabled="busy" @click="dialog?.close()">Volver</button
      ><button :disabled="busy || !allowed" @click="retire">
        {{ busy ? 'Retirando…' : 'Sí, retirar producto' }}
      </button>
    </div>
  </dialog>
</template>
