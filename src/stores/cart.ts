import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from './auth'
import { CartError, quoteOrder, type Quote } from '@/features/cart/service'
import { confirmOrder, OrderError, type ConfirmationRequest } from '@/features/orders/service'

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
  const confirming = ref(false)
  const attempt = shallowRef<ConfirmationRequest>()
  const completedOrderId = ref<string>()
  const locked = computed(() => !!attempt.value)
  const canOrder = computed(() => auth.signedIn && auth.roles.includes('customer'))
  const count = computed(() => items.value.reduce((sum, item) => sum + item.quantity, 0))
  let revision = 0
  let identityGeneration = 0
  let controller: AbortController | undefined

  function invalidate() {
    ++revision
    controller?.abort()
    pending.value = false
    quote.value = undefined
    error.value = ''
    notice.value = ''
    completedOrderId.value = undefined
  }
  function reset() {
    ++identityGeneration
    invalidate()
    attempt.value = undefined
    confirming.value = false
    completedOrderId.value = undefined
    items.value = []
  }
  function requireEditable() {
    if (locked.value)
      throw new CartError('Resuelve la confirmación pendiente antes de cambiar el carrito.')
  }
  function clear() {
    requireEditable()
    reset()
  }
  // Síncrono: una respuesta pendiente nunca puede restaurar datos de otra cuenta.
  watch(() => auth.session?.user.id, reset, { flush: 'sync' })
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
    requireEditable()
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
    requireEditable()
    validateQuantity(quantity)
    const item = items.value.find((item) => item.product_id === id)
    if (!item || item.quantity === quantity) return
    invalidate()
    item.quantity = quantity
  }
  function remove(id: string) {
    requireCustomer()
    requireEditable()
    invalidate()
    items.value = items.value.filter((item) => item.product_id !== id)
  }
  async function refreshQuote() {
    if (!canOrder.value || pending.value || locked.value || !items.value.length) return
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
  async function confirm(): Promise<string | undefined> {
    if (!canOrder.value || confirming.value || pending.value || (!attempt.value && !quote.value))
      return
    const current = identityGeneration
    const owner = auth.session?.user.id
    if (!attempt.value) {
      const selection = items.value
        .map(({ product_id, quantity }) => Object.freeze({ product_id, quantity }))
        .sort((a, b) => a.product_id.localeCompare(b.product_id))
      attempt.value = Object.freeze({
        items: Object.freeze(selection),
        quote_fingerprint: quote.value!.quote_fingerprint,
        idempotency_key: crypto.randomUUID(),
      })
    }
    const original = attempt.value
    confirming.value = true
    error.value = ''
    try {
      const order = await confirmOrder(original)
      if (current !== identityGeneration || owner !== auth.session?.user.id) return
      if (order.customer_id !== owner) throw new OrderError('UNAVAILABLE')
      reset()
      completedOrderId.value = order.id
      return order.id
    } catch (cause) {
      if (current !== identityGeneration || owner !== auth.session?.user.id) return
      if (cause instanceof OrderError && cause.code === 'QUOTE_CHANGED') {
        attempt.value = undefined
        quote.value = cause.quote
        notice.value = cause.message
      } else if (
        cause instanceof OrderError &&
        [
          'PRODUCT_UNAVAILABLE',
          'VALIDATION_ERROR',
          'EMPTY_ORDER',
          'FORBIDDEN',
          'UNAUTHENTICATED',
          'ACCOUNT_UNCONFIRMED',
        ].includes(cause.code)
      ) {
        attempt.value = undefined
        quote.value = undefined
        error.value = cause.message
      } else {
        error.value =
          cause instanceof OrderError
            ? cause.message
            : 'No se ha podido comprobar el resultado. Reintenta la misma confirmación o consulta Mis pedidos.'
      }
    } finally {
      if (current === identityGeneration) confirming.value = false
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
    confirming,
    locked,
    completedOrderId,
    confirm,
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
