// US-01 CA-01.1; D11; contrato Auth signUp en docs/05_api_y_transacciones.md.
export interface Registration {
  fullName: string
  email: string
  deliveryAddress: string
  username: string
  password: string
}
export type RegistrationErrors = Partial<Record<keyof Registration, string>>
export const normalizeUsername = (value: string) => value.trim().toLowerCase()

export function validateRegistration(input: Registration): RegistrationErrors {
  const errors: RegistrationErrors = {}
  const length = (value: string) => [...value.trim()].length
  if (length(input.fullName) < 1 || length(input.fullName) > 100)
    errors.fullName = 'Introduce un nombre de entre 1 y 100 caracteres.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()))
    errors.email = 'Introduce un correo válido.'
  if (length(input.deliveryAddress) < 1 || length(input.deliveryAddress) > 300)
    errors.deliveryAddress = 'Introduce una dirección de entre 1 y 300 caracteres.'
  if (!/^[a-z0-9_]{3,30}$/.test(normalizeUsername(input.username)))
    errors.username = 'Usa entre 3 y 30 letras sin acentos, números o guion bajo.'
  if ([...input.password].length < 6)
    errors.password = 'La contraseña debe tener al menos 6 caracteres.'
  return errors
}
