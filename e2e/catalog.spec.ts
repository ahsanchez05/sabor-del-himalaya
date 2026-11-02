import { expect, test } from '@playwright/test'
const category = {
  id: '00000000-0000-4000-8000-000000000010',
  name: 'Tandoori',
  slug: 'tandoori',
  sort_order: 30,
}
const product = {
  id: '00000000-0000-4000-8000-000000000020',
  category_id: category.id,
  name: 'Pollo tikka',
  description: 'Pollo marinado con especias y cocinado al tandoor.',
  price_cents: 1250,
  is_active: true,
  version: 1,
}

test('US-10/11/12: visitante navega de categoría a detalle con precios españoles', async ({
  page,
}) => {
  const requests: URL[] = []
  await page.route('http://127.0.0.1:54321/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    if (url.pathname.endsWith('/categories')) {
      await route.fulfill({ json: [category] })
    } else if (url.pathname.endsWith('/products')) {
      await route.fulfill({ json: [product] })
    } else await route.fulfill({ status: 400, json: {} })
  })
  await page.goto('/')
  await page.getByRole('link', { name: 'Ver categoría Tandoori' }).click()
  await expect(page.getByRole('heading', { name: 'Categoría: Tandoori' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('categoria.png'), fullPage: true })
  await page.getByRole('link', { name: 'Pollo tikka', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Detalle del plato' })).toBeVisible()
  await expect(page.getByText(product.description, { exact: true })).toBeVisible()
  await expect(page.locator('.detail-price')).toHaveText('12,50 €')
  await page.screenshot({ path: test.info().outputPath('detalle.png'), fullPage: true })
  const categories = requests.find(
    (url) => url.pathname.endsWith('/categories') && !url.searchParams.has('id'),
  )
  expect(categories?.searchParams.get('select')).toContain('products!inner(id)')
  expect(categories?.searchParams.get('products.is_active')).toBe('eq.true')
  const products = requests.filter((url) => url.pathname.endsWith('/products'))
  expect(products.length).toBeGreaterThanOrEqual(2)
  expect(
    products.every(
      (url) =>
        url.searchParams.get('is_active') === 'eq.true' &&
        !url.searchParams.get('select')?.includes('*'),
    ),
  ).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.getByRole('link', { name: 'Menú', exact: true })).toHaveCount(0)
})

test('US-10: distingue carta vacía y error recuperable sin filtrar errores internos', async ({
  page,
}) => {
  let fail = true
  await page.route('http://127.0.0.1:54321/**', (route) =>
    route.fulfill(fail ? { status: 400, json: { message: 'INTERNAL_SQL_DETAIL' } } : { json: [] }),
  )
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('No se ha podido cargar la carta')
  await expect(page.getByText('INTERNAL_SQL_DETAIL')).toHaveCount(0)
  fail = false
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByText('La carta está vacía.', { exact: false })).toBeVisible()
})

test('US-12/D12: refleja cambios y oculta un plato retirado sin recargar', async ({ page }) => {
  let price = 1250
  let retired = false
  let fail = false
  await page.route('http://127.0.0.1:54321/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/categories')) return route.fulfill({ json: [category] })
    if (path.endsWith('/products'))
      return route.fulfill(
        fail
          ? { status: 400, json: {} }
          : { json: retired ? [] : [{ ...product, price_cents: price }] },
      )
    return route.fulfill({ status: 400, json: {} })
  })
  await page.clock.install()
  await page.goto(`/platos/${product.id}`)
  await expect(page.locator('.detail-price')).toHaveText('12,50 €')
  price = 1350
  await page.clock.runFor(5100)
  await expect(page.locator('.detail-price')).toHaveText('13,50 €')
  fail = true
  await page.clock.runFor(5100)
  await expect(page.getByRole('alert')).toContainText('desactualizados')
  await expect(page.locator('.detail-price')).toHaveText('13,50 €')
  fail = false
  retired = true
  await page.clock.runFor(5100)
  await expect(page.getByRole('alert')).toContainText('No está disponible')
  await expect(page.getByRole('heading', { name: product.name })).toHaveCount(0)
  await expect(page.locator('.detail-price')).toHaveCount(0)
})

test('US-11/12: enlaces desconocidos o mal formados muestran ausencia segura', async ({ page }) => {
  await page.route('http://127.0.0.1:54321/**', (route) => route.fulfill({ json: [] }))
  await page.goto('/carta/no-es-uuid')
  await expect(page.getByRole('alert')).toContainText('No está disponible')
  await page.goto(`/platos/${product.id}`)
  await expect(page.getByRole('alert')).toContainText('No está disponible')
})
