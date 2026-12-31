import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import CopyableValue from './CopyableValue.vue'

afterEach(() => vi.unstubAllGlobals())

function mountWith(writeText: () => Promise<void>) {
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  return mount(CopyableValue, {
    props: { value: 'https://exemple.test/bank-callback', label: "l'URL" },
  })
}

describe('CopyableValue', () => {
  it('copies the value and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const wrapper = mountWith(writeText)
    const button = wrapper.get('button')
    expect(button.attributes('aria-label')).toBe("Copier l'URL")

    await button.trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith('https://exemple.test/bank-callback')
    expect(button.text()).toBe('Copié')
  })

  it('says to copy by hand when the browser refuses', async () => {
    const wrapper = mountWith(vi.fn().mockRejectedValue(new Error('denied')))

    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(wrapper.get('button').text()).toBe('À copier à la main')
  })
})
