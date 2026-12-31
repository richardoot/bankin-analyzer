import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createWebHistory } from 'vue-router'
import BankCallbackPage from './BankCallbackPage.vue'

vi.mock('@/lib/api', async importOriginal => ({
  AuthError: (await importOriginal<typeof import('@/lib/api')>()).AuthError,
  api: { completeBankAuthorization: vi.fn() },
}))

import { api, AuthError } from '@/lib/api'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: { template: '<div />' } },
    { path: '/bank-callback', component: BankCallbackPage },
    {
      path: '/settings/accounts',
      name: 'settings-accounts',
      component: { template: '<div>Comptes</div>' },
    },
    { path: '/accounts', component: { template: '<div />' } },
    { path: '/login', component: { template: '<div />' } },
  ],
})

async function arriveWith(query: string) {
  await router.push(`/bank-callback${query}`)
  await router.isReady()
  const wrapper = mount(BankCallbackPage, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('BankCallbackPage', () => {
  it('finishes the authorization on arrival, without waiting for a click', async () => {
    // The code is single-use and short-lived; a button would routinely be
    // pressed too late.
    vi.mocked(api.completeBankAuthorization).mockResolvedValue({
      id: 'conn-1',
      aspspName: 'Boursorama Banque',
      aspspCountry: 'FR',
      status: 'ACTIVE',
      consentValidUntil: null,
      lastSyncAt: null,
      lastSyncError: null,
      lastSyncErrorAt: null,
      action: 'fetch',
      reason: 'due',
      daysUntilConsentExpires: 180,
      accounts: [],
    })

    const wrapper = await arriveWith('?code=abc-123&state=xyz')

    expect(api.completeBankAuthorization).toHaveBeenCalledWith('abc-123', 'xyz')
    expect(wrapper.get('[data-testid="callback-done"]').text()).toContain(
      'Boursorama Banque'
    )
  })

  it('says nothing is read yet, since every account starts off', async () => {
    vi.mocked(api.completeBankAuthorization).mockResolvedValue({
      id: 'conn-1',
      aspspName: 'CIC',
      aspspCountry: 'FR',
      status: 'ACTIVE',
      consentValidUntil: null,
      lastSyncAt: null,
      lastSyncError: null,
      lastSyncErrorAt: null,
      action: 'fetch',
      reason: 'due',
      daysUntilConsentExpires: null,
      accounts: [],
    })

    const wrapper = await arriveWith('?code=abc-123')

    expect(api.completeBankAuthorization).toHaveBeenCalledWith(
      'abc-123',
      undefined
    )
    expect(wrapper.text()).toContain("Aucun compte n'est lu")
  })

  it('says in French why the exchange failed, and how to start again', async () => {
    // A code already spent, a session gone, a redirect the bank refuses: each
    // needs something different, and none is guessable from the browser.
    vi.mocked(api.completeBankAuthorization).mockRejectedValue(
      new Error(
        'Enable Banking refused this request (422): Wrong authorization code provided.'
      )
    )

    const wrapper = await arriveWith('?code=spent')

    expect(wrapper.find('[data-testid="callback-failed"]').exists()).toBe(true)
    expect(wrapper.text()).toContain("n'est plus valable")
    expect(wrapper.text()).toContain('Relancez la connexion')
  })

  it('announces the work in progress as a status', async () => {
    vi.mocked(api.completeBankAuthorization).mockReturnValue(
      new Promise(() => {})
    )
    const wrapper = await arriveWith('?code=abc')
    expect(
      wrapper.get('[data-testid="callback-working"]').attributes('role')
    ).toBe('status')
  })

  it('does not call the API when no code came back', async () => {
    const wrapper = await arriveWith('')

    expect(api.completeBankAuthorization).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="callback-nothing"]').exists()).toBe(true)
  })

  it('says a refusal at the bank is a cancellation, not a failure', async () => {
    const wrapper = await arriveWith('?error=access_denied')

    expect(wrapper.get('[data-testid="callback-cancelled"]').text()).toBe(
      'Connexion annulée'
    )
    expect(wrapper.text()).not.toContain('access_denied')
  })

  it('still shows a reason it does not know', async () => {
    const wrapper = await arriveWith('?error=server_error')

    expect(wrapper.text()).toContain('server_error')
  })

  it('keeps the code through the sign-in when the session has expired', async () => {
    vi.mocked(api.completeBankAuthorization).mockRejectedValue(
      new AuthError('Session expirée')
    )

    const wrapper = await arriveWith('?code=abc&state=xyz')

    const link = wrapper.get('[data-testid="callback-sign-in"]')
    const target = new URL(link.attributes('href') ?? '', 'http://localhost')
    expect(target.pathname).toBe('/login')
    expect(target.searchParams.get('redirect')).toBe(
      '/bank-callback?code=abc&state=xyz'
    )
  })

  it('asks for no setup again when a consent is renewed', async () => {
    vi.mocked(api.completeBankAuthorization).mockResolvedValue({
      id: 'conn-1',
      aspspName: 'CIC',
      aspspCountry: 'FR',
      status: 'ACTIVE',
      consentValidUntil: null,
      lastSyncAt: null,
      lastSyncError: null,
      lastSyncErrorAt: null,
      action: 'fetch',
      reason: 'due',
      daysUntilConsentExpires: null,
      accounts: [
        {
          linkId: 'l1',
          externalAccountId: 'e1',
          accountName: 'CC',
          product: null,
          cashAccountType: 'CACC',
          iban: null,
          accountId: 'a1',
          accountLabel: 'Compte courant',
          isIngested: true,
          balance: null,
          suggestion: null,
          warning: null,
        },
      ],
    })

    const wrapper = await arriveWith('?code=abc')

    expect(wrapper.get('[data-testid="callback-renewed"]').text()).toContain(
      'CIC est reconnectée'
    )
    expect(wrapper.text()).not.toContain("Aucun compte n'est lu")
  })
})
