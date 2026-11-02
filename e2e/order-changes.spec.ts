import { test, expect, type Page } from '@playwright/test'
import { fixtures, login, pollo, bebida, user } from './fixtures/shop'
const id = '00000000-0000-4000-8000-000000000100'
interface Selection {
  product_id: string
  quantity: number
}
function item(input: Selection, price?: number) {
  return {
    ...input,
    id: input.product_id,
    product_name_snapshot: input.product_id === pollo.id ? pollo.name : bebida.name,
    category_name_snapshot: 'Tandoori',
    unit_price_cents: price ?? (input.product_id === pollo.id ? 1250 : 300),
    subtotal_cents: input.quantity * (price ?? (input.product_id === pollo.id ? 1250 : 300)),
  }
}
async function setup(page: Page) {
  await fixtures(page)
  const confirmed = new Date(Date.now() - 60000).toISOString()
  const until = new Date(Date.parse(confirmed) + 600000).toISOString()
  let order = {
    id,
    customer_id: user.id,
    status: 'recibido',
    version: 1,
    confirmed_at: confirmed,
    editable_until: until,
    can_modify: true,
    can_cancel: true,
    total_cents: 2500,
    customer_name_snapshot: 'Ana',
    delivery_address_snapshot: 'Calle Himalaya 1',
    items: [item({ product_id: pollo.id, quantity: 2 })],
    events: [],
  }
  const state = {
    retired: false,
    conflict: false,
    changed: false,
    lost: false,
    denied: false,
    expired: false,
  }
  const writes: { path: string; body: Record<string, unknown> }[] = []
  await page.route('**/rest/v1/products?**', (route) => {
    const url = new URL(route.request().url())
    const products = [{ ...pollo, price_cents: 9999 }, bebida].filter(
      (product) => product.id !== pollo.id || !state.retired,
    )
    const filter = url.searchParams.get('id')
    return route.fulfill({
      json: products.filter((product) => !filter || filter.includes(product.id)),
    })
  })
  await page.route('**/rest/v1/rpc/get_order_detail', (route) =>
    route.fulfill({
      json: {
        data: state.denied
          ? null
          : {
              ...order,
              can_modify: !state.expired && order.status === 'recibido',
              can_cancel: !state.expired && order.status === 'recibido',
              editable_until: state.expired ? new Date(Date.now()).toISOString() : until,
            },
        error: state.denied ? { code: 'NOT_FOUND' } : null,
        server_now: new Date().toISOString(),
      },
    }),
  )
  function quote(items: Selection[], extra = false) {
    const lines = items.map((input) => ({
      ...item(input, input.product_id === pollo.id ? (extra ? 1300 : 1250) : 300),
      product_version: input.product_id === pollo.id ? null : 1,
    }))
    return {
      order_id: id,
      expected_version: order.version,
      editable_until: until,
      lines,
      total_cents: lines.reduce((sum, line) => sum + line.subtotal_cents, 0),
      customer_name_snapshot: 'Ana',
      delivery_address_snapshot: 'Calle Himalaya 1',
      quote_fingerprint: (extra ? 'b' : 'a').repeat(64),
    }
  }
  await page.route('**/rest/v1/rpc/quote_order_edit', (route) => {
    const body = route.request().postDataJSON()
    return route.fulfill({
      json: { data: quote(body.items), error: null, server_now: new Date().toISOString() },
    })
  })
  await page.route('**/rest/v1/rpc/modify_order', async (route) => {
    const body = route.request().postDataJSON()
    writes.push({ path: 'modify', body })
    if (state.expired)
      return route.fulfill({
        json: {
          data: null,
          error: { code: 'EDIT_WINDOW_EXPIRED' },
          server_now: new Date().toISOString(),
        },
      })
    if (state.conflict) {
      state.conflict = false
      order = { ...order, version: order.version + 1 }
      return route.fulfill({
        json: {
          data: null,
          error: { code: 'VERSION_CONFLICT' },
          server_now: new Date().toISOString(),
        },
      })
    }
    if (state.changed) {
      state.changed = false
      return route.fulfill({
        json: {
          data: null,
          error: { code: 'QUOTE_CHANGED', quote: quote(body.items, true) },
          server_now: new Date().toISOString(),
        },
      })
    }
    const lines = (body.items as Selection[]).map((input) =>
      item(
        input,
        input.product_id === pollo.id && body.quote_fingerprint === 'b'.repeat(64)
          ? 1300
          : undefined,
      ),
    )
    order = {
      ...order,
      version: order.version + 1,
      items: lines,
      total_cents: lines.reduce((sum, line) => sum + line.subtotal_cents, 0),
    }
    if (state.lost) {
      state.lost = false
      await route.abort('failed')
      return
    }
    return route.fulfill({
      json: { data: order, error: null, server_now: new Date().toISOString() },
    })
  })
  await page.route('**/rest/v1/rpc/cancel_order', (route) => {
    const body = route.request().postDataJSON()
    writes.push({ path: 'cancel', body })
    order = {
      ...order,
      status: 'cancelado',
      version: order.version + 1,
      can_cancel: false,
      can_modify: false,
    }
    return route.fulfill({
      json: { data: order, error: null, server_now: new Date().toISOString() },
    })
  })
  await login(page)
  await page.goto(`/pedidos/${id}/cambios`)
  await expect(page.getByRole('button', { name: 'Revisar presupuesto', exact: true })).toBeEnabled()
  return { state, writes, confirmed }
}

test('US-17: añade y reduce líneas; el presupuesto conserva precios históricos y guardar preserva confirmación', async ({
  page,
}) => {
  const { writes } = await setup(page)
  await page.getByRole('spinbutton', { name: 'Cantidad de Pollo tikka' }).fill('1')
  await page.getByRole('spinbutton', { name: 'Cantidad de Pollo tikka' }).press('Tab')
  await page
    .getByRole('combobox', { name: 'Categoría', exact: true })
    .selectOption(pollo.category_id)
  await page.getByRole('combobox', { name: 'Producto', exact: true }).selectOption(bebida.id)
  await page.getByRole('button', { name: 'Añadir a la propuesta' }).click()
  await page.getByRole('button', { name: 'Revisar presupuesto', exact: true }).click()
  await expect(page.getByText('Nuevo total: 15,50 €')).toBeVisible()
  await expect(page.locator('.edit-quote')).toContainText('12,50 € por unidad')
  await page.screenshot({ path: test.info().outputPath('cambios.png'), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page.getByText('Cambios guardados.', { exact: true })).toBeVisible()
  expect(writes[0]).toEqual({
    path: 'modify',
    body: {
      order_id: id,
      expected_version: 1,
      items: [
        { product_id: pollo.id, quantity: 1 },
        { product_id: bebida.id, quantity: 1 },
      ],
      quote_fingerprint: 'a'.repeat(64),
    },
  })
})

test('US-17: cancelar pide confirmación de intención y termina en cancelado', async ({ page }) => {
  const { writes } = await setup(page)
  await page.getByRole('button', { name: 'Cancelar pedido', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(writes).toEqual([])
  await page.getByRole('button', { name: 'Sí, cancelar pedido', exact: true }).click()
  await expect(page.getByText('Pedido cancelado.', { exact: true })).toBeVisible()
  expect(writes[0]).toEqual({ path: 'cancel', body: { order_id: id, expected_version: 1 } })
  await expect(page.getByRole('button', { name: 'Cancelar pedido', exact: true })).toBeDisabled()
})

test('US-17: conflicto conserva propuesta y exige revisión antes de obtener otro presupuesto', async ({
  page,
}) => {
  const { state, writes } = await setup(page)
  await page.getByRole('spinbutton', { name: 'Cantidad de Pollo tikka' }).fill('1')
  await page.getByRole('spinbutton', { name: 'Cantidad de Pollo tikka' }).press('Tab')
  await page.getByRole('button', { name: 'Revisar presupuesto', exact: true }).click()
  state.conflict = true
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Revisar propuesta con la versión actual' }),
  ).toBeEnabled()
  await expect(page.getByRole('spinbutton', { name: 'Cantidad de Pollo tikka' })).toHaveValue('1')
  await expect(page.getByRole('button', { name: 'Guardar cambios', exact: true })).toBeDisabled()
  expect(writes).toHaveLength(1)
  await page.getByRole('button', { name: 'Revisar propuesta con la versión actual' }).click()
  await page.getByRole('button', { name: 'Revisar presupuesto', exact: true }).click()
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page.getByText('Cambios guardados.', { exact: true })).toBeVisible()
  expect(writes[1]?.body.expected_version).toBe(2)
})

test('US-17: retirada limita aumento y el minuto diez exacto bloquea acciones aunque cambie Date.now', async ({
  page,
}) => {
  await page.clock.install()
  const { state, writes } = await setup(page)
  state.retired = true
  await page.clock.runFor(5100)
  await expect(
    page.getByRole('button', { name: 'Aumentar cantidad de Pollo tikka' }),
  ).toBeDisabled()
  await page.evaluate(() => {
    Date.now = () => 0
  })
  state.expired = true
  await page.clock.runFor(5100)
  await expect(
    page.getByText('Ha terminado el plazo de diez minutos.', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Guardar cambios', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Cancelar pedido', exact: true })).toBeDisabled()
  expect(writes).toEqual([])
})

test('US-17: presupuesto cambiado requiere guardar de nuevo y respuesta perdida recarga sin repetir', async ({
  page,
}) => {
  const { state, writes } = await setup(page)
  await page.getByRole('button', { name: 'Revisar presupuesto', exact: true }).click()
  state.changed = true
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page.getByText('Nuevo total: 26,00 €')).toBeVisible()
  expect(writes).toHaveLength(1)
  state.lost = true
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('no repetiremos')
  expect(writes).toHaveLength(2)
  await expect(page.getByRole('button', { name: 'Guardar cambios', exact: true })).toBeDisabled()
})

test('US-17: al perder acceso desaparecen pedido y propuesta privados', async ({ page }) => {
  await page.clock.install()
  const { state } = await setup(page)
  state.denied = true
  await page.clock.runFor(5100)
  await expect(page.getByRole('alert')).toContainText('Pedido no encontrado')
  await expect(page.locator('.change-summary')).toHaveCount(0)
  await expect(page.locator('.order-editor')).toHaveCount(0)
})
