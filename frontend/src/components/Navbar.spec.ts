import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import Navbar from './Navbar.vue'
import {
  resetMobileNavigation,
  useMobileMenu,
} from '@/composables/useMobileNavigation'

const authState: {
  loading: boolean
  isAuthenticated: boolean
  user: { email: string } | null
  signOut: () => Promise<void>
} = {
  loading: false,
  isAuthenticated: false,
  user: null,
  signOut: vi.fn().mockResolvedValue(undefined),
}
vi.mock('@/stores/auth', () => ({ useAuthStore: () => authState }))
vi.mock('@/stores/theme', () => ({
  useThemeStore: () => ({
    isDark: false,
    toggleTheme: vi.fn(),
    toggle: vi.fn(),
  }),
}))

const Blank = { template: '<div />' }

async function mountNavbar(path = '/') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      '/',
      '/dashboard',
      '/accounts',
      '/transactions',
      '/reimbursements',
      '/budget',
      '/trends',
      '/tags',
      '/login',
    ].map(path => ({ path, component: Blank })),
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(Navbar, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('Navbar theme button', () => {
  it('says which theme it leads to', async () => {
    const wrapper = await mountNavbar()
    expect(wrapper.find('[aria-label="Passer au thème sombre"]').exists()).toBe(
      true
    )
  })
})

describe('Navbar logo', () => {
  beforeEach(() => {
    authState.isAuthenticated = false
    authState.user = null
  })

  it('takes a visitor to the public homepage', async () => {
    const wrapper = await mountNavbar()

    expect(wrapper.find('[data-testid="navbar-logo"]').attributes('href')).toBe(
      '/'
    )
  })

  it('takes a signed-in user to their dashboard, never to the pitch', async () => {
    authState.isAuthenticated = true
    authState.user = { email: 'someone@example.com' }

    const wrapper = await mountNavbar('/dashboard')

    expect(wrapper.find('[data-testid="navbar-logo"]').attributes('href')).toBe(
      '/dashboard'
    )
  })
})

describe('Navbar mobile menu', () => {
  const pages = [
    '/dashboard',
    '/accounts',
    '/transactions',
    '/reimbursements',
    '/budget',
    '/trends',
    '/recurrences',
    '/tags',
    '/profile',
    '/settings',
    '/oauth/consent',
  ]

  async function mountAt(path: string) {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: Blank },
        { path: '/privacy', component: Blank },
        ...pages.map(p => ({
          path: p,
          component: Blank,
          meta: {
            requiresAuth: true,
            ...(p === '/oauth/consent' ? { tabBar: false } : {}),
          },
        })),
      ],
    })
    await router.push(path)
    await router.isReady()
    const wrapper = mount(Navbar, {
      global: { plugins: [router] },
      attachTo: document.body,
    })
    await flushPromises()
    return { wrapper, router }
  }

  beforeEach(() => {
    resetMobileNavigation()
    authState.isAuthenticated = true
    authState.user = { email: 'someone@example.com' }
  })

  it('leaves the product’s pages to the side menu and the tab bar', async () => {
    const { wrapper } = await mountAt('/dashboard')
    expect(wrapper.find('[data-top-bar]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('gives a signed-in reader the way back into the product', async () => {
    for (const path of ['/privacy', '/oauth/consent']) {
      const { wrapper } = await mountAt(path)
      expect(wrapper.find('[data-top-bar]').exists(), path).toBe(true)
      expect(
        wrapper.get('[data-testid="nav-open-app"]').attributes('href')
      ).toBe('/dashboard')
      expect(
        wrapper.find('[data-testid="nav-mobile-menu-button"]').exists()
      ).toBe(false)
      wrapper.unmount()
    }
  })

  it('opens a visitor’s two doors from the hamburger, and closes on Escape', async () => {
    authState.isAuthenticated = false
    authState.user = null
    const { wrapper } = await mountAt('/privacy')

    await wrapper.get('[data-testid="nav-mobile-menu-button"]').trigger('click')
    const menu = wrapper.get('[data-testid="mobile-menu"]')
    expect(menu.findAll('a').map(a => a.text())).toEqual([
      'Se connecter',
      "S'inscrire",
    ])

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(useMobileMenu().isOpen.value).toBe(false)
    expect(wrapper.find('[data-testid="mobile-menu"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
