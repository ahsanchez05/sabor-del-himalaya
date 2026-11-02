import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { Quote } from '@/features/cart/service'
const { request } = vi.hoisted(() => ({
  request: vi.fn<(items: unknown, signal: AbortSignal) => Promise<Quote>>(),
}))
vi.mock('@/features/cart/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/cart/service')>()),
  quoteOrder: request,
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
