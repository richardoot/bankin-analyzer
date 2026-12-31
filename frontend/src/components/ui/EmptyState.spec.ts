import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import EmptyState from './EmptyState.vue'

describe('EmptyState', () => {
  it('lets several ways out wrap instead of squeezing them on a phone', () => {
    const wrapper = mount(EmptyState, {
      props: { title: 'Aucune transaction' },
      slots: { action: '<a href="/a">A</a><a href="/b">B</a>' },
    })

    const actions = wrapper.find('a').element.parentElement
    expect(actions?.className).toContain('flex-wrap')
    expect(wrapper.findAll('a')).toHaveLength(2)
  })
})
