import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { reactive } from 'vue'
import ProfilePage from './ProfilePage.vue'
import type { AccountDeletion } from '@/stores/auth'

const authState = reactive({
  user: null as { email: string; created_at: string } | null,
  signOut: vi.fn(),
  deleteAccount: vi.fn<() => Promise<AccountDeletion>>(),
})
vi.mock('@/stores/auth', () => ({ useAuthStore: () => authState }))

const Blank = { template: '<div />' }
let wrapper: VueWrapper

const inBody = <T extends HTMLElement>(testId: string) =>
  document.querySelector<T>(`[data-testid="${testId}"]`)

function clickConfirm() {
  inBody('delete-account-confirm')?.click()
  return flushPromises()
}

async function mountPage() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/login', '/profile'].map(path => ({
      path,
      component: Blank,
    })),
  })
  await router.push('/profile')
  wrapper = mount(ProfilePage, {
    global: { plugins: [router] },
    attachTo: document.body,
  })
}

async function typeAndConfirm(word = 'SUPPRIMER') {
  await wrapper.get('[data-testid="open-delete-account"]').trigger('click')
  const input = inBody<HTMLInputElement>('delete-account-confirmation')
  if (!input) throw new Error('no confirmation field')
  input.value = word
  input.dispatchEvent(new Event('input'))
  await flushPromises()
  await clickConfirm()
}

describe('ProfilePage', () => {
  beforeEach(() => {
    vi.stubGlobal('scrollTo', vi.fn())
    authState.user = {
      email: 'moi@exemple.fr',
      created_at: '2026-03-02T10:00:00Z',
    }
    authState.deleteAccount.mockReset()
  })
  afterEach(() => {
    wrapper.unmount()
    vi.unstubAllGlobals()
  })

  it('says who is signed in and since when', async () => {
    await mountPage()

    expect(wrapper.text()).toContain('moi@exemple.fr')
    expect(wrapper.text()).toContain('Compte créé le 2 mars 2026')
  })

  it('deletes nothing until the word is typed', async () => {
    await mountPage()

    await typeAndConfirm('supprime')

    expect(authState.deleteAccount).not.toHaveBeenCalled()
  })

  it('names the account, what goes and what stays at the bank', async () => {
    await mountPage()
    await wrapper.get('[data-testid="open-delete-account"]').trigger('click')

    const text = inBody('delete-account-modal')?.textContent
    expect(text).toContain('moi@exemple.fr')
    expect(text).toContain('Vos comptes et toutes leurs opérations')
    expect(text).toContain('l’autorisation donnée chez elle n’est')
  })

  it('stays to say the account is gone, and takes the focus there', async () => {
    authState.deleteAccount.mockImplementation(async () => {
      authState.user = null
      return { status: 'deleted', reference: null }
    })
    await mountPage()

    await typeAndConfirm()

    expect(inBody('delete-account-modal')).toBeNull()
    expect(wrapper.get('h1').text()).toBe('Votre compte est supprimé')
    expect(wrapper.text()).toContain('moi@exemple.fr')
    expect(document.activeElement).toBe(wrapper.get('h1').element)
    expect(wrapper.find('[data-testid="open-delete-account"]').exists()).toBe(
      false
    )
  })

  it('does not claim the data is gone when the server did not say so', async () => {
    authState.deleteAccount.mockImplementation(async () => {
      authState.user = null
      return { status: 'unconfirmed', reference: 'req-1' }
    })
    await mountPage()

    await typeAndConfirm()

    expect(wrapper.text()).toContain('n’a pas confirmé l’effacement')
    expect(wrapper.text()).toContain('req-1')
    expect(wrapper.text()).not.toContain('Votre compte est supprimé')
  })

  it('explains a failure in the dialog and lets one try again', async () => {
    authState.deleteAccount.mockResolvedValue({
      status: 'kept',
      reference: 'req-2',
    })
    await mountPage()

    await typeAndConfirm()

    expect(inBody('delete-account-error')?.textContent).toContain(
      'votre compte et vos données sont toujours là'
    )
    expect(inBody('delete-account-error')?.textContent).toContain('req-2')
    await clickConfirm()
    expect(authState.deleteAccount).toHaveBeenCalledTimes(2)
  })

  it('sends an expired session back through the login', async () => {
    authState.deleteAccount.mockResolvedValue({
      status: 'expired',
      reference: null,
    })
    await mountPage()

    await typeAndConfirm()

    expect(inBody('delete-account-sign-in')?.getAttribute('href')).toBe(
      '/login?redirect=/profile'
    )
    expect(inBody<HTMLButtonElement>('delete-account-confirm')?.disabled).toBe(
      true
    )
  })
})
