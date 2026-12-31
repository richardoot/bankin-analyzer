import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import UserDropdown from './UserDropdown.vue'

const authState = {
  user: { email: 'moi@exemple.fr' },
  signOut: vi.fn(),
}
vi.mock('@/stores/auth', () => ({ useAuthStore: () => authState }))

const Blank = { template: '<div />' }
let wrapper: VueWrapper

async function mountOpen() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/dashboard', '/profile', '/settings'].map(path => ({
      path,
      component: Blank,
    })),
  })
  await router.push('/dashboard')
  wrapper = mount(UserDropdown, {
    global: { plugins: [router] },
    attachTo: document.body,
  })
  await wrapper.get('[aria-label="Menu utilisateur"]').trigger('click')
  return router
}

const isOpen = () => wrapper.find('[data-testid="user-menu"]').exists()

describe('UserDropdown', () => {
  beforeEach(() => {
    authState.signOut.mockReset().mockResolvedValue(undefined)
  })
  afterEach(() => wrapper.unmount())

  it('leads to the profile and the settings by real links', async () => {
    await mountOpen()

    expect(wrapper.findAll('a').map(a => a.attributes('href'))).toEqual([
      '/profile',
      '/settings',
    ])
  })

  it('closes on Escape and gives the keyboard back to its button', async () => {
    await mountOpen()
    wrapper.get('a').element.focus()

    await wrapper.get('a').trigger('keydown', { key: 'Escape' })

    expect(isOpen()).toBe(false)
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Menu utilisateur'
    )
  })

  it('closes when the focus moves on', async () => {
    await mountOpen()

    await wrapper
      .get('[data-testid="user-menu-sign-out"]')
      .trigger('focusout', { relatedTarget: document.body })

    expect(isOpen()).toBe(false)
  })

  it('signs out and goes home', async () => {
    const router = await mountOpen()

    await wrapper.get('[data-testid="user-menu-sign-out"]').trigger('click')
    await flushPromises()

    expect(authState.signOut).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.path).toBe('/')
  })
})
