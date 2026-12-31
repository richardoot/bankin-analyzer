import { describe, it, expect, afterEach } from 'vitest'
import { mount, enableAutoUnmount } from '@vue/test-utils'
import AmountField from './AmountField.vue'

enableAutoUnmount(afterEach)

function mountField(modelValue: number | null) {
  const wrapper = mount(AmountField, {
    props: {
      modelValue,
      'onUpdate:modelValue': (value: number | null) =>
        wrapper.setProps({ modelValue: value }),
      'onUpdate:invalid': (invalid: boolean) => wrapper.setProps({ invalid }),
    },
  })
  return wrapper
}
const shown = (w: ReturnType<typeof mountField>) =>
  (w.element as HTMLInputElement).value

describe('AmountField', () => {
  it('reads a comma as the decimal mark, not as nothing', async () => {
    const w = mountField(550)
    await w.get('input').setValue('12,5')
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual([12.5])
    expect(shown(w)).toBe('12,5')
  })

  it('keeps the text while typing, spaces included, and tidies it on leaving', async () => {
    const w = mountField(null)
    await w.get('input').setValue('1 200')
    expect(w.props('modelValue')).toBe(1200)
    expect(shown(w)).toBe('1 200')
    await w.get('input').trigger('blur')
    expect(shown(w)).toBe('1200')
  })

  it('changes nothing on what is not an amount, and says so', async () => {
    const w = mountField(550)
    for (const typed of ['abc', '-50', '12,5,3']) {
      await w.get('input').setValue(typed)
      expect(w.attributes('aria-invalid')).toBe('true')
    }
    await w.get('input').trigger('blur')
    expect(shown(w)).toBe('12,5,3')
    expect(w.props('modelValue')).toBe(550)

    await w.get('input').setValue('600')
    expect(w.attributes('aria-invalid')).toBeUndefined()
    expect(w.props('modelValue')).toBe(600)
  })

  it('empties to no amount', async () => {
    const w = mountField(550)
    await w.get('input').setValue('')
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual([null])
  })

  it('shows a figure set from outside, over an unreadable one too', async () => {
    const w = mountField(550)
    await w.get('input').setValue('abc')
    await w.setProps({ modelValue: 578 })
    expect(shown(w)).toBe('578')
    expect(w.attributes('aria-invalid')).toBeUndefined()
  })
})
