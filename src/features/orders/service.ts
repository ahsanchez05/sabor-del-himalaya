import { getSupabase } from '@/lib/supabase'
import { lineKey, validMenuLine, type MenuQuoteLine } from './mixed'
import { parseQuote, type ItemInput, type Quote } from '@/features/cart/service'
export type OrderStatus = 'recibido' | 'en_preparacion' | 'entregado' | 'cancelado'
export interface OrderSummary {
  id: string
  status: OrderStatus
  confirmed_at: string
  total_cents: number
  version: number
  editable_until: string
  can_modify: boolean
  can_cancel: boolean
}
export interface ProductOrderLine {
  kind?: 'product'
  id: string
  product_id: string
  product_name_snapshot: string
  category_name_snapshot: string
  unit_price_cents: number
  quantity: number
  subtotal_cents: number
}
export type OrderLine = ProductOrderLine | (MenuQuoteLine & { id: string })
export interface OrderDetail extends OrderSummary {
  customer_id: string
  customer_name_snapshot: string
  delivery_address_snapshot: string
  items: OrderLine[]
  server_now: string
}
export interface Cursor {
  confirmed_at: string
  id: string
}
export interface OrderPage {
  orders: OrderSummary[]
  next_cursor: Cursor | null
}
export interface ConfirmationRequest {
  readonly items: readonly Readonly<ItemInput>[]
  readonly quote_fingerprint: string
  readonly idempotency_key: string
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const statuses = ['recibido', 'en_preparacion', 'entregado', 'cancelado']
const messages: Record<string, string> = {
  NOT_FOUND: 'Pedido no encontrado.',
  VERSION_CONFLICT: 'El pedido ha cambiado. Revisa el estado actual antes de guardar de nuevo.',
  EDIT_WINDOW_EXPIRED: 'Ha terminado el plazo de diez minutos.',
  INVALID_STATE: 'El pedido ya no admite cambios.',
  UNAUTHENTICATED: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  ACCOUNT_UNCONFIRMED: 'Activa tu cuenta para consultar o confirmar pedidos.',
  FORBIDDEN: 'No tienes acceso a esta operación.',
  VALIDATION_ERROR: 'Revisa los datos del pedido y sus límites.',
  EMPTY_ORDER: 'Añade al menos un producto.',
  PRODUCT_UNAVAILABLE: 'Algún producto ya no está disponible. Revisa el carrito.',
  MIXED_ORDER_REQUIRES_V2:
    'La edición de pedidos con menú todavía no está disponible. Puedes cancelar el pedido dentro del plazo.',
  QUOTE_CHANGED: 'El presupuesto ha cambiado. Revisa el nuevo importe y confirma de nuevo.',
  IDEMPOTENCY_CONFLICT:
    'No se ha podido resolver esta confirmación. Consulta Mis pedidos antes de realizar otra compra.',
}
export class OrderError extends Error {
  constructor(
    readonly code: string,
    readonly quote?: Quote,
  ) {
    super(
      messages[code] ??
        'No se ha podido comprobar el resultado. Reintenta la misma confirmación o consulta Mis pedidos.',
    )
  }
}
export function validSummary(value: unknown): value is OrderSummary {
  const row = value as OrderSummary | null
  return (
    !!row &&
    typeof row.id === 'string' &&
    uuid.test(row.id) &&
    statuses.includes(row.status) &&
    Number.isSafeInteger(row.total_cents) &&
    row.total_cents >= 1 &&
    row.total_cents <= 999999999 &&
    Number.isInteger(row.version) &&
    row.version > 0 &&
    Number.isFinite(Date.parse(row.confirmed_at))
  )
}
export function parseDetail(value: unknown, serverNow: unknown): OrderDetail {
  const row = value as OrderDetail
  if (
    !validSummary(row) ||
    typeof row.customer_id !== 'string' ||
    !uuid.test(row.customer_id) ||
    typeof row.customer_name_snapshot !== 'string' ||
    typeof row.delivery_address_snapshot !== 'string' ||
    typeof serverNow !== 'string' ||
    !Number.isFinite(Date.parse(serverNow)) ||
    !Array.isArray(row.items) ||
    !row.items.length
  )
    throw new OrderError('UNAVAILABLE')
  let total = 0
  const ids = new Set<string>()
  const identities = new Set<string>()
  for (const item of row.items) {
    if (
      !item ||
      (item.kind === 'menu'
        ? !validMenuLine(item)
        : (item.kind !== undefined && item.kind !== 'product') ||
          typeof item.product_id !== 'string') ||
      typeof item.id !== 'string' ||
      !uuid.test(item.id) ||
      ids.has(item.id) ||
      typeof item.product_name_snapshot !== 'string' ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 99 ||
      !Number.isSafeInteger(item.unit_price_cents) ||
      item.unit_price_cents < 1 ||
      item.unit_price_cents > 1000000 ||
      item.subtotal_cents !== item.unit_price_cents * item.quantity
    )
      throw new OrderError('UNAVAILABLE')
    const identity = lineKey(item)
    if (identities.has(identity)) throw new OrderError('UNAVAILABLE')
    identities.add(identity)
    ids.add(item.id)
    total += item.subtotal_cents
  }
  if (total !== row.total_cents) throw new OrderError('UNAVAILABLE')
  return { ...row, server_now: serverNow }
}
export async function confirmOrder(request: ConfirmationRequest): Promise<OrderDetail> {
  const { data, error } = await getSupabase()
    .rpc('confirm_order', request)
    .abortSignal(AbortSignal.timeout(20000))
  if (error) throw new OrderError('UNAVAILABLE')
  if (data?.error) {
    const changed =
      data.error.code === 'QUOTE_CHANGED'
        ? parseQuote(data.error.quote, data.server_now, request.items)
        : undefined
    throw new OrderError(String(data.error.code), changed)
  }
  return parseDetail(data?.data, data?.server_now)
}
export async function getOrderDetail(id: string, signal: AbortSignal): Promise<OrderDetail> {
  if (!uuid.test(id)) throw new OrderError('NOT_FOUND')
  const { data, error, status } = await getSupabase()
    .rpc('get_order_detail', { order_id: id })
    .abortSignal(signal)
  if (error)
    throw new OrderError(
      status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE',
    )
  if (data?.error) throw new OrderError(String(data.error.code))
  return parseDetail(data?.data, data?.server_now)
}
export async function listMyOrders(cursor: Cursor | null, signal: AbortSignal): Promise<OrderPage> {
  const { data, error, status } = await getSupabase()
    .rpc('list_my_orders', { cursor, limit: 20 })
    .abortSignal(signal)
  if (error)
    throw new OrderError(
      status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE',
    )
  if (data?.error) throw new OrderError(String(data.error.code))
  const page = data?.data as OrderPage | undefined
  if (
    !page ||
    !Array.isArray(page.orders) ||
    !page.orders.every(validSummary) ||
    (page.next_cursor !== null &&
      (!page.next_cursor ||
        !uuid.test(page.next_cursor.id) ||
        !Number.isFinite(Date.parse(page.next_cursor.confirmed_at))))
  )
    throw new OrderError('UNAVAILABLE')
  return page
}
export const statusLabels: Record<OrderStatus, string> = {
  recibido: 'Recibido',
  en_preparacion: 'En preparación',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
}
export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Madrid',
  }).format(new Date(iso))
export function describeOrderError(cause: unknown) {
  const error = cause instanceof OrderError ? cause : new OrderError('UNAVAILABLE')
  return {
    message:
      error.code === 'UNAVAILABLE'
        ? 'No se han podido actualizar los pedidos. Comprueba la conexión e inténtalo de nuevo.'
        : error.message,
    clearData: ['NOT_FOUND', 'UNAUTHENTICATED', 'ACCOUNT_UNCONFIRMED', 'FORBIDDEN'].includes(
      error.code,
    ),
  }
}
