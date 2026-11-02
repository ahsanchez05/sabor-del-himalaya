import { getSupabase } from '@/lib/supabase'

export interface Category {
  id: string
  name: string
  slug: string
  sort_order: number
}
export interface Product {
  id: string
  category_id: string
  name: string
  description: string
  price_cents: number
  is_active: boolean
  version: number
  image_path?: string | null
}
export class CatalogError extends Error {
  constructor(readonly code: 'NOT_FOUND' | 'UNAVAILABLE') {
    super(
      code === 'NOT_FOUND'
        ? 'No está disponible en la carta actual.'
        : 'No se ha podido cargar la carta. Inténtalo de nuevo.',
    )
  }
}
const fields = 'id,category_id,name,description,price_cents,is_active,version,image_path'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// US-10: el filtro explícito evita categorías sin activos incluso para owner.
export async function listCategories(signal: AbortSignal): Promise<Category[]> {
  const { data, error } = await getSupabase()
    .from('categories')
    .select('id,name,slug,sort_order,products!inner(id)')
    .eq('products.is_active', true)
    .limit(1, { referencedTable: 'products' })
    .order('sort_order')
    .order('id')
    .abortSignal(signal)
  if (error) throw new CatalogError('UNAVAILABLE')
  return (data ?? []).map(({ id, name, slug, sort_order }) => ({ id, name, slug, sort_order }))
}
export async function getCategory(id: string, signal: AbortSignal): Promise<Category> {
  if (!uuid.test(id)) throw new CatalogError('NOT_FOUND')
  const { data, error } = await getSupabase()
    .from('categories')
    .select('id,name,slug,sort_order')
    .eq('id', id)
    .abortSignal(signal)
    .maybeSingle()
  if (error) throw new CatalogError('UNAVAILABLE')
  if (!data) throw new CatalogError('NOT_FOUND')
  return data
}
export async function listProducts(categoryId: string, signal: AbortSignal): Promise<Product[]> {
  if (!uuid.test(categoryId)) throw new CatalogError('NOT_FOUND')
  const products: Product[] = []
  // No truncar silenciosamente la carta al límite de filas de Data API.
  const pageSize = 200
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await getSupabase()
      .from('products')
      .select(fields)
      .eq('category_id', categoryId)
      .eq('is_active', true)
      .order('name')
      .order('id')
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal)
    if (error) throw new CatalogError('UNAVAILABLE')
    products.push(...(data ?? []))
    if ((data?.length ?? 0) < pageSize) return products
  }
}
export async function getProduct(id: string, signal: AbortSignal): Promise<Product> {
  if (!uuid.test(id)) throw new CatalogError('NOT_FOUND')
  const { data, error } = await getSupabase()
    .from('products')
    .select(fields)
    .eq('id', id)
    .eq('is_active', true)
    .abortSignal(signal)
    .maybeSingle()
  if (error) throw new CatalogError('UNAVAILABLE')
  if (!data || !data.is_active) throw new CatalogError('NOT_FOUND')
  return data
}
export async function getCategoryPage(id: string, signal: AbortSignal) {
  const category = await getCategory(id, signal)
  const products = await listProducts(id, signal)
  return { category, products }
}
export async function getProductPage(id: string, signal: AbortSignal) {
  const product = await getProduct(id, signal)
  const category = await getCategory(product.category_id, signal)
  return { category, product }
}
export const formatMoney = (cents: number) =>
  new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
  }).format(cents / 100)
