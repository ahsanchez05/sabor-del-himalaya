import { getSupabase } from '@/lib/supabase'
import type { Category, Product } from './service'
export interface ProductInput {
  name: string
  category_id: string
  description: string
  price: string
  image_path?: string | null
}
export type ProductErrors = Partial<Record<keyof ProductInput, string>>
export const fieldMessages: Required<ProductErrors> = {
  name: 'Introduce un nombre de entre 1 y 120 caracteres.',
  category_id: 'Selecciona una categoría válida.',
  description: 'Introduce una descripción de entre 1 y 500 caracteres.',
  price: 'Introduce un precio entre 0,01 y 10000,00 €, con un máximo de dos decimales.',
  image_path: 'La foto no está disponible. Vuelve a seleccionarla antes de guardar.',
}
export function parsePrice(value: string): number | undefined {
  const normalized = value.trim()
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(normalized)) return
  const [euros, decimals = ''] = normalized.split(/[.,]/)
  const cents = Number(euros) * 100 + Number(decimals.padEnd(2, '0'))
  return Number.isSafeInteger(cents) && cents >= 1 && cents <= 1000000 ? cents : undefined
}
export function priceInput(cents: number) {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`
}
export function validateProduct(input: ProductInput, creating: boolean): ProductErrors {
  const errors: ProductErrors = {}
  if (creating && (!input.name.trim() || [...input.name.trim()].length > 120))
    errors.name = fieldMessages.name
  if (creating && !uuid.test(input.category_id)) errors.category_id = fieldMessages.category_id
  if (!input.description.trim() || [...input.description.trim()].length > 500)
    errors.description = fieldMessages.description
  if (parsePrice(input.price) === undefined) errors.price = fieldMessages.price
  return errors
}
const messages: Record<string, string> = {
  FORBIDDEN: 'No tienes permiso para gestionar la carta.',
  UNAUTHENTICATED: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  ACCOUNT_UNCONFIRMED: 'Activa tu cuenta antes de acceder.',
  NOT_FOUND: 'Producto no encontrado.',
  VALIDATION_ERROR: 'Revisa los campos del producto.',
  VERSION_CONFLICT:
    'El producto ha cambiado. Revisa su estado actual antes de repetir la operación.',
}
export class CatalogAdminError extends Error {
  constructor(
    readonly code: string,
    readonly fields: ProductErrors = {},
  ) {
    super(
      messages[code] ??
        'No se ha podido comprobar el resultado. Revisa la carta antes de repetir la operación.',
    )
  }
}
export const adminAccessErrors = [
  'FORBIDDEN',
  'UNAUTHENTICATED',
  'ACCOUNT_UNCONFIRMED',
  'NOT_FOUND',
]
export function describeAdminError(cause: unknown) {
  return {
    message:
      cause instanceof CatalogAdminError && cause.code !== 'UNAVAILABLE'
        ? cause.message
        : 'No se ha podido cargar la gestión de carta. Inténtalo de nuevo.',
    clearData: cause instanceof CatalogAdminError && adminAccessErrors.includes(cause.code),
  }
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const columns = 'id,category_id,name,description,price_cents,is_active,version,image_path'
function product(value: unknown): Product {
  const row = value as Product
  if (
    !row ||
    typeof row.id !== 'string' ||
    !uuid.test(row.id) ||
    typeof row.category_id !== 'string' ||
    !uuid.test(row.category_id) ||
    typeof row.name !== 'string' ||
    typeof row.description !== 'string' ||
    typeof row.is_active !== 'boolean' ||
    !Number.isInteger(row.version) ||
    row.version < 1 ||
    !Number.isSafeInteger(row.price_cents) ||
    row.price_cents < 1 ||
    row.price_cents > 1000000
  )
    throw new CatalogAdminError('UNAVAILABLE')
  return row
}
function readError(status: number) {
  return new CatalogAdminError(
    status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE',
  )
}
export async function listAdminCategories(signal: AbortSignal): Promise<Category[]> {
  const roles = await getSupabase().rpc('my_roles').abortSignal(signal)
  if (roles.error) throw readError(roles.status)
  if (roles.data?.error) throw new CatalogAdminError(String(roles.data.error.code))
  if (!Array.isArray(roles.data?.data?.roles) || !roles.data.data.roles.includes('owner'))
    throw new CatalogAdminError('FORBIDDEN')
  const { data, error, status } = await getSupabase()
    .from('categories')
    .select('id,name,slug,sort_order')
    .order('sort_order')
    .order('id')
    .abortSignal(signal)
  if (error) throw readError(status)
  return data ?? []
}
export async function listAdminProducts(signal: AbortSignal): Promise<Product[]> {
  const all: Product[] = []
  for (let offset = 0; ; offset += 200) {
    const { data, error, status } = await getSupabase()
      .from('products')
      .select(columns)
      .order('name')
      .order('id')
      .range(offset, offset + 199)
      .abortSignal(signal)
    if (error) throw readError(status)
    all.push(...(data ?? []).map(product))
    if ((data?.length ?? 0) < 200) return all
  }
}
export async function getAdminProduct(id: string, signal: AbortSignal): Promise<Product> {
  if (!uuid.test(id)) throw new CatalogAdminError('NOT_FOUND')
  const { data, error, status } = await getSupabase()
    .from('products')
    .select(columns)
    .eq('id', id)
    .abortSignal(signal)
    .maybeSingle()
  if (error) throw readError(status)
  if (!data) throw new CatalogAdminError('NOT_FOUND')
  return product(data)
}
export async function listAdminCatalog(signal: AbortSignal) {
  const [products, categories] = await Promise.all([
    listAdminProducts(signal),
    listAdminCategories(signal),
  ])
  return { products, categories }
}
async function mutation(name: string, args: Record<string, unknown>): Promise<Product> {
  const { data, error, status } = await getSupabase()
    .rpc(name, args)
    .abortSignal(AbortSignal.timeout(20000))
  if (error) throw readError(status)
  if (data?.error) {
    const errors: ProductErrors = {}
    for (const field of [
      'name',
      'category_id',
      'description',
      'price_cents',
      'image_path',
    ] as const) {
      if (data.error.field_errors?.[field]) {
        const key = field === 'price_cents' ? 'price' : field
        errors[key] = fieldMessages[key]
      }
    }
    throw new CatalogAdminError(String(data.error.code), errors)
  }
  return product(data?.data)
}
export function createProduct(input: ProductInput) {
  return mutation(input.image_path === undefined ? 'create_product' : 'create_product_with_image', {
    name: input.name.trim(),
    category_id: input.category_id,
    description: input.description.trim(),
    price_cents: parsePrice(input.price),
    ...(input.image_path === undefined ? {} : { image_path: input.image_path }),
  })
}
export function updateProduct(id: string, version: number, input: ProductInput) {
  return mutation(input.image_path === undefined ? 'update_product' : 'update_product_with_image', {
    product_id: id,
    expected_version: version,
    description: input.description.trim(),
    price_cents: parsePrice(input.price),
    ...(input.image_path === undefined ? {} : { image_path: input.image_path }),
  })
}
export function retireProduct(id: string, version: number) {
  return mutation('retire_product', { product_id: id, expected_version: version })
}
