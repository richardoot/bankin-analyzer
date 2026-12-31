import { describe, it, expect, afterEach } from 'vitest'
import { mount, enableAutoUnmount } from '@vue/test-utils'
import TransactionNoteEditor from './TransactionNoteEditor.vue'

enableAutoUnmount(afterEach)

describe('TransactionNoteEditor', () => {
  it('opens ready to type: focused and labelled', () => {
    const wrapper = mount(TransactionNoteEditor, { attachTo: document.body })
    const input = wrapper.get('input')

    expect(input.attributes('aria-label')).toBe('Note de la transaction')
    expect(document.activeElement).toBe(input.element)
  })

  it('names its two icon buttons', () => {
    const wrapper = mount(TransactionNoteEditor)
    const names = wrapper.findAll('button').map(b => b.attributes('aria-label'))
    expect(names).toEqual(['Enregistrer la note', 'Annuler la note'])
  })

  it('saves when the field is left for something else, once', async () => {
    const wrapper = mount(TransactionNoteEditor, { attachTo: document.body })
    const elsewhere = document.createElement('button')
    document.body.appendChild(elsewhere)
    const input = wrapper.get('input')

    // Its own buttons are not « elsewhere ».
    await input.trigger('focusout', {
      relatedTarget: wrapper.get('button[title="Annuler"]').element,
    })
    expect(wrapper.emitted('save')).toBeUndefined()

    await input.trigger('focusout', { relatedTarget: elsewhere })
    await input.trigger('focusout', { relatedTarget: elsewhere })
    expect(wrapper.emitted('save')).toHaveLength(1)
    elsewhere.remove()
  })

  it('does not save on the way out of a cancel', async () => {
    const wrapper = mount(TransactionNoteEditor, { attachTo: document.body })
    const input = wrapper.get('input')
    await input.trigger('keyup', { key: 'Escape' })
    await input.trigger('focusout', { relatedTarget: document.body })
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('save')).toBeUndefined()
  })
})
