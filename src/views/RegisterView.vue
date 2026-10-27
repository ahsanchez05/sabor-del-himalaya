<script setup lang="ts">
import { nextTick, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import FormField from '@/components/FormField.vue'
import { register } from '@/features/auth/service'
import {
  validateRegistration,
  type Registration,
  type RegistrationErrors,
} from '@/features/auth/validation'

const router = useRouter()
const input = reactive<Registration>({
  fullName: '',
  email: '',
  deliveryAddress: '',
  username: '',
  password: '',
})
const errors = ref<RegistrationErrors>({})
const pending = ref(false)
const message = ref('')
const fields = [
  {
    key: 'fullName',
    label: 'Nombre',
    type: 'text',
    autocomplete: 'name',
    placeholder: 'Tu nombre',
    max: 100,
  },
  {
    key: 'email',
    label: 'Correo',
    type: 'email',
    autocomplete: 'email',
    placeholder: 'nombre@correo.com',
    max: undefined,
  },
  {
    key: 'deliveryAddress',
    label: 'Dirección de entrega',
    type: 'text',
    autocomplete: 'street-address',
    placeholder: 'Calle y número',
    max: 300,
  },
  {
    key: 'username',
    label: 'Usuario',
    type: 'text',
    autocomplete: 'username',
    placeholder: 'Elige un login',
    max: 30,
  },
  {
    key: 'password',
    label: 'Contraseña',
    type: 'password',
    autocomplete: 'new-password',
    placeholder: 'Al menos 6 caracteres',
    max: undefined,
  },
] as const

async function submit() {
  if (pending.value) return
  message.value = ''
  errors.value = validateRegistration(input)
  if (Object.keys(errors.value).length) {
    await nextTick()
    document.getElementById(Object.keys(errors.value)[0]!)?.focus()
    return
  }
  pending.value = true
  try {
    await register(input)
    input.password = ''
    await router.push('/activacion')
  } catch (cause) {
    message.value =
      cause instanceof Error ? cause.message : 'No se ha podido completar el registro.'
  } finally {
    pending.value = false
  }
}
</script>
<template>
  <h1>Crear cuenta</h1>
  <p class="subtitle">Regístrate para poder confirmar pedidos</p>
  <form class="registration-form" novalidate :aria-busy="pending" @submit.prevent="submit">
    <FormField
      v-for="field in fields"
      :id="field.key"
      :key="field.key"
      :label="field.label"
      :error="errors[field.key]"
    >
      <input
        :id="field.key"
        v-model="input[field.key]"
        :type="field.type"
        :autocomplete="field.autocomplete"
        :placeholder="field.placeholder"
        :maxlength="field.max"
        required
        :readonly="pending"
        :aria-invalid="!!errors[field.key]"
        :aria-describedby="errors[field.key] ? `${field.key}-error` : undefined"
      />
    </FormField>
    <div class="submit-field">
      <button type="submit" :disabled="pending">
        {{ pending ? 'Creando cuenta…' : 'Crear cuenta' }}
      </button>
      <p class="hint">Recibirás un enlace de activación.</p>
    </div>
    <p v-if="message" class="form-error full-width" role="alert">{{ message }}</p>
  </form>
</template>
