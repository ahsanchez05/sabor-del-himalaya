import { computed, ref, shallowRef } from 'vue'
import { getTodayMenu, type TodayMenu } from '@/features/menu/public-service'
import { lineKey, componentCourses, type MenuInput, type MenuComponent } from './mixed'
import {
  quoteMixedEdit,
  modifyMixedOrder,
  MixedEditError,
  type MixedEditQuote,
  type MixedEditInput,
} from './mixed-changes-service'
import { getOrderDetail, OrderError, type OrderDetail, type OrderLine } from './service'
import {
  activeOrderProducts,
  quoteOrderEdit,
  modifyOrder,
  cancelOrder,
  OrderChangeError,
  type EditQuote,
} from './changes-service'
interface ProductDraft {
  kind?: 'product'
  line_id?: string
  product_id: string
  name: string
  quantity: number
}
interface MenuDraft extends MenuInput {
  product_id: null
  name: string
  line_id?: string
  components: MenuComponent[]
  menu_business_date: string
}
type DraftLine = ProductDraft | MenuDraft
export const draftKey = (item: DraftLine) => item.line_id ?? lineKey(item)
const privateErrors = ['NOT_FOUND', 'UNAUTHENTICATED', 'ACCOUNT_UNCONFIRMED', 'FORBIDDEN']

// Estado por vista, sin persistencia; los precios y el plazo los decide la BD.
export function createOrderEditor(
  orderId: () => string,
  ownerId: () => string | undefined,
  now = () => performance.now(),
) {
  const order = shallowRef<OrderDetail>()
  const draft = ref<DraftLine[]>([])
  const quote = shallowRef<EditQuote | MixedEditQuote>()
  const loading = ref(false)
  const quoting = ref(false)
  const busy = ref(false)
  const error = ref('')
  const notice = ref('')
  const readError = ref('')
  const reviewRequired = ref(false)
  const uncertain = ref(false)
  const clockReady = ref(false)
  const seconds = ref(0)
  const activeIds = ref<string[]>([])
  const todayMenu = shallowRef<TodayMenu>()
  const menuError = ref('')
  let baseVersion = 0
  let epoch = 0
  let readVersion = 0
  let draftVersion = 0
  let deadline = 0
  let suspended = false
  let readController: AbortController | undefined
  let quoteController: AbortController | undefined
  const context = () => `${ownerId()}:${orderId()}`
  const mixed = computed(() => order.value?.items.some((item) => item.kind === 'menu') ?? false)
  const useV2 = computed(() => mixed.value || draft.value.some((item) => item.kind === 'menu'))
  const owned = computed(() => !!order.value && order.value.customer_id === ownerId())
  const editable = computed(
    () =>
      owned.value &&
      clockReady.value &&
      seconds.value > 0 &&
      order.value?.status === 'recibido' &&
      order.value.can_modify &&
      order.value.can_cancel &&
      !readError.value,
  )
  const canAct = computed(
    () =>
      editable.value && !loading.value && !busy.value && !reviewRequired.value && !uncertain.value,
  )
  function tick() {
    seconds.value = Math.max(0, Math.ceil((deadline - now()) / 1000))
  }
  function anchor(next: OrderDetail, start: number) {
    const remaining = Date.parse(next.editable_until) - Date.parse(next.server_now)
    const end = Number.isFinite(remaining) ? start + Math.max(0, remaining) : 0
    deadline = deadline ? Math.min(deadline, end) : end
    clockReady.value = !suspended
    tick()
  }
  function invalidateQuote() {
    ++draftVersion
    quoteController?.abort()
    quoting.value = false
    quote.value = undefined
  }
  function abortRead() {
    ++readVersion
    readController?.abort()
    loading.value = false
  }
  function reset() {
    ++epoch
    abortRead()
    invalidateQuote()
    order.value = undefined
    draft.value = []
    activeIds.value = []
    todayMenu.value = undefined
    menuError.value = ''
    baseVersion = 0
    deadline = 0
    seconds.value = 0
    clockReady.value = false
    error.value = ''
    notice.value = ''
    readError.value = ''
    busy.value = false
    reviewRequired.value = false
    uncertain.value = false
  }
  function toDraft(item: OrderLine): DraftLine {
    return item.kind === 'menu'
      ? {
          kind: 'menu',
          product_id: null,
          line_id: item.id,
          name: item.product_name_snapshot,
          quantity: item.quantity,
          menu_id: item.menu_id,
          menu_version: item.menu_version,
          selection: { ...item.selection },
          menu_business_date: item.menu_business_date,
          components: item.components.map((p) => ({ ...p })),
        }
      : {
          line_id: item.id,
          product_id: item.product_id,
          name: item.product_name_snapshot,
          quantity: item.quantity,
        }
  }
  function accept(next: OrderDetail, start: number, replace: boolean) {
    if (next.id !== orderId() || next.customer_id !== ownerId())
      throw new OrderChangeError('NOT_FOUND')
    if (!order.value || replace) {
      draft.value = next.items.map(toDraft)
      baseVersion = next.version
      reviewRequired.value = false
      uncertain.value = false
      invalidateQuote()
    } else if (baseVersion !== next.version) {
      reviewRequired.value = true
      invalidateQuote()
      notice.value =
        'El pedido ha cambiado. Conservamos tu propuesta; compárala con el estado actual antes de continuar.'
    }
    order.value = next
    anchor(next, start)
  }
  async function refresh(force = false) {
    if (!ownerId() || (busy.value && !force)) return false
    abortRead()
    const current = epoch
    const key = context()
    const read = readVersion
    const start = now()
    readController = new AbortController()
    const signal = AbortSignal.any([readController.signal, AbortSignal.timeout(15000)])
    loading.value = true
    try {
      const next = await getOrderDetail(orderId(), signal)
      if (current !== epoch || key !== context() || read !== readVersion) return false
      accept(next, start, false)
      readError.value = ''
      try {
        const ids = await activeOrderProducts(
          [
            ...new Set([
              ...next.items.filter((item) => item.kind !== 'menu').map((item) => item.product_id),
              ...draft.value.filter((item) => item.kind !== 'menu').map((item) => item.product_id),
            ]),
          ],
          signal,
        )
        if (current === epoch && key === context() && read === readVersion) activeIds.value = ids
      } catch {
        if (current === epoch && key === context() && read === readVersion) activeIds.value = []
      }
      try {
        const currentMenu = await getTodayMenu(signal)
        if (current === epoch && key === context() && read === readVersion) {
          todayMenu.value = currentMenu
          menuError.value = ''
        }
      } catch {
        if (current === epoch && key === context() && read === readVersion) {
          todayMenu.value = undefined
          menuError.value =
            'No se ha podido consultar el menú de hoy. Puedes mantener o reducir tus selecciones históricas.'
        }
      }
      return true
    } catch (cause) {
      if (current !== epoch || key !== context() || read !== readVersion) return false
      if (cause instanceof OrderError && privateErrors.includes(cause.code)) {
        order.value = undefined
        draft.value = []
        invalidateQuote()
        activeIds.value = []
        todayMenu.value = undefined
        menuError.value = ''
      }
      readError.value =
        cause instanceof OrderError && privateErrors.includes(cause.code)
          ? cause.message
          : 'No se ha podido actualizar el pedido. Los datos pueden estar desactualizados.'
      return false
    } finally {
      if (current === epoch && read === readVersion) loading.value = false
    }
  }
  function menuIsCurrent(item: MenuInput) {
    const current = todayMenu.value
    return (
      !!current?.menu &&
      item.menu_id === current.menu.id &&
      item.menu_version === current.menu.version &&
      componentCourses.every((course) =>
        course === 'drink'
          ? current.drinks.some((p) => p.id === item.selection.drink)
          : current.menu!.options[course].some((p) => p.id === item.selection[course]),
      )
    )
  }
  function maxQuantity(id: string) {
    const item = draft.value.find((item) => draftKey(item) === id)
    if (!item) return 0
    if (item.kind === 'menu')
      return menuIsCurrent(item)
        ? 99
        : (order.value?.items.find((old) => lineKey(old) === lineKey(item))?.quantity ??
            item.quantity)
    return activeIds.value.includes(item.product_id)
      ? 99
      : (order.value?.items.find((old) => old.product_id === item.product_id)?.quantity ?? 0)
  }
  function requireEdit() {
    if (!canAct.value) throw new OrderChangeError('INVALID_STATE')
  }
  function selection() {
    return draft.value
      .filter((item) => item.kind !== 'menu')
      .map(({ product_id, quantity }) => ({ product_id, quantity }))
      .sort((a, b) => a.product_id.localeCompare(b.product_id))
  }
  function mixedSelection(): MixedEditInput[] {
    return draft.value.map((item) => ({
      ...(item.kind === 'menu'
        ? {
            kind: 'menu' as const,
            menu_id: item.menu_id,
            menu_version: item.menu_version,
            selection: { ...item.selection },
            quantity: item.quantity,
          }
        : { kind: 'product' as const, product_id: item.product_id, quantity: item.quantity }),
      ...(item.line_id ? { line_id: item.line_id } : {}),
    }))
  }
  function quantityValid(quantity: number) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
      throw new Error('Usa una cantidad entera entre 1 y 99.')
  }
  function change(id: string, quantity: number) {
    requireEdit()
    quantityValid(quantity)
    if (quantity > maxQuantity(id))
      throw new Error(
        'Una selección histórica o un producto retirado solo se puede mantener o reducir sin validar disponibilidad actual.',
      )
    const item = draft.value.find((item) => draftKey(item) === id)
    if (!item) return
    invalidateQuote()
    item.quantity = quantity
    error.value = ''
    notice.value = ''
  }
  function remove(id: string) {
    requireEdit()
    invalidateQuote()
    draft.value = draft.value.filter((item) => draftKey(item) !== id)
    error.value = ''
  }
  function add(product: { id: string; name: string; is_active: boolean }, quantity: number) {
    requireEdit()
    quantityValid(quantity)
    if (!product.is_active) throw new Error('Producto no disponible.')
    const existing = draft.value.find(
      (item) => item.kind !== 'menu' && item.product_id === product.id,
    )
    const total = (existing?.quantity ?? 0) + quantity
    quantityValid(total)
    if (!existing && draft.value.length >= 100) throw new Error('Máximo 100 productos distintos.')
    invalidateQuote()
    if (!activeIds.value.includes(product.id)) activeIds.value.push(product.id)
    if (existing) existing.quantity = total
    else {
      const old = order.value?.items.find(
        (item) => item.kind !== 'menu' && item.product_id === product.id,
      )
      draft.value.push({
        ...(old ? toDraft(old) : { product_id: product.id, name: product.name }),
        quantity,
      })
    }
    error.value = ''
    notice.value = ''
  }
  function addMenu(
    input: MenuInput,
    components: MenuComponent[],
    businessDate: string,
    replaceKey?: string,
  ) {
    requireEdit()
    quantityValid(input.quantity)
    if (!menuIsCurrent(input))
      throw new Error('El menú ha cambiado. Revisa las opciones de hoy antes de añadir.')
    const target = replaceKey
      ? draft.value.find((item) => draftKey(item) === replaceKey)
      : undefined
    if (replaceKey && (!target || target.kind !== 'menu'))
      throw new Error('La línea a sustituir ya no está en tu propuesta.')
    const identity = lineKey(input)
    const existing = draft.value.find((item) => lineKey(item) === identity && item !== target)
    const quantity = input.quantity + (existing?.quantity ?? 0)
    quantityValid(quantity)
    if (!target && !existing && draft.value.length >= 100)
      throw new Error('Máximo 100 selecciones distintas.')
    const old = order.value?.items.find((item) => lineKey(item) === identity)
    const next: DraftLine = old
      ? { ...toDraft(old), quantity }
      : {
          ...input,
          selection: { ...input.selection },
          quantity,
          kind: 'menu',
          product_id: null,
          name: 'Menú del día',
          menu_business_date: businessDate,
          components: components.map((p) => ({ ...p })),
        }
    invalidateQuote()
    const index = target ? draft.value.indexOf(target) : draft.value.length
    if (existing) existing.quantity = quantity
    if (target) draft.value.splice(index, 1)
    if (!existing) draft.value.splice(index, 0, next)
    error.value = ''
    notice.value = 'Selección añadida a la propuesta. Revisa el presupuesto antes de guardar.'
  }
  function review() {
    if (!order.value || busy.value || uncertain.value || readError.value) return
    baseVersion = order.value.version
    draft.value = draft.value.map((item) => {
      const current = order.value!.items.find((line) => lineKey(line) === lineKey(item))
      return { ...item, line_id: current?.id }
    })
    reviewRequired.value = false
    invalidateQuote()
    notice.value = 'Propuesta conservada. Revisa las cantidades y solicita un nuevo presupuesto.'
  }
  async function budget() {
    if (!canAct.value || quoting.value) return
    if (!draft.value.length) {
      error.value = 'El pedido no puede quedar vacío. Usa Cancelar pedido para anularlo.'
      return
    }
    const current = epoch
    const key = context()
    const revision = draftVersion
    quoteController = new AbortController()
    quoting.value = true
    error.value = ''
    try {
      const signal = AbortSignal.any([quoteController.signal, AbortSignal.timeout(15000)])
      const next = useV2.value
        ? await quoteMixedEdit(orderId(), mixedSelection(), signal)
        : await quoteOrderEdit(orderId(), selection(), signal)
      if (current !== epoch || key !== context() || revision !== draftVersion) return
      if (next.expected_version !== baseVersion) {
        reviewRequired.value = true
        notice.value = 'El pedido ha cambiado. Revisa el estado actual.'
        await refresh()
        return
      }
      quote.value = next
    } catch (cause) {
      if (current !== epoch || key !== context() || revision !== draftVersion) return
      quote.value = undefined
      error.value =
        cause instanceof OrderError && cause.code !== 'UNAVAILABLE'
          ? cause.message
          : 'No se ha podido obtener el presupuesto de edición.'
      if (cause instanceof OrderError && cause.code === 'LINE_ID_CONFLICT') {
        reviewRequired.value = true
        notice.value = cause.message
        await refresh()
      }
      if (
        cause instanceof OrderError &&
        ['EDIT_WINDOW_EXPIRED', 'INVALID_STATE'].includes(cause.code)
      ) {
        clockReady.value = false
        await refresh()
      }
    } finally {
      if (current === epoch && revision === draftVersion) quoting.value = false
    }
  }
  async function mutate(cancel: boolean) {
    if (!canAct.value || quoting.value || (!cancel && !quote.value)) return false
    const current = epoch
    const key = context()
    const start = now()
    const prepared = quote.value
    abortRead()
    busy.value = true
    error.value = ''
    notice.value = ''
    try {
      const result = cancel
        ? await cancelOrder(orderId(), baseVersion)
        : useV2.value
          ? await modifyMixedOrder(
              orderId(),
              baseVersion,
              mixedSelection(),
              prepared!.quote_fingerprint,
            )
          : await modifyOrder(orderId(), baseVersion, selection(), prepared!.quote_fingerprint)
      if (current !== epoch || key !== context()) return false
      accept(result, start, true)
      notice.value = cancel ? 'Pedido cancelado.' : 'Cambios guardados.'
      return true
    } catch (cause) {
      if (current !== epoch || key !== context()) return false
      invalidateQuote()
      if (
        (cause instanceof OrderChangeError || cause instanceof MixedEditError) &&
        cause.code === 'QUOTE_CHANGED' &&
        cause.editQuote?.expected_version === baseVersion
      ) {
        quote.value = cause.editQuote
        notice.value =
          'El presupuesto ha cambiado. Revisa el nuevo importe antes de guardar de nuevo.'
      } else if (cause instanceof OrderError && cause.code === 'VERSION_CONFLICT') {
        reviewRequired.value = true
        notice.value = cause.message
        await refresh(true)
      } else if (
        cause instanceof OrderError &&
        cause.code !== 'UNAVAILABLE' &&
        cause.code !== 'INTERNAL_ERROR' &&
        cause.code !== 'DEPENDENCY_UNAVAILABLE'
      ) {
        error.value = cause.message
        if (['EDIT_WINDOW_EXPIRED', 'INVALID_STATE', ...privateErrors].includes(cause.code)) {
          clockReady.value = false
          await refresh(true)
        }
      } else {
        uncertain.value = true
        reviewRequired.value = true
        error.value =
          'No se ha podido comprobar el resultado. Recarga el estado actual y revísalo; no repetiremos el cambio automáticamente.'
        const read = await refresh(true)
        if (read) uncertain.value = false
      }
      return false
    } finally {
      if (current === epoch) busy.value = false
    }
  }
  async function resolve() {
    if (await refresh()) uncertain.value = false
  }
  function suspend() {
    suspended = true
    clockReady.value = false
  }
  function resume() {
    suspended = false
    clockReady.value = false
  }
  function dispose() {
    ++epoch
    abortRead()
    invalidateQuote()
  }
  return {
    order,
    draft,
    quote,
    loading,
    quoting,
    busy,
    error,
    notice,
    readError,
    reviewRequired,
    uncertain,
    seconds,
    editable,
    canAct,
    owned,
    mixed,
    maxQuantity,
    key: draftKey,
    todayMenu,
    menuError,
    addMenu,
    refresh,
    resolve,
    reset,
    change,
    remove,
    add,
    review,
    budget,
    save: () => mutate(false),
    cancel: () => mutate(true),
    tick,
    suspend,
    resume,
    dispose,
  }
}
