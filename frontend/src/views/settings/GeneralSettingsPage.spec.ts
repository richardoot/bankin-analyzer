import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import GeneralSettingsPage from './GeneralSettingsPage.vue'
import type { FilterPreferencesDto } from '@/lib/api'

vi.mock('@/lib/api', () => ({
  api: {
    getFilterPreferences: vi.fn(),
    updateFilterPreferences: vi.fn(),
  },
}))

const toastSuccess = vi.fn()
const toastError = vi.fn()
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ success: toastSuccess, error: toastError }),
}))

import { api } from '@/lib/api'
import { useThemeStore } from '@/stores/theme'

enableAutoUnmount(afterEach)

const preferences = (
  importCategoriesFromFile: boolean
): FilterPreferencesDto => ({
  isPanelExpanded: true,
  importCategoriesFromFile,
  deductPendingReimbursements: true,
})

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(api.getFilterPreferences).mockResolvedValue(preferences(true))
  vi.mocked(api.updateFilterPreferences).mockResolvedValue(preferences(false))
})

async function mountPage() {
  const wrapper = mount(GeneralSettingsPage, {
    global: { stubs: { RouterLink: true } },
  })
  await flushPromises()
  return wrapper
}

const toggle = (wrapper: Awaited<ReturnType<typeof mountPage>>) =>
  wrapper.get('[data-testid="import-categories-toggle"]')

describe('GeneralSettingsPage — import categories', () => {
  it('reflects the stored preference', async () => {
    vi.mocked(api.getFilterPreferences).mockResolvedValue(preferences(false))
    const wrapper = await mountPage()

    expect(toggle(wrapper).attributes('aria-checked')).toBe('false')
    expect(wrapper.text()).toContain('Les catégories du fichier sont ignorées')
  })

  it('describes the default behaviour when the preference is on', async () => {
    const wrapper = await mountPage()

    expect(toggle(wrapper).attributes('aria-checked')).toBe('true')
    expect(wrapper.text()).toContain('Une sous-catégorie inconnue est créée')
  })

  it('sends only this field, leaving the other preferences alone', async () => {
    const wrapper = await mountPage()

    await toggle(wrapper).trigger('click')
    await flushPromises()

    // The endpoint applies a partial update, so anything else sent here would
    // be a chance to clobber a preference this page knows nothing about.
    expect(api.updateFilterPreferences).toHaveBeenCalledWith({
      importCategoriesFromFile: false,
    })
    expect(toastSuccess).toHaveBeenCalled()
  })

  it('puts the switch back when saving fails', async () => {
    vi.mocked(api.updateFilterPreferences).mockRejectedValue(new Error('nope'))
    const wrapper = await mountPage()

    await toggle(wrapper).trigger('click')
    await flushPromises()

    // Showing "off" while the server still says "on" would be worse than the
    // failure itself: the next import would surprise the user.
    expect(toggle(wrapper).attributes('aria-checked')).toBe('true')
    expect(toastError).toHaveBeenCalled()
  })

  it('says what still applies when saving fails', async () => {
    vi.mocked(api.updateFilterPreferences).mockRejectedValue(new Error('nope'))
    const wrapper = await mountPage()

    await toggle(wrapper).trigger('click')
    await flushPromises()

    expect(toastError).toHaveBeenCalledWith(
      expect.stringContaining('les catégories du fichier restent utilisées')
    )
  })

  it('shows no switch until the server has answered', async () => {
    let answer!: (value: FilterPreferencesDto) => void
    vi.mocked(api.getFilterPreferences).mockReturnValue(
      new Promise(resolve => (answer = resolve))
    )
    const wrapper = await mountPage()

    // A default drawn meanwhile would state the opposite of a stored « off ».
    expect(wrapper.find('[role="switch"]').exists()).toBe(false)
    expect(
      wrapper.find('[data-testid="import-categories-loading"]').exists()
    ).toBe(true)

    answer(preferences(false))
    await flushPromises()
    expect(toggle(wrapper).attributes('aria-checked')).toBe('false')
  })

  it('offers to try again when the preference cannot be read', async () => {
    vi.mocked(api.getFilterPreferences).mockRejectedValueOnce(
      new Error('offline')
    )
    const wrapper = await mountPage()

    expect(wrapper.find('[role="switch"]').exists()).toBe(false)
    const alert = wrapper.get('[data-testid="import-categories-load-error"]')
    await alert.get('button').trigger('click')
    await flushPromises()

    expect(toggle(wrapper).attributes('aria-checked')).toBe('true')
    expect(
      wrapper.find('[data-testid="import-categories-load-error"]').exists()
    ).toBe(false)
  })

  it('reads the setting again on coming back to the tab', async () => {
    const wrapper = await mountPage()
    vi.mocked(api.getFilterPreferences).mockResolvedValue(preferences(false))

    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()

    expect(toggle(wrapper).attributes('aria-checked')).toBe('false')
  })

  it('does not let an older reading undo a save', async () => {
    const wrapper = await mountPage()
    let answer!: (value: FilterPreferencesDto) => void
    vi.mocked(api.getFilterPreferences).mockReturnValue(
      new Promise(resolve => (answer = resolve))
    )
    document.dispatchEvent(new Event('visibilitychange'))
    await toggle(wrapper).trigger('click')
    await flushPromises()

    answer(preferences(true))
    await flushPromises()

    expect(toggle(wrapper).attributes('aria-checked')).toBe('false')
  })

  it('ties the sentence to the switch', async () => {
    const wrapper = await mountPage()
    const id = toggle(wrapper).attributes('id')

    expect(wrapper.find(`label[for="${id}"]`).text()).toBe(
      'Utiliser les catégories du fichier'
    )
  })
})

describe('GeneralSettingsPage — theme', () => {
  it('says what the chosen theme does', async () => {
    const wrapper = await mountPage()
    const explanation = () =>
      wrapper.get('[data-testid="theme-explanation"]').text()

    expect(explanation()).toContain('Suit le réglage de votre appareil')

    useThemeStore().setMode('dark')
    await flushPromises()
    expect(explanation()).toBe('Toujours sombre.')
  })

  it('warns when the browser will not remember the theme', async () => {
    const wrapper = await mountPage()
    const warning = () => wrapper.find('[data-testid="theme-not-remembered"]')
    expect(warning().exists()).toBe(false)

    vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    useThemeStore().setMode('dark')
    await flushPromises()

    expect(warning().exists()).toBe(true)
  })
})
