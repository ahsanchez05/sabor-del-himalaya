import { computed, reactive, ref, shallowRef, watch } from 'vue'
import type { Product, Category } from './service'
import { uploadProductPhoto, validatePhoto } from './photos'
import {
  CatalogAdminError,
  adminAccessErrors,
  getAdminProduct,
  listAdminCategories,
  createProduct,
  updateProduct,
  priceInput,
  validateProduct,
  type ProductErrors,
} from './admin-service'

export function createProductEditor(id: () => string | undefined, scope: () => string | undefined) {
  const input = reactive({
    name: '',
    category_id: '',
    description: '',
    price: '',
    image_path: null as string | null,
  })
  const photo = shallowRef<File>()
  function selectPhoto(file?: File) {
    if (busy.value) return
    if (file) validatePhoto(file)
    photo.value = file
    input.image_path = null
    delete fields.value.image_path
  }
  const current = shallowRef<Product>()
  const categories = ref<Category[]>([])
  const loading = ref(false),
    busy = ref(false),
    loaded = ref(false),
    reviewRequired = ref(false),
    uncertain = ref(false)
  const error = ref(''),
    readError = ref(''),
    notice = ref('')
  const fields = ref<ProductErrors>({})
  const canSave = computed(
    () =>
      !!scope() &&
      loaded.value &&
      !loading.value &&
      !busy.value &&
      !readError.value &&
      !reviewRequired.value &&
      !uncertain.value,
  )
  const stopValidation = watch(
    () => ({ ...input }),
    (next, previous) => {
      const validation = validateProduct(next, !id())
      for (const field of Object.keys(next) as (keyof typeof input)[]) {
        if (next[field] !== previous[field] && !validation[field]) delete fields.value[field]
      }
    },
    { flush: 'sync' },
  )
  let epoch = 0,
    readVersion = 0,
    baseline = 0
  let controller: AbortController | undefined
  const key = () => `${scope()}:${id()}`
  function abortRead() {
    ++readVersion
    controller?.abort()
    loading.value = false
  }
  function reset() {
    ++epoch
    abortRead()
    Object.assign(input, {
      name: '',
      category_id: '',
      description: '',
      price: '',
      image_path: null,
    })
    photo.value = undefined
    current.value = undefined
    categories.value = []
    loaded.value = false
    busy.value = false
    reviewRequired.value = false
    uncertain.value = false
    error.value = ''
    readError.value = ''
    notice.value = ''
    fields.value = {}
    baseline = 0
  }
  async function load() {
    if (!scope() || busy.value) return
    abortRead()
    const read = readVersion,
      generation = epoch,
      context = key()
    controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    loading.value = true
    try {
      const [options, record] = await Promise.all([
        listAdminCategories(signal),
        id() ? getAdminProduct(id()!, signal) : Promise.resolve(undefined),
      ])
      if (generation !== epoch || context !== key() || read !== readVersion) return
      categories.value = options
      if (record) {
        current.value = record
        if (!loaded.value) {
          Object.assign(input, {
            name: record.name,
            category_id: record.category_id,
            description: record.description,
            price: priceInput(record.price_cents),
            image_path: record.image_path ?? null,
          })
          baseline = record.version
        } else if (record.version !== baseline) {
          reviewRequired.value = true
          notice.value =
            'El producto ha cambiado. Tu propuesta se conserva para compararla con el estado actual.'
        }
      }
      loaded.value = true
      readError.value = ''
    } catch (cause) {
      if (generation !== epoch || context !== key() || read !== readVersion) return
      if (cause instanceof CatalogAdminError && adminAccessErrors.includes(cause.code)) {
        Object.assign(input, {
          name: '',
          category_id: '',
          description: '',
          price: '',
          image_path: null,
        })
        photo.value = undefined
        current.value = undefined
        categories.value = []
        loaded.value = false
      }
      readError.value =
        cause instanceof CatalogAdminError && cause.code !== 'UNAVAILABLE'
          ? cause.message
          : 'No se ha podido cargar el formulario. Inténtalo de nuevo.'
    } finally {
      if (generation === epoch && read === readVersion) loading.value = false
    }
  }
  function review() {
    if (!current.value || readError.value || busy.value || loading.value) return
    baseline = current.value.version
    reviewRequired.value = false
    uncertain.value = false
    notice.value = 'Revisa tu propuesta antes de guardar con la versión actual.'
  }
  async function save(): Promise<Product | undefined> {
    if (!canSave.value) return
    fields.value = validateProduct(input, !id())
    error.value = ''
    if (Object.keys(fields.value).length) return
    const generation = epoch,
      context = key()
    const selection = { ...input }
    abortRead()
    busy.value = true
    let reload = false
    let mutationStarted = false
    try {
      if (photo.value) {
        const path = await uploadProductPhoto(photo.value, scope()!)
        if (generation !== epoch || context !== key()) return
        input.image_path = path
        selection.image_path = path
        photo.value = undefined
      }
      mutationStarted = true
      const result = id()
        ? await updateProduct(id()!, baseline, selection)
        : await createProduct(selection)
      if (generation !== epoch || context !== key()) return
      if (id() && result.id !== id()) throw new CatalogAdminError('UNAVAILABLE')
      current.value = result
      baseline = result.version
      notice.value = 'Producto guardado.'
      return result
    } catch (cause) {
      if (generation !== epoch || context !== key()) return
      if (!mutationStarted) {
        error.value = cause instanceof Error ? cause.message : 'No se ha podido subir la foto.'
      } else if (cause instanceof CatalogAdminError && cause.code === 'VALIDATION_ERROR') {
        fields.value = cause.fields
        error.value = cause.message
      } else if (cause instanceof CatalogAdminError && adminAccessErrors.includes(cause.code)) {
        error.value = cause.message
        reload = true
      } else {
        reviewRequired.value = !!id()
        uncertain.value = !id()
        error.value =
          cause instanceof CatalogAdminError && cause.code === 'VERSION_CONFLICT'
            ? cause.message
            : 'No se ha podido comprobar si se guardó. Revisa la carta o el estado actual antes de repetir la operación.'
        reload = !!id()
      }
    } finally {
      if (generation === epoch) busy.value = false
    }
    if (reload) await load()
  }
  function dispose() {
    stopValidation()
    ++epoch
    abortRead()
  }
  return {
    input,
    photo,
    selectPhoto,
    current,
    categories,
    loading,
    busy,
    loaded,
    reviewRequired,
    uncertain,
    error,
    readError,
    notice,
    fields,
    canSave,
    load,
    reset,
    review,
    save,
    dispose,
  }
}
