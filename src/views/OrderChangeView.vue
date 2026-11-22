<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { createOrderEditor } from '@/features/orders/editor'
import { formatDate, statusLabels } from '@/features/orders/service'
import { listCategories, listProducts, formatMoney } from '@/features/catalog/service'
import { useVisibleQuery } from '@/composables/useVisibleQuery'
import FormField from '@/components/FormField.vue'
import MenuEditPicker from '@/components/MenuEditPicker.vue'
import { lineKey, type MixedQuoteLine } from '@/features/orders/mixed'
import type { QuoteLine } from '@/features/cart/service'
import type { MenuProposal } from '@/features/orders/mixed-changes-service'
import MenuComponents from '@/components/MenuComponents.vue'
import QuantityInput from '@/components/QuantityInput.vue'
const auth = useAuthStore()
const route = useRoute()
const editor = reactive(
  createOrderEditor(
    () => String(route.params.orderId),
    () => auth.session?.user.id,
  ),
)
const allowed = computed(() => auth.signedIn && auth.roles.includes('customer'))
const categoryId = ref('')
const productId = ref('')
const quantity = ref(1)
const localError = ref('')
const replaceKey = ref<string>()
const pickerRevision = ref(0)
function quoteComponents(line: QuoteLine | MixedQuoteLine) {
  return 'kind' in line && line.kind === 'menu' ? line.components : []
}
async function replaceMenu(key: string) {
  replaceKey.value = key
  await nextTick()
  document.getElementById('menu-edit-title')?.focus()
}
function applyMenu(proposal: MenuProposal) {
  try {
    editor.addMenu(proposal.input, proposal.components, proposal.business_date, replaceKey.value)
    replaceKey.value = undefined
    ++pickerRevision.value
    localError.value = ''
  } catch (cause) {
    localError.value = cause instanceof Error ? cause.message : 'Revisa la selección.'
  }
}
const form = ref<HTMLFormElement>()
const dialog = ref<HTMLDialogElement>()
const countdown = computed(
  () =>
    `${Math.floor(editor.seconds / 60)
      .toString()
      .padStart(2, '0')}:${(editor.seconds % 60).toString().padStart(2, '0')}`,
)
const categories = useVisibleQuery(() => String(editor.editable), listCategories, {
  enabled: () => editor.editable,
})
const products = useVisibleQuery(
  () => `${categoryId.value}:${editor.editable}`,
  (signal) => listProducts(categoryId.value, signal),
  { enabled: () => editor.editable && !!categoryId.value },
)
watch(categoryId, () => {
  productId.value = ''
  quantity.value = 1
})
watch(
  () => `${route.params.orderId}:${auth.session?.user.id}:${allowed.value}`,
  () => {
    editor.reset()
    dialog.value?.close()
    localError.value = ''
    replaceKey.value = undefined
    ++pickerRevision.value
    if (allowed.value) void editor.refresh()
  },
  { flush: 'sync' },
)
function run(action: () => void) {
  try {
    action()
    localError.value = ''
  } catch (cause) {
    localError.value = cause instanceof Error ? cause.message : 'Revisa las cantidades.'
  }
}
function add() {
  const product = products.data.value?.find((product) => product.id === productId.value)
  if (!product) {
    localError.value = 'Selecciona un producto de la carta.'
    return
  }
  run(() => editor.add(product, quantity.value))
}
async function budget() {
  if (form.value?.reportValidity()) await editor.budget()
}
async function save() {
  if (form.value?.reportValidity()) await editor.save()
}
async function cancel() {
  await editor.cancel()
  dialog.value?.close()
}
let poll: ReturnType<typeof setInterval> | undefined
let clock: ReturnType<typeof setInterval> | undefined
function visibility() {
  clearInterval(poll)
  clearInterval(clock)
  if (document.hidden) {
    editor.suspend()
    return
  }
  editor.resume()
  if (allowed.value) void editor.refresh()
  clock = setInterval(editor.tick, 250)
  poll = setInterval(() => {
    if (allowed.value) void editor.refresh()
  }, 5000)
}
function retryCatalog() {
  void categories.refresh()
  void products.refresh()
}
function focus() {
  if (!document.hidden && allowed.value) void editor.refresh()
}
onMounted(() => {
  visibility()
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('focus', focus)
})
onUnmounted(() => {
  editor.dispose()
  clearInterval(poll)
  clearInterval(clock)
  document.removeEventListener('visibilitychange', visibility)
  window.removeEventListener('focus', focus)
})
</script>
<template>
  <h1>Pedido: modificar/cancelar</h1>
  <p class="subtitle">Tras confirmar: edición o cancelación durante 10 min</p>
  <p class="breadcrumb">
    <RouterLink :to="`/pedidos/${route.params.orderId}`">Volver al seguimiento</RouterLink>
  </p>
  <p v-if="editor.loading && !editor.order" role="status">Cargando pedido…</p>
  <div v-if="editor.readError" class="form-error" role="alert">
    <p>{{ editor.readError }}</p>
    <button :disabled="editor.loading || editor.busy" @click="editor.resolve">
      Recargar estado actual
    </button>
  </div>
  <template v-if="allowed && editor.order && editor.owned">
    <section class="notice change-summary" aria-labelledby="current-order-title">
      <h2 id="current-order-title">Pedido #{{ editor.order.id.slice(0, 8) }}</h2>
      <p>Confirmado: {{ formatDate(editor.order.confirmed_at) }}</p>
      <p>
        Estado: {{ statusLabels[editor.order.status] }} · Total actual:
        {{ formatMoney(editor.order.total_cents) }}
      </p>
      <ul>
        <li v-for="item in editor.order.items" :key="item.id">
          {{ item.product_name_snapshot }} · {{ item.quantity }}
          <MenuComponents v-if="item.kind === 'menu'" :components="item.components" />
        </li>
      </ul>
      <p v-if="editor.editable" class="remaining-time">
        Tiempo disponible para cambios: {{ countdown }}
      </p>
      <p v-else-if="editor.order.status === 'cancelado'" role="status">
        Pedido cancelado. Este estado es definitivo.
      </p>
      <p v-else-if="editor.order.status !== 'recibido'" role="status">
        El pedido ya no admite cambios.
      </p>
      <p v-else-if="editor.seconds === 0" role="status">Ha terminado el plazo de diez minutos.</p>
      <p v-else role="status">Comprobando disponibilidad para cambios…</p>
    </section>
    <p v-if="editor.notice" role="status">{{ editor.notice }}</p>
    <p v-if="editor.error" class="form-error" role="alert">{{ editor.error }}</p>
    <p v-if="localError" class="form-error" role="alert">{{ localError }}</p>
    <div v-if="editor.reviewRequired" class="change-review">
      <p>Compara el pedido actual con tu propuesta. No guardaremos nada automáticamente.</p>
      <button :disabled="editor.busy || editor.loading || editor.uncertain" @click="editor.review">
        Revisar propuesta con la versión actual
      </button>
    </div>
    <button
      v-if="editor.uncertain"
      :disabled="editor.loading || editor.busy"
      @click="editor.resolve"
    >
      Recargar estado actual
    </button>
    <form ref="form" class="order-editor" @submit.prevent="budget">
      <h2>Tu propuesta de cambios</h2>
      <ul class="cart-list">
        <li v-for="(item, index) in editor.draft" :key="editor.key(item)" class="cart-row">
          <div class="cart-line-title">
            <h3>{{ item.name }}</h3>
            <MenuComponents v-if="item.kind === 'menu'" :components="item.components" />
            <p v-if="editor.maxQuantity(editor.key(item)) < 99" class="hint">
              {{
                item.kind === 'menu'
                  ? 'Selección histórica sin vigencia comprobada: solo mantener o reducir.'
                  : 'Retirado o sin disponibilidad comprobada: solo mantener o reducir.'
              }}
            </p>
          </div>
          <QuantityInput
            :model-value="item.quantity"
            :label="item.kind === 'menu' ? `menú ${index + 1}` : item.name"
            :max="Math.max(1, editor.maxQuantity(editor.key(item)))"
            :disabled="!editor.canAct || editor.maxQuantity(editor.key(item)) === 0"
            @update:model-value="run(() => editor.change(editor.key(item), $event))"
          />
          <button
            v-if="item.kind === 'menu'"
            type="button"
            :disabled="!editor.canAct"
            :aria-label="`Cambiar selección del menú ${index + 1}`"
            @click="replaceMenu(editor.key(item))"
          >
            Cambiar selección
          </button>
          <button
            type="button"
            class="remove-button"
            :aria-label="`Quitar ${item.name}`"
            :disabled="!editor.canAct"
            @click="run(() => editor.remove(editor.key(item)))"
          >
            Quitar
          </button>
        </li>
      </ul>
      <p v-if="!editor.draft.length">
        La propuesta está vacía. Para anular todo el pedido, usa Cancelar pedido.
      </p>
      <fieldset :disabled="!editor.canAct" class="add-order-product">
        <legend>Añadir productos de carta</legend>
        <FormField id="order-new-category" label="Categoría"
          ><select id="order-new-category" v-model="categoryId">
            <option value="">Selecciona una categoría</option>
            <option
              v-for="category in categories.data.value"
              :key="category.id"
              :value="category.id"
            >
              {{ category.name }}
            </option>
          </select></FormField
        >
        <FormField id="order-new-product" label="Producto"
          ><select id="order-new-product" v-model="productId">
            <option value="">Selecciona un producto</option>
            <option v-for="product in products.data.value" :key="product.id" :value="product.id">
              {{ product.name }} · {{ formatMoney(product.price_cents) }}
            </option>
          </select></FormField
        >
        <QuantityInput
          v-model="quantity"
          label="producto nuevo"
          :disabled="!editor.canAct"
        /><button type="button" @click="add">Añadir a la propuesta</button>
      </fieldset>
      <div v-if="categories.error.value || products.error.value" class="form-error" role="alert">
        <p>No se ha podido actualizar la carta.</p>
        <button type="button" @click="retryCatalog">Reintentar carta</button>
      </div>
      <button type="submit" :disabled="!editor.canAct || editor.quoting || !editor.draft.length">
        {{ editor.quoting ? 'Calculando…' : 'Revisar presupuesto' }}
      </button>
      <section v-if="editor.quote" class="edit-quote" aria-labelledby="edit-quote-title">
        <h2 id="edit-quote-title">Presupuesto de edición</h2>
        <ul>
          <li v-for="line in editor.quote.lines" :key="lineKey(line)">
            {{ line.product_name_snapshot }} · {{ line.quantity }} ·
            {{ formatMoney(line.unit_price_cents) }} por unidad ·
            {{ formatMoney(line.subtotal_cents) }}
            <MenuComponents
              v-if="quoteComponents(line).length"
              :components="quoteComponents(line)"
            />
          </li>
        </ul>
        <p class="detail-price">Nuevo total: {{ formatMoney(editor.quote.total_cents) }}</p>
      </section>
      <div class="cart-actions">
        <button
          type="button"
          :disabled="!editor.canAct || editor.quoting || !editor.quote"
          @click="save"
        >
          {{ editor.busy ? 'Guardando…' : 'Guardar cambios' }}</button
        ><button
          type="button"
          :disabled="!editor.canAct || editor.quoting"
          @click="dialog?.showModal()"
        >
          Cancelar pedido
        </button>
      </div>
    </form>
    <p v-if="editor.menuError" class="form-error" role="alert">
      {{ editor.menuError }}
      <button :disabled="editor.loading || editor.busy" @click="editor.refresh()">
        Reintentar menú
      </button>
    </p>
    <MenuEditPicker
      :current="editor.todayMenu"
      :disabled="!editor.canAct || editor.quoting"
      :replace-key="replaceKey"
      :initial-quantity="
        editor.draft.find((item) => editor.key(item) === replaceKey)?.quantity ?? 1
      "
      :revision="pickerRevision"
      @apply="applyMenu"
      @cancel="replaceKey = undefined"
    />
  </template>
  <dialog
    ref="dialog"
    aria-labelledby="cancel-title"
    @cancel="editor.busy && $event.preventDefault()"
  >
    <h2 id="cancel-title">¿Cancelar el pedido?</h2>
    <p>La cancelación es definitiva y no tiene coste.</p>
    <div class="cart-actions">
      <button :disabled="editor.busy" @click="dialog?.close()">Volver</button
      ><button :disabled="!editor.canAct || editor.quoting" @click="cancel">
        Sí, cancelar pedido
      </button>
    </div>
  </dialog>
</template>
