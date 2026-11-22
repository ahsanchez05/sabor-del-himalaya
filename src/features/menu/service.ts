import { getSupabase } from '@/lib/supabase'
import type { Product } from '@/features/catalog/service'

export const courses = ['starter', 'main', 'dessert'] as const
export type MenuSource = 'active' | 'inactive'
export type Course = (typeof courses)[number]
export const courseLabels: Record<Course, string> = {
  starter: 'Entrantes',
  main: 'Principales',
  dessert: 'Postres',
}
export const courseSizes: Record<Course, number> = { starter: 3, main: 3, dessert: 2 }
export type MenuOption = Pick<
  Product,
  'id' | 'category_id' | 'name' | 'description' | 'image_path' | 'is_active'
>
export type MenuSelection = Record<Course, MenuOption[]>
export interface DailyMenu {
  id: string
  business_date: string
  version: number
  options: MenuSelection
}
export interface OwnerMenu {
  business_date: string
  menu: DailyMenu | null
}
const messages: Record<string, string> = {
  UNAUTHENTICATED: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  ACCOUNT_UNCONFIRMED: 'Activa tu cuenta antes de configurar el menú.',
  FORBIDDEN: 'No tienes permiso para configurar el menú.',
  VALIDATION_ERROR: 'Revisa las opciones de cada grupo.',
  PRODUCT_UNAVAILABLE: 'Algún plato no existe o no pertenece a su grupo. Revisa la selección.',
  VERSION_CONFLICT: 'Otra persona ha guardado el menú. Carga la configuración actual y revísala.',
  BUSINESS_DAY_CHANGED: 'Ha cambiado el día. Carga la configuración de hoy antes de continuar.',
  UNAVAILABLE:
    'No se ha podido comprobar el resultado. Consulta la configuración actual antes de repetir el guardado.',
}
export class MenuError extends Error {
  constructor(
    readonly code: string,
    readonly fields: Partial<Record<Course, string>> = {},
  ) {
    super(messages[code] ?? messages.UNAVAILABLE)
  }
}
export const menuAccessErrors = ['UNAUTHENTICATED', 'ACCOUNT_UNCONFIRMED', 'FORBIDDEN']
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const validDate = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v))
function option(value: unknown): value is MenuOption {
  const p = value as MenuOption | undefined
  return (
    !!p &&
    typeof p.id === 'string' &&
    uuid.test(p.id) &&
    typeof p.category_id === 'string' &&
    uuid.test(p.category_id) &&
    typeof p.name === 'string' &&
    !!p.name.trim() &&
    typeof p.description === 'string' &&
    typeof p.is_active === 'boolean' &&
    (p.image_path === null || typeof p.image_path === 'string')
  )
}
async function rpc(
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
): Promise<unknown> {
  const { data, error, status } = await getSupabase().rpc(name, args).abortSignal(signal)
  if (error)
    throw new MenuError(
      status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE',
    )
  if (data?.error) {
    const fields: Partial<Record<Course, string>> = {}
    for (const course of courses) {
      if (typeof data.error.field_errors?.[course] === 'string')
        fields[course] = data.error.field_errors[course]
    }
    throw new MenuError(String(data.error.code), fields)
  }
  if (!data || typeof data.server_now !== 'string' || !Number.isFinite(Date.parse(data.server_now)))
    throw new MenuError('UNAVAILABLE')
  return data.data
}
function parseOwnerMenu(value: unknown): OwnerMenu {
  const row = value as OwnerMenu | undefined
  if (!row || !validDate(row.business_date)) throw new MenuError('UNAVAILABLE')
  if (row.menu !== null) {
    const m = row.menu
    if (
      !m ||
      typeof m.id !== 'string' ||
      !uuid.test(m.id) ||
      m.business_date !== row.business_date ||
      !Number.isInteger(m.version) ||
      m.version < 1 ||
      !m.options
    )
      throw new MenuError('UNAVAILABLE')
    for (const c of courses) {
      const items = m.options[c]
      if (
        !Array.isArray(items) ||
        items.length !== courseSizes[c] ||
        !items.every(option) ||
        new Set(items.map((p) => p.id)).size !== items.length
      )
        throw new MenuError('UNAVAILABLE')
    }
  }
  return row
}
export async function getOwnerMenu(signal: AbortSignal): Promise<OwnerMenu> {
  return parseOwnerMenu(await rpc('get_owner_today_menu', {}, signal))
}
async function candidates(
  course: Course,
  source: MenuSource,
  signal: AbortSignal,
): Promise<MenuOption[]> {
  const products: MenuOption[] = []
  const ids = new Set<string>()
  let cursor: { name: string; id: string } | null = null
  for (;;) {
    const value = await rpc('list_menu_candidates', { course, source, cursor, limit: 100 }, signal)
    const page = value as
      { products: unknown[]; next_cursor: { name: string; id: string } | null } | undefined
    if (!page || !Array.isArray(page.products) || page.products.length > 100)
      throw new MenuError('UNAVAILABLE')
    for (const p of page.products) {
      if (!option(p) || p.is_active !== (source === 'active') || ids.has(p.id))
        throw new MenuError('UNAVAILABLE')
      ids.add(p.id)
      products.push(p)
    }
    if (page.next_cursor === null) return products
    const next = page.next_cursor
    const last = products.at(-1)
    if (
      !next ||
      !last ||
      next.id !== last.id ||
      next.name !== last.name ||
      (cursor?.id === next.id && cursor.name === next.name)
    )
      throw new MenuError('UNAVAILABLE')
    cursor = next
  }
}
export async function loadMenuConfiguration(signal: AbortSignal, source: MenuSource = 'active') {
  const [current, starter, main, dessert] = await Promise.all([
    getOwnerMenu(signal),
    candidates('starter', source, signal),
    candidates('main', source, signal),
    candidates('dessert', source, signal),
  ])
  return { ...current, candidates: { starter, main, dessert } }
}
export async function saveDailyMenu(
  current: OwnerMenu,
  selection: MenuSelection,
  signal: AbortSignal,
) {
  const options = Object.fromEntries(courses.map((c) => [c, selection[c].map((p) => p.id)]))
  const saved = parseOwnerMenu(
    await rpc(
      'save_daily_menu',
      {
        expected_version: current.menu?.version ?? 0,
        expected_business_date: current.business_date,
        options,
      },
      signal,
    ),
  )
  if (
    !saved.menu ||
    saved.business_date !== current.business_date ||
    saved.menu.version !== (current.menu?.version ?? 0) + 1 ||
    !courses.every((c) => saved.menu!.options[c].every((p, i) => p.id === selection[c][i]?.id))
  )
    throw new MenuError('UNAVAILABLE')
  return saved
}
