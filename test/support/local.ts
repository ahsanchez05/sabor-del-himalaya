import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, type Page } from '@playwright/test'

export const url = process.env.SABOR_E2E_URL!
const key = process.env.SABOR_E2E_KEY!
const container = process.env.SABOR_E2E_CONTAINER!
if (url !== 'http://127.0.0.1:55421' || container !== 'supabase_db_sabor-registro-tests')
  throw new Error('Ejecuta pnpm test:e2e: entorno local aislado obligatorio.')
const options = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(url, process.env.SABOR_E2E_SERVICE_KEY!, options)
export const password = 'Registro123!'
export function sql(statement: string) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-At',
    ],
    { input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
  ).trim()
}
export async function account(owner = false) {
  const username = `r_${randomUUID().replaceAll('-', '').slice(0, 20)}`
  const email = `${username}@example.test`
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username, full_name: username, delivery_address: 'Calle de prueba 1' },
  })
  if (error || !data.user) throw new Error('No se pudo crear la identidad local')
  if (owner)
    sql(`insert into private.user_roles(user_id,role) values ('${data.user.id}', 'owner');`)
  const client = createClient(url, key, options)
  const session = await client.auth.signInWithPassword({ email, password })
  if (session.error) throw new Error('No se pudo abrir la sesión local')
  return { username, email, client, id: data.user.id }
}
export type Account = Awaited<ReturnType<typeof account>>
export async function rpc(user: Account, name: string, args: Record<string, unknown>) {
  const result = await user.client.rpc(name, args)
  if (result.error || result.data?.error)
    throw new Error(`RPC local ${name}: ${result.data?.error?.code ?? 'transporte'}`)
  return result.data.data
}
export async function product(owner: Account, active = true) {
  const category = sql('select id from public.categories order by sort_order,id limit 1;')
  const name = `Plato ${randomUUID().slice(0, 8)}`
  const result = await rpc(owner, 'create_product', {
    name,
    category_id: category,
    description: 'Verduras de prueba',
    price_cents: 1250,
  })
  if (!active)
    await rpc(owner, 'retire_product', { product_id: result.id, expected_version: result.version })
  return { ...result, name, category_id: category }
}
export async function order(user: Account, productId: string, expired = false) {
  const items = [{ product_id: productId, quantity: 2 }]
  const quote = await rpc(user, 'quote_order', { items })
  const result = await rpc(user, 'confirm_order', {
    items,
    quote_fingerprint: quote.quote_fingerprint,
    idempotency_key: randomUUID(),
  })
  if (expired)
    sql(
      `begin; set local session_replication_role = replica; update public.orders set confirmed_at = clock_timestamp() - interval '11 minutes' where id = '${result.id}'; commit;`,
    )
  return result
}
export async function login(page: Page, user: Account, suppliedPassword = password) {
  await page.goto('/login')
  await page.getByLabel('Usuario', { exact: true }).fill(user.username)
  await page.getByLabel('Contraseña', { exact: true }).fill(suppliedPassword)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  if (suppliedPassword === password) await expect(page).toHaveURL(/\/$/)
}
export async function register(page: Page) {
  const username = `r_${randomUUID().replaceAll('-', '').slice(0, 20)}`
  const values = {
    fullName: username,
    email: `${username}@example.test`,
    deliveryAddress: 'Calle de prueba 1',
    username,
    password,
  }
  await page.goto('/registro')
  for (const [id, value] of Object.entries(values)) await page.locator(`#${id}`).fill(value)
  return values
}
export async function activation(email: string) {
  let link = ''
  await expect
    .poll(
      async () => {
        const response = await fetch(
          `http://127.0.0.1:55424/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
        )
        const inbox = await response.json()
        for (const message of inbox.messages ?? []) {
          const mail = await fetch(`http://127.0.0.1:55424/api/v1/message/${message.ID}`).then(
            (r) => r.json(),
          )
          const match = String(mail.HTML ?? mail.Text)
            .replaceAll('&amp;', '&')
            .match(/https?:[^"\s<>]*\/auth\/callback\?token_hash=[^"\s<>]+/)
          if (match) {
            link = match[0]
            return true
          }
        }
        return false
      },
      { timeout: 15000 },
    )
    .toBe(true)
  const parsed = new URL(link)
  expect(parsed.searchParams.get('token_hash')).toBeTruthy()
  return parsed.pathname + parsed.search
}
