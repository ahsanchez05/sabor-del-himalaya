import { test, expect, type Page } from '@playwright/test'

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
function authSession() {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, aud: 'authenticated', exp, email: user.email })}.test`,
    refresh_token: 'fixture-refresh',
    expires_in: 3600,
    expires_at: exp,
    token_type: 'bearer',
    user,
  }
}
async function isolate(page: Page) {
  await page.route('http://127.0.0.1:54321/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/categories')) await route.fulfill({ json: [] })
    else if (path.endsWith('/user')) await route.fulfill({ json: user })
    else if (path.endsWith('/my_roles'))
      await route.fulfill({ json: { data: { roles: ['customer'] }, error: null } })
    else if (path.endsWith('/logout')) await route.fulfill({ status: 204 })
    else await route.fulfill({ status: 500, json: { error: 'UNEXPECTED_TEST_REQUEST' } })
  })
}

test.beforeEach(async ({ page }) => {
  await isolate(page)
})

test('US-01 P1: valida campos, normaliza el alta y muestra P2 sin sesión', async ({ page }) => {
  let requests = 0
  await page.route('**/auth/v1/signup', async (route) => {
    requests++
    expect(route.request().postDataJSON()).toMatchObject({
      email: 'ana@example.test',
      password: ' abc12',
      data: { username: 'ana_1', full_name: 'Ana', delivery_address: 'Calle 1' },
    })
    await route.fulfill({ json: { ...user, identities: [] } })
  })
  await page.goto('/registro')
  await page.getByRole('heading', { name: 'Crear cuenta' }).waitFor()
  await page.screenshot({
    path: test.info().outputPath('registro.png'),
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click()
  await expect(page.getByText('Introduce un nombre de entre')).toBeVisible()
  await expect(page.getByLabel('Nombre', { exact: true })).toBeFocused()
  expect(requests).toBe(0)
  await page.getByLabel('Nombre', { exact: true }).fill(' Ana ')
  await page.getByLabel('Correo', { exact: true }).fill('ana@example.test')
  await page.getByLabel('Dirección de entrega').fill(' Calle 1 ')
  await page.getByLabel('Usuario', { exact: true }).fill(' ANA_1 ')
  await page.getByLabel('Contraseña', { exact: true }).fill(' abc12')
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible()
  expect(requests).toBe(1)
  await page.screenshot({
    path: test.info().outputPath('activacion.png'),
    fullPage: true,
  })
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('US-02 P2: limpia el token y confirma sin sesión operativa', async ({ page }) => {
  await page.route('**/auth/v1/verify', async (route) => {
    expect(new URL(page.url()).search).toBe('')
    expect(route.request().postDataJSON()).toMatchObject({
      token_hash: 'single-use',
      type: 'signup',
    })
    await route.fulfill({ json: authSession() })
  })
  await page.goto('/auth/callback?token_hash=single-use&type=signup')
  await expect(page.getByRole('heading', { name: 'Cuenta activada' })).toBeVisible()
  await expect(page).toHaveURL(/\/auth\/callback$/)
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toHaveCount(0)
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes('auth-token')),
    ),
  ).toEqual([])
})

test('US-02 P2: un callback sin token no se considera confirmado', async ({ page }) => {
  await page.goto('/auth/callback')
  await expect(page.getByRole('heading', { name: 'Enlace no válido' })).toBeVisible()
})

test('US-03 P3: acceso por usuario, restauración y cierre de sesión', async ({ page }) => {
  await page.route('**/functions/v1/login-username', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ username: 'ana_1', password: ' abc12' })
    await route.fulfill({ json: { data: { session: authSession() }, error: null } })
  })
  await page.goto('/login')
  await page.getByRole('heading', { name: 'Iniciar sesión' }).waitFor()
  await page.screenshot({
    path: test.info().outputPath('login.png'),
    fullPage: true,
  })
  await page.getByLabel('Usuario', { exact: true }).fill(' ANA_1 ')
  await page.getByLabel('Contraseña', { exact: true }).fill(' abc12')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Inicio', exact: true })).toBeVisible()
  await expect(page.getByText('Has iniciado sesión correctamente.')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible()
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes('auth-token')),
    ),
  ).toEqual([])
})

test('US-03 P3: credenciales incorrectas y bloqueo por intentos', async ({ page }) => {
  let attempts = 0
  await page.route('**/functions/v1/login-username', async (route) => {
    attempts++
    await route.fulfill({
      status: attempts === 1 ? 401 : 429,
      headers: { 'Retry-After': '60' },
      json: { error: { code: attempts === 1 ? 'INVALID_CREDENTIALS' : 'RATE_LIMITED' } },
    })
  })
  await page.goto('/login')
  await page.getByLabel('Usuario', { exact: true }).fill('ana_1')
  await page.getByLabel('Contraseña', { exact: true }).fill('incorrecta')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText(
    'Usuario o contraseña incorrectos, o cuenta sin activar.',
  )
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('60 segundos')
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeDisabled()
})
