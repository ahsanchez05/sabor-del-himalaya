<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TodayMenu } from '@/features/menu/public-service'
import {
  componentCourses,
  componentLabels,
  type MenuSelectionIds,
  type MenuComponent,
} from '@/features/orders/mixed'
import type { MenuProposal } from '@/features/orders/mixed-changes-service'
import QuantityInput from './QuantityInput.vue'
import FormField from './FormField.vue'
const props = withDefaults(
  defineProps<{
    current?: TodayMenu
    disabled: boolean
    replaceKey?: string
    initialQuantity?: number
    revision: number
  }>(),
  { initialQuantity: 1 },
)
const emit = defineEmits<{ apply: [proposal: MenuProposal]; cancel: [] }>()
const selection = ref<MenuSelectionIds>({ starter: '', main: '', dessert: '', drink: '' })
const quantity = ref(props.initialQuantity)
const notice = ref('')
const complete = computed(() => componentCourses.every((c) => !!selection.value[c]))
function clear() {
  selection.value = { starter: '', main: '', dessert: '', drink: '' }
  quantity.value = props.initialQuantity
  notice.value = ''
}
watch(() => `${props.replaceKey}:${props.revision}`, clear)
let lastMenuIdentity: string | undefined
watch(
  () => props.current,
  (next) => {
    if (!next) return
    const identity = `${next.business_date}:${next.menu?.id}:${next.menu?.version}`
    if (lastMenuIdentity && identity !== lastMenuIdentity) {
      clear()
      notice.value = 'El menú ha cambiado. Revisa y selecciona de nuevo los cuatro componentes.'
    } else if (selection.value.drink && !next.drinks.some((d) => d.id === selection.value.drink)) {
      selection.value.drink = ''
      notice.value = 'La bebida elegida ya no está disponible. Selecciona otra.'
    }
    lastMenuIdentity = identity
  },
  { immediate: true },
)
function options(course: (typeof componentCourses)[number]) {
  return course === 'drink'
    ? (props.current?.drinks ?? [])
    : (props.current?.menu?.options[course] ?? [])
}
function apply() {
  if (!props.current?.menu || !complete.value || props.disabled) return
  const chosen = { ...selection.value }
  const components: MenuComponent[] = []
  for (const course of componentCourses) {
    const p = options(course).find((p) => p.id === chosen[course])
    if (!p) {
      notice.value = 'Revisa todas las opciones antes de aplicar la selección.'
      return
    }
    components.push({
      course,
      product_id: p.id,
      name_snapshot: p.name,
      category_name_snapshot: componentLabels[course],
    })
  }
  emit('apply', {
    input: {
      kind: 'menu',
      menu_id: props.current.menu.id,
      menu_version: props.current.menu.version,
      selection: chosen,
      quantity: quantity.value,
    },
    components,
    business_date: props.current.business_date,
  })
}
</script>
<template>
  <section class="menu-edit-picker" aria-labelledby="menu-edit-title">
    <h2 id="menu-edit-title" tabindex="-1">
      {{ replaceKey ? 'Sustituir selección de menú' : 'Añadir menú de hoy' }}
    </h2>
    <p>
      Las selecciones nuevas o aumentadas se validan con el menú de hoy. Las selecciones históricas
      se pueden mantener o reducir.
    </p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="current && !current.menu" role="status">
      El menú de hoy no está configurado. Puedes mantener o reducir los menús de tu pedido.
    </p>
    <p v-if="current?.menu && !current.drinks.length" role="status">
      No hay bebidas de carta disponibles para una selección nueva. Puedes mantener o reducir las
      selecciones históricas.
    </p>
    <form v-if="current?.menu" @submit.prevent="apply">
      <fieldset :disabled="disabled" class="menu-edit-options">
        <legend>Menú completo de 15 €, bebida incluida</legend>
        <FormField
          v-for="course in componentCourses"
          :key="course"
          :id="`edit-menu-${course}`"
          :label="componentLabels[course]"
        >
          <select :id="`edit-menu-${course}`" v-model="selection[course]" required>
            <option value="">Selecciona {{ componentLabels[course].toLowerCase() }}</option>
            <option v-for="product in options(course)" :key="product.id" :value="product.id">
              {{ product.name }}
            </option>
          </select>
        </FormField>
        <QuantityInput v-model="quantity" label="menú de la propuesta" :disabled="disabled" />
        <button type="submit" :disabled="disabled || !complete">
          {{ replaceKey ? 'Aplicar selección a la propuesta' : 'Añadir menú a la propuesta' }}
        </button>
      </fieldset>
    </form>
    <button v-if="replaceKey" type="button" :disabled="disabled" @click="emit('cancel')">
      Cancelar sustitución
    </button>
  </section>
</template>
<style scoped>
.menu-edit-picker {
  margin-top: 32px;
  padding-top: 24px;
  border-top: 2px solid var(--border);
}
.menu-edit-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  border: 2px solid var(--border);
  border-radius: 16px;
  padding: 24px;
}
.menu-edit-options legend {
  font-weight: 700;
  padding: 0 8px;
}
@media (max-width: 767px) {
  .menu-edit-options {
    grid-template-columns: 1fr;
    padding: 16px;
  }
}
</style>
