import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  rpc: vi.fn<
    (name: string, body: unknown) => { abortSignal: (signal: AbortSignal) => Promise<unknown> }
  >(),
  response: vi.fn<(signal: AbortSignal) => Promise<unknown>>(),
}))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: mocks.rpc }) }))
import { quoteOrder } from '../service'
const items = [{ product_id: 'a', quantity: 2 }]
const data = {
  lines: [
    {
      product_id: 'a',
      quantity: 2,
      product_name_snapshot: 'Pollo',
      category_name_snapshot: 'Tandoori',
      product_version: 1,
      unit_price_cents: 1250,
      subtotal_cents: 2500,
    },
  ],
  total_cents: 2500,
  customer_name_snapshot: 'Ana',
  delivery_address_snapshot: 'Calle 1',
  quote_fingerprint: 'a'.repeat(64),
}
const signal = new AbortController().signal
beforeEach(() => {
  vi.resetAllMocks()
  mocks.rpc.mockReturnValue({ abortSignal: mocks.response })
  mocks.response.mockResolvedValue({
    data: { data, error: null, server_now: '2026-11-02T10:00:00Z' },
    error: null,
  })
})
it('US-16: interpreta el sobre RPC y los importes en céntimos', async () => {
  const result = await quoteOrder(items, signal)
  expect(result.total_cents).toBe(2500)
  expect(mocks.rpc).toHaveBeenCalledWith('quote_order', { items })
})
it('no presenta éxito cuando la RPC devuelve error de negocio con HTTP 200', async () => {
  mocks.response.mockResolvedValue({
    data: { data: null, error: { code: 'PRODUCT_UNAVAILABLE', message: 'SQL_DETAILS' } },
    error: null,
  })
  await expect(quoteOrder(items, signal)).rejects.toThrow('ya no está disponible')
})
it('rechaza respuestas incompletas, con total distinto o de otra selección', async () => {
  for (const invalid of [
    { ...data, lines: [] },
    { ...data, total_cents: 999 },
    { ...data, lines: [{ ...data.lines[0], quantity: 3 }] },
  ]) {
    mocks.response.mockResolvedValueOnce({
      data: { data: invalid, error: null, server_now: '2026-11-02T10:00:00Z' },
      error: null,
    })
    await expect(quoteOrder(items, signal)).rejects.toThrow('comprobar el presupuesto')
  }
})
