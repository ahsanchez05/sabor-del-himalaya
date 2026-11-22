import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from './auth'
import type { Product } from '@/features/catalog/service'
import type { Course, MenuSelection, MenuSource, OwnerMenu } from '@/features/menu/service'

// US-08/09: borrador de P12 solo en memoria, aislado por identidad y permiso owner.
export const useMenuConfigurationStore = defineStore('menu-configuration', () => {
  const auth = useAuthStore()
  const base = shallowRef<OwnerMenu>()
  const draft = ref<MenuSelection>({ starter: [], main: [], dessert: [] })
  const source = ref<MenuSource>('active')
  const dirty = ref(false)
  const blocked = ref(false)
  const message = ref('')
  const fields = ref<Partial<Record<Course, string>>>({})
  const createdProducts = ref<Pick<Product, 'id' | 'name'>[]>([])
  const scope = computed(() =>
    auth.signedIn && auth.roles.includes('owner') ? auth.session?.user.id : undefined,
  )
  function reset() {
    base.value = undefined
    draft.value = { starter: [], main: [], dessert: [] }
    source.value = 'active'
    dirty.value = false
    blocked.value = false
    message.value = ''
    fields.value = {}
    createdProducts.value = []
  }
  watch(scope, reset, { flush: 'sync' })
  function productCreated(product: Product) {
    if (!scope.value) return
    createdProducts.value.push({ id: product.id, name: product.name })
    // El alta publica en carta; no añade ninguna referencia al borrador del menú.
    source.value = 'active'
  }
  return {
    base,
    draft,
    source,
    dirty,
    blocked,
    message,
    fields,
    createdProducts,
    reset,
    productCreated,
  }
})
