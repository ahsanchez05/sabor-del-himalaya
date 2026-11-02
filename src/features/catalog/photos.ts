import { getSupabase, getSupabaseConfig } from '@/lib/supabase'

export const maxPhotoBytes = 5 * 1024 * 1024
const types = ['image/jpeg', 'image/png', 'image/webp']
const imagePath = /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(?:jpg|png|webp)$/
export function validatePhoto(file: File) {
  if (!types.includes(file.type)) throw new Error('Selecciona una foto JPEG, PNG o WebP.')
  if (!file.size || file.size > maxPhotoBytes)
    throw new Error('La foto debe ocupar como máximo 5 MiB y no estar vacía.')
}
export function productImageUrl(path: string | null | undefined) {
  if (!path || !imagePath.test(path)) return undefined
  return `${getSupabaseConfig().url}/storage/v1/object/public/product-images/${path}`
}
export async function uploadProductPhoto(file: File, owner: string): Promise<string> {
  validatePhoto(file)
  // Decodificar y recodificar evita guardar metadatos o contenido ajeno a una imagen.
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('No se puede leer esta foto. Elige otra imagen.')
  }
  let image: Blob
  try {
    if (bitmap.width * bitmap.height > 24000000)
      throw new Error('La foto es demasiado grande. Usa una imagen de hasta 24 megapíxeles.')
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No se puede preparar la foto en este navegador.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('No se puede preparar la foto.'))),
        'image/webp',
        0.85,
      ),
    )
  } finally {
    bitmap.close()
  }
  if (image.size > maxPhotoBytes)
    throw new Error('La foto preparada supera 5 MiB. Elige una imagen más pequeña.')
  const extension = image.type === 'image/webp' ? 'webp' : 'png'
  const path = `${owner}/${crypto.randomUUID()}.${extension}`
  const { data, error } = await getSupabase().auth.getSession()
  if (error || data.session?.user.id !== owner)
    throw new Error('Tu sesión ha cambiado. Vuelve a iniciar sesión antes de subir la foto.')
  const { url, key } = getSupabaseConfig()
  try {
    const response = await fetch(`${url}/storage/v1/object/product-images/${path}`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${data.session.access_token}`,
        'Content-Type': image.type,
        'x-upsert': 'false',
      },
      body: image,
      signal: AbortSignal.timeout(20000),
    })
    if (!response.ok) throw new Error('UPLOAD_FAILED')
  } catch {
    throw new Error(
      'No se ha podido subir la foto. No se ha enviado el producto; puedes reintentar.',
    )
  }
  return path
}
