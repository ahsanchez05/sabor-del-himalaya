import { expect, test, type Page } from '@playwright/test'
import { fixtures, login, pollo, user } from './fixtures/shop'
const id = '00000000-0000-4000-8000-000000000100'
const olderId = '00000000-0000-4000-8000-000000000099'
async function setup(page: Page, role = 'operator') {
  await fixtures(page)
  const state = { role, ready: true, conflict: false, lost: false }
  const deadline = '2026-11-02T10:10:00Z'
  let order = {
    id,
    customer_id: '00000000-0000-4000-8000-000000000002',
    status: 'recibido',
    version: 1,
    confirmed_at: '2026-11-02T10:00:00Z',
    editable_until: deadline,
    can_modify: false,
    can_cancel: false,
    customer_name_snapshot: 'Cliente de prueba',
    delivery_address_snapshot: 'Calle del Everest 22',
    total_cents: 1250,
    items: [
      {
        id: pollo.id,
        product_id: pollo.id,
        product_name_snapshot: 'Pollo tikka',
        category_name_snapshot: 'Tandoori',
        unit_price_cents: 1250,
        quantity: 1,
        subtotal_cents: 1250,
      },
    ],
    events: [],
  }
  const writes: Record<string, unknown>[] = []
  const reads: Record<string, unknown>[] = []
  const staff = () => state.role === 'owner' || state.role === 'operator'
  const serverNow = () => (state.ready ? deadline : '2026-11-02T10:09:59.999Z')
  await page.route('**/rest/v1/rpc/my_roles', (route) =>
    route.fulfill({
      json: {
        data: { roles: state.role === 'customer' ? ['customer'] : ['customer', state.role] },
        error: null,
      },
    }),
  )
  await page.route('**/auth/v1/user', (route) =>
    route.fulfill({ json: { ...user, user_metadata: { role: 'owner' } } }),
  )
  await page.route('**/rest/v1/rpc/list_restaurant_orders', (route) => {
    const body = route.request().postDataJSON()
    reads.push(body)
    const row = body.cursor
      ? { ...order, id: olderId, confirmed_at: '2026-11-01T10:00:00Z', status: 'entregado' }
      : order
    const selected = !body.status || body.status === row.status
    return route.fulfill({
      json: {
        data: staff()
          ? {
              orders: selected ? [row] : [],
              next_cursor:
                selected && !body.cursor
                  ? { confirmed_at: order.confirmed_at, id: order.id }
                  : null,
            }
          : null,
        error: staff() ? null : { code: 'FORBIDDEN' },
        server_now: serverNow(),
      },
    })
  })
  await page.route('**/rest/v1/rpc/get_order_detail', (route) =>
    route.fulfill({
      json: {
        data: staff() ? order : null,
        error: staff() ? null : { code: 'NOT_FOUND' },
        server_now: serverNow(),
      },
    }),
  )
  await page.route('**/rest/v1/rpc/set_order_status', async (route) => {
    const body = route.request().postDataJSON()
    writes.push(body)
    if (!staff())
      return route.fulfill({
        json: { data: null, error: { code: 'FORBIDDEN' }, server_now: serverNow() },
      })
    if (state.conflict) {
      state.conflict = false
      order = {
        ...order,
        version: 2,
        total_cents: 2500,
        items: [{ ...order.items[0]!, quantity: 2, subtotal_cents: 2500 }],
      }
      return route.fulfill({
        json: { data: null, error: { code: 'VERSION_CONFLICT' }, server_now: serverNow() },
      })
    }
    if (!state.ready && body.next_status === 'en_preparacion')
      return route.fulfill({
        json: { data: null, error: { code: 'PREPARATION_TOO_EARLY' }, server_now: serverNow() },
      })
    order = { ...order, status: body.next_status, version: order.version + 1 }
    if (state.lost) {
      state.lost = false
      await route.abort('failed')
      return
    }
    return route.fulfill({ json: { data: order, error: null, server_now: serverNow() } })
  })
  await login(page)
  return { state, writes, reads }
}
async function openPanel(page: Page) {
  await page.getByRole('link', { name: 'Pedidos restaurante', exact: true }).click()
  await page.getByRole('button', { name: `Ver detalle de pedido ${id}`, exact: true }).click()
  await expect(page.getByText('Calle del Everest 22')).toBeVisible()
}

for (const role of ['owner', 'operator']) {
  test(`US-18: ${role} consulta datos de otro cliente y completa preparación/entrega`, async ({
    page,
  }) => {
    const { writes } = await setup(page, role)
    await openPanel(page)
    await expect(page.getByText('Pollo tikka · 1')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('restaurante.png'), fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('button', { name: 'Iniciar preparación', exact: true }).click()
    await expect(page.locator('.restaurant-detail .order-status')).toHaveText(
      'Estado actual: En preparación',
    )
    await page.getByRole('button', { name: 'Marcar entregado', exact: true }).click()
    await expect(page.locator('.restaurant-detail .order-status')).toHaveText(
      'Estado actual: Entregado',
    )
    await expect(page.getByRole('button', { name: 'Marcar entregado', exact: true })).toHaveCount(0)
    expect(writes).toEqual([
      { order_id: id, expected_version: 1, next_status: 'en_preparacion' },
      { order_id: id, expected_version: 2, next_status: 'entregado' },
    ])
    await page.getByRole('link', { name: 'Ver seguimiento', exact: true }).click()
    await expect(
      page.getByRole('heading', { name: 'Seguimiento del pedido', exact: true }),
    ).toBeVisible()
    await expect(page.locator('.order-status')).toHaveText('Estado actual: Entregado')
  })
}

test('US-18: cliente sin rol interno no entra aunque metadata indique owner', async ({ page }) => {
  const { reads, writes } = await setup(page, 'customer')
  await expect(page.getByRole('link', { name: 'Pedidos restaurante', exact: true })).toHaveCount(0)
  await page.goto('/restaurante/pedidos')
  await expect(page.getByRole('heading', { name: 'Acceso no permitido' })).toBeVisible()
  expect(reads).toEqual([])
  expect(writes).toEqual([])
})

test('D03: el reloj local no permite preparar antes; llegar al minuto diez tampoco cambia el estado automáticamente', async ({
  page,
}) => {
  await page.clock.install()
  const { state, writes } = await setup(page)
  state.ready = false
  await openPanel(page)
  await page.evaluate(() => {
    Date.now = () => 0
  })
  await expect(
    page.getByRole('button', { name: 'Iniciar preparación', exact: true }),
  ).toBeDisabled()
  await expect(
    page.getByText('No se puede iniciar la preparación hasta', { exact: false }),
  ).toBeVisible()
  state.ready = true
  await page.clock.runFor(5100)
  await expect(page.getByRole('button', { name: 'Iniciar preparación', exact: true })).toBeEnabled()
  expect(writes).toEqual([])
  await expect(page.locator('.restaurant-detail .order-status')).toHaveText(
    'Estado actual: Recibido',
  )
})

test('US-18: conflicto recarga cantidades y exige revisar antes de avanzar con la nueva versión', async ({
  page,
}) => {
  const { state, writes } = await setup(page)
  await openPanel(page)
  state.conflict = true
  await page.getByRole('button', { name: 'Iniciar preparación', exact: true }).click()
  await expect(page.getByText('Pollo tikka · 2')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Iniciar preparación', exact: true }),
  ).toBeDisabled()
  expect(writes).toHaveLength(1)
  await page.getByRole('button', { name: 'Revisar estado actualizado' }).click()
  await page.getByRole('button', { name: 'Iniciar preparación', exact: true }).click()
  await expect(page.locator('.restaurant-detail .order-status')).toHaveText(
    'Estado actual: En preparación',
  )
  expect(writes[1]?.expected_version).toBe(2)
})

test('US-18: respuesta perdida consulta el resultado y bloquea repetir sin revisar', async ({
  page,
}) => {
  const { state, writes } = await setup(page)
  await openPanel(page)
  state.lost = true
  await page.getByRole('button', { name: 'Iniciar preparación', exact: true }).click()
  await expect(page.locator('.restaurant-detail .order-status')).toHaveText(
    'Estado actual: En preparación',
  )
  await expect(page.getByRole('button', { name: 'Marcar entregado', exact: true })).toBeDisabled()
  expect(writes).toHaveLength(1)
  await page.getByRole('button', { name: 'Revisar estado actualizado' }).click()
  await page.getByRole('button', { name: 'Marcar entregado', exact: true }).click()
  await expect(page.locator('.restaurant-detail .order-status')).toHaveText(
    'Estado actual: Entregado',
  )
  expect(writes).toHaveLength(2)
})

test('US-18: filtros, paginación y vacío consultan las RPC correspondientes', async ({ page }) => {
  const { reads } = await setup(page)
  await page.getByRole('link', { name: 'Pedidos restaurante', exact: true }).click()
  await page.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('recibido')
  await page.getByRole('button', { name: 'Pedidos anteriores', exact: true }).click()
  await expect(page.getByText('No hay pedidos con este filtro.')).toBeVisible()
  expect(reads.at(-1)).toEqual({
    status: 'recibido',
    cursor: { confirmed_at: '2026-11-02T10:00:00Z', id },
    limit: 20,
  })
  await page.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('cancelado')
  await expect(page.getByText('No hay pedidos con este filtro.')).toBeVisible()
  expect(reads.at(-1)).toEqual({ status: 'cancelado', cursor: null, limit: 20 })
})

test('US-18: revocar acceso retira lista y detalle privados durante la sesión', async ({
  page,
}) => {
  await page.clock.install()
  const { state } = await setup(page)
  await openPanel(page)
  state.role = 'customer'
  await page.clock.runFor(5100)
  await expect(page.getByRole('alert')).toContainText('No tienes permiso')
  await expect(page.getByText('Calle del Everest 22')).toHaveCount(0)
  await expect(page.locator('.restaurant-order')).toHaveCount(0)
  expect(
    await page.evaluate(() =>
      Object.values(localStorage).some((value) => value.includes('Calle del Everest 22')),
    ),
  ).toBe(false)
})
