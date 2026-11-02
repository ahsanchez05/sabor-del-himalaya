import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import type { OrderDetail } from '@/features/orders/service'
import type { RestaurantPage, NextStatus } from '../service'
const mocks = vi.hoisted(() => ({
  list: vi.fn<(...args: unknown[]) => Promise<RestaurantPage>>(),
  detail: vi.fn<(...args: unknown[]) => Promise<OrderDetail>>(),
  set: vi.fn<(id: string, version: number, status: NextStatus) => Promise<OrderDetail>>(),
}))
vi.mock('../service', async (original) => ({
  ...(await original<typeof import('../service')>()),
  listRestaurantOrders: mocks.list,
  getRestaurantOrder: mocks.detail,
  setOrderStatus: mocks.set,
}))
import { createRestaurantPanel } from '../panel'
import { RestaurantError } from '../service'
const id = '00000000-0000-4000-8000-000000000100'
const base: OrderDetail = {
  id,
  customer_id: '00000000-0000-4000-8000-000000000001',
  customer_name_snapshot: 'Ana',
  delivery_address_snapshot: 'Calle 1',
  status: 'recibido',
  version: 1,
  confirmed_at: '2026-11-02T10:00:00Z',
  editable_until: '2026-11-02T10:10:00Z',
  server_now: '2026-11-02T10:10:00Z',
  total_cents: 1250,
  can_modify: false,
  can_cancel: false,
  items: [
    {
      id: 'line',
      product_id: id,
      product_name_snapshot: 'Pollo',
      category_name_snapshot: 'Tandoori',
      quantity: 1,
      unit_price_cents: 1250,
      subtotal_cents: 1250,
    },
  ],
}
let record: OrderDetail
beforeEach(() => {
  vi.resetAllMocks()
  record = { ...base }
  mocks.detail.mockImplementation(async () => record)
  mocks.list.mockImplementation(async () => ({
    orders: [record],
    next_cursor: null,
    server_now: record.server_now,
  }))
  mocks.set.mockImplementation(async (_id, version, status) => {
    record = { ...record, version: version + 1, status }
    return record
  })
})
afterEach(() => vi.restoreAllMocks())
async function panel() {
  const state = createRestaurantPanel(() => 'staff')
  await state.refresh()
  await state.select(id)
  return state
}

it('CA-18.1: permite al personal consultar pedidos de otros clientes con sus snapshots', async () => {
  const state = await panel()
  expect(state.detail.value?.customer_id).toBe(base.customer_id)
  expect(state.detail.value?.delivery_address_snapshot).toBe('Calle 1')
})
it('D03: solo el reloj del servidor habilita preparar, incluido el instante exacto del minuto diez', async () => {
  record.server_now = '2026-11-02T10:09:59.999Z'
  const state = await panel()
  vi.spyOn(Date, 'now').mockReturnValue(9999999999999)
  expect(state.canAdvance.value).toBe(false)
  await state.advance()
  expect(mocks.set).not.toHaveBeenCalled()
  record = { ...record, server_now: '2026-11-02T10:10:00Z' }
  await state.refresh()
  expect(state.canAdvance.value).toBe(true)
})
it('CA-18.2/18.3: solo recibido → preparación → entregado, sin modificar importe, líneas ni confirmación', async () => {
  const state = await panel()
  await state.advance()
  expect(mocks.set).toHaveBeenLastCalledWith(id, 1, 'en_preparacion')
  await state.advance()
  expect(mocks.set).toHaveBeenLastCalledWith(id, 2, 'entregado')
  await state.advance()
  expect(mocks.set).toHaveBeenCalledTimes(2)
  expect(state.detail.value).toMatchObject({
    total_cents: 1250,
    confirmed_at: base.confirmed_at,
    items: base.items,
    delivery_address_snapshot: 'Calle 1',
  })
})
it('cancelado es terminal y nunca se simula un avance temporal', async () => {
  record = { ...record, status: 'cancelado' }
  const state = await panel()
  await state.refresh()
  await state.advance()
  expect(mocks.set).not.toHaveBeenCalled()
  expect(state.nextStatus.value).toBeUndefined()
})
it('un conflicto recarga y exige revisión antes de usar la nueva versión', async () => {
  const state = await panel()
  mocks.set.mockImplementationOnce(async () => {
    record = { ...record, version: 2 }
    throw new RestaurantError('VERSION_CONFLICT')
  })
  await state.advance()
  await state.advance()
  expect(state.reviewRequired.value).toBe(true)
  expect(mocks.set).toHaveBeenCalledTimes(1)
  state.review()
  await state.advance()
  expect(mocks.set).toHaveBeenLastCalledWith(id, 2, 'en_preparacion')
})
it('una respuesta perdida se resuelve consultando; no se repite automáticamente', async () => {
  const state = await panel()
  mocks.set.mockImplementationOnce(async () => {
    record = { ...record, version: 2, status: 'en_preparacion' }
    throw new Error('NETWORK')
  })
  await state.advance()
  await state.advance()
  expect(state.detail.value?.status).toBe('en_preparacion')
  expect(state.reviewRequired.value).toBe(true)
  expect(mocks.set).toHaveBeenCalledTimes(1)
})
it('bloquea doble clic y no restaura datos si cambia la cuenta durante la escritura', async () => {
  let owner: string | undefined = 'staff'
  const state = createRestaurantPanel(() => owner)
  await state.refresh()
  await state.select(id)
  let finish!: (value: OrderDetail) => void
  mocks.set.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const waiting = state.advance()
  await state.advance()
  expect(mocks.set).toHaveBeenCalledTimes(1)
  owner = undefined
  state.reset()
  finish({ ...record, version: 2, status: 'en_preparacion' })
  await waiting
  expect(state.detail.value).toBeUndefined()
  expect(state.page.value).toBeUndefined()
})
it('un rechazo de permisos borra lista, detalle y selección', async () => {
  const state = await panel()
  mocks.list.mockRejectedValueOnce(new RestaurantError('FORBIDDEN'))
  await state.refresh()
  expect(state.page.value).toBeUndefined()
  expect(state.detail.value).toBeUndefined()
  expect(state.selected.value).toBe('')
})
