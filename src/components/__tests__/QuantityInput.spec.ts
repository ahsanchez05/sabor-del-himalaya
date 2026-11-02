import { expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import QuantityInput from '../QuantityInput.vue'

it('rechaza fracciones y permite corregirlas con los botones de cantidad', async () => {
  const wrapper = mount(QuantityInput, { props: { modelValue: 1, label: 'Pollo' } })
  const input = wrapper.get('input')
  await input.setValue('1.5')
  expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  expect(input.element.validity.customError).toBe(true)
  await wrapper.get('[aria-label="Aumentar cantidad de Pollo"]').trigger('click')
  await wrapper.setProps({ modelValue: 2 })
  expect(input.element.validity.customError).toBe(false)
  expect(wrapper.emitted('update:modelValue')).toEqual([[2]])
  wrapper.unmount()
})
