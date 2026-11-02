import { getSupabase } from '@/lib/supabase'
import {
  getOrderDetail,
  parseDetail,
  validSummary,
  OrderError,
  type OrderSummary,
  type Cursor,
  type OrderStatus,
  type OrderDetail,
} from '@/features/orders/service'
export interface RestaurantOrder extends Omit<OrderSummary, 'can_modify' | 'can_cancel'> {
  customer_id: string
  customer_name_snapshot: string
  delivery_address_snapshot: string
}
export interface RestaurantPage {
  orders: RestaurantOrder[]
  next_cursor: Cursor | null
  server_now: string
}
export type NextStatus = 'en_preparacion' | 'entregado'
const messages: Record<string, string> = {
  UNAVAILABLE:
    'No se ha podido comprobar el resultado. Recarga el estado actual antes de continuar.',
  VERSION_CONFLICT:
    'El pedido ha cambiado. Revisa el estado y los productos actuales antes de continuar.',
  PREPARATION_TOO_EARLY:
    'La preparación solo puede comenzar al terminar los diez minutos de edición del cliente.',
  INVALID_STATE: 'Esta transición ya no está disponible. Revisa el estado actual.',
  FORBIDDEN: 'No tienes permiso para operar los pedidos del restaurante.',
  UNAUTHENTICATED: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  ACCOUNT_UNCONFIRMED: 'Activa tu cuenta para acceder al restaurante.',
  NOT_FOUND: 'Pedido no encontrado.',
  VALIDATION_ERROR: 'Revisa el pedido, la versión y el estado solicitado.',
}
export class RestaurantError extends OrderError {
  constructor(code: string) {
    super(code)
    this.message = messages[code] ?? messages.UNAVAILABLE!
  }
}
export const restaurantAccessErrors = ['UNAUTHENTICATED', 'ACCOUNT_UNCONFIRMED', 'FORBIDDEN']
function transport(status: number) {
  return new RestaurantError(
    status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE',
  )
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const validTime = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
async function requireStaff(signal: AbortSignal) {
  const { data, error, status } = await getSupabase().rpc('my_roles').abortSignal(signal)
  if (error) throw transport(status)
  if (data?.error) throw new RestaurantError(String(data.error.code))
  if (
    !Array.isArray(data?.data?.roles) ||
    !data.data.roles.some((role: unknown) => role === 'owner' || role === 'operator')
  )
    throw new RestaurantError('FORBIDDEN')
}
export async function listRestaurantOrders(
  filter: OrderStatus | null,
  cursor: Cursor | null,
  signal: AbortSignal,
): Promise<RestaurantPage> {
  const { data, error, status } = await getSupabase()
    .rpc('list_restaurant_orders', { status: filter, cursor, limit: 20 })
    .abortSignal(signal)
  if (error) throw transport(status)
  if (data?.error) throw new RestaurantError(String(data.error.code))
  const page = data?.data as Omit<RestaurantPage, 'server_now'> | undefined
  if (
    !page ||
    !Array.isArray(page.orders) ||
    !validTime(data.server_now) ||
    !page.orders.every(
      (row) =>
        validSummary(row) &&
        validTime(row.editable_until) &&
        typeof row.customer_id === 'string' &&
        uuid.test(row.customer_id) &&
        typeof row.customer_name_snapshot === 'string' &&
        typeof row.delivery_address_snapshot === 'string',
    ) ||
    (page.next_cursor !== null &&
      (!page.next_cursor ||
        !uuid.test(page.next_cursor.id) ||
        !validTime(page.next_cursor.confirmed_at)))
  )
    throw new RestaurantError('UNAVAILABLE')
  return { ...page, server_now: data.server_now }
}
export async function getRestaurantOrder(id: string, signal: AbortSignal): Promise<OrderDetail> {
  await requireStaff(signal)
  try {
    return await getOrderDetail(id, signal)
  } catch (cause) {
    throw new RestaurantError(cause instanceof OrderError ? cause.code : 'UNAVAILABLE')
  }
}
export async function setOrderStatus(
  id: string,
  version: number,
  nextStatus: NextStatus,
): Promise<OrderDetail> {
  if (nextStatus !== 'en_preparacion' && nextStatus !== 'entregado')
    throw new RestaurantError('INVALID_STATE')
  const { data, error, status } = await getSupabase()
    .rpc('set_order_status', { order_id: id, expected_version: version, next_status: nextStatus })
    .abortSignal(AbortSignal.timeout(20000))
  if (error) throw transport(status)
  if (data?.error) throw new RestaurantError(String(data.error.code))
  try {
    return parseDetail(data?.data, data?.server_now)
  } catch {
    throw new RestaurantError('UNAVAILABLE')
  }
}
