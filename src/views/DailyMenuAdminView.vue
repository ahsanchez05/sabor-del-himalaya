<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import QueryStatus from '@/components/QueryStatus.vue'
import {
  courses,
  courseLabels,
  courseSizes,
  loadMenuConfiguration,
  saveDailyMenu,
  MenuError,
  menuAccessErrors,
  type Course,
  type MenuOption,
  type MenuSelection,
  type OwnerMenu,
} from '@/features/menu/service'

const auth = useAuthStore()
const allowed = computed(() => auth.signedIn && auth.roles.includes('owner'))
const identity = computed(() => `${auth.session?.user.id}:${allowed.value}`)
const revision = ref(0)
const busy = ref(false)
const dirty = ref(false)
const blocked = ref(false)
const message = ref('')
const fields = ref<Partial<Record<Course, string>>>({})
const base = shallowRef<OwnerMenu>()
const draft = ref<MenuSelection>({ starter: [], main: [], dessert: [] })
let generation = 0
let mutation: AbortController | undefined
const { data, pending, error, notFound, refresh } = useVisibleQuery(
  () => `${identity.value}:${revision.value}`,
  loadMenuConfiguration,
  {
    enabled: () => allowed.value,
    describeError: (cause) => ({
      message:
        cause instanceof MenuError
          ? cause.message
          : 'No se ha podido cargar la configuración. Inténtalo de nuevo.',
      clearData: cause instanceof MenuError && menuAccessErrors.includes(cause.code),
    }),
  },
)
function adopt(current: OwnerMenu) {
  base.value = current
  draft.value = {
    starter: [...(current.menu?.options.starter ?? [])],
    main: [...(current.menu?.options.main ?? [])],
    dessert: [...(current.menu?.options.dessert ?? [])],
  }
  dirty.value = false
  blocked.value = false
  fields.value = {}
}
watch(data, (current) => {
  if (!current || busy.value) return
  if (!base.value || (!dirty.value && !blocked.value)) adopt(current)
  else if (
    current.business_date !== base.value.business_date ||
    current.menu?.version !== base.value.menu?.version
  ) {
    blocked.value = true
    message.value =
      'La configuración ha cambiado. Tu borrador se conserva; carga el menú actual para revisarlo antes de guardar.'
  }
})
watch(
  notFound,
  (denied) => {
    if (!denied) return
    ++generation
    mutation?.abort()
    base.value = undefined
    draft.value = { starter: [], main: [], dessert: [] }
    dirty.value = false
    blocked.value = true
    busy.value = false
    message.value = ''
    fields.value = {}
  },
  { flush: 'sync' },
)
watch(
  identity,
  () => {
    ++generation
    mutation?.abort()
    base.value = undefined
    draft.value = { starter: [], main: [], dessert: [] }
    dirty.value = false
    blocked.value = false
    busy.value = false
    message.value = ''
    fields.value = {}
  },
  { flush: 'sync' },
)
onUnmounted(() => {
  ++generation
  mutation?.abort()
})
onBeforeRouteLeave(
  () =>
    !busy.value &&
    (!(dirty.value || blocked.value) || window.confirm('¿Salir y descartar el borrador del menú?')),
)
const complete = computed(() =>
  courses.every(
    (c) => draft.value[c].length === courseSizes[c] && draft.value[c].every((p) => p.is_active),
  ),
)
const canSave = computed(
  () =>
    allowed.value &&
    !!base.value &&
    complete.value &&
    !busy.value &&
    !blocked.value &&
    !error.value &&
    !!data.value,
)
function choices(course: Course) {
  const available = data.value?.candidates[course] ?? []
  return [...available, ...draft.value[course].filter((p) => !available.some((a) => a.id === p.id))]
}
function toggle(course: Course, product: MenuOption) {
  if (busy.value || blocked.value) return
  const found = draft.value[course].some((p) => p.id === product.id)
  if (found) draft.value[course] = draft.value[course].filter((p) => p.id !== product.id)
  else if (product.is_active && draft.value[course].length < courseSizes[course])
    draft.value[course].push(product)
  else return
  dirty.value = true
  fields.value[course] = ''
  message.value = ''
}
function loadCurrent() {
  if (!data.value || busy.value || error.value) return
  if (
    (dirty.value || blocked.value) &&
    !window.confirm('¿Cargar la configuración actual y descartar este borrador?')
  )
    return
  adopt(data.value)
  message.value = 'Configuración actual cargada. Revisa los grupos antes de guardar.'
}
async function save() {
  if (!canSave.value || !base.value) return
  const current = generation
  busy.value = true
  message.value = ''
  fields.value = {}
  mutation = new AbortController()
  try {
    const saved = await saveDailyMenu(
      base.value,
      draft.value,
      AbortSignal.any([mutation.signal, AbortSignal.timeout(20000)]),
    )
    if (current !== generation) return
    adopt(saved)
    message.value = 'Menú de hoy guardado.'
  } catch (cause) {
    if (current !== generation) return
    message.value =
      cause instanceof MenuError
        ? cause.message
        : 'No se ha podido comprobar el resultado. Consulta la configuración actual antes de repetir.'
    fields.value = cause instanceof MenuError ? cause.fields : {}
    blocked.value = !(
      cause instanceof MenuError && ['VALIDATION_ERROR', 'PRODUCT_UNAVAILABLE'].includes(cause.code)
    )
    if (cause instanceof MenuError && menuAccessErrors.includes(cause.code)) {
      base.value = undefined
      draft.value = { starter: [], main: [], dessert: [] }
    }
  } finally {
    if (current === generation) {
      busy.value = false
      // Cambiar clave cancela lecturas iniciadas antes de la mutación.
      ++revision.value
    }
  }
}
</script>
<template>
  <h1>Configurar menú</h1>
  <p class="subtitle">Menú de hoy · 3 entrantes, 3 principales y 2 postres</p>
  <template v-if="allowed">
    <QueryStatus :pending="pending" :error="error" :has-data="!!data" @retry="refresh" />
    <p v-if="base">
      Día del menú: {{ base.business_date.split('-').reverse().join('/') }} ·
      {{ base.menu ? `Versión ${base.menu.version}` : 'Sin configurar' }}
    </p>
    <p v-if="data && !base?.menu && !error" class="hint">
      El menú de hoy todavía no está configurado. Selecciona todos los grupos para guardarlo
      completo.
    </p>
    <p
      v-if="message"
      :role="blocked ? 'alert' : 'status'"
      :class="{ 'preparation-notice': blocked }"
    >
      {{ message }}
    </p>
    <div v-if="base" class="cart-actions">
      <p>Selecciona platos de carta. La configuración no cambia sus precios ni su visibilidad.</p>
      <button type="button" :disabled="busy || !data || !!error || pending" @click="loadCurrent">
        Cargar configuración actual
      </button>
    </div>
    <form v-if="base" @submit.prevent="save">
      <div class="menu-groups">
        <fieldset
          v-for="course in courses"
          :key="course"
          :disabled="busy || blocked"
          :aria-describedby="fields[course] ? `${course}-error` : undefined"
        >
          <legend>
            {{ courseLabels[course] }}
            <span>{{ draft[course].length }}/{{ courseSizes[course] }}</span>
          </legend>
          <p v-if="fields[course]" :id="`${course}-error`" class="field-error" role="alert">
            {{ fields[course] }}
          </p>
          <p v-if="!choices(course).length && !pending">
            No hay platos de carta disponibles en este grupo.
          </p>
          <label v-for="product in choices(course)" :key="product.id" class="menu-choice">
            <input
              type="checkbox"
              :checked="draft[course].some((p) => p.id === product.id)"
              :disabled="
                !draft[course].some((p) => p.id === product.id) &&
                (!product.is_active || draft[course].length >= courseSizes[course])
              "
              @change="toggle(course, product)"
            />
            <span
              ><strong>{{ product.name }}</strong
              ><span v-if="!product.is_active" class="field-error">
                · Fuera de carta: retíralo para guardar</span
              ><span class="menu-description">{{ product.description }}</span></span
            >
          </label>
        </fieldset>
      </div>
      <p v-if="!complete" class="hint">
        Selecciona exactamente 3 entrantes, 3 principales y 2 postres de carta.
      </p>
      <div class="admin-form-actions menu-save">
        <button :disabled="!canSave">{{ busy ? 'Guardando…' : 'Guardar menú de hoy' }}</button>
      </div>
    </form>
  </template>
  <p v-else>No tienes permiso para configurar el menú.</p>
</template>
<style scoped>
.menu-groups {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  margin-top: 28px;
}
fieldset {
  min-width: 0;
  border: 2px solid var(--border);
  border-radius: 16px;
  padding: 20px;
}
legend {
  font-size: 1.25rem;
  font-weight: 700;
  padding: 0 8px;
}
legend span {
  color: var(--muted);
  white-space: nowrap;
}
.menu-choice {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 0;
  border-bottom: 1px solid #e0e6de;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.menu-choice:last-child {
  border-bottom: 0;
}
.menu-choice input {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  padding: 0;
  accent-color: var(--green);
}
.menu-description {
  display: block;
  color: var(--muted);
  margin-top: 6px;
}
.menu-save {
  margin-top: 28px;
}
@media (max-width: 767px) {
  .menu-groups {
    grid-template-columns: 1fr;
  }
  fieldset {
    padding: 16px;
  }
  .menu-save button {
    width: 100%;
  }
}
</style>
