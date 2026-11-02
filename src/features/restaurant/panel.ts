import { computed, ref, shallowRef } from 'vue'
import type { Cursor, OrderDetail, OrderStatus } from '@/features/orders/service'
import {
  listRestaurantOrders,
  getRestaurantOrder,
  setOrderStatus,
  RestaurantError,
  restaurantAccessErrors,
  type RestaurantPage,
  type NextStatus,
} from './service'

export function createRestaurantPanel(scope: () => string | undefined) {
  const page = shallowRef<RestaurantPage>()
  const detail = shallowRef<OrderDetail>()
  const filter = ref<OrderStatus | ''>(''),
    cursor = ref<Cursor | null>(null),
    selected = ref('')
  const loading = ref(false),
    busy = ref(false),
    reviewRequired = ref(false)
  const readError = ref(''),
    actionError = ref(''),
    notice = ref('')
  let epoch = 0,
    readVersion = 0,
    baseline = 0
  let controller: AbortController | undefined
  const preparationReady = computed(
    () =>
      !!detail.value &&
      Number.isFinite(Date.parse(detail.value.editable_until)) &&
      Date.parse(detail.value.server_now) >= Date.parse(detail.value.editable_until),
  )
  const nextStatus = computed<NextStatus | undefined>(() =>
    detail.value?.status === 'en_preparacion'
      ? 'entregado'
      : detail.value?.status === 'recibido' && preparationReady.value
        ? 'en_preparacion'
        : undefined,
  )
  const canAdvance = computed(
    () =>
      !!scope() &&
      !!nextStatus.value &&
      !busy.value &&
      !loading.value &&
      !readError.value &&
      !reviewRequired.value,
  )
  function abortRead() {
    ++readVersion
    controller?.abort()
    loading.value = false
  }
  function reset() {
    ++epoch
    abortRead()
    page.value = undefined
    detail.value = undefined
    filter.value = ''
    cursor.value = null
    selected.value = ''
    baseline = 0
    busy.value = false
    reviewRequired.value = false
    readError.value = ''
    actionError.value = ''
    notice.value = ''
  }
  function loseAccess(message: string) {
    reset()
    readError.value = message
  }
  async function refresh(force = false) {
    if (!scope() || (busy.value && !force)) return false
    abortRead()
    const generation = epoch,
      read = readVersion,
      owner = scope(),
      target = selected.value
    controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    loading.value = true
    try {
      const [result, record] = await Promise.all([
        listRestaurantOrders(filter.value || null, cursor.value, signal),
        target ? getRestaurantOrder(target, signal) : Promise.resolve(undefined),
      ])
      if (generation !== epoch || read !== readVersion || owner !== scope()) return false
      page.value = result
      if (record) {
        if (record.id !== target) throw new RestaurantError('UNAVAILABLE')
        if (baseline && baseline !== record.version) {
          reviewRequired.value = true
          notice.value = 'El pedido ha cambiado. Revisa el detalle actualizado antes de actuar.'
        }
        if (!baseline) baseline = record.version
        detail.value = record
      }
      readError.value = ''
      return true
    } catch (cause) {
      if (generation !== epoch || read !== readVersion || owner !== scope()) return false
      const failure = cause instanceof RestaurantError ? cause : new RestaurantError('UNAVAILABLE')
      if (restaurantAccessErrors.includes(failure.code)) loseAccess(failure.message)
      else {
        if (failure.code === 'NOT_FOUND') detail.value = undefined
        readError.value =
          failure.code === 'UNAVAILABLE'
            ? 'No se han podido actualizar los pedidos. Los datos mostrados pueden estar desactualizados.'
            : failure.message
      }
      return false
    } finally {
      if (generation === epoch && read === readVersion) loading.value = false
    }
  }
  function clearSelection() {
    abortRead()
    detail.value = undefined
    selected.value = ''
    baseline = 0
    reviewRequired.value = false
    actionError.value = ''
    notice.value = ''
    readError.value = ''
  }
  function select(id: string) {
    if (busy.value) return
    clearSelection()
    selected.value = id
    return refresh()
  }
  function setFilter(status: string) {
    if (
      busy.value ||
      !['', 'recibido', 'en_preparacion', 'entregado', 'cancelado'].includes(status)
    )
      return
    clearSelection()
    page.value = undefined
    filter.value = status as OrderStatus | ''
    cursor.value = null
    void refresh()
  }
  function setCursor(next: Cursor | null) {
    if (busy.value) return
    clearSelection()
    page.value = undefined
    cursor.value = next
    void refresh()
  }
  function review() {
    if (!detail.value || loading.value || busy.value || readError.value) return
    baseline = detail.value.version
    reviewRequired.value = false
    actionError.value = ''
    notice.value = 'Estado revisado. Puedes realizar la siguiente transición disponible.'
  }
  async function advance() {
    if (!canAdvance.value || !detail.value || !nextStatus.value) return false
    const generation = epoch,
      owner = scope(),
      id = detail.value.id,
      next = nextStatus.value
    abortRead()
    busy.value = true
    actionError.value = ''
    notice.value = ''
    try {
      const result = await setOrderStatus(id, baseline, next)
      if (generation !== epoch || owner !== scope()) return false
      if (result.id !== id) throw new RestaurantError('UNAVAILABLE')
      detail.value = result
      baseline = result.version
      reviewRequired.value = false
      notice.value = 'Estado actualizado.'
      await refresh(true)
      return true
    } catch (cause) {
      if (generation !== epoch || owner !== scope()) return false
      const failure = cause instanceof RestaurantError ? cause : new RestaurantError('UNAVAILABLE')
      if (restaurantAccessErrors.includes(failure.code)) {
        loseAccess(failure.message)
        return false
      }
      actionError.value = failure.message
      reviewRequired.value = true
      await refresh(true)
      return false
    } finally {
      if (generation === epoch) busy.value = false
    }
  }
  function dispose() {
    ++epoch
    abortRead()
  }
  return {
    page,
    detail,
    filter,
    cursor,
    selected,
    loading,
    busy,
    reviewRequired,
    readError,
    actionError,
    notice,
    preparationReady,
    nextStatus,
    canAdvance,
    refresh,
    reset,
    select,
    setFilter,
    setCursor,
    review,
    advance,
    dispose,
  }
}
