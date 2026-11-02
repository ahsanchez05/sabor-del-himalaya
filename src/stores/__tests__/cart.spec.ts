import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { OrderDetail, ConfirmationRequest } from '@/features/orders/service'
import type { Quote } from '@/features/cart/service'
const { request, confirmation } = vi.hoisted(() => ({
  request: vi.fn<(items: unknown, signal: AbortSignal) => Promise<Quote>>(),
  confirmation: vi.fn<(input: ConfirmationRequest) => Promise<OrderDetail>>(),
}))
vi.mock('@/features/cart/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/cart/service')>()),
  quoteOrder: request,
}))
vi.mock('@/features/orders/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/orders/service')>()),
  confirmOrder: confirmation,
}))
vi.mock('@/stores/auth', () => ({
  useAuthStore: defineStore('fake-auth', () => ({
    session: ref<{ user: { id: string }; access_token: string } | null>({
      user: { id: 'one' },
      access_token: 'first',
    }),
    roles: ref(['customer']),
    signedIn: ref(true),
  })),
}))
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '../cart'
import { OrderError } from '@/features/orders/service'
const confirmed = { id: '00000000-0000-4000-8000-000000000100', customer_id: 'one' } as OrderDetail
const product = { id: 'a', name: 'Pollo tikka', is_active: true }
const quote: Quote = {
  lines: [],
  total_cents: 2500,
  customer_name_snapshot: 'Ana',
  delivery_address_snapshot: 'Calle 1',
  quote_fingerprint: 'a'.repeat(64),
  server_now: '2026-11-02T10:00:00Z',
}
beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  request.mockResolvedValue(quote)
  confirmation.mockResolvedValue(confirmed)
})

it('US-15: combina líneas y limita cantidades y productos distintos sin mutaciones parciales', () => {
  const cart = useCartStore()
  cart.add(product, 2)
  cart.add(product, 3)
  expect(cart.items).toEqual([{ product_id: 'a', name: 'Pollo tikka', quantity: 5 }])
  for (const quantity of [0, -1, 1.5, 100, NaN])
    expect(() => cart.setQuantity('a', quantity)).toThrow('entre 1 y 99')
  expect(() => cart.add(product, 95)).toThrow('entre 1 y 99')
  expect(cart.count).toBe(5)
  for (let n = 1; n < 100; n++) cart.add({ ...product, id: String(n) }, 1)
  expect(() => cart.add({ ...product, id: '101' }, 1)).toThrow('100 productos')
  expect(cart.items).toHaveLength(100)
})
it('US-15/D07: rechaza visitantes y productos retirados', () => {
  const cart = useCartStore()
  expect(() => cart.add({ ...product, is_active: false }, 1)).toThrow('no está disponible')
  useAuthStore().roles = []
  expect(() => cart.add(product, 1)).toThrow('Inicia sesión')
  expect(cart.items).toEqual([])
})
it('US-16: solo envía ids y cantidades e invalida presupuesto al modificar', async () => {
  const cart = useCartStore()
  cart.add(product, 2)
  await cart.refreshQuote()
  expect(request.mock.calls[0]![0]).toEqual([{ product_id: 'a', quantity: 2 }])
  expect(cart.quote?.total_cents).toBe(2500)
  cart.setQuantity('a', 3)
  expect(cart.quote).toBeUndefined()
  cart.remove('a')
  expect(cart.items).toEqual([])
})
it('descarta el presupuesto anterior si cambian cantidades durante la petición', async () => {
  let resolve!: (quote: Quote) => void
  request.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const cart = useCartStore()
  cart.add(product, 1)
  const previous = cart.refreshQuote()
  cart.setQuantity('a', 2)
  await cart.refreshQuote()
  resolve({ ...quote, total_cents: 999 })
  await previous
  expect(cart.quote?.total_cents).toBe(2500)
  expect(request.mock.calls[0]![1].aborted).toBe(true)
})
it('D07: borra inmediatamente carrito y datos privados al cambiar de usuario; ignora respuestas tardías', async () => {
  let resolve!: (quote: Quote) => void
  request.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const cart = useCartStore()
  const auth = useAuthStore()
  cart.add(product, 1)
  const pending = cart.refreshQuote()
  auth.session = { user: { id: 'two' }, access_token: 'second' } as typeof auth.session
  expect(cart.items).toEqual([])
  resolve(quote)
  await pending
  expect(cart.quote).toBeUndefined()
  expect(cart.pending).toBe(false)
})
it('conserva el carrito en fallos de red y al refrescar token de la misma persona', async () => {
  const cart = useCartStore()
  cart.add(product, 1)
  await cart.refreshQuote()
  request.mockRejectedValueOnce(new Error('SQL_PRIVATE_ERROR'))
  await cart.refreshQuote()
  expect(cart.quote).toBeUndefined()
  expect(cart.error).not.toContain('SQL_PRIVATE_ERROR')
  expect(cart.count).toBe(1)
  const auth = useAuthStore()
  auth.session = { ...auth.session!, access_token: 'new-token' }
  expect(cart.count).toBe(1)
})
it('D07: elimina datos también al cerrar sesión', async () => {
  const cart = useCartStore()
  cart.add(product, 1)
  await cart.refreshQuote()
  useAuthStore().session = null
  expect(cart.items).toEqual([])
  expect(cart.quote).toBeUndefined()
})

it('US-16: bloquea doble clic y cambios mientras confirma; vacía solo tras éxito', async () => {
  let finish!: (order: OrderDetail) => void
  confirmation.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const cart = useCartStore()
  cart.add(product, 1)
  await cart.refreshQuote()
  const first = cart.confirm()
  await cart.confirm()
  expect(confirmation).toHaveBeenCalledTimes(1)
  expect(() => cart.setQuantity('a', 2)).toThrow('confirmación pendiente')
  expect(cart.count).toBe(1)
  finish(confirmed)
  expect(await first).toBe(confirmed.id)
  expect(cart.items).toEqual([])
  expect(cart.completedOrderId).toBe(confirmed.id)
})
it('US-16: reutiliza clave y contenido después de respuesta perdida y de navegar', async () => {
  confirmation.mockRejectedValueOnce(new Error('NETWORK'))
  const cart = useCartStore()
  cart.add(product, 1)
  await cart.refreshQuote()
  await cart.confirm()
  expect(cart.locked).toBe(true)
  expect(cart.confirming).toBe(false)
  const original = confirmation.mock.calls[0]![0]
  expect(Object.isFrozen(original.items)).toBe(true)
  cart.cancelRefresh()
  await cart.refreshQuote()
  expect(request).toHaveBeenCalledTimes(1)
  await cart.confirm()
  expect(confirmation.mock.calls[1]![0]).toEqual(original)
  expect(Object.keys(original).sort()).toEqual(['idempotency_key', 'items', 'quote_fingerprint'])
})
it('US-16: QUOTE_CHANGED exige nueva confirmación y nueva clave, sin reintento automático', async () => {
  confirmation.mockRejectedValueOnce(
    new OrderError('QUOTE_CHANGED', {
      ...quote,
      quote_fingerprint: 'b'.repeat(64),
      total_cents: 3000,
    }),
  )
  const cart = useCartStore()
  cart.add(product, 1)
  await cart.refreshQuote()
  await cart.confirm()
  expect(confirmation).toHaveBeenCalledTimes(1)
  expect(cart.quote?.total_cents).toBe(3000)
  expect(cart.notice).toContain('presupuesto ha cambiado')
  expect(cart.locked).toBe(false)
  await cart.confirm()
  expect(confirmation.mock.calls[1]![0].idempotency_key).not.toBe(
    confirmation.mock.calls[0]![0].idempotency_key,
  )
  expect(confirmation.mock.calls[1]![0].quote_fingerprint).toBe('b'.repeat(64))
})
it('un conflicto de idempotencia no permite empezar otra compra silenciosamente', async () => {
  confirmation.mockRejectedValue(new OrderError('IDEMPOTENCY_CONFLICT'))
  const cart = useCartStore()
  cart.add(product, 1)
  await cart.refreshQuote()
  await cart.confirm()
  expect(cart.locked).toBe(true)
  expect(cart.error).toContain('Mis pedidos')
  expect(() => cart.clear()).toThrow('confirmación pendiente')
})
it('una confirmación en curso no se pierde al desmontar la vista o renovar permisos de la misma cuenta', async () => {
  let finish!: (order: OrderDetail) => void
  confirmation.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const cart = useCartStore()
  cart.add(product, 1)
  await cart.refreshQuote()
  const waiting = cart.confirm()
  cart.cancelRefresh()
  useAuthStore().roles = []
  useAuthStore().roles = ['customer']
  finish(confirmed)
  expect(await waiting).toBe(confirmed.id)
  expect(cart.confirming).toBe(false)
})
it('el éxito tardío de otra sesión no restaura recibo, datos ni carrito', async () => {
  let finish!: (order: OrderDetail) => void
  confirmation.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const cart = useCartStore()
  cart.add(product, 1)
  await cart.refreshQuote()
  const waiting = cart.confirm()
  useAuthStore().session = null
  finish(confirmed)
  await waiting
  expect(cart.items).toEqual([])
  expect(cart.completedOrderId).toBeUndefined()
  expect(cart.locked).toBe(false)
})
