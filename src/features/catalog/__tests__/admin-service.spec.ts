import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  rpc: vi.fn<
    (name: string, args: unknown) => { abortSignal: (signal: AbortSignal) => Promise<unknown> }
  >(),
  response: vi.fn<(signal: AbortSignal) => Promise<unknown>>(),
}))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: mocks.rpc }) }))
import { createProduct, updateProduct, retireProduct, listAdminCategories } from '../admin-service'
const product = {
  id: '00000000-0000-4000-8000-000000000020',
  category_id: '00000000-0000-4000-8000-000000000010',
  name: 'Pollo',
  description: 'Marinado',
  price_cents: 1250,
  version: 1,
  is_active: true,
}
const input = {
  name: ' Pollo ',
  category_id: product.category_id,
  description: ' Marinado ',
  price: '12,50',
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.rpc.mockReturnValue({ abortSignal: mocks.response })
  mocks.response.mockResolvedValue({ data: { data: product, error: null }, error: null })
})
it('usa RPC de alta con céntimos exactos y sin roles ni estado autoasignables', async () => {
  await createProduct(input)
  expect(mocks.rpc).toHaveBeenCalledWith('create_product', {
    name: 'Pollo',
    category_id: product.category_id,
    description: 'Marinado',
    price_cents: 1250,
  })
})
it('guarda y quita la foto mediante las RPC atómicas de producto y versión', async () => {
  const path = '00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002.webp'
  await createProduct({ ...input, image_path: path })
  expect(mocks.rpc).toHaveBeenCalledWith(
    'create_product_with_image',
    expect.objectContaining({ image_path: path }),
  )
  await updateProduct(product.id, 2, { ...input, image_path: null })
  expect(mocks.rpc).toHaveBeenLastCalledWith(
    'update_product_with_image',
    expect.objectContaining({ image_path: null, expected_version: 2 }),
  )
})
it('solo permite descripción/precio al editar; la retirada envía versión', async () => {
  await updateProduct(product.id, 1, input)
  expect(mocks.rpc).toHaveBeenCalledWith('update_product', {
    product_id: product.id,
    expected_version: 1,
    description: 'Marinado',
    price_cents: 1250,
  })
  await retireProduct(product.id, 1)
  expect(mocks.rpc).toHaveBeenLastCalledWith('retire_product', {
    product_id: product.id,
    expected_version: 1,
  })
})
it('interpreta errores HTTP 200 sin mostrar detalles internos', async () => {
  mocks.response.mockResolvedValue({
    data: {
      data: null,
      error: { code: 'VALIDATION_ERROR', field_errors: { price_cents: 'INTERNAL_SQL' } },
    },
    error: null,
  })
  await expect(createProduct(input)).rejects.toMatchObject({
    code: 'VALIDATION_ERROR',
    fields: { price: expect.stringContaining('dos decimales') },
  })
})

it('consulta roles propios vigentes antes de exponer la gestión, aunque el cliente conserve owner en memoria', async () => {
  mocks.response.mockResolvedValue({
    data: { data: { roles: ['customer'] }, error: null },
    error: null,
  })
  await expect(listAdminCategories(new AbortController().signal)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  })
  expect(mocks.rpc).toHaveBeenCalledWith('my_roles')
})
