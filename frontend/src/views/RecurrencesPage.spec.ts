import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import RecurrencesPage from './RecurrencesPage.vue'
import { api } from '@/lib/api'
import type { RecurrenceDto, RecurrenceListDto } from '@/lib/api'

const push = vi.fn()
const replace = vi.fn()
const route: { query: Record<string, string> } = { query: {} }
let leave: () => void = () => {}
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: (guard: () => void) => {
    leave = guard
  },
  useRoute: () => route,
  useRouter: () => ({
    push,
    replace,
    resolve: (to: { path: string }) => ({ href: to.path }),
  }),
  // The totals link to the Transactions page; the route is kept on the
  // element so a test can read it.
  RouterLink: {
    props: ['to'],
    template: '<a :data-to="JSON.stringify(to)" :href="to.path"><slot /></a>',
  },
}))

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
}
vi.mock('@/composables/useToast', () => ({
  useToast: () => mockToast,
}))

function recurrence(overrides: Partial<RecurrenceDto> = {}): RecurrenceDto {
  return {
    id: 'rec-netflix',
    subscriptionId: 'sub-netflix',
    merchantKey: 'europe paypal',
    amountBucket: 15,
    label: 'Prlv Sepa Paypal Europe S.a.r.l',
    name: 'Netflix',
    named: true,
    categoryId: 'cat-leisure',
    categoryName: 'Loisirs et culture',
    categoryIcon: null,
    subcategoryId: 'sub-streaming',
    subcategoryName: 'Streaming, musique et médias',
    nature: 'PLEASURE',
    period: 'MONTHLY',
    amount: 14.99,
    monthlyEquivalent: 14.99,
    occurrences: 8,
    totalPaid: 133.92,
    firstDate: '2026-02-02T00:00:00.000Z',
    lastDate: '2026-09-01T00:00:00.000Z',
    nextExpected: '2026-10-01T00:00:00.000Z',
    status: 'ACTIVE',
    confirmed: false,
    divisor: 1,
    ...overrides,
  }
}

const rent = recurrence({
  id: 'rec-rent',
  merchantKey: 'martin paul',
  amountBucket: 660,
  label: 'Vir Sepa Martin Paul',
  name: 'Martin Paul',
  named: false,
  categoryId: 'cat-housing',
  categoryName: 'Logement',
  subcategoryName: 'Loyer ou crédit immobilier',
  nature: 'ESSENTIAL',
  amount: 660,
  monthlyEquivalent: 660,
  firstDate: '2025-08-07T00:00:00.000Z',
})

function listOf(
  recurrences: RecurrenceDto[],
  overrides: Partial<RecurrenceListDto> = {}
): RecurrenceListDto {
  const active = recurrences.filter(r => r.status === 'ACTIVE')
  return {
    recurrences,
    monthlyTotal: active.reduce((sum, r) => sum + r.monthlyEquivalent, 0),
    byCategory: [],
    byNature: { essential: 660, pleasure: 14.99, unclassified: 0 },
    dismissed: [],
    orphans: [],
    computedAt: '2026-10-07T00:00:00.000Z',
    ...overrides,
  }
}

async function mountPage(list: RecurrenceListDto) {
  vi.spyOn(api, 'getRecurrences').mockResolvedValue(list)
  const wrapper = mount(RecurrencesPage, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

/** Open the « … » of the first row and pick one of its actions. */
async function pick(
  wrapper: Awaited<ReturnType<typeof mountPage>>,
  testId: string,
  row = '[data-testid="recurrence-row"]'
): Promise<void> {
  await wrapper.find(`${row} [aria-haspopup="menu"]`).trigger('click')
  await wrapper.find(`[data-testid="${testId}"]`).trigger('click')
}

function confirmDialog(): void {
  document.body
    .querySelector<HTMLButtonElement>('[data-testid="confirm-dialog-confirm"]')
    ?.click()
}

enableAutoUnmount(afterEach)

describe('RecurrencesPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    route.query = {}
    replace.mockReset()
    mockToast.error.mockReset()
    push.mockReset()
    mockToast.success.mockReset()
  })

  it('heads the list with the monthly total of the active charges', async () => {
    const wrapper = await mountPage(listOf([recurrence(), rent]))

    const total = wrapper.find('[data-testid="recurrences-total"]').text()
    expect(total).toContain('2 charges en cours')
    expect(total).toContain('674,99')
  })

  it('marks a charge paid from a joint account', async () => {
    const wrapper = await mountPage(
      listOf([recurrence(), { ...rent, divisor: 2 }])
    )

    const badges = wrapper.findAll('[data-testid="joint-badge"]')
    expect(badges.map(b => b.text())).toEqual(['Joint ÷2'])
  })

  it('groups the active charges by category, heaviest first', async () => {
    const wrapper = await mountPage(listOf([recurrence(), rent]))

    const groups = wrapper.findAll('[data-testid="recurrence-group"]')
    expect(groups.map(g => g.find('h2').text())).toEqual([
      'Logement',
      'Loisirs et culture',
    ])
  })

  it('names its tabs and panels for each other', async () => {
    const wrapper = await mountPage(listOf([recurrence(), rent]))

    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs).toHaveLength(2)
    expect(tabs.map(t => t.attributes('aria-selected'))).toEqual([
      'true',
      'false',
    ])
    const panel = wrapper.get('[role="tabpanel"]')
    expect(panel.attributes('aria-labelledby')).toBe(tabs[0]?.attributes('id'))
    expect(tabs[0]?.attributes('aria-controls')).toBe(panel.attributes('id'))
    expect(wrapper.text()).toContain('Grouper par catégorie')
  })

  it('sorts by age in one list', async () => {
    const wrapper = await mountPage(listOf([recurrence(), rent]))

    await wrapper.find('[data-testid="recurrences-sort"]').setValue('age')

    const rows = wrapper.findAll('[data-testid="recurrence-row"]')
    expect(rows.map(r => r.text().split('\n')[0])).toHaveLength(2)
    expect(rows[0]?.text()).toContain('Vir Sepa Martin Paul')
  })

  it('opens the transactions of a series by its stable key', async () => {
    const wrapper = await mountPage(listOf([recurrence()]))

    await wrapper.find('[data-testid="recurrence-row"] button').trigger('click')

    expect(push).toHaveBeenCalledWith({
      path: '/transactions',
      query: {
        recurrence: '15:europe paypal',
        recurrenceLabel: 'Netflix',
      },
    })
  })

  it('says in words, in the menu of a row, what each action does', async () => {
    const wrapper = await mountPage(listOf([recurrence()]))

    const trigger = wrapper.get(
      '[data-testid="recurrence-row"] [aria-haspopup="menu"]'
    )
    expect(trigger.attributes('aria-label')).toBe('Actions sur Netflix')
    await trigger.trigger('click')

    expect(wrapper.findAll('[role="menuitem"]').map(i => i.text())).toEqual([
      'Voir les transactions',
      'Renommer',
      "Ce n'est pas un abonnement",
    ])
  })

  it('shows the service name over the bank label', async () => {
    const wrapper = await mountPage(listOf([recurrence()]))

    const row = wrapper.find('[data-testid="recurrence-row"]')
    expect(row.find('[data-testid="recurrence-name"]').text()).toBe('Netflix')
    expect(row.text()).toContain('Prlv Sepa Paypal Europe S.a.r.l')
  })

  it('cuts neither the bank label nor the amount paid on a phone', async () => {
    const wrapper = await mountPage(listOf([recurrence()]))

    const lines = wrapper
      .findAll('[data-testid="recurrence-meta"] p')
      .filter(line => /Prlv Sepa|paiements/.test(line.text()))
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      expect(line.classes()).not.toContain('truncate')
    }
  })

  it('renames a series in place', async () => {
    const wrapper = await mountPage(listOf([rent]))
    const rename = vi
      .spyOn(api, 'renameRecurrence')
      .mockResolvedValue(listOf([{ ...rent, name: 'Loyer', named: true }]))

    await pick(wrapper, 'rename-recurrence')
    await wrapper
      .find('[data-testid="recurrence-name-input"]')
      .setValue('Loyer')
    await wrapper
      .find('[data-testid="recurrence-name-editor"]')
      .trigger('submit')
    await flushPromises()

    expect(rename).toHaveBeenCalledWith({
      merchantKey: 'martin paul',
      amountBucket: 660,
      name: 'Loyer',
    })
    expect(
      wrapper.find('[data-testid="recurrence-name-editor"]').exists()
    ).toBe(false)
    expect(wrapper.find('[data-testid="recurrence-name"]').text()).toBe('Loyer')
  })

  it('gives a renamed series its labels’ name back', async () => {
    const wrapper = await mountPage(listOf([recurrence()]))
    const rename = vi
      .spyOn(api, 'renameRecurrence')
      .mockResolvedValue(
        listOf([{ ...recurrence(), name: 'Paypal', named: false }])
      )

    await pick(wrapper, 'rename-recurrence')
    await wrapper.find('[data-testid="recurrence-name-reset"]').trigger('click')
    await flushPromises()

    expect(rename).toHaveBeenCalledWith({
      merchantKey: 'europe paypal',
      amountBucket: 15,
      name: null,
    })
  })

  it('dismisses a series and shows the list the server answers', async () => {
    const wrapper = await mountPage(listOf([recurrence(), rent]))
    const decide = vi.spyOn(api, 'setRecurrenceDecision').mockResolvedValue(
      listOf([rent], {
        dismissed: [
          {
            id: 'sub-netflix',
            name: 'Netflix',
            state: 'DISMISSED',
            createdAt: '2026-10-07T00:00:00.000Z',
          },
        ],
      })
    )

    // By category, heaviest first: the rent, then Netflix.
    await pick(
      wrapper,
      'dismiss-recurrence',
      '[data-testid="recurrence-group"]:last-of-type'
    )
    await flushPromises()
    // Nothing yet: it asks first, naming the series.
    expect(decide).not.toHaveBeenCalled()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog?.textContent).toContain('Netflix')
    // It has a name of its own, which a dismissal taken back loses.
    expect(dialog?.textContent).toContain('sans le nom')
    confirmDialog()
    await flushPromises()

    expect(decide).toHaveBeenCalledWith({
      merchantKey: 'europe paypal',
      amountBucket: 15,
      decision: 'DISMISSED',
    })
    expect(wrapper.findAll('[data-testid="recurrence-row"]')).toHaveLength(1)
    expect(
      wrapper.find('[data-testid="recurrence-dismissed"]').text()
    ).toContain('Netflix')
  })

  it('takes a dismissal back by forgetting its subscription', async () => {
    const setAside = {
      id: 'sub-netflix',
      name: 'Netflix',
      state: 'DISMISSED' as const,
      createdAt: '2026-10-07T00:00:00.000Z',
    }
    const wrapper = await mountPage(listOf([rent], { dismissed: [setAside] }))
    const forget = vi
      .spyOn(api, 'deleteSubscription')
      .mockResolvedValue(listOf([recurrence(), rent]))

    await wrapper.find('[data-testid="restore-recurrence"]').trigger('click')
    await flushPromises()

    expect(forget).toHaveBeenCalledWith('sub-netflix')
    expect(wrapper.findAll('[data-testid="recurrence-row"]')).toHaveLength(2)
  })

  it('names the followed subscriptions no series answers any more, and forgets them', async () => {
    const orphan = {
      id: 'sub-strava',
      name: 'Strava',
      state: 'CONFIRMED' as const,
      createdAt: '2026-10-07T00:00:00.000Z',
    }
    const wrapper = await mountPage(listOf([rent], { orphans: [orphan] }))
    const forget = vi
      .spyOn(api, 'deleteSubscription')
      .mockResolvedValue(listOf([rent]))

    expect(wrapper.find('[data-testid="recurrence-orphans"]').text()).toContain(
      'Strava'
    )
    await wrapper.find('[data-testid="forget-orphan"]').trigger('click')
    await flushPromises()

    expect(forget).toHaveBeenCalledWith('sub-strava')
    expect(wrapper.find('[data-testid="recurrence-orphans"]').exists()).toBe(
      false
    )
  })

  it('shows candidates apart, with a way to confirm them', async () => {
    const spotify = recurrence({
      id: 'rec-spotify',
      merchantKey: 'spotify',
      amountBucket: 8,
      label: 'CB Spotify',
      name: 'Spotify',
      amount: 7.99,
      monthlyEquivalent: 7.99,
      occurrences: 2,
      status: 'CANDIDATE',
    })
    const wrapper = await mountPage(listOf([rent, spotify]))
    const decide = vi
      .spyOn(api, 'setRecurrenceDecision')
      .mockResolvedValue(
        listOf([rent, { ...spotify, status: 'ACTIVE', confirmed: true }])
      )

    expect(
      wrapper.find('[data-testid="recurrence-candidates"]').text()
    ).toContain('Spotify')
    await wrapper.find('[data-testid="confirm-recurrence"]').trigger('click')
    await flushPromises()

    expect(decide).toHaveBeenCalledWith({
      merchantKey: 'spotify',
      amountBucket: 8,
      decision: 'CONFIRMED',
    })
    expect(wrapper.find('[data-testid="recurrence-candidates"]').exists()).toBe(
      false
    )
  })

  it('shows since when a current charge runs and what it has cost', async () => {
    const wrapper = await mountPage(listOf([recurrence()]))

    const row = wrapper.find('[data-testid="recurrence-row"]').text()
    expect(row).toContain('Depuis févr. 2026')
    expect(row).toMatch(/133,92.€ en\s+8 paiements/)
  })

  it('keeps ended charges in their own tab, latest ended first', async () => {
    const gym = recurrence({
      id: 'rec-gym',
      status: 'STOPPED',
      label: 'Prlv Sepa Basic Fit',
      name: 'Basic Fit',
      amount: 29.99,
      totalPaid: 449.85,
      firstDate: '2025-06-10T00:00:00.000Z',
      lastDate: '2026-08-06T00:00:00.000Z',
    })
    const deezer = recurrence({
      id: 'rec-deezer',
      status: 'STOPPED',
      label: 'Prlv Sepa Deezer',
      name: 'Deezer',
      amount: 10.99,
      totalPaid: 43.96,
      firstDate: '2024-01-05T00:00:00.000Z',
      lastDate: '2024-04-05T00:00:00.000Z',
    })
    const wrapper = await mountPage(listOf([rent, deezer, gym]))

    expect(wrapper.find('[data-testid="tab-ended"]').text()).toContain('(2)')
    expect(wrapper.find('[data-testid="recurrence-ended"]').exists()).toBe(
      false
    )

    await wrapper.find('[data-testid="tab-ended"]').trigger('click')

    const ended = wrapper.find('[data-testid="recurrence-ended"]')
    expect(ended.text()).toContain('493,81')
    const rows = wrapper.findAll('[data-testid="ended-row"]')
    expect(rows[0]?.text()).toContain('Basic Fit')
    expect(rows[0]?.text()).toContain('juin 2025 → août 2026')
    expect(rows[0]?.text()).toContain('1 an 3 mois')
    expect(rows[1]?.text()).toContain('Deezer')
    expect(rows[1]?.text()).toContain('4 mois')
    expect(wrapper.findAll('[data-testid="recurrence-row"]')).toHaveLength(0)
  })

  it('says so when nothing has ended', async () => {
    const wrapper = await mountPage(listOf([rent]))

    await wrapper.find('[data-testid="tab-ended"]').trigger('click')

    expect(wrapper.find('[data-testid="ended-empty"]').exists()).toBe(true)
  })

  it('brings a four-weekly charge to a month', async () => {
    const wrapper = await mountPage(
      listOf([
        recurrence({
          id: 'rec-gym',
          label: 'Prlv Sepa Fitness Park',
          name: 'Fitness Park',
          period: 'FOUR_WEEKLY',
          amount: 50,
          monthlyEquivalent: 54.17,
        }),
      ])
    )

    const row = wrapper.find('[data-testid="recurrence-row"]').text()
    expect(row).toContain('/ 4 sem.')
    expect(row).toContain('54,17')
  })

  describe('the head', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 8, 20))
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('says what the charges cost a year and what is charged next', async () => {
      const wrapper = await mountPage(
        listOf([
          recurrence(),
          { ...rent, nextExpected: '2026-10-05T00:00:00.000Z' },
        ])
      )

      // 674,99 × 12
      expect(
        wrapper
          .get('[data-testid="recurrences-yearly"]')
          .text()
          .replace(/\s/g, ' ')
      ).toBe('soit 8 100 € par an')
      expect(wrapper.get('[data-testid="recurrences-next"]').text()).toMatch(
        /Netflix, vers le\s+1er oct. 2026/
      )
    })

    it('says a charge is late rather than coming', async () => {
      const wrapper = await mountPage(
        listOf([{ ...recurrence(), nextExpected: '2026-09-15T00:00:00.000Z' }])
      )

      expect(wrapper.find('[data-testid="recurrences-next"]').exists()).toBe(
        false
      )
      expect(wrapper.get('[data-testid="recurrence-meta"]').text()).toMatch(
        /Attendu depuis le\s+15 sept. 2026/
      )
    })

    it('names what came and went lately', async () => {
      const wrapper = await mountPage(
        listOf([
          rent,
          recurrence({
            id: 'rec-disney',
            name: 'Disney Plus',
            firstDate: '2026-06-03T00:00:00.000Z',
          }),
          recurrence({
            id: 'rec-gym',
            name: 'Basic Fit',
            status: 'STOPPED',
            lastDate: '2026-07-03T00:00:00.000Z',
          }),
        ])
      )

      expect(
        wrapper.get('[data-testid="recurrences-appeared"] dd').text()
      ).toBe('Disney Plus')
      expect(wrapper.get('[data-testid="recurrences-gone"] dd').text()).toBe(
        'Basic Fit'
      )
    })
  })

  it('gives the yearly cost of a monthly charge on its row', async () => {
    const wrapper = await mountPage(listOf([recurrence()]))

    expect(
      wrapper
        .get('[data-testid="recurrence-equivalent"]')
        .text()
        .replace(/\s+/g, ' ')
    ).toBe('soit 180 € / an')
  })

  it('counts the running charges alone, and leads to those to confirm', async () => {
    const wrapper = await mountPage(
      listOf([
        rent,
        recurrence({ id: 'rec-ugc', status: 'CANDIDATE', name: 'UGC' }),
      ])
    )
    expect(wrapper.get('[data-testid="tab-current"]').text()).toContain('(1)')
    await wrapper.get('[data-testid="tab-ended"]').trigger('click')

    const button = wrapper.get('[data-testid="show-candidates"]')
    expect(button.text().replace(/\s+/g, ' ')).toBe('1 charge à confirmer')
    await button.trigger('click')
    await flushPromises()

    expect(document.activeElement?.getAttribute('data-testid')).toBe(
      'recurrence-candidates'
    )
  })

  it('keeps the tab and the sort in the address, and reads them back', async () => {
    const wrapper = await mountPage(listOf([rent]))
    await wrapper.get('[data-testid="recurrences-sort"]').setValue('next')
    await wrapper.get('[data-testid="tab-ended"]').trigger('click')
    expect(replace).toHaveBeenLastCalledWith({
      query: { tab: 'ended', sort: 'next' },
    })

    route.query = { tab: 'ended' }
    const back = await mountPage(listOf([rent]))
    expect(back.find('[data-testid="ended-empty"]').exists()).toBe(true)
  })

  it('returns to where the list was left', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    window.history.replaceState({ current: '/recurrences' }, '')
    await mountPage(listOf([rent]))
    expect(scrollTo).not.toHaveBeenCalled()

    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(640)
    leave()
    await mountPage(listOf([rent]))
    window.history.replaceState(null, '')

    expect(scrollTo).toHaveBeenCalledWith({ top: 640 })
  })

  it('gives the keyboard back to the row when a rename is cancelled', async () => {
    const wrapper = await mountPage(listOf([rent]))
    await pick(wrapper, 'rename-recurrence')
    await wrapper
      .get('[data-testid="recurrence-name-editor"]')
      .trigger('keydown', { key: 'Escape' })
    await flushPromises()

    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Actions sur Martin Paul'
    )
  })

  it('keeps the question open when a dismissal fails', async () => {
    const wrapper = await mountPage(listOf([rent]))
    vi.spyOn(api, 'setRecurrenceDecision').mockRejectedValue(new Error('down'))
    await pick(wrapper, 'dismiss-recurrence')
    confirmDialog()
    await flushPromises()

    expect(mockToast.error).toHaveBeenCalled()
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it('lists a dismissal under the name it had, and says where it returns', async () => {
    const wrapper = await mountPage(listOf([{ ...rent, status: 'STOPPED' }]))
    await wrapper.get('[data-testid="tab-ended"]').trigger('click')
    vi.spyOn(api, 'setRecurrenceDecision').mockResolvedValue(
      listOf([], {
        dismissed: [
          {
            id: 'sub-rent',
            // The server only knows its merchant key.
            name: 'martin paul',
            state: 'DISMISSED',
            createdAt: '2026-10-07T00:00:00.000Z',
          },
        ],
      })
    )
    await pick(wrapper, 'dismiss-recurrence', '[data-testid="ended-row"]')
    confirmDialog()
    await flushPromises()
    expect(
      wrapper.get('[data-testid="recurrence-dismissed"]').text()
    ).toContain('Martin Paul')

    vi.spyOn(api, 'deleteSubscription').mockResolvedValue(
      listOf([{ ...rent, status: 'STOPPED' }])
    )
    await wrapper.get('[data-testid="restore-recurrence"]').trigger('click')
    await flushPromises()
    expect(mockToast.success).toHaveBeenLastCalledWith(
      '« Martin Paul » rétabli dans « Terminés »'
    )
  })

  it('says so when nothing was detected', async () => {
    const wrapper = await mountPage(listOf([]))

    expect(wrapper.text()).toContain('Aucune charge récurrente détectée')
  })

  it('offers to retry when the list cannot be loaded', async () => {
    vi.spyOn(api, 'getRecurrences').mockRejectedValue(new Error('down'))
    const wrapper = mount(RecurrencesPage)
    await flushPromises()

    expect(wrapper.find('[data-testid="recurrences-error"]').exists()).toBe(
      true
    )
  })

  describe('totals open the lines of the series they add up', () => {
    const routeOf = (
      wrapper: Awaited<ReturnType<typeof mountPage>>,
      testId: string
    ): { path: string; query: Record<string, string> } =>
      JSON.parse(
        wrapper.get(`[data-testid="${testId}"]`).attributes('data-to') ?? '{}'
      )

    it('the active total, its nature split and each category group', async () => {
      const wrapper = await mountPage(listOf([recurrence(), rent]))

      expect(routeOf(wrapper, 'recurrences-total-link')).toEqual({
        path: '/transactions',
        query: {
          recurrences: '15:europe paypal,660:martin paul',
          label: 'Charges actives',
          gross: '1',
        },
      })
      expect(
        routeOf(wrapper, 'recurrences-nature-link-essential').query
      ).toMatchObject({
        recurrences: '660:martin paul',
        label: 'Charges actives · Essentiel',
      })
      expect(
        routeOf(wrapper, 'recurrence-group-link-cat-leisure').query
      ).toMatchObject({
        recurrences: '15:europe paypal',
        label: 'Charges actives · Loisirs et culture',
      })
      // Nothing unclassified: no figure, no link.
      expect(
        wrapper
          .find('[data-testid="recurrences-nature-link-unclassified"]')
          .exists()
      ).toBe(false)
    })

    it('the total of the ended charges', async () => {
      const gym = recurrence({
        id: 'rec-gym',
        merchantKey: 'fitness park',
        amountBucket: 30,
        name: 'Fitness Park',
        status: 'STOPPED',
      })
      const wrapper = await mountPage(listOf([recurrence(), gym]))
      await wrapper.find('[data-testid="tab-ended"]').trigger('click')

      expect(routeOf(wrapper, 'recurrences-ended-link').query).toEqual({
        recurrences: '30:fitness park',
        label: 'Charges terminées',
        gross: '1',
      })
    })
  })
})
