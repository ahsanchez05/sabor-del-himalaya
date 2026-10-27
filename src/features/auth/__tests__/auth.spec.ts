import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Session, AuthChangeEvent } from '@supabase/supabase-js'
import { validateRegistration } from '../validation'

type MockAsync = (...args: unknown[]) => Promise<unknown>
type AuthListener = (event: AuthChangeEvent, value: Session | null) => void

const mocks = vi.hoisted(() => ({
  signUp: vi.fn<MockAsync>(),
  verifyOtp: vi.fn<MockAsync>(),
  signOut: vi.fn<MockAsync>(),
  setSession: vi.fn<MockAsync>(),
  rpc: vi.fn<MockAsync>(),
  getSession: vi.fn<MockAsync>(),
  onAuthStateChange: vi.fn<(callback: AuthListener) => void>(),
  confirmationSignOut: vi.fn<MockAsync>(),
}))
vi.mock('@/lib/supabase', () => ({
  getSupabaseConfig: () => ({ url: 'http://localhost:54321', key: 'sb_publishable_test' }),
  getSupabase: () => ({ auth: mocks, rpc: mocks.rpc }),
  createConfirmationClient: () => ({
    auth: { verifyOtp: mocks.verifyOtp, signOut: mocks.confirmationSignOut },
  }),
}))
import { confirmAccount, login, register } from '../service'
import { useAuthStore } from '@/stores/auth'

const valid = {
  fullName: ' Ana ',
  email: ' ana@example.test ',
  deliveryAddress: ' Calle 1 ',
  username: ' ANA_1 ',
  password: ' abc12',
}
const session = { access_token: 'access', refresh_token: 'refresh', user: { id: 'one' } } as Session
beforeEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  setActivePinia(createPinia())
  mocks.signUp.mockResolvedValue({ data: { session: null }, error: null })
  mocks.signOut.mockResolvedValue({ error: null })
  mocks.confirmationSignOut.mockResolvedValue({ error: null })
  mocks.verifyOtp.mockResolvedValue({ error: null })
  mocks.setSession.mockResolvedValue({ error: null })
  mocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
  mocks.rpc.mockResolvedValue({ data: { data: { roles: ['customer'] }, error: null }, error: null })
})

describe('US-01 · CA-01.1 y D11', () => {
  it('exige todos los datos y seis caracteres de contraseña', () => {
    expect(validateRegistration(valid)).toEqual({})
    expect(
      Object.keys(
        validateRegistration({
          fullName: '',
          email: '',
          deliveryAddress: '',
          username: '',
          password: '',
        }),
      ),
    ).toHaveLength(5)
    expect(validateRegistration({ ...valid, password: '12345' }).password).toBeDefined()
    expect(
      validateRegistration({
        ...valid,
        fullName: 'a'.repeat(101),
        deliveryAddress: 'a'.repeat(301),
        username: 'niño',
      }),
    ).toMatchObject({
      fullName: expect.any(String),
      deliveryAddress: expect.any(String),
      username: expect.any(String),
    })
  })
  it('normaliza datos de alta, conserva exactamente la contraseña y no envía roles', async () => {
    await register(valid)
    expect(mocks.signUp).toHaveBeenCalledWith({
      email: 'ana@example.test',
      password: ' abc12',
      options: { data: { username: 'ana_1', full_name: 'Ana', delivery_address: 'Calle 1' } },
    })
  })
  it('no trata fallos de envío como registro completado ni filtra errores internos', async () => {
    mocks.signUp.mockResolvedValue({
      data: {},
      error: { message: 'internal email SQL detail', status: 500 },
    })
    await expect(register(valid)).rejects.toThrow('No se ha podido completar el registro')
  })
  it('descarta una sesión inesperada si se desactiva la confirmación en el entorno', async () => {
    mocks.signUp.mockResolvedValue({ data: { session }, error: null })
    await expect(register(valid)).rejects.toThrow('confirmación por correo')
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})

describe('US-02 · CA-02.1/02.2', () => {
  it('verifica el token y elimina la sesión temporal sin instalarla en la aplicación', async () => {
    await confirmAccount('unique-token', 'signup')
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: 'unique-token', type: 'signup' })
    expect(mocks.confirmationSignOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(mocks.setSession).not.toHaveBeenCalled()
  })
  it('rechaza callback incompleto o de otro tipo sin contactar Auth', async () => {
    await expect(confirmAccount('', 'signup')).rejects.toThrow('no es válido')
    await expect(confirmAccount('token', 'recovery')).rejects.toThrow('no es válido')
    expect(mocks.verifyOtp).not.toHaveBeenCalled()
  })
  it('muestra el mismo error para enlace inválido, usado o caducado', async () => {
    mocks.verifyOtp.mockResolvedValue({ error: { code: 'otp_expired' } })
    await expect(confirmAccount('used', 'signup')).rejects.toThrow('ya se ha usado o ha caducado')
  })
})

describe('US-03 · CA-03.1', () => {
  it('usa usuario normalizado y conserva password; instala solo los tokens de Auth', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ data: { session }, error: null })))
    vi.stubGlobal('fetch', fetch)
    await login(' ANA_1 ', ' abc12')
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({
      username: 'ana_1',
      password: ' abc12',
    })
    expect(mocks.setSession).toHaveBeenCalledWith(session)
  })
  it('no concede sesión a credenciales inválidas y respeta Retry-After', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(new Response('{}', { status: 401 }))
        .mockResolvedValueOnce(
          new Response('{}', { status: 429, headers: { 'Retry-After': '120' } }),
        ),
    )
    await expect(login('ana', 'bad')).rejects.toThrow(
      'Usuario o contraseña incorrectos, o cuenta sin activar.',
    )
    await expect(login('ana', 'bad')).rejects.toMatchObject({ retryAfter: 120 })
    expect(mocks.setSession).not.toHaveBeenCalled()
  })
  it('ignora permisos recibidos tarde después de cerrar sesión', async () => {
    let listener!: (event: AuthChangeEvent, value: Session | null) => void
    mocks.onAuthStateChange.mockImplementation((callback) => {
      listener = callback
    })
    const store = useAuthStore()
    await store.initialize()
    let resolve!: (value: unknown) => void
    mocks.rpc.mockReturnValue(
      new Promise((done) => {
        resolve = done
      }),
    )
    listener('SIGNED_IN', session)
    await new Promise((done) => setTimeout(done, 5))
    await store.signOut()
    resolve({ data: { data: { roles: ['owner'] }, error: null }, error: null })
    await new Promise((done) => setTimeout(done, 5))
    expect(store.roles).toEqual([])
    expect(store.signedIn).toBe(false)
  })
})
