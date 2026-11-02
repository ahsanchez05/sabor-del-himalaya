import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { useVisibleQuery } from '../useVisibleQuery'
import { CatalogError } from '@/features/catalog/service'

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('D12: refresca cada 5 s, pausa al ocultar y limpia al desmontar', async () => {
  const load = vi.fn<(signal: AbortSignal) => Promise<string>>().mockResolvedValue('carta')
  const wrapper = mount(
    defineComponent({
      setup() {
        useVisibleQuery(() => 'one', load)
        return () => h('div')
      },
    }),
  )
  await flushPromises()
  await vi.advanceTimersByTimeAsync(5000)
  expect(load).toHaveBeenCalledTimes(2)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(10000)
  expect(load).toHaveBeenCalledTimes(2)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  await flushPromises()
  expect(load).toHaveBeenCalledTimes(3)
  wrapper.unmount()
  await vi.advanceTimersByTimeAsync(10000)
  expect(load).toHaveBeenCalledTimes(3)
})

it('ignora una respuesta de la ruta anterior aunque llegue después', async () => {
  const key = ref('one')
  let finish!: (value: string) => void
  const load = vi
    .fn<(signal: AbortSignal) => Promise<string>>()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    .mockResolvedValue('second')
  let query!: ReturnType<typeof useVisibleQuery<string>>
  const wrapper = mount(
    defineComponent({
      setup() {
        query = useVisibleQuery(key, load)
        return () => h('div')
      },
    }),
  )
  key.value = 'two'
  await flushPromises()
  finish('first')
  await flushPromises()
  expect(query.data.value).toBe('second')
  expect(load.mock.calls[0]![0].aborted).toBe(true)
  wrapper.unmount()
})

it('conserva datos desactualizados si falla la red y elimina el producto si se retira', async () => {
  const load = vi
    .fn<(signal: AbortSignal) => Promise<string>>()
    .mockResolvedValueOnce('plato')
    .mockRejectedValueOnce(new CatalogError('UNAVAILABLE'))
    .mockRejectedValueOnce(new CatalogError('NOT_FOUND'))
  let query!: ReturnType<typeof useVisibleQuery<string>>
  const wrapper = mount(
    defineComponent({
      setup() {
        query = useVisibleQuery(() => 'one', load)
        return () => h('div')
      },
    }),
  )
  await flushPromises()
  await query.refresh()
  expect(query.data.value).toBe('plato')
  expect(query.error.value).toContain('No se ha podido cargar')
  await query.refresh()
  expect(query.data.value).toBeUndefined()
  expect(query.notFound.value).toBe(true)
  wrapper.unmount()
})
