import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from './auth'
import { CartError, quoteOrder, type Quote } from '@/features/cart/service'

interface CartItem {
  product_id: string
  name: string
  quantity: number
}
export const useCartStore = defineStore('cart', () => {
  const auth = useAuthStore()
  const items = ref<CartItem[]>([])
  const quote = shallowRef<Quote>()
  const pending = ref(false)
  const error = ref('')
  const notice = ref('')
  const canOrder = computed(() => auth.signedIn && auth.roles.includes('customer'))
  const count = computed(() => items.value.reduce((sum, item) => sum + item.quantity, 0))
  let revision = 0
  let controller: AbortController | undefined

  function invalidate() {
    ++revision
    controller?.abort()
    pending.value = false
    quote.value = undefined
    error.value = ''
    notice.value = ''
  }
  function clear() {
    invalidate()
    items.value = []
  }
  // Síncrono: una respuesta pendiente nunca puede restaurar datos de otra cuenta.
  watch(() => auth.session?.user.id, clear, { flush: 'sync' })
  watch(
    canOrder,
    (allowed) => {
      if (!allowed) invalidate()
    },
    { flush: 'sync' },
  )
  function requireCustomer() {
    if (!canOrder.value)
      throw new CartError('Inicia sesión con una cuenta activada para añadir productos.')
  }
  function validateQuantity(quantity: number) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
      throw new CartError('La cantidad debe ser un número entero entre 1 y 99.')
  }
  function add(product: { id: string; name: string; is_active: boolean }, quantity: number) {
    requireCustomer()
    validateQuantity(quantity)
    if (!product.is_active) throw new CartError('Este producto ya no está disponible.')
    const existing = items.value.find((item) => item.product_id === product.id)
    validateQuantity((existing?.quantity ?? 0) + quantity)
    if (!existing && items.value.length >= 100)
      throw new CartError('El carrito admite hasta 100 productos distintos.')
    invalidate()
    if (existing) existing.quantity += quantity
    else items.value.push({ product_id: product.id, name: product.name, quantity })
  }
  function setQuantity(id: string, quantity: number) {
    requireCustomer()
    validateQuantity(quantity)
    const item = items.value.find((item) => item.product_id === id)
    if (!item || item.quantity === quantity) return
    invalidate()
    item.quantity = quantity
  }
  function remove(id: string) {
    requireCustomer()
    invalidate()
    items.value = items.value.filter((item) => item.product_id !== id)
  }
  async function refreshQuote() {
    if (!canOrder.value || pending.value || !items.value.length) return
    const current = revision
    const owner = auth.session?.user.id
    const selection = items.value
      .map(({ product_id, quantity }) => ({ product_id, quantity }))
      .sort((a, b) => a.product_id.localeCompare(b.product_id))
    controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    pending.value = true
    try {
      const next = await quoteOrder(selection, signal)
      if (current !== revision || owner !== auth.session?.user.id || !canOrder.value) return
      notice.value =
        quote.value && quote.value.quote_fingerprint !== next.quote_fingerprint
          ? 'El presupuesto ha cambiado. Revisa los productos, precios y datos de entrega.'
          : ''
      quote.value = next
      error.value = ''
    } catch (cause) {
      if (current !== revision) return
      quote.value = undefined
      notice.value = ''
      error.value =
        cause instanceof CartError
          ? cause.message
          : 'No se ha podido obtener el presupuesto. Inténtalo de nuevo.'
    } finally {
      if (current === revision) pending.value = false
    }
  }
  function cancelRefresh() {
    ++revision
    controller?.abort()
    pending.value = false
  }
  return {
    items,
    quote,
    pending,
    error,
    notice,
    canOrder,
    count,
    add,
    setQuantity,
    remove,
    clear,
    refreshQuote,
    cancelRefresh,
  }
})
