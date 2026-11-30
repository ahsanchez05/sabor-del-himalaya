import { createProduct } from '@/features/catalog/admin-service'
import { getDailyRevenue } from '@/features/revenue/service'
import { beforeEach, expect, test, vi } from 'vitest'
import { getTodayMenu } from '@/features/menu/public-service'
import { loadMenuConfiguration, saveDailyMenu } from '@/features/menu/service'
import { componentCourses, validMenuLine, type MixedInput } from '@/features/orders/mixed'
import { quoteMixedOrder } from '@/features/cart/mixed-service'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => mocks }))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const signal = () => new AbortController().signal
const option = (n: number) => ({
  id: id(n),
  category_id: id(50),
  name: `Opción ${n}`,
  description: '',
  image_path: null,
})
const options = {
  starter: [option(1), option(2), option(3)],
  main: [option(4), option(5), option(6)],
  dessert: [option(7), option(8)],
}
const drink = { ...option(9), is_active: true, version: 1, price_cents: 250 }
const menu = { id: id(30), business_date: '2026-11-23', version: 1, options }
const now = '2026-11-23T12:00:00Z'
function reply(data: unknown) {
  mocks.rpc.mockReturnValue({
    abortSignal: vi.fn().mockResolvedValue({ data: { data, server_now: now }, error: null }),
  })
}
beforeEach(() => vi.resetAllMocks())

test('PU-13-01 interpreta las opciones agrupadas y las bebidas activas', async () => {
  reply({ business_date: menu.business_date, menu, drinks: [drink] })
  const result = await getTodayMenu(signal())
  expect(result.menu?.options).toEqual(options)
  expect(result.drinks).toEqual([drink])
  expect(mocks.rpc).toHaveBeenCalledWith('get_today_menu')
})

test('PU-13-02 distingue un menú no configurado', async () => {
  reply({ business_date: menu.business_date, menu: null, drinks: [drink] })
  expect((await getTodayMenu(signal())).menu).toBeNull()
})

test('PU-07-01 envía los tres grupos seleccionados al guardar', async () => {
  const active = Object.fromEntries(
    Object.entries(options).map(([course, items]) => [
      course,
      items.map((item) => ({ ...item, is_active: true })),
    ]),
  ) as import('@/features/menu/service').MenuSelection
  reply({ business_date: menu.business_date, menu: { ...menu, options: active } })
  const result = await saveDailyMenu(
    { business_date: menu.business_date, menu: null },
    active,
    signal(),
  )
  expect(result.menu?.options).toEqual(active)
  expect(mocks.rpc).toHaveBeenCalledWith('save_daily_menu', {
    expected_version: 0,
    expected_business_date: menu.business_date,
    options: {
      starter: [id(1), id(2), id(3)],
      main: [id(4), id(5), id(6)],
      dessert: [id(7), id(8)],
    },
  })
})

test('PU-08-01 consulta candidatos fuera de carta y conserva su estado', async () => {
  const retired = { ...option(1), is_active: false }
  mocks.rpc.mockImplementation((name: string, args: { course?: string }) => ({
    abortSignal: vi.fn().mockResolvedValue({
      data: {
        server_now: now,
        data:
          name === 'get_owner_today_menu'
            ? { business_date: menu.business_date, menu: null }
            : { products: args.course === 'starter' ? [retired] : [], next_cursor: null },
      },
      error: null,
    }),
  }))
  const result = await loadMenuConfiguration(signal(), 'inactive')
  expect(result.candidates.starter).toEqual([retired])
  expect(mocks.rpc).toHaveBeenCalledWith('list_menu_candidates', {
    course: 'starter',
    source: 'inactive',
    cursor: null,
    limit: 100,
  })
})

const selection = { starter: id(1), main: id(4), dessert: id(7), drink: id(9) }
const line = {
  kind: 'menu',
  product_id: null,
  menu_id: menu.id,
  menu_version: 1,
  menu_business_date: menu.business_date,
  selection,
  unit_price_cents: 1500,
  product_name_snapshot: 'Menú',
  category_name_snapshot: 'Menú',
  components: componentCourses.map((course) => ({
    course,
    product_id: selection[course],
    name_snapshot: course,
    category_name_snapshot: course,
    product_version: 1,
  })),
}

test('PU-14-01 valida una línea de menú con cuatro componentes', () => {
  expect(validMenuLine(line)).toBe(true)
})

test('PU-14-02 rechaza cada componente ausente', () => {
  for (const course of componentCourses)
    expect(
      validMenuLine({
        ...line,
        components: line.components.filter((item) => item.course !== course),
      }),
    ).toBe(false)
})

// Persistencia y cálculo SQL real se contrastan adicionalmente en sistema.spec.ts.
test('PU-09-01 crea el plato y conserva la identidad devuelta por el servidor', async () => {
  const product = { ...drink, name: 'Nuevo plato', description: 'Descripción', price_cents: 500 }
  reply(product)
  expect(await createProduct({ name: 'Nuevo plato', description: 'Descripción', price: '5', category_id: product.category_id })).toEqual(product)
  expect(mocks.rpc).toHaveBeenCalledWith('create_product', { name: 'Nuevo plato', description: 'Descripción', price_cents: 500, category_id: product.category_id })
})

test('PU-14-03 exige precio fijo para diferentes bebidas', () => {
  for (const drinkId of [id(9), id(10)]) {
    const chosen = { ...line, selection: { ...selection, drink: drinkId }, components: line.components.map(p => p.course === 'drink' ? { ...p, product_id: drinkId } : p) }
    expect(validMenuLine(chosen)).toBe(true)
    expect(validMenuLine({ ...chosen, unit_price_cents: 1600 })).toBe(false)
  }
})

test('PU-20-01 interpreta el agregado del día y rechaza uno incoherente', async () => {
  const revenue = { business_date: '2026-11-23', timezone: 'Europe/Madrid', starts_at: '2026-11-22T23:00:00Z', ends_at: '2026-11-23T23:00:00Z', total_cents: 3000, order_count: 2, average_cents: 1500, delivered_count: 1 }
  reply(revenue)
  expect((await getDailyRevenue(signal())).total_cents).toBe(3000)
  expect(mocks.rpc).toHaveBeenCalledWith('get_daily_revenue')
  reply({ ...revenue, average_cents: 2000 })
  await expect(getDailyRevenue(signal())).rejects.toThrow()
})

test('PU-15-03 combina menú del día y platos de la carta en el presupuesto', async () => {
  const items: MixedInput[] = [
    { kind: 'menu', menu_id: menu.id, menu_version: 1, selection, quantity: 1 },
    { kind: 'product', product_id: id(40), quantity: 2 },
  ]
  const dish = {
    kind: 'product',
    product_id: id(40),
    product_name_snapshot: 'Momo',
    category_name_snapshot: 'Entrantes',
    unit_price_cents: 1250,
    quantity: 2,
    subtotal_cents: 2500,
  }
  const quote = {
    lines: [{ ...line, quantity: 1, subtotal_cents: 1500 }, dish],
    total_cents: 4000,
    customer_name_snapshot: 'Cliente',
    delivery_address_snapshot: 'Calle de prueba 1',
    quote_fingerprint: 'a'.repeat(64),
  }
  reply(quote)
  const result = await quoteMixedOrder(items, signal())
  expect(mocks.rpc).toHaveBeenCalledWith('quote_order_v2', { items })
  expect(result.lines.map((l) => l.kind)).toEqual(['menu', 'product'])
  expect(result.total_cents).toBe(1500 + 2 * 1250)
  reply({ ...quote, total_cents: 3999 })
  await expect(quoteMixedOrder(items, signal())).rejects.toThrow()
})
