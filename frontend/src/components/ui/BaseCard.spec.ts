import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import BaseCard from './BaseCard.vue'

describe('BaseCard', () => {
  it('is a ruled surface with the responsive padding by default', () => {
    const wrapper = mount(BaseCard, { slots: { default: 'x' } })
    const classes = wrapper.classes()
    expect(wrapper.element.tagName).toBe('DIV')
    expect(classes).toEqual(
      expect.arrayContaining([
        'bg-white',
        'rounded-lg',
        'border',
        'p-4',
        'sm:p-6',
      ])
    )
  })

  it('renders the element it is asked for', () => {
    const wrapper = mount(BaseCard, { props: { as: 'section' } })
    expect(wrapper.element.tagName).toBe('SECTION')
  })

  it('can drop its padding, and never casts a shadow', () => {
    const bare = mount(BaseCard, { props: { padding: 'none' } })
    expect(bare.classes()).not.toContain('p-4')
    expect(bare.attributes('class')).not.toMatch(/shadow/)
  })
})
