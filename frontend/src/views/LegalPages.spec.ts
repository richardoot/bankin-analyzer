import { describe, it, expect } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import PrivacyPage from './PrivacyPage.vue'
import TermsPage from './TermsPage.vue'

const textOf = (page: typeof PrivacyPage | typeof TermsPage): string =>
  mount(page, { global: { stubs: { RouterLink: RouterLinkStub } } })
    .text()
    .replace(/\s+/g, ' ')

// What these pages say is what the code does. A failure here means the text
// moved: check it against the code before changing the expectation.
describe('PrivacyPage', () => {
  it('names every service that receives data', () => {
    const wrapper = mount(PrivacyPage)
    const names = wrapper
      .get('[data-testid="privacy-recipients"]')
      .findAll('dt')
      .map(dt => dt.text())

    expect(names).toEqual([
      'Supabase',
      'Vercel',
      'Anthropic',
      'Enable Banking',
      'Sentry',
      'Google',
    ])
    expect(textOf(PrivacyPage)).not.toContain('partagées avec des tiers')
  })

  it('says what the AI reads, use by use', () => {
    const uses = mount(PrivacyPage)
      .get('[data-testid="privacy-ai"]')
      .findAll('li')
      .map(li => li.text())

    expect(uses).toHaveLength(3)
    expect(uses[0]).toContain('son libellé')
    expect(uses[0]).toContain('montant')
    expect(uses[1]).toContain('icône')
    expect(uses[2]).toContain('vos totaux du mois')
  })

  it('does not promise what the application lacks', () => {
    const text = textOf(PrivacyPage)

    expect(text).toContain('Elle ne propose pas encore de les exporter')
    expect(text).toContain('Aucun écran ne permet encore de le retirer')
    expect(text).toContain('n’utilise pas de cookies')
    expect(text).toContain('(App ID) est enregistré en clair')
  })
})

describe('TermsPage', () => {
  it('says the AI can be wrong and leads to the privacy page', () => {
    const wrapper = mount(TermsPage, {
      global: { stubs: { RouterLink: RouterLinkStub } },
    })

    expect(textOf(TermsPage)).toContain('qui peut se tromper')
    expect(wrapper.getComponent(RouterLinkStub).props('to')).toBe('/privacy')
  })
})
