import { expect, test, type Page } from '@playwright/test'
import { fixtures, login, add, pollo, bebida, user } from './fixtures/shop'
const orderId = '00000000-0000-4000-8000-000000000100'
interface Request {
  items: { product_id: string; quantity: number }[]
  quote_fingerprint: string
  idempotency_key: string
}
function detail(request: Request, price = 1400) {
  const items = request.items.map((item) => ({
    ...item,
    id: item.product_id,
    product_name_snapshot: item.product_id === pollo.id ? pollo.name : bebida.name,
    category_name_snapshot: 'Tandoori',
    unit_price_cents: item.product_id === pollo.id ? price : 300,
    subtotal_cents: item.quantity * (item.product_id === pollo.id ? price : 300),
  }))
  return {
    id: orderId,
    customer_id: user.id,
    status: 'recibido',
    confirmed_at: '2026-11-02T10:00:00Z',
    version: 1,
    editable_until: '2026-11-02T10:10:00Z',
    can_modify: false,
    can_cancel: false,
    customer_name_snapshot: 'Ana',
    delivery_address_snapshot: 'Calle Himalaya 1',
    total_cents: items.reduce((sum, item) => sum + item.subtotal_cents, 0),
    items,
    events: [],
  }
}
async function backend(page: Page, mode: 'success' | 'lost' | 'changed' = 'success') {
  const base = await fixtures(page)
  const requests: Request[] = []
  let order = detail({
    items: [{ product_id: pollo.id, quantity: 1 }],
    quote_fingerprint: '',
    idempotency_key: '',
  })
  const state = { status: 'recibido', denied: false, failRead: false, httpDenied: false }
  await page.route('**/rest/v1/rpc/confirm_order', async (route) => {
    const request = route.request().postDataJSON() as Request
    requests.push(request)
    if (mode === 'lost' && requests.length === 1) {
      order = detail(request)
      await route.abort('failed')
      return
    }
    if (mode === 'changed' && requests.length === 1) {
      base.state.price = 1500
      const replacement = {
        lines: request.items.map((item) => ({
          ...item,
          product_name_snapshot: 'Pollo tikka',
          category_name_snapshot: 'Tandoori',
          unit_price_cents: 1500,
          product_version: 3,
          subtotal_cents: item.quantity * 1500,
        })),
        total_cents: request.items.reduce((sum, item) => sum + item.quantity * 1500, 0),
        customer_name_snapshot: 'Ana',
        delivery_address_snapshot: 'Calle Himalaya 1',
        quote_fingerprint: 'b'.repeat(64),
      }
      await route.fulfill({
        json: {
          data: null,
          error: { code: 'QUOTE_CHANGED', quote: replacement },
          server_now: new Date().toISOString(),
        },
      })
      return
    }
    if (mode !== 'lost') order = detail(request, base.state.price)
    await route.fulfill({
      json: { data: order, error: null, server_now: new Date().toISOString() },
    })
  })
  await page.route('**/rest/v1/rpc/get_order_detail', (route) =>
    route.fulfill(
      state.httpDenied
        ? { status: 401, json: { code: 'PGRST301' } }
        : state.failRead
          ? { status: 400, json: {} }
          : {
              json: {
                data: state.denied ? null : { ...order, status: state.status },
                error: state.denied ? { code: 'NOT_FOUND' } : null,
                server_now: new Date().toISOString(),
              },
            },
    ),
  )
  const cursors: unknown[] = []
  await page.route('**/rest/v1/rpc/list_my_orders', (route) => {
    const body = route.request().postDataJSON()
    cursors.push(body)
    const older = {
      ...order,
      id: '00000000-0000-4000-8000-000000000099',
      confirmed_at: '2026-11-01T10:00:00Z',
    }
    return route.fulfill({
      json: {
        data: {
          orders: [body.cursor ? older : order],
          next_cursor: body.cursor ? null : { confirmed_at: order.confirmed_at, id: order.id },
        },
        error: null,
        server_now: new Date().toISOString(),
      },
    })
  })
  return { ...base, requests, state, cursors }
}
async function readyCart(page: Page) {
  await login(page)
  await add(page)
  await page.getByRole('link', { name: 'Ver carrito', exact: true }).click()
  await expect(page.locator('.cart-total')).toContainText('14,00 €')
}

test('US-16: confirma una vez, vacía carrito y abre seguimiento con snapshots', async ({
  page,
}) => {
  const { requests } = await backend(page)
  await readyCart(page)
  await page.getByRole('button', { name: 'Confirmar pedido', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/pedidos/${orderId}$`))
  await expect(page.getByRole('heading', { name: 'Seguimiento del pedido' })).toBeVisible()
  await expect(page.getByText('Calle Himalaya 1')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Carrito (0)' })).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(Object.keys(requests[0]!).sort()).toEqual([
    'idempotency_key',
    'items',
    'quote_fingerprint',
  ])
  expect(requests[0]!.items).toEqual([{ product_id: pollo.id, quantity: 1 }])
  await page.screenshot({ path: test.info().outputPath('seguimiento.png'), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('US-16: respuesta perdida conserva petición y clave incluso tras navegar', async ({
  page,
}) => {
  const { requests } = await backend(page, 'lost')
  await readyCart(page)
  await page.getByRole('button', { name: 'Confirmar pedido', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Reintentar confirmación' })).toBeEnabled()
  await expect(page.getByRole('spinbutton')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Quitar Pollo tikka' })).toBeDisabled()
  await page
    .getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('link', { name: 'Mis pedidos' })
    .click()
  await expect(page.getByRole('heading', { name: 'Mis pedidos' })).toBeVisible()
  await page.getByRole('link', { name: 'Carrito (1)' }).click()
  await page.getByRole('button', { name: 'Reintentar confirmación' }).click()
  await expect(page).toHaveURL(new RegExp(`/pedidos/${orderId}$`))
  expect(requests).toHaveLength(2)
  expect(requests[1]).toEqual(requests[0])
})

test('US-16: presupuesto cambiado exige un segundo clic con otra clave', async ({ page }) => {
  const { requests } = await backend(page, 'changed')
  await readyCart(page)
  await page.getByRole('button', { name: 'Confirmar pedido', exact: true }).click()
  await expect(page.locator('.cart-total')).toContainText('15,00 €')
  await expect(
    page.getByText('El presupuesto ha cambiado. Revisa el nuevo importe y confirma de nuevo.'),
  ).toBeVisible()
  expect(requests).toHaveLength(1)
  await page.getByRole('button', { name: 'Confirmar pedido', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/pedidos/${orderId}$`))
  expect(requests).toHaveLength(2)
  expect(requests[1]!.idempotency_key).not.toBe(requests[0]!.idempotency_key)
})

test('US-19/D12: refresca estado persistido, muestra fallo de red y elimina datos si se deniega acceso', async ({
  page,
}) => {
  const { state } = await backend(page)
  await page.clock.install()
  await login(page)
  await page.goto(`/pedidos/${orderId}`)
  await expect(page.locator('.order-status')).toHaveText('Estado actual: Recibido')
  state.status = 'en_preparacion'
  await page.clock.runFor(5100)
  await expect(page.locator('.order-status')).toHaveText('Estado actual: En preparación')
  state.status = 'cancelado'
  await page.clock.runFor(5100)
  await expect(page.locator('.order-status')).toHaveText('Estado actual: Cancelado')
  await expect(page.locator('.order-progress')).toHaveCount(0)
  state.failRead = true
  await page.clock.runFor(5100)
  await expect(page.getByRole('alert')).toContainText('desactualizados')
  state.failRead = false
  state.denied = true
  await page.clock.runFor(5100)
  await expect(page.getByRole('alert')).toContainText('Pedido no encontrado')
  await expect(page.getByText('Calle Himalaya 1')).toHaveCount(0)
})

test('US-19: lista propia paginada y rechazo de enlace ajeno o inexistente', async ({ page }) => {
  const { state, cursors } = await backend(page)
  await login(page)
  await page.getByRole('link', { name: 'Mis pedidos', exact: true }).click()
  await page.getByRole('button', { name: 'Pedidos anteriores' }).click()
  await expect(page.getByText('1 nov 2026', { exact: false })).toBeVisible()
  expect(cursors.at(-1)).toEqual({
    cursor: { confirmed_at: '2026-11-02T10:00:00Z', id: orderId },
    limit: 20,
  })
  state.denied = true
  await page.goto(`/pedidos/${orderId}`)
  await expect(page.getByRole('alert')).toContainText('Pedido no encontrado')
  await expect(page.locator('.delivery-details')).toHaveCount(0)
})

test('US-19: un rechazo HTTP de sesión retira inmediatamente el detalle anterior', async ({
  page,
}) => {
  const { state } = await backend(page)
  await page.clock.install()
  await login(page)
  await page.goto(`/pedidos/${orderId}`)
  await expect(page.getByText('Calle Himalaya 1')).toBeVisible()
  state.httpDenied = true
  await page.clock.runFor(5100)
  await expect(page.getByRole('alert')).toContainText('Tu sesión ha caducado')
  await expect(page.locator('.delivery-details')).toHaveCount(0)
})
