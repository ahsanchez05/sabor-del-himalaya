import { getSupabase } from '@/lib/supabase'
import { parseQuote, type ItemInput, type Quote } from '@/features/cart/service'
import { OrderError, parseDetail, type OrderDetail } from './service'
export interface EditQuote extends Quote {
  order_id: string
  expected_version: number
  editable_until: string
}
export class OrderChangeError extends OrderError {
  constructor(
    code: string,
    readonly editQuote?: EditQuote,
  ) {
    super(code, editQuote)
  }
}
function parseEditQuote(
  value: unknown,
  serverNow: unknown,
  id: string,
  items: ItemInput[],
): EditQuote {
  const row = value as EditQuote | undefined
  if (
    !row ||
    row.order_id !== id ||
    !Number.isInteger(row.expected_version) ||
    row.expected_version < 1 ||
    !Number.isFinite(Date.parse(row.editable_until))
  )
    throw new OrderChangeError('UNAVAILABLE')
  return {
    ...parseQuote(row, serverNow, items),
    order_id: id,
    expected_version: row.expected_version,
    editable_until: row.editable_until,
  }
}
export async function quoteOrderEdit(
  orderId: string,
  items: ItemInput[],
  signal: AbortSignal,
): Promise<EditQuote> {
  const { data, error, status } = await getSupabase()
    .rpc('quote_order_edit', { order_id: orderId, items })
    .abortSignal(signal)
  if (error)
    throw new OrderChangeError(
      status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE',
    )
  if (data?.error) throw new OrderChangeError(String(data.error.code))
  return parseEditQuote(data?.data, data?.server_now, orderId, items)
}
export async function modifyOrder(
  orderId: string,
  version: number,
  items: ItemInput[],
  fingerprint: string,
): Promise<OrderDetail> {
  const { data, error } = await getSupabase()
    .rpc('modify_order', {
      order_id: orderId,
      expected_version: version,
      items,
      quote_fingerprint: fingerprint,
    })
    .abortSignal(AbortSignal.timeout(20000))
  if (error) throw new OrderChangeError('UNAVAILABLE')
  if (data?.error)
    throw new OrderChangeError(
      String(data.error.code),
      data.error.code === 'QUOTE_CHANGED'
        ? parseEditQuote(data.error.quote, data.server_now, orderId, items)
        : undefined,
    )
  return parseDetail(data?.data, data?.server_now)
}
export async function cancelOrder(orderId: string, version: number): Promise<OrderDetail> {
  const { data, error } = await getSupabase()
    .rpc('cancel_order', { order_id: orderId, expected_version: version })
    .abortSignal(AbortSignal.timeout(20000))
  if (error) throw new OrderChangeError('UNAVAILABLE')
  if (data?.error) throw new OrderChangeError(String(data.error.code))
  return parseDetail(data?.data, data?.server_now)
}
export async function activeOrderProducts(ids: string[], signal: AbortSignal): Promise<string[]> {
  const { data, error } = await getSupabase()
    .from('products')
    .select('id')
    .in('id', ids)
    .eq('is_active', true)
    .abortSignal(signal)
  if (error) throw new OrderChangeError('UNAVAILABLE')
  return (data ?? []).map((product) => String(product.id))
}
