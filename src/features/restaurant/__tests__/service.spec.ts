import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  rpc: vi.fn<
    (name: string, args?: unknown) => { abortSignal: (signal: AbortSignal) => Promise<unknown> }
  >(),
  response: vi.fn<(signal: AbortSignal) => Promise<unknown>>(),
}))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: mocks.rpc }) }))
import { listRestaurantOrders, getRestaurantOrder, setOrderStatus } from '../service'
const id = '00000000-0000-4000-8000-000000000100'
const signal = new AbortController().signal
beforeEach(() => {
  vi.resetAllMocks()
  mocks.rpc.mockReturnValue({ abortSignal: mocks.response })
})
it('consulta con filtro/cursor y límite, sin aceptar una identidad de cliente', async () => {
  mocks.response.mockResolvedValue({
    data: {
      data: { orders: [], next_cursor: null },
      server_now: '2026-11-02T10:00:00Z',
      error: null,
    },
    error: null,
  })
  await listRestaurantOrders('recibido', null, signal)
  expect(mocks.rpc).toHaveBeenCalledWith('list_restaurant_orders', {
    status: 'recibido',
    cursor: null,
    limit: 20,
  })
})
it('interpreta el error de negocio con HTTP 200 y solo envía id, versión y estado', async () => {
  mocks.response.mockResolvedValue({
    data: { data: null, error: { code: 'PREPARATION_TOO_EARLY', message: 'SQL_DETAIL' } },
    error: null,
  })
  await expect(setOrderStatus(id, 3, 'en_preparacion')).rejects.toThrow('terminar los diez minutos')
  expect(mocks.rpc).toHaveBeenCalledWith('set_order_status', {
    order_id: id,
    expected_version: 3,
    next_status: 'en_preparacion',
  })
})
it('verifica roles vigentes antes del detalle, incluso si la sesión mantiene un rol anterior', async () => {
  mocks.response.mockResolvedValue({
    data: { data: { roles: ['customer'] }, error: null },
    error: null,
  })
  await expect(getRestaurantOrder(id, signal)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(mocks.rpc).toHaveBeenCalledTimes(1)
  expect(mocks.rpc).toHaveBeenCalledWith('my_roles')
})
it('un rechazo HTTP de sesión no se presenta como fallo de red', async () => {
  mocks.response.mockResolvedValue({ data: null, error: { code: 'PGRST301' }, status: 401 })
  await expect(listRestaurantOrders(null, null, signal)).rejects.toMatchObject({
    code: 'UNAUTHENTICATED',
  })
})
