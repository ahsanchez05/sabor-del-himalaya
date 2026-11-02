import { beforeEach, expect, it, vi } from 'vitest'
import type { OrderDetail } from '../service'
import type { EditQuote } from '../changes-service'
const mocks = vi.hoisted(() => ({
  detail: vi.fn<(...args: unknown[]) => Promise<OrderDetail>>(),
  active: vi.fn<(...args: unknown[]) => Promise<string[]>>(),
  budget: vi.fn<(...args: unknown[]) => Promise<EditQuote>>(),
  modify: vi.fn<(...args: unknown[]) => Promise<OrderDetail>>(),
  cancel: vi.fn<(...args: unknown[]) => Promise<OrderDetail>>(),
}))
vi.mock('../service', async (original) => ({
  ...(await original<typeof import('../service')>()),
  getOrderDetail: mocks.detail,
}))
vi.mock('../changes-service', async (original) => ({
  ...(await original<typeof import('../changes-service')>()),
  activeOrderProducts: mocks.active,
  quoteOrderEdit: mocks.budget,
  modifyOrder: mocks.modify,
  cancelOrder: mocks.cancel,
}))
import { createOrderEditor } from '../editor'
import { OrderChangeError } from '../changes-service'
const id = '00000000-0000-4000-8000-000000000100'
const line = {
  id: 'line',
  product_id: 'pollo',
  product_name_snapshot: 'Pollo',
  category_name_snapshot: 'Tandoori',
  unit_price_cents: 1250,
  quantity: 2,
  subtotal_cents: 2500,
}
const original = {
  id,
  customer_id: 'owner',
  status: 'recibido',
  version: 1,
  confirmed_at: '2026-11-02T10:00:00Z',
  editable_until: '2026-11-02T10:10:00Z',
  server_now: '2026-11-02T10:09:50Z',
  can_modify: true,
  can_cancel: true,
  total_cents: 2500,
  customer_name_snapshot: 'Ana',
  delivery_address_snapshot: 'Calle 1',
  items: [line],
} satisfies OrderDetail
const budget = {
  order_id: id,
  expected_version: 1,
  lines: [{ ...line, product_version: null }],
  total_cents: 2500,
  customer_name_snapshot: 'Ana',
  delivery_address_snapshot: 'Calle 1',
  quote_fingerprint: 'a'.repeat(64),
  server_now: original.server_now,
  editable_until: original.editable_until,
} as EditQuote
let monotonic = 0
function editor(owner = () => 'owner') {
  return createOrderEditor(
    () => id,
    owner,
    () => monotonic,
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  monotonic = 0
  mocks.detail.mockResolvedValue(original)
  mocks.active.mockResolvedValue(['pollo'])
  mocks.budget.mockResolvedValue(budget)
  mocks.modify.mockResolvedValue({ ...original, version: 2 })
  mocks.cancel.mockResolvedValue({
    ...original,
    version: 2,
    status: 'cancelado',
    can_modify: false,
    can_cancel: false,
  })
})

it('CA-17.2: a los diez minutos exactos deshabilita cambios; alterar Date.now no amplía el plazo', async () => {
  const state = editor()
  await state.refresh()
  monotonic = 9999
  state.tick()
  expect(state.editable.value).toBe(true)
  const date = vi.spyOn(Date, 'now').mockReturnValue(0)
  monotonic = 10000
  state.tick()
  expect(state.editable.value).toBe(false)
  await state.cancel()
  expect(mocks.cancel).not.toHaveBeenCalled()
  date.mockRestore()
})
it('descuenta el tiempo de ida y vuelta y no reinicia el plazo tras guardar', async () => {
  mocks.detail.mockImplementationOnce(async () => {
    monotonic = 2000
    return original
  })
  const state = editor()
  await state.refresh()
  expect(state.seconds.value).toBe(8)
  await state.budget()
  await state.save()
  expect(state.order.value?.confirmed_at).toBe(original.confirmed_at)
  expect(state.seconds.value).toBe(8)
})
it('CA-17.1: mantiene precios históricos en el presupuesto y envía solo selección, versión y fingerprint', async () => {
  const state = editor()
  await state.refresh()
  await state.budget()
  await state.save()
  expect(mocks.modify).toHaveBeenCalledWith(
    id,
    1,
    [{ product_id: 'pollo', quantity: 2 }],
    'a'.repeat(64),
  )
  expect(state.notice.value).toBe('Cambios guardados.')
})
it('un retirado solo se conserva o reduce y una propuesta vacía no se guarda', async () => {
  mocks.active.mockResolvedValue([])
  const state = editor()
  await state.refresh()
  expect(() => state.change('pollo', 3)).toThrow('mantener o reducir')
  state.change('pollo', 1)
  expect(state.draft.value[0]?.quantity).toBe(1)
  state.remove('pollo')
  await state.budget()
  expect(mocks.budget).not.toHaveBeenCalled()
  expect(state.error.value).toContain('no puede quedar vacío')
  await state.cancel()
  expect(state.order.value?.status).toBe('cancelado')
})
it('conserva propuesta y recarga tras conflicto; requiere revisión explícita y nuevo presupuesto', async () => {
  const state = editor()
  await state.refresh()
  state.change('pollo', 1)
  await state.budget()
  mocks.modify.mockRejectedValueOnce(new OrderChangeError('VERSION_CONFLICT'))
  mocks.detail.mockResolvedValue({ ...original, version: 2 })
  await state.save()
  expect(state.draft.value[0]?.quantity).toBe(1)
  expect(state.reviewRequired.value).toBe(true)
  await state.save()
  expect(mocks.modify).toHaveBeenCalledTimes(1)
  state.review()
  expect(state.quote.value).toBeUndefined()
})
it('QUOTE_CHANGED exige otro clic y doble clic solo genera una mutación', async () => {
  const state = editor()
  await state.refresh()
  await state.budget()
  mocks.modify.mockRejectedValueOnce(
    new OrderChangeError('QUOTE_CHANGED', { ...budget, total_cents: 3000 }),
  )
  await state.save()
  expect(state.quote.value?.total_cents).toBe(3000)
  expect(mocks.modify).toHaveBeenCalledTimes(1)
  let finish!: (value: OrderDetail) => void
  mocks.modify.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const waiting = state.save()
  await state.save()
  expect(mocks.modify).toHaveBeenCalledTimes(2)
  finish({ ...original, version: 2 })
  await waiting
})
it('una respuesta perdida recarga estado sin repetir automáticamente la escritura', async () => {
  const state = editor()
  await state.refresh()
  await state.budget()
  mocks.modify.mockRejectedValueOnce(new Error('NETWORK'))
  mocks.detail.mockResolvedValue({ ...original, version: 2 })
  await state.save()
  expect(state.reviewRequired.value).toBe(true)
  expect(mocks.modify).toHaveBeenCalledTimes(1)
  expect(state.error.value).toContain('no repetiremos')
})
it('rechaza pedidos de otro propietario y descarta una respuesta tardía tras cambiar identidad', async () => {
  const stranger = editor(() => 'other')
  await stranger.refresh()
  expect(stranger.order.value).toBeUndefined()
  let finish!: (value: OrderDetail) => void
  mocks.detail.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  let owner = 'owner'
  const state = editor(() => owner)
  const waiting = state.refresh()
  owner = 'other'
  state.reset()
  finish(original)
  await waiting
  expect(state.order.value).toBeUndefined()
  expect(state.draft.value).toEqual([])
})
