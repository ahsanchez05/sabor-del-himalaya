import { beforeEach, expect, it, vi } from 'vitest'
import type { Product } from '../service'
import type { ProductInput } from '../admin-service'
const mocks = vi.hoisted(() => ({
  get: vi.fn<(...args: unknown[]) => Promise<Product>>(),
  categories: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(),
  create: vi.fn<(...args: unknown[]) => Promise<Product>>(),
  update: vi.fn<(...args: unknown[]) => Promise<Product>>(),
}))
vi.mock('../admin-service', async (original) => ({
  ...(await original<typeof import('../admin-service')>()),
  getAdminProduct: mocks.get,
  listAdminCategories: mocks.categories,
  createProduct: mocks.create,
  updateProduct: mocks.update,
}))
import { createProductEditor } from '../product-editor'
import { parsePrice, priceInput, validateProduct, CatalogAdminError } from '../admin-service'
const product = {
  id: '00000000-0000-4000-8000-000000000020',
  category_id: '00000000-0000-4000-8000-000000000010',
  name: 'Pollo',
  description: 'Marinado',
  price_cents: 1250,
  version: 1,
  is_active: true,
}
const input: ProductInput = {
  name: 'Pollo',
  category_id: product.category_id,
  description: 'Marinado',
  price: '12,50',
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.get.mockResolvedValue(product)
  mocks.categories.mockResolvedValue([])
  mocks.create.mockResolvedValue(product)
  mocks.update.mockResolvedValue({ ...product, version: 2 })
})
it('D11: convierte coma/punto a céntimos exactos y rechaza ambigüedad y límites', () => {
  expect(['0,01', '12,50', '12.5', '10000,00'].map(parsePrice)).toEqual([1, 1250, 1250, 1000000])
  for (const invalid of [
    '',
    '0',
    '-1',
    '1,234',
    '1.000,50',
    '1e2',
    '10000,01',
    '99999999999999999',
  ])
    expect(parsePrice(invalid)).toBeUndefined()
  expect(priceInput(1)).toBe('0,01')
  expect(priceInput(1250)).toBe('12,50')
})
it('CA-04.2: valida campos obligatorios y longitudes sin enviar solicitudes', async () => {
  expect(
    Object.keys(validateProduct({ name: '', category_id: '', description: '', price: '' }, true)),
  ).toHaveLength(4)
  expect(
    validateProduct({ ...input, name: 'a'.repeat(121), description: 'x'.repeat(501) }, true),
  ).toMatchObject({ name: expect.any(String), description: expect.any(String) })
  const state = createProductEditor(
    () => undefined,
    () => 'owner',
  )
  await state.load()
  await state.save()
  expect(mocks.create).not.toHaveBeenCalled()
})
it('CA-05.1: conserva propuesta tras conflicto y exige revisión explícita', async () => {
  const state = createProductEditor(
    () => product.id,
    () => 'owner',
  )
  await state.load()
  state.input.description = 'Mi propuesta'
  state.input.price = '15,00'
  mocks.update.mockRejectedValueOnce(new CatalogAdminError('VERSION_CONFLICT'))
  mocks.get.mockResolvedValue({ ...product, description: 'Cambio externo', version: 2 })
  await state.save()
  expect(state.input.description).toBe('Mi propuesta')
  expect(state.reviewRequired.value).toBe(true)
  await state.save()
  expect(mocks.update).toHaveBeenCalledTimes(1)
  state.review()
  await state.save()
  expect(mocks.update.mock.calls[1]?.[1]).toBe(2)
})
it('un alta con respuesta perdida bloquea su repetición y conserva los datos', async () => {
  const state = createProductEditor(
    () => undefined,
    () => 'owner',
  )
  await state.load()
  Object.assign(state.input, input)
  mocks.create.mockRejectedValueOnce(new Error('NETWORK'))
  await state.save()
  await state.save()
  expect(mocks.create).toHaveBeenCalledTimes(1)
  expect(state.uncertain.value).toBe(true)
  expect(state.input.description).toBe('Marinado')
})
it('bloquea doble clic y descarta respuestas de un formulario desmontado', async () => {
  let finish!: (value: Product) => void
  mocks.create.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const state = createProductEditor(
    () => undefined,
    () => 'owner',
  )
  await state.load()
  Object.assign(state.input, input)
  const waiting = state.save()
  await state.save()
  expect(mocks.create).toHaveBeenCalledTimes(1)
  state.dispose()
  finish(product)
  expect(await waiting).toBeUndefined()
})
it('al cambiar de identidad borra formulario y descarta una carga tardía', async () => {
  let owner = 'one',
    finish!: (value: Product) => void
  mocks.get.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const state = createProductEditor(
    () => product.id,
    () => owner,
  )
  const waiting = state.load()
  owner = 'two'
  state.reset()
  finish(product)
  await waiting
  expect(state.current.value).toBeUndefined()
  expect(state.input.name).toBe('')
})
it('retira los errores de campo cuando se corrigen los valores', async () => {
  const state = createProductEditor(
    () => undefined,
    () => 'owner',
  )
  await state.load()
  await state.save()
  expect(state.fields.value.price).toBeDefined()
  state.input.price = '0'
  expect(state.fields.value.price).toBeDefined()
  Object.assign(state.input, input)
  expect(state.fields.value).toEqual({})
  state.dispose()
})
