import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import SideNav from './SideNav.vue'
import { resetMobileNavigation } from '@/composables/useMobileNavigation'

const authState = {
  isAuthenticated: true,
  user: { email: 'moi@exemple.fr' },
  signOut: vi.fn(),
}
const themeState = { isDark: false, toggle: vi.fn() }
vi.mock('@/stores/auth', () => ({ useAuthStore: () => authState }))
vi.mock('@/stores/theme', () => ({ useThemeStore: () => themeState }))

const Blank = { template: '<div />' }

async function mountAt(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Blank },
      { path: '/privacy', component: Blank },
      ...[
        '/dashboard',
        '/transactions',
        '/budget',
        '/reimbursements',
        '/recurrences',
        '/tags/:id?',
        '/trends',
        '/accounts',
        '/import/history',
        '/settings/:section?',
        '/profile',
      ].map(route => ({
        path: route,
        component: Blank,
        meta: { requiresAuth: true },
      })),
    ],
  })
  await router.push(path)
  const wrapper = mount(SideNav, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

describe('SideNav', () => {
  beforeEach(() => {
    resetMobileNavigation()
    authState.isAuthenticated = true
    authState.signOut.mockReset().mockResolvedValue(undefined)
    themeState.toggle.mockReset()
  })

  it('lists every page in the order of its use, from lg only', async () => {
    const { wrapper } = await mountAt('/dashboard')

    const nav = wrapper.get('nav[aria-label="Navigation principale"]')
    expect(nav.findAll('a').map(a => [a.text(), a.attributes('href')])).toEqual(
      [
        ['Accueil', '/dashboard'],
        ['Opérations', '/transactions'],
        ['Budget', '/budget'],
        ['Remboursements', '/reimbursements'],
        ['Récurrences', '/recurrences'],
        ['Étiquettes', '/tags'],
        ['Tendances', '/trends'],
        ['Comptes et banques', '/accounts'],
        ['Réglages', '/settings'],
      ]
    )
    expect(wrapper.get('[data-testid="side-nav"]').classes()).toEqual(
      expect.arrayContaining(['hidden', 'lg:block'])
    )
  })

  it.each([
    ['/import/history', 'Comptes et banques'],
    ['/tags/12', 'Étiquettes'],
    ['/settings/general', 'Réglages'],
    ['/profile', 'Mon profil'],
  ])('lights one entry on %s', async (path, label) => {
    const { wrapper } = await mountAt(path)
    const current = wrapper.findAll('[aria-current="page"]')
    expect(current.map(a => a.text())).toEqual([label])
    expect(current[0]?.classes()).toContain('bg-primary-600')
  })

  it('stays off the public pages and when signed out', async () => {
    const visitor = await mountAt('/privacy')
    expect(visitor.wrapper.find('[data-testid="side-nav"]').exists()).toBe(
      false
    )
    authState.isAuthenticated = false
    const { wrapper } = await mountAt('/dashboard')
    expect(wrapper.find('[data-testid="side-nav"]').exists()).toBe(false)
  })

  it('switches the theme and signs out', async () => {
    const { wrapper, router } = await mountAt('/dashboard')

    const theme = wrapper.get('[data-testid="side-nav-theme"]')
    expect(theme.text()).toBe('Thème sombre')
    await theme.trigger('click')
    expect(themeState.toggle).toHaveBeenCalledOnce()

    await wrapper.get('[data-testid="side-nav-sign-out"]').trigger('click')
    await flushPromises()
    expect(authState.signOut).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.path).toBe('/')
  })
})
