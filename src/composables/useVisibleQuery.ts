import { onMounted, onUnmounted, ref, shallowRef, watch, type WatchSource } from 'vue'
import { CatalogError } from '@/features/catalog/service'

// D12: refresco cada 5 s y al foco; solo la petición vigente puede publicar datos.
export function useVisibleQuery<T>(
  key: WatchSource<string>,
  load: (signal: AbortSignal) => Promise<T>,
  options: {
    enabled?: () => boolean
    describeError?: (cause: unknown) => { message: string; clearData: boolean }
  } = {},
) {
  const data = shallowRef<T>()
  const pending = ref(false)
  const error = ref('')
  const notFound = ref(false)
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let generation = 0
  let mounted = false
  async function refresh() {
    if (pending.value || document.hidden || options.enabled?.() === false) return
    const current = ++generation
    controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    pending.value = true
    try {
      const result = await load(signal)
      if (current !== generation) return
      data.value = result
      error.value = ''
      notFound.value = false
    } catch (cause) {
      if (current !== generation) return
      const described = options.describeError?.(cause)
      notFound.value =
        described?.clearData ?? (cause instanceof CatalogError && cause.code === 'NOT_FOUND')
      if (notFound.value) data.value = undefined
      error.value =
        described?.message ??
        (cause instanceof CatalogError
          ? cause.message
          : 'No se ha podido cargar la carta. Inténtalo de nuevo.')
    } finally {
      if (current === generation) pending.value = false
    }
  }
  function visibility() {
    clearInterval(timer)
    if (!document.hidden) {
      void refresh()
      timer = setInterval(() => void refresh(), 5000)
    }
  }
  watch(
    key,
    () => {
      ++generation
      controller?.abort()
      data.value = undefined
      error.value = ''
      notFound.value = false
      pending.value = false
      if (mounted) void refresh()
    },
    { flush: 'sync' },
  )
  const focus = () => {
    void refresh()
  }
  onMounted(() => {
    mounted = true
    visibility()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', focus)
  })
  onUnmounted(() => {
    ++generation
    controller?.abort()
    clearInterval(timer)
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('focus', focus)
  })
  return { data, pending, error, notFound, refresh }
}
