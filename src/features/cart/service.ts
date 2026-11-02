import { getSupabase } from '@/lib/supabase'

export interface ItemInput {
  product_id: string
  quantity: number
}
export interface QuoteLine extends ItemInput {
  product_name_snapshot: string
  category_name_snapshot: string
  unit_price_cents: number
  product_version: number | null
  subtotal_cents: number
}
export interface Quote {
  lines: QuoteLine[]
  total_cents: number
  customer_name_snapshot: string
  delivery_address_snapshot: string
  quote_fingerprint: string
  server_now: string
}
export class CartError extends Error {}
const messages: Record<string, string> = {
  UNAUTHENTICATED: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  ACCOUNT_UNCONFIRMED: 'Activa tu cuenta antes de realizar pedidos.',
  FORBIDDEN: 'No tienes acceso para realizar pedidos.',
  PRODUCT_UNAVAILABLE: 'Algún producto ya no está disponible. Quítalo del carrito para continuar.',
  EMPTY_ORDER: 'Añade al menos un producto al carrito.',
  VALIDATION_ERROR: 'Revisa las cantidades y el límite de importe del pedido.',
}

export async function quoteOrder(items: ItemInput[], signal: AbortSignal): Promise<Quote> {
  const { data, error } = await getSupabase().rpc('quote_order', { items }).abortSignal(signal)
  if (error)
    throw new CartError(
      'No se ha podido obtener el presupuesto. Comprueba la conexión e inténtalo de nuevo.',
    )
  if (data?.error)
    throw new CartError(
      messages[data.error.code] ?? 'No se ha podido obtener el presupuesto. Inténtalo de nuevo.',
    )
  return parseQuote(data?.data, data?.server_now, items)
}

export function parseQuote(value: unknown, serverNow: unknown, items: readonly ItemInput[]): Quote {
  const quote = value as Omit<Quote, 'server_now'> | undefined
  if (
    !quote ||
    !Array.isArray(quote.lines) ||
    !Number.isSafeInteger(quote.total_cents) ||
    quote.total_cents < 1 ||
    quote.total_cents > 999999999 ||
    typeof quote.customer_name_snapshot !== 'string' ||
    typeof quote.delivery_address_snapshot !== 'string' ||
    typeof quote.quote_fingerprint !== 'string' ||
    !/^[a-f0-9]{64}$/.test(quote.quote_fingerprint) ||
    typeof serverNow !== 'string' ||
    !Number.isFinite(Date.parse(serverNow))
  ) {
    throw new CartError('No se ha podido comprobar el presupuesto. Inténtalo de nuevo.')
  }
  // Rechazar respuestas incompletas sin presentar importes de otra selección.
  const selection = new Map(items.map((item) => [item.product_id, item.quantity]))
  const ids = new Set<string>()
  let total = 0
  for (const line of quote.lines) {
    if (
      ids.has(line.product_id) ||
      selection.get(line.product_id) !== line.quantity ||
      typeof line.product_name_snapshot !== 'string' ||
      typeof line.category_name_snapshot !== 'string' ||
      !Number.isSafeInteger(line.unit_price_cents) ||
      line.unit_price_cents < 1 ||
      line.unit_price_cents > 1000000 ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 99 ||
      line.subtotal_cents !== line.unit_price_cents * line.quantity
    ) {
      throw new CartError('No se ha podido comprobar el presupuesto. Inténtalo de nuevo.')
    }
    ids.add(line.product_id)
    total += line.subtotal_cents
  }
  if (ids.size !== selection.size || total !== quote.total_cents)
    throw new CartError('No se ha podido comprobar el presupuesto. Inténtalo de nuevo.')
  return { ...quote, server_now: serverNow as string }
}
