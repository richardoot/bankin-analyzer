import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import MoreMenu from './MoreMenu.vue'
import {
  resetMobileNavigation,
  useMobileMenu,
} from '@/composables/useMobileNavigation'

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
  const wrapper = mount(MoreMenu, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

describe('MoreMenu', () => {
  beforeEach(() => {
    resetMobileNavigation()
    authState.signOut.mockReset().mockResolvedValue(undefined)
    themeState.toggle.mockReset()
  })

  async function open(path = '/dashboard') {
    const mounted = await mountAt(path)
    useMobileMenu().open()
    await flushPromises()
    return mounted
  }

  it('draws nothing until « Plus » opens it', async () => {
    const { wrapper } = await mountAt('/dashboard')
    expect(wrapper.find('[data-testid="mobile-menu"]').exists()).toBe(false)
  })

  it('lists what the four tabs do not show, above the tab bar', async () => {
    const { wrapper } = await open('/accounts')

    const page = wrapper.get('[data-testid="mobile-menu"]')
    expect(page.findAll('a').map(a => a.text())).toEqual([
      'Remboursements',
      'Étiquettes',
      'Tendances',
      'Comptes et banques',
      'Réglages',
      'Mon profil',
    ])
    expect(page.get('[aria-current="page"]').text()).toBe('Comptes et banques')
    expect(page.classes()).toEqual(
      expect.arrayContaining(['bottom-[var(--tab-bar-space)]', 'lg:hidden'])
    )
    expect(
      page.findAll('a, button').every(el => el.classes('min-h-[52px]'))
    ).toBe(true)
  })

  it('closes on Escape and on arriving at the page picked', async () => {
    const { router } = await open()
    const menu = useMobileMenu()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(menu.isOpen.value).toBe(false)

    menu.open()
    await router.push('/trends')
    await flushPromises()
    expect(menu.isOpen.value).toBe(false)
  })

  it('switches the theme in place, and signs out', async () => {
    const { wrapper, router } = await open()

    await wrapper.get('[data-testid="nav-mobile-theme"]').trigger('click')
    expect(themeState.toggle).toHaveBeenCalledOnce()
    expect(useMobileMenu().isOpen.value).toBe(true)

    await wrapper.get('[data-testid="nav-mobile-sign-out"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
    expect(useMobileMenu().isOpen.value).toBe(false)
  })
})
