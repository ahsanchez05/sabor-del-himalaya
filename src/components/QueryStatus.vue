<script setup lang="ts">
withDefaults(
  defineProps<{ pending: boolean; error: string; hasData: boolean; loadingMessage?: string }>(),
  {
    loadingMessage: 'Cargando carta…',
  },
)
defineEmits<{ retry: [] }>()
</script>
<template>
  <p v-if="pending && !hasData" role="status">{{ loadingMessage }}</p>
  <div v-if="error" class="catalog-error" role="alert">
    <p v-if="hasData">Los datos mostrados pueden estar desactualizados.</p>
    <p>{{ error }}</p>
    <button :disabled="pending" @click="$emit('retry')">Reintentar</button>
  </div>
</template>
