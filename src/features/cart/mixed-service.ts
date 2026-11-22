import { getSupabase } from '@/lib/supabase'
import { CartError, type Quote } from './service'
import {
  lineKey,
  validMenuLine,
  type MixedInput,
  type MixedQuote,
  type MixedConfirmationRequest,
} from '@/features/orders/mixed'
import { parseDetail, OrderError } from '@/features/orders/service'

const messages: Record<string, string> = {
  MENU_CHANGED: 'El menú ha cambiado. Retira la selección antigua y elige de nuevo el menú de hoy.',
  BUSINESS_DAY_CHANGED: 'El menú pertenece a otro día. Retíralo y revisa el menú de hoy.',
  DRINK_UNAVAILABLE:
    'La bebida elegida ya no está disponible. Retira esa selección y elige de nuevo.',
  PRODUCT_UNAVAILABLE: 'Algún extra ya no está disponible. Revisa el carrito.',
  VALIDATION_ERROR: 'Revisa las selecciones, cantidades y límites del pedido.',
  EMPTY_ORDER: 'Añade al menos una selección al carrito.',
  FORBIDDEN: 'No tienes permiso para realizar pedidos.',
  UNAUTHENTICATED: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  ACCOUNT_UNCONFIRMED: 'Activa tu cuenta para realizar pedidos.',
  QUOTE_CHANGED:
    'El presupuesto ha cambiado. Revisa el importe y los componentes antes de confirmar de nuevo.',
}
export class MixedOrderError extends OrderError {
  constructor(
    code: string,
    readonly mixedQuote?: MixedQuote,
  ) {
    super(code)
    if (messages[code]) this.message = messages[code]
  }
}
export function parseMixedQuote(
  value: unknown,
  serverNow: unknown,
  items: readonly Readonly<MixedInput>[],
): MixedQuote {
  const row = value as Omit<MixedQuote, 'server_now'> | undefined
  if (
    !row ||
    !Array.isArray(row.lines) ||
    !Number.isSafeInteger(row.total_cents) ||
    row.total_cents < 1 ||
    row.total_cents > 999999999 ||
    typeof row.customer_name_snapshot !== 'string' ||
    typeof row.delivery_address_snapshot !== 'string' ||
    !/^[a-f0-9]{64}$/.test(row.quote_fingerprint) ||
    typeof serverNow !== 'string' ||
    !Number.isFinite(Date.parse(serverNow))
  )
    throw new MixedOrderError('UNAVAILABLE')
  const selection = new Map(items.map((i) => [lineKey(i), i.quantity])),
    seen = new Set<string>()
  let total = 0
  for (const line of row.lines) {
    if (
      !line ||
      (line.kind === 'menu'
        ? !validMenuLine(line)
        : line.kind !== 'product' ||
          typeof line.product_id !== 'string' ||
          typeof line.product_name_snapshot !== 'string' ||
          typeof line.category_name_snapshot !== 'string' ||
          !Number.isSafeInteger(line.unit_price_cents) ||
          line.unit_price_cents < 1 ||
          line.unit_price_cents > 1000000)
    )
      throw new MixedOrderError('UNAVAILABLE')
    const key = lineKey(line)
    if (
      seen.has(key) ||
      selection.get(key) !== line.quantity ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 99 ||
      line.subtotal_cents !== line.quantity * line.unit_price_cents
    )
      throw new MixedOrderError('UNAVAILABLE')
    seen.add(key)
    total += line.subtotal_cents
  }
  if (seen.size !== selection.size || total !== row.total_cents)
    throw new MixedOrderError('UNAVAILABLE')
  return { ...row, server_now: serverNow }
}
export async function quoteMixedOrder(
  items: MixedInput[],
  signal: AbortSignal,
): Promise<MixedQuote> {
  const { data, error } = await getSupabase().rpc('quote_order_v2', { items }).abortSignal(signal)
  if (error) throw new CartError('No se ha podido obtener el presupuesto. Inténtalo de nuevo.')
  if (data?.error) throw new MixedOrderError(String(data.error.code))
  return parseMixedQuote(data?.data, data?.server_now, items)
}
export async function confirmMixedOrder(request: MixedConfirmationRequest) {
  const args = {
    items: request.items,
    quote_fingerprint: request.quote_fingerprint,
    idempotency_key: request.idempotency_key,
  }
  const { data, error } = await getSupabase()
    .rpc('confirm_order_v2', args)
    .abortSignal(AbortSignal.timeout(20000))
  if (error) throw new MixedOrderError('UNAVAILABLE')
  if (data?.error)
    throw new MixedOrderError(
      String(data.error.code),
      data.error.code === 'QUOTE_CHANGED'
        ? parseMixedQuote(data.error.quote, data.server_now, request.items)
        : undefined,
    )
  return parseDetail(data?.data, data?.server_now)
}
// Quote C1 es compatible con el resumen común; no se altera su parser ni su fingerprint.
export type CartQuote = Quote | MixedQuote
