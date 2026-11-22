import type { Quote, QuoteLine } from '@/features/cart/service'
export const componentCourses = ['starter', 'main', 'dessert', 'drink'] as const
export type ComponentCourse = (typeof componentCourses)[number]
export const componentLabels: Record<ComponentCourse, string> = {
  starter: 'Entrante',
  main: 'Principal',
  dessert: 'Postre',
  drink: 'Bebida',
}
export type MenuSelectionIds = Record<ComponentCourse, string>
export interface MenuComponent {
  course: ComponentCourse
  product_id: string
  name_snapshot: string
  category_name_snapshot: string
  product_version?: number
}
export interface MenuInput {
  kind: 'menu'
  menu_id: string
  menu_version: number
  selection: MenuSelectionIds
  quantity: number
}
export interface ProductInput {
  kind: 'product'
  product_id: string
  quantity: number
}
export type MixedInput = MenuInput | ProductInput
export interface MenuQuoteLine extends MenuInput {
  product_id: null
  menu_business_date: string
  components: MenuComponent[]
  product_name_snapshot: string
  category_name_snapshot: string
  unit_price_cents: number
  subtotal_cents: number
}
export type MixedQuoteLine = (QuoteLine & { kind?: 'product' }) | MenuQuoteLine
export interface MixedQuote extends Omit<Quote, 'lines'> {
  lines: MixedQuoteLine[]
}
export interface MixedConfirmationRequest {
  readonly api: 2
  readonly items: readonly Readonly<MixedInput>[]
  readonly quote_fingerprint: string
  readonly idempotency_key: string
}
export function lineKey(
  line:
    | { kind?: 'product'; product_id: string }
    | Pick<MenuInput, 'kind' | 'menu_id' | 'menu_version' | 'selection'>,
): string {
  return line.kind === 'menu'
    ? [
        'menu',
        line.menu_id,
        line.menu_version,
        ...componentCourses.map((c) => line.selection[c]),
      ].join(':')
    : line.product_id
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
export function validMenuLine(value: unknown): value is MenuQuoteLine {
  const line = value as MenuQuoteLine | undefined
  if (
    !line ||
    line.kind !== 'menu' ||
    line.product_id !== null ||
    !uuid.test(line.menu_id) ||
    !Number.isInteger(line.menu_version) ||
    line.menu_version < 1 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(line.menu_business_date) ||
    !line.selection ||
    !Array.isArray(line.components) ||
    line.components.length !== 4 ||
    line.unit_price_cents !== 1500 ||
    typeof line.product_name_snapshot !== 'string' ||
    typeof line.category_name_snapshot !== 'string'
  )
    return false
  return componentCourses.every((c) => {
    const matches = line.components.filter((p) => p?.course === c)
    const p = matches[0]
    return (
      matches.length === 1 &&
      !!p &&
      typeof line.selection[c] === 'string' &&
      uuid.test(line.selection[c]) &&
      p.product_id === line.selection[c] &&
      typeof p.name_snapshot === 'string' &&
      !!p.name_snapshot.trim() &&
      typeof p.category_name_snapshot === 'string' &&
      !!p.category_name_snapshot.trim() &&
      Number.isInteger(p.product_version) &&
      p.product_version! > 0
    )
  })
}
