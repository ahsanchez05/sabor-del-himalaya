import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  rpc: vi.fn<
    (name: string, body: unknown) => { abortSignal: (signal: AbortSignal) => Promise<unknown> }
  >(),
  response: vi.fn<(signal: AbortSignal) => Promise<unknown>>(),
}))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: mocks.rpc }) }))
import { confirmOrder, getOrderDetail, listMyOrders } from '../service'
const id = '00000000-0000-4000-8000-000000000100'
const input = {
  items: [{ product_id: id, quantity: 1 }],
  quote_fingerprint: 'a'.repeat(64),
  idempotency_key: id,
}
const signal = new AbortController().signal
beforeEach(() => {
  vi.resetAllMocks()
  mocks.rpc.mockReturnValue({ abortSignal: mocks.response })
})
it('envía la petición original sin importes ni customer_id y no confunde HTTP 200 con éxito', async () => {
  mocks.response.mockResolvedValue({
    data: { data: null, error: { code: 'PRODUCT_UNAVAILABLE', message: 'SQL_SECRET' } },
    error: null,
  })
  await expect(confirmOrder(input)).rejects.toMatchObject({ code: 'PRODUCT_UNAVAILABLE' })
  expect(mocks.rpc).toHaveBeenCalledWith('confirm_order', input)
})
it('valida el nuevo presupuesto QUOTE_CHANGED antes de permitir revisarlo', async () => {
  const quote = {
    lines: [
      {
        product_id: id,
        quantity: 1,
        product_name_snapshot: 'Pollo',
        category_name_snapshot: 'Tandoori',
        unit_price_cents: 1400,
        subtotal_cents: 1400,
        product_version: 1,
      },
    ],
    total_cents: 1400,
    customer_name_snapshot: 'Ana',
    delivery_address_snapshot: 'Calle 1',
    quote_fingerprint: 'b'.repeat(64),
  }
  mocks.response.mockResolvedValue({
    data: {
      data: null,
      error: { code: 'QUOTE_CHANGED', quote },
      server_now: '2026-11-02T10:00:00Z',
    },
    error: null,
  })
  await expect(confirmOrder(input)).rejects.toMatchObject({
    code: 'QUOTE_CHANGED',
    quote: { total_cents: 1400 },
  })
})
it('rechaza respuestas de confirmación incompletas sin afirmar éxito', async () => {
  mocks.response.mockResolvedValue({ data: { data: { id }, error: null }, error: null })
  await expect(confirmOrder(input)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
})
it('NOT_FOUND no revela si un pedido es ajeno; una lista propia envía cursor y límite', async () => {
  mocks.response.mockResolvedValueOnce({
    data: { data: null, error: { code: 'NOT_FOUND', message: 'private details' } },
    error: null,
  })
  await expect(getOrderDetail(id, signal)).rejects.toThrow('Pedido no encontrado.')
  mocks.response.mockResolvedValueOnce({
    data: { data: { orders: [], next_cursor: null }, error: null },
    error: null,
  })
  await expect(listMyOrders(null, signal)).resolves.toEqual({ orders: [], next_cursor: null })
  expect(mocks.rpc).toHaveBeenLastCalledWith('list_my_orders', { cursor: null, limit: 20 })
})
it('un rechazo HTTP de autenticación se distingue de un fallo de red para retirar datos privados', async () => {
  mocks.response.mockResolvedValueOnce({ data: null, error: { code: 'PGRST301' }, status: 401 })
  await expect(getOrderDetail(id, signal)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  mocks.response.mockResolvedValueOnce({ data: null, error: { code: '42501' }, status: 403 })
  await expect(listMyOrders(null, signal)).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
