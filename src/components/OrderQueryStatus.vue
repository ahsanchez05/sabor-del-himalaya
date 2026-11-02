<script setup lang="ts">
defineProps<{ pending: boolean; error: string; hasData: boolean }>()
defineEmits<{ retry: [] }>()
</script>
<template>
  <p v-if="pending && !hasData" role="status">Cargando pedidos…</p>
  <div v-if="error" class="form-error" role="alert">
    <p v-if="hasData">Los datos mostrados pueden estar desactualizados.</p>
    <p>{{ error }}</p>
    <button :disabled="pending" @click="$emit('retry')">Reintentar</button>
  </div>
</template>
