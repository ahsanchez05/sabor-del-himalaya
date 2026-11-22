import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from './auth'
import {
  quoteMixedOrder,
  confirmMixedOrder,
  MixedOrderError,
  type CartQuote,
} from '@/features/cart/mixed-service'
import {
  lineKey,
  type MenuInput,
  type MenuComponent,
  type MixedInput,
  type MixedQuoteLine,
  type MixedConfirmationRequest,
} from '@/features/orders/mixed'
import { CartError, quoteOrder } from '@/features/cart/service'
import { confirmOrder, OrderError, type ConfirmationRequest } from '@/features/orders/service'

interface CartProductItem {
  kind?: 'product'
  product_id: string
  name: string
  quantity: number
}
interface CartMenuItem extends MenuInput {
  product_id: null
  name: string
  components: MenuComponent[]
  menu_business_date: string
}
type CartItem = CartProductItem | CartMenuItem
export const useCartStore = defineStore('cart', () => {
  const auth = useAuthStore()
  const items = ref<CartItem[]>([])
  const quote = shallowRef<CartQuote>()
  const pending = ref(false)
  const error = ref('')
  const notice = ref('')
  const confirming = ref(false)
  const attempt = shallowRef<ConfirmationRequest | MixedConfirmationRequest>()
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
    const existing = items.value.find(
      (item) => item.kind !== 'menu' && item.product_id === product.id,
    )
    validateQuantity((existing?.quantity ?? 0) + quantity)
    if (!existing && items.value.length >= 100)
      throw new CartError('El carrito admite hasta 100 productos distintos.')
    invalidate()
    if (existing) existing.quantity += quantity
    else items.value.push({ product_id: product.id, name: product.name, quantity })
  }
  function addMenu(menu: Omit<CartMenuItem, 'quantity' | 'name' | 'product_id'>, quantity: number) {
    requireCustomer()
    requireEditable()
    validateQuantity(quantity)
    const key = lineKey(menu)
    const existing = items.value.find((item) => lineKey(item) === key)
    validateQuantity((existing?.quantity ?? 0) + quantity)
    if (!existing && items.value.length >= 100)
      throw new CartError('El carrito admite hasta 100 selecciones distintas.')
    invalidate()
    if (existing) existing.quantity += quantity
    else
      items.value.push({
        ...menu,
        selection: { ...menu.selection },
        components: menu.components.map((p) => ({ ...p })),
        product_id: null,
        name: 'Menú del día',
        quantity,
      })
  }
  function inputs(): MixedInput[] {
    return items.value.map((item) =>
      item.kind === 'menu'
        ? {
            kind: 'menu',
            menu_id: item.menu_id,
            menu_version: item.menu_version,
            selection: { ...item.selection },
            quantity: item.quantity,
          }
        : { kind: 'product', product_id: item.product_id, quantity: item.quantity },
    )
  }
  function quotedLine(item: CartItem): MixedQuoteLine | undefined {
    return quote.value?.lines.find((line) => lineKey(line) === lineKey(item))
  }
  function setQuantity(id: string, quantity: number) {
    requireCustomer()
    requireEditable()
    validateQuantity(quantity)
    const item = items.value.find((item) => lineKey(item) === id)
    if (!item || item.quantity === quantity) return
    invalidate()
    item.quantity = quantity
  }
  function remove(id: string) {
    requireCustomer()
    requireEditable()
    invalidate()
    items.value = items.value.filter((item) => lineKey(item) !== id)
  }
  async function refreshQuote() {
    if (!canOrder.value || pending.value || locked.value || !items.value.length) return
    const current = revision
    const owner = auth.session?.user.id
    const mixed = items.value.some((item) => item.kind === 'menu')
    const selection = inputs()
    controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    pending.value = true
    try {
      const next = mixed
        ? await quoteMixedOrder(selection, signal)
        : await quoteOrder(
            selection
              .filter((item) => item.kind === 'product')
              .map(({ product_id, quantity }) => ({ product_id, quantity })),
            signal,
          )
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
        cause instanceof CartError || cause instanceof OrderError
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
      const selection = inputs()
      attempt.value = items.value.some((item) => item.kind === 'menu')
        ? Object.freeze({
            api: 2 as const,
            items: Object.freeze(
              selection.map((item) =>
                Object.freeze(
                  item.kind === 'menu'
                    ? { ...item, selection: Object.freeze({ ...item.selection }) }
                    : item,
                ),
              ),
            ),
            quote_fingerprint: quote.value!.quote_fingerprint,
            idempotency_key: crypto.randomUUID(),
          })
        : Object.freeze({
            items: Object.freeze(
              selection
                .filter((item) => item.kind === 'product')
                .map(({ product_id, quantity }) => Object.freeze({ product_id, quantity })),
            ),
            quote_fingerprint: quote.value!.quote_fingerprint,
            idempotency_key: crypto.randomUUID(),
          })
    }
    const original = attempt.value
    confirming.value = true
    error.value = ''
    try {
      const order =
        'api' in original ? await confirmMixedOrder(original) : await confirmOrder(original)
      if (current !== identityGeneration || owner !== auth.session?.user.id) return
      if (order.customer_id !== owner) throw new OrderError('UNAVAILABLE')
      reset()
      completedOrderId.value = order.id
      return order.id
    } catch (cause) {
      if (current !== identityGeneration || owner !== auth.session?.user.id) return
      if (cause instanceof OrderError && cause.code === 'QUOTE_CHANGED') {
        attempt.value = undefined
        quote.value = cause instanceof MixedOrderError ? cause.mixedQuote : cause.quote
        notice.value = cause.message
      } else if (
        cause instanceof OrderError &&
        [
          'MENU_CHANGED',
          'BUSINESS_DAY_CHANGED',
          'DRINK_UNAVAILABLE',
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
    addMenu,
    quotedLine,
    setQuantity,
    remove,
    clear,
    refreshQuote,
    cancelRefresh,
  }
})
