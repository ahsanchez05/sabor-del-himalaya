<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { useMenuConfigurationStore } from '@/stores/menu-configuration'
import { useAuthStore } from '@/stores/auth'
import { createProductEditor } from '@/features/catalog/product-editor'
import { formatMoney } from '@/features/catalog/service'
import FormField from '@/components/FormField.vue'
import ProductPhoto from '@/components/ProductPhoto.vue'
import { productImageUrl } from '@/features/catalog/photos'
const auth = useAuthStore(),
  route = useRoute(),
  router = useRouter()
const allowed = computed(() => auth.signedIn && auth.roles.includes('owner'))
const id = () => (typeof route.params.productId === 'string' ? route.params.productId : undefined)
const editor = reactive(
  createProductEditor(id, () => (allowed.value ? auth.session?.user.id : undefined)),
)
const creating = computed(() => !id())
const fromMenu = computed(() => route.name === 'menu-product-new')
const menuConfiguration = useMenuConfigurationStore()
const photoError = ref('')
const localPreview = ref<string>()
function clearPreview() {
  if (localPreview.value) URL.revokeObjectURL(localPreview.value)
  localPreview.value = undefined
}
watch(
  () => editor.photo,
  (file) => {
    clearPreview()
    if (file) localPreview.value = URL.createObjectURL(file)
  },
)
const preview = computed(() => localPreview.value ?? productImageUrl(editor.input.image_path))
function choosePhoto(event: Event) {
  const control = event.target as HTMLInputElement
  const file = control.files?.[0]
  if (!file) return
  try {
    editor.selectPhoto(file)
    photoError.value = ''
  } catch (cause) {
    photoError.value = cause instanceof Error ? cause.message : 'No se puede leer esta foto.'
  }
  control.value = ''
}
function removePhoto() {
  editor.selectPhoto()
  photoError.value = ''
}
let active = true
watch(
  () => `${route.name?.toString()}:${id()}:${auth.session?.user.id}:${allowed.value}`,
  () => {
    editor.reset()
    photoError.value = ''
    clearPreview()
    if (allowed.value) void editor.load()
  },
  { flush: 'sync' },
)
async function save() {
  if (photoError.value) return
  const product = await editor.save()
  if (product && active) {
    if (fromMenu.value) menuConfiguration.productCreated(product)
    await router.push(fromMenu.value ? '/restaurante/menu' : '/restaurante/carta')
  } else if (Object.keys(editor.fields).length) {
    await nextTick()
    document.getElementById(Object.keys(editor.fields)[0]!)?.focus()
  }
}
onBeforeRouteLeave((to) => {
  if (!fromMenu.value) return true
  if (editor.busy) return false
  if (to.name === 'daily-menu-admin') return true
  if (
    (menuConfiguration.dirty || menuConfiguration.blocked) &&
    !window.confirm('¿Salir y descartar el borrador del menú?')
  )
    return false
  menuConfiguration.reset()
  return true
})
let timer: ReturnType<typeof setInterval> | undefined
function refresh() {
  if (!document.hidden && allowed.value) void editor.load()
}
function visibility() {
  clearInterval(timer)
  if (!document.hidden) {
    refresh()
    timer = setInterval(refresh, 5000)
  }
}
onMounted(() => {
  visibility()
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('focus', refresh)
})
onUnmounted(() => {
  active = false
  editor.dispose()
  clearPreview()
  clearInterval(timer)
  document.removeEventListener('visibilitychange', visibility)
  window.removeEventListener('focus', refresh)
})
</script>
<template>
  <h1>{{ fromMenu ? 'Nuevo plato' : creating ? 'Alta de producto' : 'Edición de producto' }}</h1>
  <p class="subtitle">Los cambios se reflejan en la carta pública</p>
  <p class="breadcrumb">
    <RouterLink v-if="fromMenu" to="/restaurante/menu">Volver a configurar menú</RouterLink>
    <RouterLink v-else to="/restaurante/carta">Volver a gestión de carta</RouterLink>
  </p>
  <p v-if="fromMenu" class="hint">
    El plato se creará activo en carta. Al volver conservarás el borrador y podrás seleccionarlo
    para el menú.
  </p>
  <p v-if="editor.loading && !editor.loaded" role="status">Cargando formulario…</p>
  <div v-if="editor.readError" class="form-error" role="alert">
    <p>{{ editor.readError }}</p>
    <button :disabled="editor.loading || editor.busy" @click="editor.load">Reintentar</button>
  </div>
  <template v-if="allowed && editor.loaded">
    <p v-if="editor.error" class="form-error" role="alert">{{ editor.error }}</p>
    <p v-if="editor.notice" role="status">{{ editor.notice }}</p>
    <section v-if="editor.reviewRequired && editor.current" class="change-review">
      <h2>Estado actual del producto</h2>
      <p>{{ editor.current.description }}</p>
      <ProductPhoto
        v-if="editor.current.image_path"
        :src="productImageUrl(editor.current.image_path)"
        :name="editor.current.name"
      />
      <p>
        {{ formatMoney(editor.current.price_cents) }} ·
        {{ editor.current.is_active ? 'En carta' : 'Retirado' }}
      </p>
      <button
        :disabled="editor.busy || editor.loading || !!editor.readError"
        @click="editor.review"
      >
        Revisar propuesta con la versión actual
      </button>
    </section>
    <p v-if="editor.uncertain" role="status">
      El alta puede haberse guardado. Consulta la gestión de carta antes de volver a crear el
      producto.
    </p>
    <form class="product-form" novalidate :aria-busy="editor.busy" @submit.prevent="save">
      <FormField id="name" label="Nombre" :error="editor.fields.name"
        ><input
          id="name"
          v-model="editor.input.name"
          :readonly="!creating || editor.busy || editor.uncertain"
          required
          :aria-invalid="!!editor.fields.name"
          :aria-describedby="editor.fields.name ? 'name-error' : undefined"
          placeholder="Nombre del producto"
      /></FormField>
      <FormField id="category_id" label="Categoría" :error="editor.fields.category_id"
        ><select
          id="category_id"
          v-model="editor.input.category_id"
          :disabled="!creating || editor.busy || editor.uncertain"
          required
          :aria-invalid="!!editor.fields.category_id"
          :aria-describedby="editor.fields.category_id ? 'category_id-error' : undefined"
        >
          <option value="">Selecciona una categoría</option>
          <option v-for="category in editor.categories" :key="category.id" :value="category.id">
            {{ category.name }}
          </option>
        </select></FormField
      >
      <FormField id="price" label="Precio (€)" :error="editor.fields.price"
        ><input
          id="price"
          v-model="editor.input.price"
          inputmode="decimal"
          :readonly="editor.busy || editor.uncertain"
          required
          :aria-invalid="!!editor.fields.price"
          :aria-describedby="editor.fields.price ? 'price-error' : undefined"
          placeholder="0,00"
      /></FormField>
      <FormField id="status" label="Estado"
        ><input
          id="status"
          :value="editor.current?.is_active === false ? 'Retirado' : 'En carta'"
          readonly
      /></FormField>
      <FormField
        id="description"
        class="full-width"
        label="Descripción"
        :error="editor.fields.description"
      >
        <textarea
          id="description"
          v-model="editor.input.description"
          rows="4"
          :readonly="editor.busy || editor.uncertain"
          required
          :aria-invalid="!!editor.fields.description"
          :aria-describedby="editor.fields.description ? 'description-error' : undefined"
          placeholder="Breve descripción"
        />
      </FormField>
      <section class="full-width photo-field" aria-labelledby="photo-label">
        <label id="photo-label" for="photo">Foto del producto (opcional)</label>
        <p id="photo-help" class="hint">JPEG, PNG o WebP. Máximo 5 MiB.</p>
        <input
          id="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          :disabled="!editor.canSave"
          :aria-invalid="!!photoError || !!editor.fields.image_path"
          aria-describedby="photo-help photo-error"
          @change="choosePhoto"
        />
        <p
          v-if="photoError || editor.fields.image_path"
          id="photo-error"
          class="form-error"
          role="alert"
        >
          {{ photoError || editor.fields.image_path }}
        </p>
        <ProductPhoto
          v-if="preview"
          :src="preview"
          :name="editor.input.name || 'Vista previa de la foto'"
        />
        <button
          v-if="preview || photoError"
          type="button"
          :disabled="!editor.canSave"
          @click="removePhoto"
        >
          Quitar foto
        </button>
      </section>
      <div class="full-width admin-form-actions">
        <button type="submit" :disabled="!editor.canSave || !!photoError">
          {{ editor.busy ? 'Guardando…' : creating ? 'Crear producto' : 'Guardar cambios' }}
        </button>
      </div>
    </form>
  </template>
  <p v-else-if="!allowed">No tienes permiso para gestionar la carta.</p>
</template>
