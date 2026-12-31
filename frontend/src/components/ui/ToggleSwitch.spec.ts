import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ToggleSwitch from './ToggleSwitch.vue'

describe('ToggleSwitch', () => {
  it('reflects the checked state via aria-checked', () => {
    const on = mount(ToggleSwitch, {
      props: { checked: true, label: 'toggle' },
    })
    expect(on.get('button').attributes('aria-checked')).toBe('true')

    const off = mount(ToggleSwitch, {
      props: { checked: false, label: 'toggle' },
    })
    expect(off.get('button').attributes('aria-checked')).toBe('false')
  })

  it('emits change with the negated value when clicked', async () => {
    const wrapper = mount(ToggleSwitch, {
      props: { checked: false, label: 'toggle' },
    })
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('change')?.[0]).toEqual([true])
  })

  it('does not emit when disabled', async () => {
    const wrapper = mount(ToggleSwitch, {
      props: { checked: false, disabled: true, label: 'toggle' },
    })
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('change')).toBeUndefined()
  })

  it('does not emit while loading', async () => {
    const wrapper = mount(ToggleSwitch, {
      props: { checked: true, loading: true, label: 'toggle' },
    })
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('change')).toBeUndefined()
  })

  it('keeps the focus while loading, and says it is busy', async () => {
    const wrapper = mount(ToggleSwitch, {
      props: { checked: false, label: 'toggle' },
      attachTo: document.body,
    })
    const button = wrapper.get('button')
    button.element.focus()
    await wrapper.setProps({ loading: true })

    // A disabled button loses the focus: the keyboard would restart from
    // the top of the page after every save.
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.attributes('aria-disabled')).toBe('true')
    expect(button.attributes('aria-busy')).toBe('true')
    expect(document.activeElement).toBe(button.element)
    wrapper.unmount()
  })
})
