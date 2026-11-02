<script setup lang="ts">
import { ref, watch } from 'vue'
const props = defineProps<{ src?: string; name: string }>()
const failed = ref(false)
watch(
  () => props.src,
  () => {
    failed.value = false
  },
)
</script>
<template>
  <div class="product-photo">
    <img v-if="src && !failed" :src="src" :alt="name" decoding="async" @error="failed = true" />
    <div v-else class="product-photo-empty">
      <svg
        width="48"
        height="48"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8" cy="8" r="1.5" />
        <path d="m3 17 5-5 4 4 4-6 5 7" />
      </svg>
      <span>Sin foto disponible</span>
    </div>
  </div>
</template>
