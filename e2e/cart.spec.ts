import { test, expect, type Page } from '@playwright/test'
const category = {
  id: '00000000-0000-4000-8000-000000000010',
  name: 'Tandoori',
  slug: 'tandoori',
  sort_order: 30,
}
const pollo = {
  id: '00000000-0000-4000-8000-000000000020',
  category_id: category.id,
  name: 'Pollo tikka',
  description: 'Marinado con especias.',
  price_cents: 1250,
  version: 1,
  is_active: true,
}
const bebida = {
  ...pollo,
  id: '00000000-0000-4000-8000-000000000021',
  name: 'Lassi',
  price_cents: 300,
}
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'test@example.test',
  email_confirmed_at: '2026-10-27T10:00:00Z',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-10-27T10:00:00Z',
}
function session() {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const encode = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64url')
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp, aud: 'authenticated' })}.test`,
    refresh_token: 'fixture-refresh',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    user,
  }
}
interface Selection {
  product_id: string
  quantity: number
}
async function fixtures(page: Page) {
  const requests: Selection[][] = []
  const state = { fail: false, retired: false, price: 1400 }
  await page.route('http://127.0.0.1:54321/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (path.endsWith('/login-username'))
      return route.fulfill({ json: { data: { session: session() }, error: null } })
    if (path.endsWith('/user')) return route.fulfill({ json: user })
    if (path.endsWith('/my_roles'))
      return route.fulfill({ json: { data: { roles: ['customer'] }, error: null } })
    if (path.endsWith('/logout')) return route.fulfill({ status: 204 })
    if (path.endsWith('/categories')) return route.fulfill({ json: [category] })
    if (path.endsWith('/products')) {
      const selection = [pollo, bebida].filter(
        (product) =>
          !url.searchParams.has('id') || url.searchParams.get('id') === `eq.${product.id}`,
      )
      return route.fulfill({ json: selection })
    }
    if (path.endsWith('/quote_order')) {
      const body = route.request().postDataJSON()
      requests.push(body.items)
      if (state.fail) return route.fulfill({ status: 400, json: { message: 'SQL_PRIVATE_ERROR' } })
      if (state.retired)
        return route.fulfill({ json: { data: null, error: { code: 'PRODUCT_UNAVAILABLE' } } })
      const lines = (body.items as Selection[]).map((item) => {
        const product = item.product_id === pollo.id ? pollo : bebida
        const price = item.product_id === pollo.id ? state.price : 300
        return {
          ...item,
          product_name_snapshot: product.name,
          category_name_snapshot: 'Tandoori',
          unit_price_cents: price,
          product_version: 2,
          subtotal_cents: price * item.quantity,
        }
      })
      return route.fulfill({
        json: {
          data: {
            lines,
            total_cents: lines.reduce((sum, line) => sum + line.subtotal_cents, 0),
            customer_name_snapshot: 'Ana',
            delivery_address_snapshot: 'Calle Himalaya 1',
            quote_fingerprint: state.price.toString(16).padStart(64, '0'),
          },
          error: null,
          server_now: new Date().toISOString(),
        },
      })
    }
    return route.fulfill({ status: 400, json: {} })
  })
  return { requests, state }
}
async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Usuario', { exact: true }).fill('ana_1')
  await page.getByLabel('Contraseña', { exact: true }).fill('123456')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page.getByText('Has iniciado sesión correctamente.')).toBeVisible()
}
async function add(page: Page, id = pollo.id, quantity = '1') {
  // Navegar por el router conserva el carrito en memoria.
  await page
    .getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('link', { name: 'Carta', exact: true })
    .click()
  await page.getByRole('link', { name: 'Ver categoría Tandoori' }).click()
  await page
    .getByRole('link', { name: id === pollo.id ? 'Pollo tikka' : 'Lassi', exact: true })
    .click()
  await page.getByRole('spinbutton').fill(quantity)
  await page.getByRole('spinbutton').press('Tab')
  await page.getByRole('button', { name: 'Añadir al carrito', exact: true }).click()
  await expect(page.getByText('Producto añadido al carrito.')).toBeVisible()
}

test('US-15: visitante debe iniciar sesión y no incorpora productos', async ({ page }) => {
  const { requests } = await fixtures(page)
  await page.goto(`/platos/${pollo.id}`)
  await page.getByRole('button', { name: 'Añadir al carrito' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.goto('/carrito')
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible()
  expect(requests).toEqual([])
})

test('US-15/16: combina productos, edita cantidades y usa importes del servidor', async ({
  page,
}) => {
  const { requests } = await fixtures(page)
  await login(page)
  await add(page, pollo.id, '2')
  await add(page)
  await add(page, bebida.id)
  await page.getByRole('link', { name: 'Carrito (4)', exact: true }).click()
  await expect(page.locator('.cart-total')).toContainText('45,00 €')
  await expect(page.getByText('Calle Himalaya 1')).toBeVisible()
  await expect(page.locator('.cart-row')).toHaveCount(2)
  await page.getByRole('spinbutton', { name: 'Cantidad de Pollo tikka' }).fill('4')
  await page.getByRole('spinbutton', { name: 'Cantidad de Pollo tikka' }).press('Tab')
  await expect(page.locator('.cart-total')).toContainText('59,00 €')
  expect(requests.at(-1)).toEqual([
    { product_id: pollo.id, quantity: 4 },
    { product_id: bebida.id, quantity: 1 },
  ])
  await page.screenshot({ path: test.info().outputPath('carrito.png'), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Quitar Lassi', exact: true }).click()
  await expect(page.locator('.cart-total')).toContainText('56,00 €')
  await page.getByRole('button', { name: 'Quitar Pollo tikka', exact: true }).click()
  await expect(page.getByText('Tu carrito está vacío.')).toBeVisible()
})

test('US-16: fallo de presupuesto conserva selección y permite reintento; producto retirado no conserva total', async ({
  page,
}) => {
  const { state } = await fixtures(page)
  await login(page)
  await add(page)
  state.fail = true
  await page.getByRole('link', { name: 'Ver carrito', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('No se ha podido obtener el presupuesto')
  await expect(page.locator('.cart-row')).toHaveCount(1)
  await expect(page.locator('.cart-total')).toHaveCount(0)
  state.fail = false
  await page.getByRole('button', { name: 'Reintentar presupuesto' }).click()
  await expect(page.locator('.cart-total')).toContainText('14,00 €')
  state.retired = true
  await page.getByRole('button', { name: 'Actualizar presupuesto' }).click()
  await expect(page.getByRole('alert')).toContainText('ya no está disponible')
  await expect(page.locator('.cart-total')).toHaveCount(0)
})

test('D07: cerrar sesión y volver a entrar no recupera carrito ni dirección', async ({ page }) => {
  await fixtures(page)
  await login(page)
  await add(page)
  await page.getByRole('link', { name: 'Ver carrito', exact: true }).click()
  await expect(page.getByText('Calle Himalaya 1')).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click()
  await expect(page.getByText('Calle Himalaya 1')).toHaveCount(0)
  await login(page)
  await page.getByRole('link', { name: 'Carrito (0)', exact: true }).click()
  await expect(page.getByText('Tu carrito está vacío.')).toBeVisible()
  expect(
    await page.evaluate(() =>
      Object.values(localStorage).some(
        (value) => value.includes('Calle Himalaya 1') || value.includes('Pollo tikka'),
      ),
    ),
  ).toBe(false)
})
