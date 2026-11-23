// PS del registro: navegador + Auth, correo, Data API y RPC reales en entorno desechable.
// US/CA en test/registro_ejecuciones/<ID>-v1.md; contrato docs/05_api_y_transacciones.md.
import { test, expect } from '@playwright/test'
import {
  account,
  product,
  order,
  login,
  register,
  activation,
  rpc,
  password,
  sql,
} from '../support/local'

test.beforeEach(() => {
  sql('delete from private.auth_rate_limits;')
})

test('PS-01-01 registro y correo de activación', async ({ page }) => {
  const user = await register(page)
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible()
  await page.goto(await activation(user.email))
  await expect(page.getByRole('heading', { name: 'Cuenta activada' })).toBeVisible()
  await page.goto('/login')
  await page.getByLabel('Usuario', { exact: true }).fill(user.username)
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('PS-01-02 cada obligatorio ausente impide registro', async ({ page }) => {
  for (const field of ['fullName', 'email', 'deliveryAddress', 'username', 'password']) {
    await register(page)
    await page.locator(`#${field}`).fill('')
    await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click()
    await expect(page.locator(`#${field}`)).toHaveAttribute('aria-invalid', 'true')
    await expect(page).toHaveURL(/\/registro$/)
  }
})

test('PS-02-01 enlace válido activa y permite acceso', async ({ page }) => {
  const user = await register(page)
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click()
  await expect(page).toHaveURL(/\/activacion$/)
  await page.goto(await activation(user.email))
  await expect(page.getByRole('heading', { name: 'Cuenta activada' })).toBeVisible()
  await page.goto('/login')
  await page.getByLabel('Usuario', { exact: true }).fill(user.username)
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('PS-02-02 enlace inválido y reutilizado muestran error', async ({ page }) => {
  const user = await register(page)
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click()
  await expect(page).toHaveURL(/\/activacion$/)
  const link = await activation(user.email)
  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Cuenta activada' })).toBeVisible()
  for (const invalid of [link, '/auth/callback?token_hash=invalido&type=signup']) {
    await page.goto(invalid)
    await expect(page.getByRole('heading', { name: 'Enlace no válido' })).toBeVisible()
  }
})

test('PS-03-01 acceso con contraseña correcta y rechazo de incorrecta', async ({ page }) => {
  const user = await account()
  await login(page, user, 'incorrecta')
  await expect(page.getByRole('alert')).toContainText('Usuario o contraseña incorrectos')
  await login(page, user)
})

test('PS-04-01 alta válida en categoría y rechazo de incompleta', async ({ page }) => {
  const owner = await account(true)
  const existing = await product(owner)
  await login(page, owner)
  await page.goto('/restaurante/carta/nuevo')
  const name = `${existing.name} nuevo`
  await page.getByLabel('Nombre', { exact: true }).fill(name)
  await page.getByLabel('Categoría', { exact: true }).selectOption(existing.category_id)
  await page.getByLabel('Descripción', { exact: true }).fill('Descripción nueva')
  await page.getByLabel('Precio (€)', { exact: true }).fill('12,50')
  await page.getByRole('button', { name: 'Crear producto', exact: true }).click()
  await expect(page).toHaveURL(/\/restaurante\/carta$/)
  const visitor = await page.context().browser()!.newContext()
  try {
    const publicPage = await visitor.newPage()
    await publicPage.goto(`http://localhost:3100/carta/${existing.category_id}`)
    await expect(publicPage.getByRole('link', { name, exact: true })).toBeVisible()
  } finally {
    await visitor.close()
  }
  await page.goto('/restaurante/carta/nuevo')
  await page.getByRole('button', { name: 'Crear producto', exact: true }).click()
  await expect(page.locator('#name')).toHaveAttribute('aria-invalid', 'true')
})

test('PS-05-01 edición visible en carta pública', async ({ page }) => {
  const owner = await account(true),
    item = await product(owner)
  await login(page, owner)
  await page.goto(`/restaurante/carta/${item.id}/editar`)
  await expect(page.getByLabel('Descripción', { exact: true })).toHaveValue(item.description)
  await page.getByLabel('Descripción', { exact: true }).fill('Descripción modificada')
  await page.getByLabel('Precio (€)', { exact: true }).fill('15')
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page).toHaveURL(/\/restaurante\/carta$/)
  await page.goto(`/carta/${item.category_id}`)
  const row = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: item.name, exact: true }) })
  await expect(row).toContainText('Descripción modificada')
  await expect(row).toContainText('15,00')
})

test('PS-06-01 baja oculta producto al cliente', async ({ page }) => {
  const owner = await account(true),
    item = await product(owner)
  await login(page, owner)
  await page.goto('/restaurante/carta')
  await page.getByRole('button', { name: `Retirar ${item.name}`, exact: true }).click()
  await page.getByRole('button', { name: 'Sí, retirar producto', exact: true }).click()
  await expect(page.getByText('Producto retirado de la carta.', { exact: true })).toBeVisible()
  const client = await account()
  const { data, error } = await client.client.from('products').select('id').eq('id', item.id)
  expect(error).toBeNull()
  expect(data).toEqual([])
  await page.goto(`/carta/${item.category_id}`)
  await expect(page.getByRole('link', { name: item.name, exact: true })).toHaveCount(0)
})

test('PS-10-01 muestra categorías de la carta', async ({ page }) => {
  const owner = await account(true),
    item = await product(owner)
  const { data, error } = await owner.client
    .from('categories')
    .select('name')
    .eq('id', item.category_id)
    .single()
  expect(error).toBeNull()
  await page.goto('/')
  await expect(
    page.getByRole('link', { name: `Ver categoría ${data!.name}`, exact: true }),
  ).toBeVisible()
})

test('PS-11-01 categoría muestra activos nombre precio y oculta inactivos', async ({ page }) => {
  const owner = await account(true),
    active = await product(owner),
    retired = await product(owner, false)
  await page.goto(`/carta/${active.category_id}`)
  const row = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: active.name, exact: true }) })
  await expect(row).toContainText('12,50')
  await expect(page.getByRole('link', { name: retired.name, exact: true })).toHaveCount(0)
})

test('PS-12-01 ficha muestra nombre descripción y precio', async ({ page }) => {
  const owner = await account(true),
    item = await product(owner)
  await page.goto(`/platos/${item.id}`)
  await expect(page.getByRole('heading', { name: item.name, exact: true })).toBeVisible()
  await expect(page.locator('.product-description')).toHaveText(item.description)
  await expect(page.locator('.detail-price')).toContainText('12,50')
})

async function cart(page: import('@playwright/test').Page) {
  const owner = await account(true),
    customer = await account()
  const items = [await product(owner), await product(owner)]
  await login(page, customer)
  for (const item of items) {
    await page.getByRole('navigation').getByRole('link', { name: 'Carta', exact: true }).click()
    await page.locator(`a[href="/carta/${item.category_id}"]`).click()
    await page.getByRole('link', { name: item.name, exact: true }).click()
    await page.getByRole('spinbutton').fill('2')
    await page.getByRole('button', { name: 'Añadir al carrito', exact: true }).click()
    await expect(page.getByText('Producto añadido al carrito.', { exact: true })).toBeVisible()
  }
  await page.getByRole('link', { name: 'Ver carrito', exact: true }).click()
  await expect(page.locator('.cart-total')).toContainText('50,00')
  return items
}

test('PS-15-01 añade platos y total coincide con suma', async ({ page }) => {
  const items = await cart(page)
  for (const item of items)
    await expect(page.locator('.cart-row').filter({ hasText: item.name })).toContainText('25,00')
})

test('PS-16-01 resumen con productos cantidades y total', async ({ page }) => {
  const items = await cart(page)
  for (const item of items) {
    const row = page.locator('.cart-row').filter({ hasText: item.name })
    await expect(row.getByRole('spinbutton')).toHaveValue('2')
    await expect(row).toContainText('12,50')
  }
})

test('PS-17-01 modifica y cancela antes de diez minutos sin coste', async ({ page }) => {
  const owner = await account(true),
    customer = await account(),
    item = await product(owner)
  const purchase = await order(customer, item.id)
  await login(page, customer)
  await page.goto(`/pedidos/${purchase.id}/cambios`)
  await page.locator('.order-editor .cart-row').getByRole('spinbutton').fill('3')
  await page.getByRole('button', { name: 'Revisar presupuesto', exact: true }).click()
  await expect(page.locator('.edit-quote')).toContainText('37,50')
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect
    .poll(
      async () => (await rpc(customer, 'get_order_detail', { order_id: purchase.id })).total_cents,
    )
    .toBe(3750)
  await page.goto(`/pedidos/${purchase.id}/cambios`)
  await page.getByRole('button', { name: 'Cancelar pedido', exact: true }).click()
  await page.getByRole('button', { name: 'Sí, cancelar pedido', exact: true }).click()
  await expect
    .poll(async () => (await rpc(customer, 'get_order_detail', { order_id: purchase.id })).status)
    .toBe('cancelado')
})

test('PS-17-02 deniega modificación y cancelación después de diez minutos', async ({ page }) => {
  const owner = await account(true),
    customer = await account(),
    item = await product(owner)
  const purchase = await order(customer, item.id, true)
  await login(page, customer)
  await page.goto(`/pedidos/${purchase.id}/cambios`)
  await expect(page.getByRole('button', { name: 'Cancelar pedido', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Guardar cambios', exact: true })).toBeDisabled()
  await expect(
    page.getByText('Ha terminado el plazo de diez minutos.', { exact: true }),
  ).toBeVisible()
  for (const [name, args] of [
    ['cancel_order', { order_id: purchase.id, expected_version: purchase.version }],
    [
      'modify_order',
      {
        order_id: purchase.id,
        expected_version: purchase.version,
        items: [{ product_id: item.id, quantity: 3 }],
        quote_fingerprint: 'a'.repeat(64),
      },
    ],
  ] as const) {
    const result = await customer.client.rpc(name, args)
    expect(result.error).toBeNull()
    expect(result.data.error.code).toBe('EDIT_WINDOW_EXPIRED')
  }
})

test('PS-18-01 restaurante muestra pedido detalle importe y datos del cliente', async ({
  page,
}) => {
  const owner = await account(true),
    customer = await account(),
    item = await product(owner)
  const purchase = await order(customer, item.id)
  await login(page, owner)
  await page.goto('/restaurante/pedidos')
  await page
    .getByRole('button', { name: `Ver detalle de pedido ${purchase.id}`, exact: true })
    .click()
  const detail = page.locator('#restaurant-order-detail')
  for (const text of [customer.username, 'Calle de prueba 1', item.name, '25,00'])
    await expect(detail).toContainText(text)
})

test('PS-18-02 preparación visible al cliente y entrega final', async ({ page, browser }) => {
  const owner = await account(true),
    customer = await account(),
    item = await product(owner)
  const purchase = await order(customer, item.id, true)
  await login(page, owner)
  await page.goto('/restaurante/pedidos')
  await page
    .getByRole('button', { name: `Ver detalle de pedido ${purchase.id}`, exact: true })
    .click()
  await page.getByRole('button', { name: 'Iniciar preparación', exact: true }).click()
  await expect(page.locator('#restaurant-order-detail .order-status')).toContainText(
    'En preparación',
  )
  const context = await browser.newContext()
  try {
    const client = await context.newPage()
    await login(client, customer)
    await client.goto(`/pedidos/${purchase.id}`)
    await expect(client.locator('.order-status')).toContainText('En preparación')
    await page.getByRole('button', { name: 'Marcar entregado', exact: true }).click()
    await expect(page.locator('#restaurant-order-detail')).toContainText(
      'no admite más cambios de estado',
    )
    await client.reload()
    await expect(client.locator('.order-status')).toContainText('Entregado')
  } finally {
    await context.close()
  }
})

test('PS-19-01 consulta estado actual antes y después del cambio', async ({ page }) => {
  const owner = await account(true),
    customer = await account(),
    item = await product(owner)
  const purchase = await order(customer, item.id, true)
  await login(page, customer)
  await page.goto(`/pedidos/${purchase.id}`)
  await expect(page.locator('.order-status')).toContainText('Recibido')
  await rpc(owner, 'set_order_status', {
    order_id: purchase.id,
    expected_version: purchase.version,
    next_status: 'en_preparacion',
  })
  await page.reload()
  await expect(page.locator('.order-status')).toContainText('En preparación')
})
