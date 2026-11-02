<script setup lang="ts">
import { ref } from 'vue'
const props = withDefaults(
  defineProps<{ modelValue: number; label: string; disabled?: boolean; max?: number }>(),
  { max: 99 },
)
const emit = defineEmits<{ 'update:modelValue': [quantity: number] }>()
const inputElement = ref<HTMLInputElement>()
function update(quantity: number) {
  inputElement.value?.setCustomValidity('')
  emit('update:modelValue', quantity)
}
function commit(event: Event) {
  const input = event.target as HTMLInputElement
  const next = Number(input.value)
  if (!input.value || !Number.isInteger(next) || next < 1 || next > props.max) {
    input.setCustomValidity(`Introduce un número entero entre 1 y ${props.max}.`)
    input.reportValidity()
    return
  }
  input.setCustomValidity('')
  update(next)
}
</script>
<template>
  <div class="quantity-control">
    <button
      type="button"
      :aria-label="`Reducir cantidad de ${label}`"
      :disabled="disabled || modelValue <= 1"
      @click="update(modelValue - 1)"
    >
      −
    </button>
    <label
      ><span class="sr-only">Cantidad de {{ label }}</span
      ><input
        ref="inputElement"
        type="number"
        min="1"
        :max="max"
        step="1"
        required
        :value="modelValue"
        :disabled="disabled"
        @input="($event.target as HTMLInputElement).setCustomValidity('')"
        @change="commit"
    /></label>
    <button
      type="button"
      :aria-label="`Aumentar cantidad de ${label}`"
      :disabled="disabled || modelValue >= max"
      @click="update(modelValue + 1)"
    >
      +
    </button>
  </div>
</template>
