// Casos PU del registro: US/CA y esperado en test/registro_ejecuciones/<ID>-v1.md.
// Contratos Auth, catálogo, quote_order y pedidos: docs/05_api_y_transacciones.md.
import { beforeEach, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { validateRegistration } from '@/features/auth/validation'
import { register, confirmAccount, login } from '@/features/auth/service'
import {
  createProduct,
  updateProduct,
  retireProduct,
  validateProduct,
} from '@/features/catalog/admin-service'
import { listCategories, listProducts, getProduct } from '@/features/catalog/service'
import { quoteOrder } from '@/features/cart/service'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import { modifyOrder, cancelOrder } from '@/features/orders/changes-service'
import { getOrderDetail } from '@/features/orders/service'
import { listRestaurantOrders, setOrderStatus } from '@/features/restaurant/service'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  signUp: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
  setSession: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ rpc: mocks.rpc, from: mocks.from, auth: mocks }),
  createConfirmationClient: () => ({ auth: mocks }),
  getSupabaseConfig: () => ({ url: 'http://127.0.0.1:54321', key: 'sb_publishable_unit' }),
}))
const id = '11111111-1111-4111-8111-111111111111'
const category = '22222222-2222-4222-8222-222222222222'
const now = '2026-11-11T12:00:00Z'
const input = {
  fullName: 'Cliente',
  email: 'cliente@example.test',
  deliveryAddress: 'Calle 1',
  username: 'cliente',
  password: 'prueba123',
}
const productInput = {
  name: 'Momo',
  category_id: category,
  description: 'Verduras',
  price: '12,50',
}
const product = {
  id,
  category_id: category,
  name: 'Momo',
  description: 'Verduras',
  price_cents: 1250,
  is_active: true,
  version: 1,
}
const line = {
  product_id: id,
  product_name_snapshot: 'Momo',
  category_name_snapshot: 'Entrantes',
  quantity: 2,
  unit_price_cents: 1250,
  subtotal_cents: 2500,
  product_version: 1,
}
const quote = {
  lines: [line],
  total_cents: 2500,
  customer_name_snapshot: 'Cliente',
  delivery_address_snapshot: 'Calle 1',
  quote_fingerprint: 'a'.repeat(64),
}
const order = {
  id,
  customer_id: category,
  status: 'recibido',
  version: 1,
  confirmed_at: now,
  editable_until: '2026-11-11T12:10:00Z',
  can_modify: true,
  can_cancel: true,
  total_cents: 2500,
  customer_name_snapshot: 'Cliente',
  delivery_address_snapshot: 'Calle 1',
  items: [{ ...line, id: category }],
}
const signal = () => new AbortController().signal
function reply(data: unknown) {
  return {
    abortSignal: vi.fn().mockResolvedValue({ data: { data, server_now: now }, error: null }),
  }
}
function rows(data: unknown) {
  const chain: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'limit', 'order', 'range', 'abortSignal'])
    chain[method] = vi.fn(() => chain)
  chain.maybeSingle = vi.fn().mockResolvedValue({ data, error: null })
  chain.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data, error: null }).then(resolve)
  mocks.from.mockReturnValue(chain)
  return chain
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  setActivePinia(createPinia())
  mocks.signUp.mockResolvedValue({ data: { session: null }, error: null })
  mocks.verifyOtp.mockResolvedValue({ error: null })
  mocks.signOut.mockResolvedValue({ error: null })
  mocks.setSession.mockResolvedValue({ error: null })
})
test('PU-01-01 acepta registro con cinco campos', async () => {
  expect(validateRegistration(input)).toEqual({})
  await register(input)
  expect(mocks.signUp).toHaveBeenCalledWith({
    email: input.email,
    password: input.password,
    options: {
      data: {
        username: input.username,
        full_name: input.fullName,
        delivery_address: input.deliveryAddress,
      },
    },
  })
})
test('PU-01-02 rechaza cada obligatorio ausente', () => {
  for (const field of Object.keys(input) as (keyof typeof input)[])
    expect(validateRegistration({ ...input, [field]: '' })[field]).toBeTruthy()
})
test('PU-01-03 delega token y correo en Auth', async () => {
  await register(input)
  expect(mocks.signUp).toHaveBeenCalledOnce()
  expect(mocks.signUp.mock.calls[0]![0].email).toBe(input.email)
  // La generación única del token y la entrega real se verifican en PS-01-01.
})
test('PU-01-04 devuelve éxito para registro pendiente de activación', async () => {
  await expect(register(input)).resolves.toBeUndefined()
})
test('PU-02-01 verifica token de alta válido', async () => {
  await confirmAccount('token-valido', 'signup')
  expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: 'token-valido', type: 'signup' })
})
test('PU-02-02 rechaza token inválido y reutilizado', async () => {
  for (const token of ['invalido', 'reutilizado']) {
    mocks.verifyOtp.mockResolvedValueOnce({ error: new Error('invalid') })
    await expect(confirmAccount(token, 'signup')).rejects.toThrow('El enlace no es válido')
  }
})
test('PU-03-01 instala sesión con credenciales correctas', async () => {
  const session = { access_token: 'access', refresh_token: 'refresh' }
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { session } }))),
  )
  await login('cliente', input.password)
  expect(mocks.setSession).toHaveBeenCalledWith(session)
})
test('PU-03-02 rechaza contraseña incorrecta', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))
  await expect(login('cliente', 'incorrecta')).rejects.toThrow('Usuario o contraseña incorrectos')
  expect(mocks.setSession).not.toHaveBeenCalled()
})
test('PU-04-01 crea producto asociado a categoría', async () => {
  mocks.rpc.mockReturnValue(reply(product))
  expect(await createProduct(productInput)).toEqual(product)
  expect(mocks.rpc).toHaveBeenCalledWith('create_product', {
    name: 'Momo',
    description: 'Verduras',
    category_id: category,
    price_cents: 1250,
  })
})
test('PU-04-02 detecta dato obligatorio ausente', () => {
  for (const field of Object.keys(productInput) as (keyof typeof productInput)[])
    expect(validateProduct({ ...productInput, [field]: '' }, true)[field]).toBeTruthy()
})
test('PU-05-01 guarda descripción y precio', async () => {
  const updated = { ...product, description: 'Nueva', price_cents: 1500, version: 2 }
  mocks.rpc.mockReturnValue(reply(updated))
  expect(
    await updateProduct(id, 1, { ...productInput, description: 'Nueva', price: '15' }),
  ).toEqual(updated)
  expect(mocks.rpc).toHaveBeenCalledWith('update_product', {
    product_id: id,
    expected_version: 1,
    description: 'Nueva',
    price_cents: 1500,
  })
})
test('PU-06-01 retira producto de carta', async () => {
  mocks.rpc.mockReturnValue(reply({ ...product, is_active: false, version: 2 }))
  expect((await retireProduct(id, 1)).is_active).toBe(false)
  expect(mocks.rpc).toHaveBeenCalledWith('retire_product', { product_id: id, expected_version: 1 })
})
test('PU-10-01 obtiene categorías disponibles', async () => {
  const categories = [{ id: category, name: 'Entrantes', slug: 'entrantes', sort_order: 1 }]
  const query = rows(categories)
  expect(await listCategories(signal())).toEqual(categories)
  expect(query.eq).toHaveBeenCalledWith('products.is_active', true)
})
test('PU-11-01 consulta activos de la categoría', async () => {
  const query = rows([product])
  expect(await listProducts(category, signal())).toEqual([product])
  expect(query.eq).toHaveBeenCalledWith('category_id', category)
  expect(query.eq).toHaveBeenCalledWith('is_active', true)
})
test('PU-12-01 obtiene nombre descripción y precio', async () => {
  rows(product)
  expect(await getProduct(id, signal())).toMatchObject({
    name: 'Momo',
    description: 'Verduras',
    price_cents: 1250,
  })
})
test('PU-15-01 añade platos al carrito', () => {
  const auth = useAuthStore()
  auth.roles = ['customer']
  auth.session = { user: { id: category } } as NonNullable<typeof auth.session>
  const cart = useCartStore()
  cart.add(product, 2)
  expect(cart.items).toEqual([{ product_id: id, name: 'Momo', quantity: 2 }])
})
test('PU-15-02 obtiene subtotal precio por cantidad', async () => {
  mocks.rpc.mockReturnValue(reply(quote))
  const result = await quoteOrder([{ product_id: id, quantity: 2 }], signal())
  expect(result.lines[0]!.subtotal_cents).toBe(1250 * 2)
  expect(result.total_cents).toBe(2500)
})
test('PU-16-01 resumen con productos cantidades y total', async () => {
  const second = {
    ...line,
    product_id: category,
    product_name_snapshot: 'Arroz',
    quantity: 3,
    unit_price_cents: 500,
    subtotal_cents: 1500,
  }
  mocks.rpc.mockReturnValue(reply({ ...quote, lines: [line, second], total_cents: 4000 }))
  const result = await quoteOrder(
    [
      { product_id: id, quantity: 2 },
      { product_id: category, quantity: 3 },
    ],
    signal(),
  )
  expect(result.lines).toEqual([line, second])
  expect(result.total_cents).toBe(4000)
})
test('PU-17-01 modifica y cancela dentro de plazo', async () => {
  const changed = {
    ...order,
    version: 2,
    total_cents: 3750,
    items: [{ ...order.items[0]!, quantity: 3, subtotal_cents: 3750 }],
  }
  mocks.rpc
    .mockReturnValueOnce(reply(changed))
    .mockReturnValueOnce(reply({ ...changed, status: 'cancelado', version: 3 }))
  const result = await modifyOrder(id, 1, [{ product_id: id, quantity: 3 }], 'a'.repeat(64))
  expect(result.items[0]!.quantity).toBe(3)
  expect(result.total_cents).toBe(3750)
  expect(mocks.rpc).toHaveBeenCalledWith('modify_order', {
    order_id: id,
    expected_version: 1,
    items: [{ product_id: id, quantity: 3 }],
    quote_fingerprint: 'a'.repeat(64),
  })
  expect((await cancelOrder(id, 2)).status).toBe('cancelado')
  expect(mocks.rpc).toHaveBeenCalledWith('cancel_order', { order_id: id, expected_version: 2 })
})
test('PU-17-02 informa del rechazo de ambas operaciones fuera de plazo', async () => {
  mocks.rpc.mockReturnValue({
    abortSignal: vi
      .fn()
      .mockResolvedValue({ data: { error: { code: 'EDIT_WINDOW_EXPIRED' } }, error: null }),
  })
  await expect(
    modifyOrder(id, 1, [{ product_id: id, quantity: 2 }], 'a'.repeat(64)),
  ).rejects.toThrow('Ha terminado el plazo')
  await expect(cancelOrder(id, 1)).rejects.toThrow('Ha terminado el plazo')
})
test('PU-18-01 obtiene pedidos detalle importe y cliente', async () => {
  mocks.rpc.mockReturnValue(reply({ orders: [order], next_cursor: null }))
  const result = await listRestaurantOrders(null, null, signal())
  expect(result.orders[0]).toMatchObject({
    id,
    total_cents: 2500,
    customer_name_snapshot: 'Cliente',
    delivery_address_snapshot: 'Calle 1',
  })
})
test('PU-18-02 cambia estado a preparación', async () => {
  mocks.rpc.mockReturnValue(reply({ ...order, status: 'en_preparacion' }))
  expect((await setOrderStatus(id, 1, 'en_preparacion')).status).toBe('en_preparacion')
  expect(mocks.rpc).toHaveBeenCalledWith('set_order_status', {
    order_id: id,
    expected_version: 1,
    next_status: 'en_preparacion',
  })
})
test('PU-18-03 marca entregado', async () => {
  mocks.rpc.mockReturnValue(reply({ ...order, status: 'entregado' }))
  expect((await setOrderStatus(id, 2, 'entregado')).status).toBe('entregado')
})
test('PU-19-01 consulta estado guardado', async () => {
  mocks.rpc.mockReturnValue(reply(order))
  expect((await getOrderDetail(id, signal())).status).toBe('recibido')
  expect(mocks.rpc).toHaveBeenCalledWith('get_order_detail', { order_id: id })
})
