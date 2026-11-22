import { getSupabase } from '@/lib/supabase'
import type { Product } from '@/features/catalog/service'
import { courses, courseSizes, type Course, type DailyMenu, type MenuOption } from './service'

export type PublicMenuOption = Omit<MenuOption, 'is_active'>
export interface TodayMenu {
  business_date: string
  menu: (Omit<DailyMenu, 'options'> & { options: Record<Course, PublicMenuOption[]> }) | null
  drinks: Product[]
  server_now: string
}
export class PublicMenuError extends Error {
  constructor() {
    super('No se ha podido cargar el menú de hoy. Comprueba la conexión e inténtalo de nuevo.')
  }
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
function option(value: unknown): value is PublicMenuOption {
  const p = value as PublicMenuOption | undefined
  return (
    !!p &&
    typeof p.id === 'string' &&
    uuid.test(p.id) &&
    typeof p.category_id === 'string' &&
    uuid.test(p.category_id) &&
    typeof p.name === 'string' &&
    !!p.name.trim() &&
    typeof p.description === 'string' &&
    (p.image_path === null || typeof p.image_path === 'string')
  )
}
export async function getTodayMenu(signal: AbortSignal): Promise<TodayMenu> {
  const { data, error } = await getSupabase().rpc('get_today_menu').abortSignal(signal)
  if (error || data?.error) throw new PublicMenuError()
  const row = data?.data as Omit<TodayMenu, 'server_now'> | undefined
  const now = data?.server_now
  if (
    !row ||
    typeof now !== 'string' ||
    !Number.isFinite(Date.parse(now)) ||
    typeof row.business_date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(row.business_date) ||
    row.business_date !==
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Madrid',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(now)) ||
    !Array.isArray(row.drinks)
  )
    throw new PublicMenuError()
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
      throw new PublicMenuError()
    for (const c of courses) {
      const items = m.options[c]
      if (
        !Array.isArray(items) ||
        items.length !== courseSizes[c] ||
        !items.every(option) ||
        new Set(items.map((p) => p.id.toLowerCase())).size !== items.length
      )
        throw new PublicMenuError()
    }
  }
  const drinkIds = new Set<string>()
  for (const drink of row.drinks) {
    if (
      !option(drink) ||
      drink.is_active !== true ||
      !Number.isInteger(drink.version) ||
      drink.version < 1 ||
      !Number.isSafeInteger(drink.price_cents) ||
      drink.price_cents < 1 ||
      drink.price_cents > 1000000 ||
      drinkIds.has(drink.id.toLowerCase())
    )
      throw new PublicMenuError()
    drinkIds.add(drink.id.toLowerCase())
  }
  return { ...row, server_now: now }
}
