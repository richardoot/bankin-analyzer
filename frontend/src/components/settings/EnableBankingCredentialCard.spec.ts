import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import EnableBankingCredentialCard from './EnableBankingCredentialCard.vue'

vi.mock('@/lib/api', () => ({
  api: {
    getEnableBankingCredential: vi.fn(),
    saveEnableBankingCredential: vi.fn(),
    removeEnableBankingCredential: vi.fn(),
  },
}))

const toastSuccess = vi.fn()
const toastError = vi.fn()
const toastInfo = vi.fn()
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({
    success: toastSuccess,
    error: toastError,
    info: toastInfo,
  }),
}))

import { api } from '@/lib/api'

enableAutoUnmount(afterEach)

async function mountCard(applicationId: string | null = null) {
  vi.mocked(api.getEnableBankingCredential).mockResolvedValue({
    applicationId,
  })
  const wrapper = mount(EnableBankingCredentialCard, {
    global: { stubs: { Teleport: true } },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('EnableBankingCredentialCard', () => {
  it('offers the form when this user has no application yet', async () => {
    const wrapper = await mountCard(null)

    expect(wrapper.find('[data-testid="application-id-input"]').exists()).toBe(
      true
    )
    expect(
      wrapper
        .find('[data-testid="enable-banking-credential-configured"]')
        .exists()
    ).toBe(false)
  })

  it('shows the application id, never the key, once configured', async () => {
    const wrapper = await mountCard('app-123')

    expect(wrapper.text()).toContain('app-123')
    expect(wrapper.find('[data-testid="application-id-input"]').exists()).toBe(
      false
    )
  })

  it('keeps the save button off until both fields are filled', async () => {
    const wrapper = await mountCard(null)

    const button = wrapper.find('[data-testid="save-credential-button"]')
    expect((button.element as HTMLButtonElement).disabled).toBe(true)

    await wrapper.find('[data-testid="application-id-input"]').setValue('app-1')
    expect((button.element as HTMLButtonElement).disabled).toBe(true)
  })

  it('saves the application id and file, then reports success', async () => {
    vi.mocked(api.saveEnableBankingCredential).mockResolvedValue({
      applicationId: 'app-1',
    })
    const wrapper = await mountCard(null)

    await wrapper.find('[data-testid="application-id-input"]').setValue('app-1')

    const file = new File(['pem-content'], 'key.pem', {
      type: 'application/x-pem-file',
    })
    const fileInput = wrapper.find('[data-testid="private-key-file-input"]')
    Object.defineProperty(fileInput.element, 'files', { value: [file] })
    await fileInput.trigger('change')

    await wrapper
      .find('[data-testid="save-credential-button"]')
      .trigger('click')
    await flushPromises()

    expect(api.saveEnableBankingCredential).toHaveBeenCalledWith('app-1', file)
    expect(toastSuccess).toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toBeTruthy()
    expect(wrapper.text()).toContain('app-1')
  })

  it('warns when the saved application is not active yet', async () => {
    // Enregistrée mais inactive : chaque appel bancaire sera refusé tant que
    // l'application n'est pas activée depuis le Control Panel — le dire au
    // moment de la sauvegarde, pas au premier échec.
    vi.mocked(api.saveEnableBankingCredential).mockResolvedValue({
      applicationId: 'app-1',
      active: false,
      environment: 'PRODUCTION',
    })
    const wrapper = await mountCard(null)

    await wrapper.find('[data-testid="application-id-input"]').setValue('app-1')
    const file = new File(['pem-content'], 'key.pem')
    const fileInput = wrapper.find('[data-testid="private-key-file-input"]')
    Object.defineProperty(fileInput.element, 'files', { value: [file] })
    await fileInput.trigger('change')
    await wrapper
      .find('[data-testid="save-credential-button"]')
      .trigger('click')
    await flushPromises()

    expect(toastSuccess).toHaveBeenCalled()
    expect(toastInfo).toHaveBeenCalledWith(
      expect.stringContaining('pas encore active')
    )
  })

  it('says beside the form what is wrong with the key, in French', async () => {
    vi.mocked(api.saveEnableBankingCredential).mockRejectedValue(
      new Error('This private key cannot be used to sign a request.')
    )
    const wrapper = await mountCard(null)

    await wrapper.find('[data-testid="application-id-input"]').setValue('app-1')
    const file = new File(['not-a-pem'], 'key.pem')
    const fileInput = wrapper.find('[data-testid="private-key-file-input"]')
    Object.defineProperty(fileInput.element, 'files', { value: [file] })
    await fileInput.trigger('change')
    await wrapper
      .find('[data-testid="save-credential-button"]')
      .trigger('click')
    await flushPromises()

    expect(
      wrapper.get('[data-testid="credential-save-error"]').text()
    ).toContain('Cette clé privée est illisible')
    expect(wrapper.emitted('changed')).toBeFalsy()
  })

  it('removes a configured application', async () => {
    vi.mocked(api.removeEnableBankingCredential).mockResolvedValue(undefined)
    const wrapper = await mountCard('app-1')

    await wrapper
      .find('[data-testid="remove-credential-button"]')
      .trigger('click')
    await flushPromises()

    // Asked first: the key cannot be recovered.
    expect(api.removeEnableBankingCredential).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain(
      'Supprimer votre application Enable Banking ?'
    )
    const confirm = wrapper
      .findAll('button')
      .filter(b => b.text() === 'Supprimer')
      .map(b => b)
      .pop()
    await confirm?.trigger('click')
    await flushPromises()

    expect(api.removeEnableBankingCredential).toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toBeTruthy()
    expect(wrapper.find('[data-testid="application-id-input"]').exists()).toBe(
      true
    )
  })

  it('carries the mini tutorial, mentioning the redirect URL this instance uses', async () => {
    const wrapper = await mountCard(null)

    expect(wrapper.text()).toContain('/bank-callback')
  })

  it('opens the tutorial while there is an application to create, and folds it after', async () => {
    const fresh = await mountCard(null)
    expect(fresh.get('details').attributes('open')).toBeDefined()

    const done = await mountCard('app-1')
    expect(done.get('details').attributes('open')).toBeUndefined()
  })

  it('links to the Enable Banking sign-in page in the tutorial', async () => {
    const wrapper = await mountCard(null)

    const link = wrapper.find(
      '[data-testid="enable-banking-tutorial"] a[href="https://enablebanking.com/sign-in/"]'
    )
    expect(link.exists()).toBe(true)
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toContain('noopener')
  })

  it('walks through the Control Panel choices a Production application needs', async () => {
    // Les étapes qui manquaient au premier accompagnement réel : l'onglet où
    // créer l'application, l'environnement, et le mode de génération de clé
    // qui télécharge effectivement un .pem.
    const wrapper = await mountCard(null)

    const tutorial = wrapper.find('[data-testid="enable-banking-tutorial"]')
    expect(tutorial.text()).toContain('API applications')
    expect(tutorial.text()).toContain('Production')
    expect(tutorial.text()).toContain(
      'Generate in the browser (using SubtleCrypto) and export private key'
    )
    // L'activation se fait chez Enable Banking, en y connectant ses banques —
    // l'étape sans laquelle la liste des banques reste refusée ici.
    expect(tutorial.text()).toContain('Activate by linking accounts')
  })

  it('gives the privacy and terms URLs Production applications must declare', async () => {
    const wrapper = await mountCard(null)

    expect(wrapper.find('[data-testid="privacy-url"]').text()).toContain(
      '/privacy'
    )
    expect(wrapper.find('[data-testid="terms-url"]').text()).toContain('/terms')
  })
})
