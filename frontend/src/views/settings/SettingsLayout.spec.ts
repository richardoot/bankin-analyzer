import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import SettingsLayout from './SettingsLayout.vue'

const Blank = { template: '<div />' }

async function mountAt(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      '/settings/accounts',
      '/settings/categories',
      '/settings/categories/migration',
      '/settings/general',
    ].map(route => ({ path: route, component: Blank })),
  })
  await router.push(path)
  return mount(SettingsLayout, { global: { plugins: [router] } })
}

describe('SettingsLayout tabs', () => {
  it('lights the tab of the page shown, and only that one', async () => {
    const wrapper = await mountAt('/settings/general')
    const lit = wrapper.findAll('a').filter(a => a.attributes('aria-current'))
    expect(lit.map(a => a.text())).toEqual(['Général'])
    expect(lit[0]?.attributes('aria-current')).toBe('page')
    expect(lit[0]?.classes()).toContain('bg-primary-600')
  })

  it('keeps Catégories lit on the migration assistant below it', async () => {
    const wrapper = await mountAt('/settings/categories/migration')
    const tab = wrapper.get('[data-testid="settings-tab-categories"]')
    expect(tab.classes()).toContain('bg-primary-600')
    expect(tab.attributes('aria-current')).toBe('true')
  })
})
