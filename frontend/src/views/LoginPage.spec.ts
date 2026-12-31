import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import LoginPage from './LoginPage.vue'

// Reactive, so an error the store sets reaches the page as it would live.
const authState = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return reactive({
    loading: false,
    error: null as string | null,
    errorCode: null as string | null,
    isAuthenticated: false,
    clearError: vi.fn(),
    signIn: vi.fn(),
    signUp: vi.fn(),
    signInWithGoogle: vi.fn(),
  })
})
vi.mock('@/stores/auth', () => ({ useAuthStore: () => authState }))

const page = { template: '<div />' }

async function mountAt(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: page },
      { path: '/login', component: LoginPage },
      { path: '/dashboard', component: page },
      { path: '/budget', component: page },
      { path: '/forgot-password', component: page },
      {
        path: '/email-confirmation',
        name: 'email-confirmation',
        component: page,
      },
    ],
  })
  await router.push(path)
  const wrapper = mount(LoginPage, { global: { plugins: [router] } })
  const field = (id: string) => wrapper.find(`[data-testid="login-${id}"]`)
  const submit = async (password: string, confirm?: string) => {
    await field('email-input').setValue('moi@exemple.com')
    await field('password-input').setValue(password)
    if (confirm !== undefined) await field('confirm-input').setValue(confirm)
    await wrapper.find('form').trigger('submit')
    await flushPromises()
  }
  return { router, wrapper, field, submit }
}

function refuseWith(code: string, message: string) {
  return async () => {
    authState.error = message
    authState.errorCode = code
    throw new Error(code)
  }
}

describe('LoginPage', () => {
  beforeEach(() => {
    authState.isAuthenticated = false
    authState.error = null
    authState.errorCode = null
    authState.clearError.mockImplementation(() => {
      authState.error = null
      authState.errorCode = null
    })
    authState.signIn.mockReset()
    authState.signUp.mockReset()
  })

  it('follows the URL when a navbar link switches mode, keeping what was typed', async () => {
    const { router, wrapper, field } = await mountAt('/login')
    await field('email-input').setValue('moi@exemple.com')

    await router.push('/login?signup=true')
    await flushPromises()

    expect(wrapper.find('h1').text()).toBe('Créer un compte')
    expect((field('email-input').element as HTMLInputElement).value).toBe(
      'moi@exemple.com'
    )
  })

  it('says why it stands between an application and the consent page', async () => {
    const asked = await mountAt(
      '/login?redirect=/oauth/consent?authorization_id=abc'
    )
    expect(asked.field('subtitle').text()).toContain('Une application demande')

    const plain = await mountAt('/login')
    expect(plain.field('subtitle').text()).toBe(
      'Accédez à votre tableau de bord'
    )
  })

  it('returns to the page asked for, through sign-in and sign-up alike', async () => {
    authState.signIn.mockResolvedValue(undefined)
    const signIn = await mountAt('/login?redirect=/budget')
    await signIn.submit('secret')
    expect(signIn.router.currentRoute.value.path).toBe('/budget')

    // No confirmation needed: the sign-up opened a session.
    authState.signUp.mockImplementation(async () => {
      authState.isAuthenticated = true
    })
    const signUp = await mountAt('/login?redirect=/budget&signup=true')
    await signUp.submit('secret-1', 'secret-1')
    expect(signUp.router.currentRoute.value.path).toBe('/budget')
  })

  it('goes to the confirmation page when the address must be confirmed', async () => {
    authState.signUp.mockResolvedValue(undefined)
    const { router, submit } = await mountAt(
      '/login?redirect=/budget&signup=true'
    )
    await submit('secret-1', 'secret-1')

    expect(router.currentRoute.value.name).toBe('email-confirmation')
    expect(router.currentRoute.value.query).toEqual({
      email: 'moi@exemple.com',
      redirect: '/budget',
    })
  })

  it('asks eight characters of a new account, and none of an older one', async () => {
    const signUp = await mountAt('/login?signup=true')
    await signUp.submit('secret7', 'secret7')
    expect(authState.signUp).not.toHaveBeenCalled()
    expect(signUp.wrapper.text()).toContain('au moins 8 caractères')

    const signIn = await mountAt('/login')
    await signIn.submit('secret')
    expect(authState.signIn).toHaveBeenCalled()
  })

  it('says a mismatch under its field, without calling the server', async () => {
    const { wrapper, field, submit } = await mountAt('/login?signup=true')
    await submit('secret-1', 'secret-2')

    expect(authState.signUp).not.toHaveBeenCalled()
    expect(field('confirm-input').attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('Les mots de passe ne correspondent pas')
  })

  it('leads to sign-in when the address already has an account', async () => {
    authState.signUp.mockImplementation(
      refuseWith('user_already_exists', 'Un compte existe déjà')
    )
    const { wrapper, field, submit } = await mountAt('/login?signup=true')
    await submit('secret-1', 'secret-1')

    await field('error-sign-in').trigger('click')
    await flushPromises()
    expect(wrapper.find('h1').text()).toBe('Se connecter')
    expect(field('error').exists()).toBe(false)
  })

  it('offers a new e-mail when the address is not confirmed', async () => {
    authState.signIn.mockImplementation(
      refuseWith('email_not_confirmed', 'Pas encore confirmée')
    )
    const { field, submit } = await mountAt('/login')
    await submit('secret')

    expect(field('error-confirm').attributes('href')).toBe(
      '/email-confirmation?email=moi@exemple.com'
    )
  })

  it('explains a dead link on arrival', async () => {
    const { field } = await mountAt('/login?link=expired')
    expect(field('link-error').text()).toContain('n’est plus valide')
  })
})
