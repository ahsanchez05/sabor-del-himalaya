<script setup lang="ts">
defineProps<{ id: string; label: string; error?: string }>()
</script>
<template>
  <div class="form-field">
    <label :for="id">{{ label }}</label>
    <slot />
    <p v-if="error" :id="`${id}-error`" class="field-error">{{ error }}</p>
  </div>
</template>
