import { test, expect, type Page } from '@playwright/test'
import { fixtures, login, category, pollo, user } from './fixtures/shop'
const emptyCategory = {
  id: '00000000-0000-4000-8000-000000000011',
  name: 'Postres',
  slug: 'postres',
  sort_order: 50,
}
async function setup(page: Page, role = 'owner') {
  await fixtures(page)
  let products = [{ ...pollo }]
  const state = { conflict: false, lostCreate: false, role }
  const writes: { name: string; body: Record<string, unknown> }[] = []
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
  await page.route('**/rest/v1/categories?**', (route) => {
    const url = new URL(route.request().url())
    let result = [category, emptyCategory]
    if (url.searchParams.has('products.is_active'))
      result = result.filter((cat) =>
        products.some((product) => product.category_id === cat.id && product.is_active),
      )
    if (url.searchParams.has('id'))
      result = result.filter((cat) => url.searchParams.get('id') === `eq.${cat.id}`)
    return route.fulfill({ json: result })
  })
  await page.route('**/rest/v1/products?**', (route) => {
    const url = new URL(route.request().url())
    let result = products.filter(
      (product) =>
        (!url.searchParams.has('is_active') || product.is_active) &&
        (!url.searchParams.has('id') || url.searchParams.get('id') === `eq.${product.id}`) &&
        (!url.searchParams.has('category_id') ||
          url.searchParams.get('category_id') === `eq.${product.category_id}`),
    )
    result = result.slice(
      Number(url.searchParams.get('offset') ?? 0),
      Number(url.searchParams.get('offset') ?? 0) + Number(url.searchParams.get('limit') ?? 200),
    )
    return route.fulfill({ json: result })
  })
  await page.route('**/rest/v1/rpc/*_product', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1)!
    const body = route.request().postDataJSON()
    writes.push({ name, body })
    if (state.role !== 'owner')
      return route.fulfill({ json: { data: null, error: { code: 'FORBIDDEN' } } })
    if (name === 'create_product') {
      const product = {
        ...pollo,
        ...body,
        id: '00000000-0000-4000-8000-000000000030',
        version: 1,
        is_active: true,
      }
      products.push(product)
      if (state.lostCreate) {
        await route.abort('failed')
        return
      }
      return route.fulfill({ json: { data: product, error: null } })
    }
    const product = products.find((product) => product.id === body.product_id)!
    if (state.conflict) {
      state.conflict = false
      product.version++
      product.description = 'Cambio externo'
      product.price_cents = 2000
      return route.fulfill({ json: { data: null, error: { code: 'VERSION_CONFLICT' } } })
    }
    if (name === 'retire_product') {
      product.is_active = false
      product.version++
    } else {
      product.description = body.description
      product.price_cents = body.price_cents
      product.version++
    }
    products = [...products]
    return route.fulfill({ json: { data: product, error: null } })
  })
  await login(page)
  return { state, writes }
}

for (const role of ['customer', 'operator']) {
  test(`US-04/05/06: ${role} no accede a gestión aunque metadata diga owner`, async ({ page }) => {
    const { writes } = await setup(page, role)
    await expect(page.getByRole('link', { name: 'Gestión carta', exact: true })).toHaveCount(0)
    await page.goto('/restaurante/carta/nuevo')
    await expect(page.getByRole('heading', { name: 'Acceso no permitido' })).toBeVisible()
    expect(writes).toEqual([])
  })
}

test('US-04: alta obligatoria, categoría sin productos y precio decimal exacto', async ({
  page,
}) => {
  const { writes } = await setup(page)
  await page.getByRole('link', { name: 'Gestión carta', exact: true }).click()
  await page.getByRole('link', { name: '+ Nuevo producto', exact: true }).click()
  await page.getByRole('button', { name: 'Crear producto', exact: true }).click()
  await expect(page.getByText('Introduce un nombre de entre 1 y 120 caracteres.')).toBeVisible()
  expect(writes).toHaveLength(0)
  await page.getByLabel('Nombre', { exact: true }).fill(' Kheer ')
  await page
    .getByRole('combobox', { name: 'Categoría', exact: true })
    .selectOption(emptyCategory.id)
  await page.getByLabel('Precio (€)', { exact: true }).fill('9,75')
  await page.getByLabel('Descripción', { exact: true }).fill(' Arroz con leche y cardamomo ')
  await page.screenshot({ path: test.info().outputPath('alta.png'), fullPage: true })
  await page.getByRole('button', { name: 'Crear producto', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Gestión de carta' })).toBeVisible()
  expect(writes[0]).toEqual({
    name: 'create_product',
    body: {
      name: 'Kheer',
      description: 'Arroz con leche y cardamomo',
      category_id: emptyCategory.id,
      price_cents: 975,
    },
  })
  await page.screenshot({ path: test.info().outputPath('gestion.png'), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page
    .getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('link', { name: 'Carta', exact: true })
    .click()
  await page.getByRole('link', { name: 'Ver categoría Postres' }).click()
  await expect(page.getByRole('link', { name: 'Kheer', exact: true })).toBeVisible()
})

test('US-05: edición limitada y conflicto con propuesta conservada', async ({ page }) => {
  const { state, writes } = await setup(page)
  await page.goto(`/restaurante/carta/${pollo.id}/editar`)
  await expect(page.getByRole('button', { name: 'Guardar cambios', exact: true })).toBeEnabled()
  await expect(page.getByLabel('Nombre', { exact: true })).toHaveAttribute('readonly', '')
  await expect(page.getByRole('combobox', { name: 'Categoría', exact: true })).toBeDisabled()
  await expect(page.getByLabel('Estado', { exact: true })).toHaveAttribute('readonly', '')
  await page.getByLabel('Descripción', { exact: true }).fill('Mi nueva descripción')
  await page.getByLabel('Precio (€)', { exact: true }).fill('13,20')
  state.conflict = true
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page.getByText('Cambio externo', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Descripción', { exact: true })).toHaveValue('Mi nueva descripción')
  await expect(page.getByRole('button', { name: 'Guardar cambios', exact: true })).toBeDisabled()
  expect(writes).toHaveLength(1)
  await page.getByRole('button', { name: 'Revisar propuesta con la versión actual' }).click()
  await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Gestión de carta' })).toBeVisible()
  expect(writes[1]).toEqual({
    name: 'update_product',
    body: {
      product_id: pollo.id,
      expected_version: 2,
      description: 'Mi nueva descripción',
      price_cents: 1320,
    },
  })
})

test('US-06: retirada confirmada oculta detalle público incluso con sesión owner', async ({
  page,
}) => {
  const { writes } = await setup(page)
  await page.goto('/restaurante/carta')
  await page.getByRole('button', { name: 'Retirar Pollo tikka', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(writes).toHaveLength(0)
  await page.getByRole('button', { name: 'Sí, retirar producto', exact: true }).click()
  await expect(page.getByText('Retirado', { exact: true })).toBeVisible()
  expect(writes[0]).toEqual({
    name: 'retire_product',
    body: { product_id: pollo.id, expected_version: 1 },
  })
  await expect(page.getByRole('button', { name: 'Retirar Pollo tikka', exact: true })).toHaveCount(
    0,
  )
  await page.goto(`/platos/${pollo.id}`)
  await expect(page.getByRole('alert')).toContainText('No está disponible')
  await expect(page.getByRole('heading', { name: 'Pollo tikka', exact: true })).toHaveCount(0)
})

test('un alta con respuesta perdida no se repite; se puede comprobar desde la carta', async ({
  page,
}) => {
  const { state, writes } = await setup(page)
  await page.goto('/restaurante/carta/nuevo')
  await expect(page.getByRole('button', { name: 'Crear producto', exact: true })).toBeEnabled()
  await page.getByLabel('Nombre', { exact: true }).fill('Kheer')
  await page
    .getByRole('combobox', { name: 'Categoría', exact: true })
    .selectOption(emptyCategory.id)
  await page.getByLabel('Precio (€)', { exact: true }).fill('9,75')
  await page.getByLabel('Descripción', { exact: true }).fill('Cardamomo y leche')
  state.lostCreate = true
  await page.getByRole('button', { name: 'Crear producto', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('No se ha podido comprobar')
  await expect(page.getByRole('button', { name: 'Crear producto', exact: true })).toBeDisabled()
  expect(writes).toHaveLength(1)
  await page.getByRole('link', { name: 'Volver a gestión de carta', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Kheer', exact: true })).toBeVisible()
})

test('al revocar owner en servidor desaparece el formulario aunque la sesión conserve el rol anterior', async ({
  page,
}) => {
  await page.clock.install()
  const { state } = await setup(page)
  await page.goto(`/restaurante/carta/${pollo.id}/editar`)
  await expect(page.getByRole('button', { name: 'Guardar cambios', exact: true })).toBeEnabled()
  state.role = 'customer'
  await page.clock.runFor(5100)
  await expect(page.getByRole('alert')).toContainText('No tienes permiso')
  await expect(page.getByLabel('Descripción', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Guardar cambios', exact: true })).toHaveCount(0)
})
