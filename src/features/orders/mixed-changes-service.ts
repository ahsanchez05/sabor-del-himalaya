import { lineKey } from './mixed'
import { getSupabase } from '@/lib/supabase'
import { parseMixedQuote, MixedOrderError } from '@/features/cart/mixed-service'
import { parseDetail } from './service'
import type { MixedInput, MixedQuote, MixedQuoteLine, MenuInput, MenuComponent } from './mixed'

export interface MenuProposal {
  input: MenuInput
  components: MenuComponent[]
  business_date: string
}
export type MixedEditInput = MixedInput & { line_id?: string }
export interface MixedEditQuote extends MixedQuote {
  order_id: string
  expected_version: number
  editable_until: string
  lines: (MixedQuoteLine & { line_id: string | null; requires_today: boolean })[]
}
export class MixedEditError extends MixedOrderError {
  constructor(
    code: string,
    readonly editQuote?: MixedEditQuote,
  ) {
    super(code, editQuote)
    if (code === 'MENU_CHANGED' || code === 'BUSINESS_DAY_CHANGED')
      this.message =
        'Para añadir o aumentar un menú, revisa la selección de hoy. Puedes mantener o reducir la selección histórica.'
    if (code === 'DRINK_UNAVAILABLE')
      this.message =
        'La bebida ya no está disponible para nuevas unidades. Mantén o reduce la selección histórica, o selecciona una bebida del menú de hoy.'
    if (code === 'LINE_ID_CONFLICT')
      this.message = 'Alguna línea ha cambiado. Recarga el pedido y revisa tu propuesta.'
  }
}
function parseEdit(
  value: unknown,
  serverNow: unknown,
  id: string,
  items: MixedEditInput[],
): MixedEditQuote {
  const row = value as MixedEditQuote | undefined
  if (
    !row ||
    row.order_id !== id ||
    !Number.isInteger(row.expected_version) ||
    row.expected_version < 1 ||
    typeof row.editable_until !== 'string' ||
    !Number.isFinite(Date.parse(row.editable_until))
  )
    throw new MixedEditError('UNAVAILABLE')
  const quote = parseMixedQuote(row, serverNow, items)
  const seen = new Set<string>()
  for (const line of row.lines) {
    if (
      typeof line.requires_today !== 'boolean' ||
      (line.line_id !== null &&
        (typeof line.line_id !== 'string' ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(line.line_id) ||
          seen.has(line.line_id)))
    )
      throw new MixedEditError('UNAVAILABLE')
    const selected = items.find((item) => lineKey(item) === lineKey(line))
    if (selected?.line_id && selected.line_id !== line.line_id)
      throw new MixedEditError('UNAVAILABLE')
    if (line.kind !== 'menu' && line.requires_today) throw new MixedEditError('UNAVAILABLE')
    if (line.line_id) seen.add(line.line_id)
  }
  return {
    ...quote,
    lines: row.lines,
    order_id: id,
    expected_version: row.expected_version,
    editable_until: row.editable_until,
  }
}
export async function quoteMixedEdit(
  orderId: string,
  items: MixedEditInput[],
  signal: AbortSignal,
): Promise<MixedEditQuote> {
  const { data, error, status } = await getSupabase()
    .rpc('quote_order_edit_v2', { order_id: orderId, items })
    .abortSignal(signal)
  if (error)
    throw new MixedEditError(
      status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE',
    )
  if (data?.error) throw new MixedEditError(String(data.error.code))
  return parseEdit(data?.data, data?.server_now, orderId, items)
}
export async function modifyMixedOrder(
  orderId: string,
  version: number,
  items: MixedEditInput[],
  fingerprint: string,
) {
  const { data, error } = await getSupabase()
    .rpc('modify_order_v2', {
      order_id: orderId,
      expected_version: version,
      items,
      quote_fingerprint: fingerprint,
    })
    .abortSignal(AbortSignal.timeout(20000))
  if (error) throw new MixedEditError('UNAVAILABLE')
  if (data?.error)
    throw new MixedEditError(
      String(data.error.code),
      data.error.code === 'QUOTE_CHANGED'
        ? parseEdit(data.error.quote, data.server_now, orderId, items)
        : undefined,
    )
  return parseDetail(data?.data, data?.server_now)
}
