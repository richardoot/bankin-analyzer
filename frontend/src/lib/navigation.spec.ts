import { describe, expect, it } from 'vitest'
import { NAV_GROUPS, isNavLinkActive } from './navigation'

describe('the menu', () => {
  it('names each page once', () => {
    const paths = NAV_GROUPS.flatMap(group => group.links.map(link => link.to))
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('lights the entry a page lives under', () => {
    expect(isNavLinkActive('/accounts', '/bank-sync/history')).toBe(true)
    expect(isNavLinkActive('/tags', '/tags/families/3')).toBe(true)
    expect(isNavLinkActive('/budget', '/budget')).toBe(true)
    // A path that only starts alike is another page.
    expect(isNavLinkActive('/tags', '/tagsoup')).toBe(false)
    expect(isNavLinkActive('/accounts', '/settings/accounts')).toBe(false)
  })
})
