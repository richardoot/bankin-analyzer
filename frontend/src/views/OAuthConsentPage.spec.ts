import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import OAuthConsentPage from './OAuthConsentPage.vue'

const auth = vi.hoisted(() => ({
  signOut: vi.fn(),
  oauth: {
    getAuthorizationDetails: vi.fn(),
    approveAuthorization: vi.fn(),
    denyAuthorization: vi.fn(),
  },
}))
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }))

const DETAILS = {
  authorization_id: 'abc',
  redirect_uri: 'https://claude.ai/callback',
  client: { id: 'c1', name: 'Finance Analyzer' },
  user: { id: 'u1', email: 'moi@exemple.com' },
  scope: 'openid email',
}
const BACK = 'https://claude.ai/callback?code=1'

const page = { template: '<div />' }
const assign = vi.fn()

async function mountAt(path = '/oauth/consent?authorization_id=abc') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/oauth/consent', component: OAuthConsentPage },
      { path: '/login', name: 'login', component: page },
      { path: '/dashboard', component: page },
    ],
  })
  await router.push(path)
  const wrapper = mount(OAuthConsentPage, { global: { plugins: [router] } })
  await flushPromises()
  const part = (id: string) => wrapper.find(`[data-testid="consent-${id}"]`)
  const press = async (id: string) => {
    await part(id).trigger('click')
    await flushPromises()
  }
  return { router, wrapper, part, press }
}

describe('OAuthConsentPage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('location', { assign })
    auth.signOut.mockResolvedValue({ error: null })
    auth.oauth.getAuthorizationDetails.mockResolvedValue({
      data: DETAILS,
      error: null,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('says who asks, for which account, and where the person is sent', async () => {
    const { part } = await mountAt()
    expect(part('destination').text()).toBe('claude.ai')
    expect(part('account').text()).toBe('moi@exemple.com')
  })

  it('keeps the declared name out of its own sentences', async () => {
    const { wrapper, part } = await mountAt()
    expect(part('title').text()).toBe('Autoriser une application extérieure ?')
    expect(part('name').text()).toContain('Finance Analyzer')
    expect(wrapper.text()).toContain('Nom annoncé, non vérifié')
    expect(wrapper.text()).toContain('Elle ne fait pas partie de Finance')
  })

  it('never promises a read-only access', async () => {
    const { wrapper, part } = await mountAt()
    expect(part('powers').text()).toContain('modifier')
    expect(part('warning').text()).toContain('tout votre compte')
    expect(wrapper.text()).not.toMatch(/lecture seule|ne pourra pas modifier/i)
  })

  it.each([
    ['approve', 'approveAuthorization', 'Accès autorisé'],
    ['deny', 'denyAuthorization', 'Accès refusé'],
  ] as const)('%s: says it, then goes back', async (button, method, title) => {
    auth.oauth[method].mockResolvedValue({
      data: { redirect_url: BACK },
      error: null,
    })
    const { router, part, press } = await mountAt()
    await press(button)

    expect(auth.oauth[method]).toHaveBeenCalledWith('abc', {
      skipBrowserRedirect: true,
    })
    expect(part('title').text()).toBe(title)
    expect(assign).toHaveBeenCalledExactlyOnceWith(BACK)
    expect(router.currentRoute.value.path).toBe('/oauth/consent')
  })

  it('sends an application already authorized straight back', async () => {
    auth.oauth.getAuthorizationDetails.mockResolvedValue({
      data: { redirect_url: BACK },
      error: null,
    })
    const { part } = await mountAt()
    expect(part('title').text()).toBe('Application déjà autorisée')
    expect(part('approve').exists()).toBe(false)
    expect(assign).toHaveBeenCalledExactlyOnceWith(BACK)
  })

  it('never follows an address that would run here', async () => {
    auth.oauth.approveAuthorization.mockResolvedValue({
      data: { redirect_url: 'javascript://x.fr/%0aalert(1)' },
      error: null,
    })
    const { press } = await mountAt()
    await press('approve')
    expect(assign).not.toHaveBeenCalled()
  })

  it('keeps the request on screen when the answer did not leave', async () => {
    auth.oauth.denyAuthorization.mockResolvedValue({
      data: null,
      error: { name: 'AuthRetryableFetchError', status: 0 },
    })
    const { part, press } = await mountAt()
    await press('deny')
    expect(part('error').exists()).toBe(true)
    expect(part('deny').attributes('disabled')).toBeUndefined()
    expect(assign).not.toHaveBeenCalled()
  })

  it.each([
    [{ status: 404 }, 'Cette demande n’est plus valable'],
    [
      { status: 400, code: 'validation_failed' },
      'Cette demande a déjà reçu une réponse',
    ],
  ])('explains a dead request in French: %o', async (error, title) => {
    auth.oauth.getAuthorizationDetails.mockResolvedValue({ data: null, error })
    const { part } = await mountAt()
    expect(part('title').text()).toBe(title)
    expect(part('approve').exists()).toBe(false)
    expect(part('retry').exists()).toBe(false)
  })

  it('explains a page opened without a request', async () => {
    const { part } = await mountAt('/oauth/consent')
    expect(part('title').text()).toBe('Aucune demande à examiner')
    expect(auth.oauth.getAuthorizationDetails).not.toHaveBeenCalled()
  })

  it('stops waiting for a silent server and offers to retry', async () => {
    vi.useFakeTimers()
    auth.oauth.getAuthorizationDetails.mockReturnValueOnce(
      new Promise(() => {})
    )
    const { part } = await mountAt()
    await vi.advanceTimersByTimeAsync(10_000)
    await part('retry').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(part('approve').exists()).toBe(true)
  })

  it('signs in again and comes back when the session is dead', async () => {
    auth.oauth.approveAuthorization.mockResolvedValue({
      data: null,
      error: { status: 403, code: 'session_not_found' },
    })
    const { router, press } = await mountAt()
    await press('approve')
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(router.currentRoute.value.query.redirect).toBe(
      '/oauth/consent?authorization_id=abc'
    )
  })
})
