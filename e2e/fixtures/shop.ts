import { expect, type Page } from '@playwright/test'
export const category = {
  id: '00000000-0000-4000-8000-000000000010',
  name: 'Tandoori',
  slug: 'tandoori',
  sort_order: 30,
}
export const pollo = {
  id: '00000000-0000-4000-8000-000000000020',
  category_id: category.id,
  name: 'Pollo tikka',
  description: 'Marinado con especias.',
  price_cents: 1250,
  version: 1,
  is_active: true,
}
export const bebida = {
  ...pollo,
  id: '00000000-0000-4000-8000-000000000021',
  name: 'Lassi',
  price_cents: 300,
}
export const user = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'test@example.test',
  email_confirmed_at: '2026-10-27T10:00:00Z',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-10-27T10:00:00Z',
}
export function session() {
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
export async function fixtures(page: Page) {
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
export async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Usuario', { exact: true }).fill('ana_1')
  await page.getByLabel('Contraseña', { exact: true }).fill('123456')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page.getByText('Has iniciado sesión correctamente.')).toBeVisible()
}
export async function add(page: Page, id = pollo.id, quantity = '1') {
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
