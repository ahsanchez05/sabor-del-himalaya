import { test, expect } from '@playwright/test'
import { fixtures, login, add, pollo, bebida } from './fixtures/shop'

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
  // El sondeo visible actualiza el presupuesto sin botón de actualización manual.
  await expect(page.getByRole('alert')).toContainText('ya no está disponible', { timeout: 10000 })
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
