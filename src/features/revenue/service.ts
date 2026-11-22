import { getSupabase } from '@/lib/supabase'

export interface DailyRevenue {
  business_date: string
  timezone: 'Europe/Madrid'
  starts_at: string
  ends_at: string
  total_cents: number
  order_count: number
  average_cents: number
  delivered_count: number
  server_now: string
}
export class RevenueError extends Error {
  constructor(public readonly code = 'UNAVAILABLE') {
    super(
      ['FORBIDDEN', 'UNAUTHENTICATED', 'ACCOUNT_UNCONFIRMED'].includes(code)
        ? 'La facturación solo está disponible para owner con cuenta confirmada.'
        : 'No se ha podido cargar la facturación de hoy. Comprueba la conexión e inténtalo de nuevo.',
    )
  }
}
const day = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const midnight = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
export async function getDailyRevenue(signal: AbortSignal): Promise<DailyRevenue> {
  const { data, error } = await getSupabase().rpc('get_daily_revenue').abortSignal(signal)
  if (error || data?.error) throw new RevenueError(data?.error?.code)
  const row = data?.data as Omit<DailyRevenue, 'server_now'> | undefined
  const now = data?.server_now
  if (
    !row ||
    row.timezone !== 'Europe/Madrid' ||
    typeof now !== 'string' ||
    !Number.isFinite(Date.parse(now)) ||
    typeof row.starts_at !== 'string' ||
    !Number.isFinite(Date.parse(row.starts_at)) ||
    typeof row.ends_at !== 'string' ||
    !Number.isFinite(Date.parse(row.ends_at)) ||
    !integer(row.total_cents) ||
    !integer(row.order_count) ||
    !integer(row.average_cents) ||
    !integer(row.delivered_count)
  )
    throw new RevenueError()
  const start = new Date(row.starts_at)
  const end = new Date(row.ends_at)
  // Validar coherencia del contrato sin sustituir el reloj autoritativo por el del navegador.
  if (
    row.business_date !== day.format(new Date(now)) ||
    row.business_date !== day.format(start) ||
    midnight.format(start) !== '00:00:00' ||
    midnight.format(end) !== '00:00:00' ||
    ![23, 24, 25].includes((end.getTime() - start.getTime()) / 3600000) ||
    day.format(new Date(end.getTime() - 1)) !== row.business_date ||
    Date.parse(now) < start.getTime() ||
    Date.parse(now) >= end.getTime() ||
    row.delivered_count > row.order_count ||
    (row.order_count === 0
      ? row.total_cents !== 0 || row.average_cents !== 0
      : row.total_cents < row.order_count ||
        row.average_cents !== Math.round(row.total_cents / row.order_count))
  )
    throw new RevenueError()
  return { ...row, server_now: now }
}
