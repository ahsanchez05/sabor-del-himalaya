// Casos del Excel S2: RPC reales y recorridos de navegador sobre backend desechable.
import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { account, rpc, sql, login, order, product } from '../support/local'

test.beforeEach(() => {
  sql(
    'delete from private.auth_rate_limits; delete from public.daily_menu_options; delete from public.daily_menus;',
  )
})
async function fixture(inactive = false) {
  const owner = await account(true)
  const options: Record<string, string[]> = { starter: [], main: [], dessert: [] }
  const names: string[] = []
  for (const [course, slug, count] of [
    ['starter', 'entrantes', 3],
    ['main', 'principales', 3],
    ['dessert', 'postres', 2],
  ] as const) {
    const category = sql(`select id from public.categories where slug='${slug}';`)
    for (let i = 0; i < count; i++) {
      const name = `S2 ${randomUUID().slice(0, 8)}`
      const p = await rpc(owner, 'create_product', {
        name,
        category_id: category,
        description: 'Prueba S2',
        price_cents: 500,
      })
      if (inactive && course === 'starter' && i === 0)
        await rpc(owner, 'retire_product', { product_id: p.id, expected_version: p.version })
      options[course]!.push(p.id)
      names.push(name)
    }
  }
  const drinks = []
  for (const price of [100, 700])
    drinks.push(
      await rpc(owner, 'create_product', {
        name: `Bebida ${randomUUID().slice(0, 8)}`,
        category_id: sql("select id from public.categories where slug='bebidas';"),
        description: 'Bebida S2',
        price_cents: price,
      }),
    )
  const current = await rpc(owner, 'get_owner_today_menu', {})
  return { owner, options, names, drinks, current }
}
async function configured(inactive = false) {
  const f = await fixture(inactive)
  const saved = await rpc(f.owner, 'save_daily_menu', {
    expected_version: 0,
    expected_business_date: f.current.business_date,
    options: f.options,
  })
  return { ...f, menu: saved.menu }
}
function input(f: Awaited<ReturnType<typeof configured>>, drink = 0) {
  return {
    kind: 'menu',
    menu_id: f.menu.id,
    menu_version: f.menu.version,
    quantity: 1,
    selection: {
      starter: f.options.starter![0],
      main: f.options.main![0],
      dessert: f.options.dessert![0],
      drink: f.drinks[drink].id,
    },
  }
}
test('PU-07-01 categorías y guardado 3/3/2', async () => {
  const f = await configured()
  for (const course of ['starter', 'main', 'dessert']) {
    const candidates = await rpc(f.owner, 'list_menu_candidates', {
      course,
      source: 'active',
      cursor: null,
      limit: 100,
    })
    expect(
      f.options[course]!.every((id) =>
        candidates.products.some((p: { id: string }) => p.id === id),
      ),
    ).toBe(true)
    expect(f.menu.options[course].map((p: { id: string }) => p.id)).toEqual(f.options[course])
  }
})
test('PU-08-01 histórico asignable sin reactivar', async () => {
  const f = await configured(true)
  const candidates = await rpc(f.owner, 'list_menu_candidates', {
    course: 'starter',
    source: 'inactive',
    cursor: null,
    limit: 100,
  })
  expect(candidates.products.some((p: { id: string }) => p.id === f.options.starter![0])).toBe(true)
  expect(f.menu.options.starter[0].is_active).toBe(false)
})
test('PU-09-01 plato nuevo persistente', async () => {
  const owner = await account(true),
    p = await product(owner)
  expect(sql(`select name from public.products where id='${p.id}';`)).toBe(p.name)
})
test('PU-13-01 opciones y bebidas activas', async () => {
  const f = await configured(),
    customer = await account(),
    result = await rpc(customer, 'get_today_menu', {})
  for (const [c, n] of [
    ['starter', 3],
    ['main', 3],
    ['dessert', 2],
  ] as const)
    expect(result.menu.options[c]).toHaveLength(n)
  expect(f.drinks.every((d) => result.drinks.some((p: { id: string }) => p.id === d.id))).toBe(true)
})
test('PU-13-02 no disponible sin menú', async () => {
  expect((await rpc(await account(), 'get_today_menu', {})).menu).toBeNull()
})
test('PU-14-01 selección completa aceptada', async () => {
  const f = await configured(),
    customer = await account()
  expect((await rpc(customer, 'quote_order_v2', { items: [input(f)] })).total_cents).toBe(1500)
})
test('PU-14-02 cada selección ausente rechazada', async () => {
  const f = await configured(),
    customer = await account()
  for (const course of ['starter', 'main', 'dessert', 'drink']) {
    const item = input(f)
    delete (item.selection as Record<string, unknown>)[course]
    const result = await customer.client.rpc('quote_order_v2', { items: [item] })
    expect(result.data?.error).toBeTruthy()
  }
})
test('PU-14-03 precio fijo con bebidas diferentes', async () => {
  const f = await configured(),
    customer = await account()
  for (const i of [0, 1])
    expect((await rpc(customer, 'quote_order_v2', { items: [input(f, i)] })).total_cents).toBe(1500)
})
async function revenueFixture() {
  const owner = await account(true),
    customer = await account(),
    p = await product(owner)
  await order(customer, p.id)
  const old = await order(customer, p.id)
  sql(
    `begin; set local session_replication_role=replica; update public.orders set confirmed_at=clock_timestamp()-interval '2 days' where id='${old.id}'; commit;`,
  )
  const expected = Number(
    sql(
      "select coalesce(sum(total_cents),0) from public.orders where status <> 'cancelado' and (confirmed_at at time zone 'Europe/Madrid')::date=(clock_timestamp() at time zone 'Europe/Madrid')::date;",
    ),
  )
  return { owner, expected }
}
test('PU-20-01 suma diaria real', async () => {
  const f = await revenueFixture()
  expect((await rpc(f.owner, 'get_daily_revenue', {})).total_cents).toBe(f.expected)
})
test('PS-07-01 configurar menú en pantalla', async ({ page }) => {
  const f = await fixture()
  await login(page, f.owner)
  await page.goto('/restaurante/menu')
  for (const name of f.names) await page.getByRole('checkbox', { name: new RegExp(name) }).check()
  await page.getByRole('button', { name: 'Guardar menú de hoy', exact: true }).click()
  await expect(page.getByText('Menú de hoy guardado.', { exact: true })).toBeVisible()
  expect((await rpc(f.owner, 'get_owner_today_menu', {})).menu.options.dessert).toHaveLength(2)
})
test('PS-08-01 asignar fuera de carta en pantalla', async ({ page }) => {
  const f = await fixture(true)
  await login(page, f.owner)
  await page.goto('/restaurante/menu')
  for (const name of f.names.slice(1))
    await page.getByRole('checkbox', { name: new RegExp(name) }).check()
  await page.getByRole('radio', { name: 'Fuera de carta', exact: true }).check()
  await page.getByRole('checkbox', { name: new RegExp(f.names[0]!) }).check()
  await page.getByRole('button', { name: 'Guardar menú de hoy', exact: true }).click()
  await expect(page.getByText('Menú de hoy guardado.', { exact: true })).toBeVisible()
})
test('PS-09-01 crear plato desde menú y reutilizar', async ({ page }) => {
  const f = await fixture()
  await login(page, f.owner)
  await page.goto('/restaurante/menu')
  await page.getByRole('link', { name: 'Nuevo plato', exact: true }).click()
  const name = `Nuevo S2 ${randomUUID().slice(0, 8)}`
  await page.getByLabel('Nombre', { exact: true }).fill(name)
  await page
    .getByLabel('Categoría', { exact: true })
    .selectOption(sql("select id from public.categories where slug='entrantes';"))
  await page.getByLabel('Descripción', { exact: true }).fill('Nuevo plato reutilizable')
  await page.getByLabel('Precio (€)', { exact: true }).fill('5')
  await page.getByRole('button', { name: 'Crear producto', exact: true }).click()
  await expect(page).toHaveURL(/\/restaurante\/menu$/)
  await expect(page.getByRole('checkbox', { name: new RegExp(name) })).not.toBeChecked()
  await page.reload()
  await expect(page.getByRole('checkbox', { name: new RegExp(name) })).toBeVisible()
})
test('PS-13-01 grupos y bebidas visibles', async ({ page }) => {
  const f = await configured()
  await page.goto('/menu')
  for (const name of f.names) await expect(page.getByText(name, { exact: true })).toBeVisible()
  for (const d of f.drinks)
    await expect(page.getByRole('radio', { name: d.name, exact: true })).toBeVisible()
})
test('PS-13-02 aviso sin menú', async ({ page }) => {
  await page.goto('/menu')
  await expect(
    page.getByRole('heading', { name: 'Menú de hoy no disponible', exact: true }),
  ).toBeVisible()
})
test('PS-14-01 añadir completo por 15 euros', async ({ page }) => {
  const f = await configured()
  await login(page, await account())
  await page.goto('/menu')
  for (const name of [f.names[0], f.names[3], f.names[6], f.drinks[1].name])
    await page.getByRole('radio', { name, exact: true }).check()
  await page.getByRole('button', { name: 'Añadir menú al carrito', exact: true }).click()
  await expect(page.getByText('Menú añadido al carrito.', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Ver carrito', exact: true }).click()
  await expect(page.locator('.cart-total')).toContainText('15,00')
})
test('PS-14-02 cada omisión impide añadir', async ({ page }) => {
  const f = await configured()
  await login(page, await account())
  const names = [f.names[0], f.names[3], f.names[6], f.drinks[0].name]
  for (let missing = 0; missing < 4; missing++) {
    await page.goto('/menu')
    for (let i = 0; i < 4; i++)
      if (i !== missing) await page.getByRole('radio', { name: names[i], exact: true }).check()
    await expect(
      page.getByRole('button', { name: 'Añadir menú al carrito', exact: true }),
    ).toBeDisabled()
    await page.goto('/')
  }
})
test('PS-20-01 facturación coincide con pedidos de hoy', async ({ page }) => {
  const f = await revenueFixture()
  await login(page, f.owner)
  await page.goto('/restaurante/facturacion')
  await expect(page.locator('.revenue-total dd')).toHaveText(
    new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(f.expected / 100),
  )
})
test('PU-15-03 combina menú y carta en el presupuesto real', async () => {
  const f = await configured(),
    customer = await account(),
    dish = await product(f.owner)
  const extra = { kind: 'product', product_id: dish.id, quantity: 2 }
  const quote = (items: unknown[]) => rpc(customer, 'quote_order_v2', { items })
  expect((await quote([input(f)])).total_cents).toBe(1500)
  expect((await quote([extra])).total_cents).toBe(2 * 1250)
  const mixed = await quote([input(f), extra])
  expect(mixed.lines.map((l: { kind: string }) => l.kind).sort()).toEqual(['menu', 'product'])
  expect(mixed.total_cents).toBe(1500 + 2 * 1250)
})
test('PS-15-02 menú del día y platos de la carta en el mismo carrito', async ({ page }) => {
  const f = await configured(),
    dish = await product(f.owner)
  await login(page, await account())
  await page.goto(`/platos/${dish.id}`)
  await page.getByRole('spinbutton').fill('2')
  await page.getByRole('button', { name: 'Añadir al carrito', exact: true }).click()
  await expect(page.getByText('Producto añadido al carrito.', { exact: true })).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Menú del día', exact: true }).click()
  for (const name of [f.names[0], f.names[3], f.names[6], f.drinks[0].name])
    await page.getByRole('radio', { name, exact: true }).check()
  await page.getByRole('button', { name: 'Añadir menú al carrito', exact: true }).click()
  await expect(page.getByText('Menú añadido al carrito.', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Ver carrito', exact: true }).click()
  const rows = page.locator('.cart-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Menú del día' })).toContainText('15,00')
  await expect(rows.filter({ hasText: dish.name })).toContainText('25,00')
  await expect(page.locator('.cart-total')).toContainText('40,00')
})
