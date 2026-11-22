<script setup lang="ts">
import { componentCourses, componentLabels, type MenuComponent } from '@/features/orders/mixed'
defineProps<{ components: readonly MenuComponent[] }>()
</script>
<template>
  <ul class="menu-components">
    <li v-for="course in componentCourses" :key="course">
      <strong>{{ componentLabels[course] }}:</strong>
      {{ components.find((p) => p.course === course)?.name_snapshot }}
    </li>
  </ul>
</template>
<style scoped>
.menu-components {
  margin: 12px 0;
  padding-left: 20px;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.menu-components li {
  margin: 4px 0;
}
</style>
