import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import BudgetPage from './BudgetPage.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import MonthsVsBudgetChart from '@/components/budget/MonthsVsBudgetChart.vue'
import {
  isTabBarSuppressed,
  resetMobileNavigation,
} from '@/composables/useMobileNavigation'
import type { BudgetPlanDto, BudgetStatisticsDto } from '@/lib/api'

vi.mock('vue3-apexcharts/core', () => ({
  default: {
    name: 'VueApexCharts',
    props: ['type', 'height', 'options', 'series'],
    template: '<div class="apexcharts-mock"></div>',
  },
}))

const routerPush = vi.fn()
const routerReplace = vi.fn()
/**
 * The route the page reads its actions off (`?edit=1`, `?new=1`, a hash):
 * reactive, so a test can land on one or follow a line of « À faire ».
 */
const currentRoute = vi.hoisted(() => ({
  query: {} as Record<string, string>,
  hash: '',
}))
/** The guard the page registers, captured so a test can run it. */
let routeLeaveGuard: (() => boolean | Promise<boolean>) | null = null
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const route = reactive(currentRoute)
  return {
    useRouter: () => ({
      push: routerPush,
      replace: routerReplace,
      resolve: (to: { path: string }) => ({ href: to.path }),
    }),
    useRoute: () => route,
    onBeforeRouteLeave: (guard: () => boolean | Promise<boolean>) => {
      routeLeaveGuard = guard
    },
    // The rows link to the Transactions page; the route is kept on the
    // element so a test can read it.
    RouterLink: {
      props: ['to'],
      template: '<a :data-to="JSON.stringify(to)" :href="to.path"><slot /></a>',
    },
  }
})

vi.mock('@/lib/api', () => ({
  api: {
    getCurrentBudgetPlan: vi.fn(),
    getBudgetStatistics: vi.fn(),
    getBudgetPlans: vi.fn().mockResolvedValue([]),
    getBudgetPlan: vi.fn(),
    createBudgetPlan: vi.fn(),
    updateBudgetPlan: vi.fn(),
    deleteBudgetPlan: vi.fn(),
    getTags: vi.fn().mockResolvedValue([]),
    getTagBudgetSummary: vi.fn(),
    getCategories: vi.fn(),
  },
}))

// The reading lives in the filters store, shared with the dashboard:
// reactive here, as it is there, and reset before each test.
const filters = vi.hoisted(() => ({
  breakdownMode: 'everyday' as 'everyday' | 'real',
  deductReimbursements: true,
  deductPendingReimbursements: false,
  lastSyncError: null as string | null,
}))
vi.mock('@/stores/filters', async () => {
  const { reactive } = await import('vue')
  const state = reactive(filters)
  return {
    useFiltersStore: () => ({
      get breakdownMode() {
        return state.breakdownMode
      },
      setBreakdownMode: (mode: 'everyday' | 'real') => {
        state.breakdownMode = mode
      },
      get deductReimbursements() {
        return state.deductReimbursements
      },
      setDeductReimbursements: (value: boolean) => {
        state.deductReimbursements = value
      },
      get deductPendingReimbursements() {
        return state.deductPendingReimbursements
      },
      setDeductPendingReimbursements: (value: boolean) => {
        state.deductPendingReimbursements = value
      },
      get lastSyncError() {
        return state.lastSyncError
      },
    }),
  }
})

import { api } from '@/lib/api'
import { useRoute } from 'vue-router'

/** The mocked route, reactive: what the page watches. */
const liveRoute = useRoute()

enableAutoUnmount(afterEach)

/** « Lecture ▾ » then « Tout »: the reading, from the menu of the header. */
async function readAll(wrapper: ReturnType<typeof mount>): Promise<void> {
  await wrapper.get('[data-testid="reading-menu-button"]').trigger('click')
  await wrapper.get('[data-testid="breakdown-mode-real"]').trigger('click')
  await flushPromises()
}

/** « Mois lu » on « Moyenne du plan »: the complete months, averaged. */
async function readAverage(wrapper: ReturnType<typeof mount>): Promise<void> {
  await wrapper.get('[data-testid="budget-month-average"]').trigger('click')
  await flushPromises()
}

/** « Annuler » over a draft asks first: « Abandonner ». */
const cancelDialog = (wrapper: ReturnType<typeof mount>) =>
  wrapper
    .findAllComponents(ConfirmDialog)
    .find(d => d.props('title') === 'Abandonner vos modifications ?')
async function confirmCancel(wrapper: ReturnType<typeof mount>): Promise<void> {
  expect(cancelDialog(wrapper)?.props('open')).toBe(true)
  cancelDialog(wrapper)?.vm.$emit('confirm')
  await flushPromises()
}

/** Into edit mode, then « Comparer avec » on a preset. */
async function compareWith(
  wrapper: ReturnType<typeof mount>,
  preset: '3m' | '6m' | '12m'
): Promise<void> {
  await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
  await wrapper
    .get(`[data-testid="comparison-option-${preset}"]`)
    .trigger('click')
  await flushPromises()
}

const samplePlan: BudgetPlanDto = {
  id: 'plan-1',
  name: 'Mai 2026',
  startDate: '2026-05-01',
  endDate: '2026-05-31',
  monthCount: 1,
  totalAmount: 250,
  entries: [
    {
      id: 'e1',
      categoryId: 'cat-food',
      categoryName: 'Alimentation',
      categoryIcon: '🍽️',
      amount: 250,
    },
  ],
  createdAt: '2026-04-25T00:00:00Z',
  updatedAt: '2026-04-25T00:00:00Z',
}

const sampleStatistics: BudgetStatisticsDto = {
  periodMonths: 1,
  totalExpenses: 320,
  totalIncome: 2500,
  averageMonthlyExpenses: 320,
  averageMonthlyIncome: 2500,
  expensesByCategory: [
    {
      categoryId: 'cat-food',
      categoryName: 'Alimentation',
      categoryIcon: '🍽️',
      totalAmount: 320,
      transactionCount: 5,
      averagePerMonth: 320,
      monthlyAmounts: [320],
    },
    {
      categoryId: 'cat-transport',
      categoryName: 'Transport',
      categoryIcon: '🚗',
      totalAmount: 100,
      transactionCount: 2,
      averagePerMonth: 100,
      monthlyAmounts: [100],
    },
  ],
  incomeByCategory: [
    {
      categoryId: 'cat-salary',
      categoryName: 'Salaire',
      totalAmount: 2500,
      transactionCount: 1,
      averagePerMonth: 2500,
    },
  ],
  monthLabels: ['2026-05'],
}

describe('BudgetPage', () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    vi.mocked(api.getTags).mockResolvedValue([])
    vi.mocked(api.getCategories).mockResolvedValue([])
    window.history.replaceState(null, '')
    vi.mocked(api.getTagBudgetSummary).mockResolvedValue({
      items: [],
      families: [],
      totalBudget: 0,
      totalSpent: 0,
    })
    localStorage.clear()
    filters.breakdownMode = 'everyday'
    filters.deductReimbursements = true
    filters.deductPendingReimbursements = false
    filters.lastSyncError = null
    currentRoute.query = {}
    currentRoute.hash = ''
  })

  describe('empty state', () => {
    it('shows the empty state when no current plan exists', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(null)

      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(wrapper.find('[data-testid="budget-empty-state"]').exists()).toBe(
        true
      )
      expect(wrapper.text()).toContain('Aucun budget en cours')
      // Said once, with one way to create: the header does not repeat it
      expect(wrapper.text().match(/Aucun budget en cours/g)).toHaveLength(1)
      expect(
        wrapper.find('[data-testid="header-new-plan-button"]').exists()
      ).toBe(false)
      // Statistics are not fetched when no plan
      expect(api.getBudgetStatistics).not.toHaveBeenCalled()
    })

    it('says a failed load in the page’s error alert, not a hand-made red box', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockRejectedValue(new Error('boom'))

      const wrapper = mount(BudgetPage)
      await flushPromises()

      const alert = wrapper.get('[data-testid="budget-error"]')
      expect(alert.attributes('role')).toBe('alert')
      expect(alert.text()).toContain('boom')
      expect(wrapper.findComponent({ name: 'InlineAlert' }).exists()).toBe(true)
      // A failure says nothing of the budgets there are: no « Aucun budget ».
      expect(wrapper.find('[data-testid="budget-empty-state"]').exists()).toBe(
        false
      )

      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
      await wrapper.get('[data-testid="budget-error-retry"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="budget-error"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="budget-table"]').exists()).toBe(true)
    })

    it.each([
      [
        'the last one over',
        [
          ['old', '2020-01-01', '2020-01-31'],
          ['last', '2020-02-01', '2020-02-29'],
        ],
        'last',
        '« last » s’est terminé le 29 février 2020',
        'Lire son bilan',
      ],
      [
        'the next one made',
        [
          ['last', '2020-02-01', '2020-02-29'],
          ['next', '2099-03-01', '2099-03-31'],
        ],
        'next',
        '« next » commence le 1er mars 2099',
        'Voir ce budget',
      ],
    ] as const)(
      'without a budget today, leads to %s',
      async (_, windows, id, sentence, action) => {
        vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(null)
        vi.mocked(api.getBudgetPlans).mockResolvedValue(
          windows.map(([name, startDate, endDate]) => ({
            id: name,
            name,
            startDate,
            endDate,
            monthCount: 1,
            totalAmount: 0,
            entryCount: 0,
            createdAt: startDate,
          }))
        )
        vi.mocked(api.getBudgetPlan).mockResolvedValue({ ...samplePlan, id })
        vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
        const wrapper = mount(BudgetPage)
        await flushPromises()

        const empty = wrapper.get('[data-testid="budget-empty-state"]')
        expect(empty.text().replace(/\s+/g, ' ')).toContain(sentence)
        const open = empty.get('[data-testid="empty-open-plan-button"]')
        expect(open.text()).toBe(action)
        await open.trigger('click')
        await flushPromises()
        expect(api.getBudgetPlan).toHaveBeenCalledWith(id)
        expect(wrapper.find('[data-testid="budget-table"]').exists()).toBe(true)
      }
    )

    it('opens the wizard when the empty-state CTA is clicked', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(null)

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      // Modal not yet rendered
      expect(
        document.body.querySelector('[data-testid="new-budget-plan-modal"]')
      ).toBeNull()

      const cta = wrapper.find('[data-testid="empty-create-button"]')
      await cta.trigger('click')
      await flushPromises()

      expect(
        document.body.querySelector('[data-testid="new-budget-plan-modal"]')
      ).not.toBeNull()

      wrapper.unmount()
    })

    it('updates the plan + reloads stats when the modal emits "created"', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(null)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      // Reset the spy so we can assert the post-creation call
      vi.mocked(api.getBudgetStatistics).mockClear()

      // Open the modal then emit "created" directly from it
      await wrapper.find('[data-testid="empty-create-button"]').trigger('click')
      await flushPromises()

      const modal = wrapper.findComponent({ name: 'NewBudgetPlanModal' })
      modal.vm.$emit('created', samplePlan)
      await flushPromises()

      // Plan now displayed + statistics fetched for the new plan range
      // (1 call for stats, 1 call for the year-ago availability probe).
      expect(wrapper.text()).toContain('Mai 2026')
      expect(api.getBudgetStatistics).toHaveBeenCalledTimes(2)
      expect(api.getTagBudgetSummary).toHaveBeenLastCalledWith({
        startDate: samplePlan.startDate,
        endDate: samplePlan.endDate,
      })

      wrapper.unmount()
    })
  })

  describe('with a current plan', () => {
    beforeEach(() => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
    })

    it('renders the plan header with name and date range', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(wrapper.text()).toContain('Mai 2026')
      // Either French long-form (1 mai) or numeric form depending on locale
      expect(wrapper.text()).toMatch(/2026/)
    })

    it('renders the category list, without a filters card', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(wrapper.find('[data-testid="budget-filters-card"]').exists()).toBe(
        false
      )
      expect(
        wrapper.find('[data-testid="budget-row-Alimentation"]').exists()
      ).toBe(true)
      expect(
        wrapper.find('[data-testid="budget-row-Transport"]').exists()
      ).toBe(true)
    })

    it('lays the header and every row on the one grid of the table', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The table owns the template; the header and the rows are subgrids
      // of it, so every `auto` column is sized over all the rows at once.
      const table = wrapper.get('[data-testid="budget-table"]')
      const gridOf = () =>
        (table.element as HTMLElement).style.getPropertyValue('--row-grid')
      // Tracking: name, the actual over its envelope, the plan's months,
      // the link. No column of its own for the envelope any more.
      const template = gridOf()
      expect(template).toBe('1fr auto auto auto')
      expect(table.classes()).toContain(
        'sm:[grid-template-columns:var(--row-grid)]'
      )
      const tracks = template.split(' ').length

      const header = wrapper.get('[data-testid="budget-table-header"]')
      expect(header.classes()).toEqual(
        expect.arrayContaining(['sm:col-span-full', 'sm:grid-cols-subgrid'])
      )
      expect(header.element.children).toHaveLength(tracks)

      for (const name of ['Alimentation', 'Transport']) {
        const row = wrapper.get(`[data-testid="budget-row-${name}"]`)
        expect(row.classes()).toContain('sm:grid-cols-subgrid')
        const line = row.element.firstElementChild as HTMLElement
        expect(line.classList).toContain('col-span-full')
        expect(line.classList).toContain('sm:grid-cols-subgrid')
        expect(line.children).toHaveLength(tracks)
        // No row carries a template of its own any more.
        expect(row.html()).not.toContain('grid-template-columns')
        expect(row.html()).not.toContain('--row-grid')
      }
      const headerText = (i: number) =>
        header.element.children[i]?.textContent?.replace(/\s+/g, ' ').trim()
      expect(headerText(1)).toMatch(/^Réel à date/)
      expect(headerText(2)).toMatch(/^Mois du plan/)

      // Editing brings the envelope field back beside the actual.
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      expect(gridOf()).toBe('1fr auto auto auto auto')
      expect(header.element.children).toHaveLength(5)
      expect(headerText(1)).toMatch(/^Enveloppe/)
      expect(headerText(2)).toMatch(/^Réel à date/)
      const line = wrapper.get('[data-testid="budget-row-Alimentation"]')
        .element.firstElementChild as HTMLElement
      expect(line.children).toHaveLength(5)
    })

    it('shows the envelope as text until the user asks to edit', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="budget-input-Alimentation"]').exists()
      ).toBe(false)
      // The envelope is the reference under the actual, in whole euros.
      expect(
        wrapper.find('[data-testid="budget-value-Alimentation"]').text()
      ).toMatch(/^sur 250\s€$/)
      // No envelope says so rather than a dash.
      expect(
        wrapper.find('[data-testid="budget-value-Transport"]').text()
      ).toBe('sans enveloppe')
      expect(
        wrapper.find('[data-testid="budget-quick-actions"]').exists()
      ).toBe(false)
      expect(wrapper.find('[data-testid="budget-edit-bar"]').exists()).toBe(
        false
      )
    })

    it('prefills the budget input from existing entries once editing', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await wrapper.find('[data-testid="budget-edit-button"]').trigger('click')

      const input = wrapper.find('[data-testid="budget-input-Alimentation"]')
        .element as HTMLInputElement
      expect(input.value).toBe('250')
    })

    it('expands a row to show subcategories and chart on click', async () => {
      const detailedStats = {
        ...sampleStatistics,
        expensesByCategory: [
          {
            ...sampleStatistics.expensesByCategory[0]!,
            subcategories: [
              {
                subcategoryId: 'sub-courses',
                subcategory: 'Courses',
                totalAmount: 250,
                transactionCount: 4,
                averagePerMonth: 250,
                monthlyAmounts: [250],
                monthlyCounts: [4],
              },
            ],
          },
          sampleStatistics.expensesByCategory[1]!,
        ],
      }
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(detailedStats)

      const wrapper = mount(BudgetPage)
      await flushPromises()

      // Drill-down content is initially hidden
      expect(wrapper.text()).not.toContain('Sous-catégories')

      // Click the chevron/name button on the Alimentation row
      const row = wrapper.find('[data-testid="budget-row-Alimentation"]')
      const expandBtn = row.find('button')
      await expandBtn.trigger('click')

      expect(wrapper.text()).toContain('Sous-catégories')
      expect(wrapper.text()).toContain('Courses')
    })

    it('says so, with a retry, when a refetch of the figures fails', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      vi.mocked(api.getBudgetStatistics).mockRejectedValueOnce(
        new Error('Le serveur est injoignable.')
      )

      await compareWith(wrapper, '3m')

      expect(
        wrapper.find('[data-testid="budget-statistics-error"]').text()
      ).toContain('Le serveur est injoignable.')

      await wrapper
        .find('[data-testid="budget-statistics-retry"]')
        .trigger('click')
      await flushPromises()

      expect(
        wrapper.find('[data-testid="budget-statistics-error"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('mounts one « Comparer avec », on the chart’s card, and keeps the Historique column for edit mode', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      const header = () =>
        wrapper.get('[data-testid="budget-table-header"]').text()

      // Tracking: the selector on the chart's card, « Aucune » chosen; no
      // menu button of the old dropdown.
      const card = wrapper.get('[data-testid="budget-chart-card"]')
      expect(card.findAll('[data-testid="comparison-selector"]')).toHaveLength(
        1
      )
      expect(
        card
          .get('[data-testid="comparison-option-none"]')
          .attributes('aria-checked')
      ).toBe('true')
      expect(wrapper.find('[data-testid="comparison-trigger"]').exists()).toBe(
        false
      )

      // A comparison chosen in tracking: still no Historique column.
      await card.get('[data-testid="comparison-option-3m"]').trigger('click')
      await flushPromises()
      expect(header()).not.toContain('Historique')

      // Editing: the same selector, the same choice, the column on.
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      expect(
        wrapper.findAll('[data-testid="comparison-selector"]')
      ).toHaveLength(1)
      expect(header()).toContain('Historique')

      vi.mocked(api.getBudgetStatistics).mockClear()
      await wrapper.get('[data-testid="budget-cancel-button"]').trigger('click')
      await flushPromises()

      // Out of edit mode: the column goes, the comparison stays — no
      // refetch back to the plan's own months.
      expect(header()).not.toContain('Historique')
      expect(
        wrapper
          .get('[data-testid="comparison-option-3m"]')
          .attributes('aria-checked')
      ).toBe('true')
      expect(api.getBudgetStatistics).not.toHaveBeenCalled()
      wrapper.unmount()
    })

    it('says a refetch in a line under the header, where the filters card was', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      let finish: (value: BudgetStatisticsDto) => void = () => {}
      vi.mocked(api.getBudgetStatistics).mockReturnValueOnce(
        new Promise(resolve => {
          finish = resolve
        })
      )

      await wrapper.get('[data-testid="reading-menu-button"]').trigger('click')
      await wrapper
        .get('[data-testid="toggle-deduct-reimbursements"]')
        .trigger('click')
      await flushPromises()

      const line = wrapper.get('[data-testid="budget-statistics-refreshing"]')
      expect(line.text()).toBe('Mise à jour des chiffres…')
      expect(line.attributes('role')).toBe('status')

      finish(sampleStatistics)
      await flushPromises()
      expect(
        wrapper.find('[data-testid="budget-statistics-refreshing"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('widens the stats fetch range to envelop comparison + plan when comparison is selected', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      vi.mocked(api.getBudgetStatistics).mockClear()

      // In edit mode, « Comparer avec » on « 3 mois ».
      await compareWith(wrapper, '3m')

      expect(api.getBudgetStatistics).toHaveBeenCalledOnce()
      const args = vi.mocked(api.getBudgetStatistics).mock.calls[0]?.[0]
      // Plan = 2026-05-01 → 2026-05-31. 3 months before → Feb–April 2026.
      expect(args?.startDate).toBe('2026-02-01')
      expect(args?.endDate).toBe('2026-05-31')
      wrapper.unmount()
    })
  })

  describe('on a phone (« Budget · suivi sur téléphone »)', () => {
    const originalMatchMedia = window.matchMedia

    beforeEach(() => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
      vi.mocked(api.getBudgetPlans).mockResolvedValue([
        {
          id: 'plan-old',
          name: 'Avril 2026',
          startDate: '2026-04-01',
          endDate: '2026-04-30',
          monthCount: 1,
          totalAmount: 200,
          entryCount: 1,
          createdAt: '2026-03-20T00:00:00Z',
        },
      ])
      // Every width query answers « narrower »: a 390 px phone.
      Object.defineProperty(window, 'matchMedia', {
        value: vi.fn(() => ({
          matches: true,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
        writable: true,
        configurable: true,
      })
    })

    afterEach(() => {
      Object.defineProperty(window, 'matchMedia', {
        value: originalMatchMedia,
        writable: true,
        configurable: true,
      })
      document.body.innerHTML = ''
    })

    it('puts Historique and Nouveau budget behind « … », next to « Lecture » as an icon', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      expect(
        wrapper.find('[data-testid="header-history-button"]').exists()
      ).toBe(false)
      expect(
        wrapper.find('[data-testid="header-new-plan-button"]').exists()
      ).toBe(false)
      const more = wrapper.get('[data-testid="header-more-button"]')
      expect(more.attributes('aria-haspopup')).toBe('menu')
      expect(more.attributes('aria-label')).toContain('Plus d’actions')
      expect(
        wrapper.get('[data-testid="reading-menu-label"]').classes()
      ).toContain('sr-only')

      await more.trigger('click')
      const sheet = document.body.querySelector(
        '[data-testid="header-more-sheet"]'
      )
      expect(sheet).not.toBeNull()
      const items = Array.from(
        sheet?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []
      )
      expect(items.map(i => i.textContent?.trim())).toEqual([
        'Historique des budgets',
        'Nouveau budget',
      ])

      items[1]?.click()
      await flushPromises()
      expect(
        document.body.querySelector('[data-testid="header-more-sheet"]')
      ).toBeNull()
      expect(
        document.body.querySelector('[data-testid="new-budget-plan-modal"]')
      ).not.toBeNull()
    })

    it('opens the history from « … »', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      await wrapper.get('[data-testid="header-more-button"]').trigger('click')
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="header-more-history"]')
        ?.click()
      await flushPromises()
      expect(
        wrapper.findComponent({ name: 'BudgetPlansHistoryModal' }).props('open')
      ).toBe(true)
    })

    it('locks « … » while the envelopes are edited', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')

      expect(
        (
          wrapper.get('[data-testid="header-more-button"]')
            .element as HTMLButtonElement
        ).disabled
      ).toBe(true)
    })

    it('says « Mois lu » as a link, keeps the four lines folded and the rows without mini-columns', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      expect(
        wrapper
          .get('[data-testid="budget-month-read-trigger"]')
          .text()
          .replace(/\s+/g, ' ')
      ).toBe('Mois lu : le plan')
      // The plan's dates hold on one line: no long months, the year once.
      expect(wrapper.get('[data-testid="plan-range"]').text()).toMatch(
        /^1er \S+ → \d+ \S+ 2026$/
      )
      expect(wrapper.find('[data-testid="budget-month-read"]').exists()).toBe(
        false
      )
      // Projets, Achats lissés, the chart and the grid: all folded.
      const folded = wrapper.get('[data-testid="budget-folded-lines"]')
      for (const button of folded.findAll('button[aria-expanded]')) {
        expect(button.attributes('aria-expanded')).toBe('false')
      }
      for (const details of folded.findAll('details')) {
        expect((details.element as HTMLDetailsElement).open).toBe(false)
      }
      // Each envelope: its figure and a bar, no chart of months.
      const food = wrapper.get('[data-testid="budget-row-Alimentation"]')
      expect(
        food.find('[data-testid="budget-bar-Alimentation"]').exists()
      ).toBe(true)
      expect(
        food.findComponent(MonthsVsBudgetChart).element.parentElement?.className
      ).toContain('hidden')
    })
  })

  describe('history & plan switching', () => {
    const planSummaries = [
      {
        id: 'plan-1',
        name: 'Mai 2026',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        monthCount: 1,
        totalAmount: 250,
        entryCount: 1,
        createdAt: '2026-04-25T00:00:00Z',
      },
      {
        id: 'plan-old',
        name: 'Avril 2026',
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        monthCount: 1,
        totalAmount: 300,
        entryCount: 2,
        createdAt: '2026-03-25T00:00:00Z',
      },
    ]

    it('shows the Historique button when prior plans exist', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
      vi.mocked(api.getBudgetPlans).mockResolvedValue(planSummaries)

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      expect(
        wrapper.find('[data-testid="header-history-button"]').exists()
      ).toBe(true)
      wrapper.unmount()
    })

    it('hides the Historique button when no plans exist', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(null)
      vi.mocked(api.getBudgetPlans).mockResolvedValue([])

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      expect(
        wrapper.find('[data-testid="header-history-button"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('loads the selected plan and refetches stats when "select" is emitted', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
      vi.mocked(api.getBudgetPlans).mockResolvedValue(planSummaries)
      vi.mocked(api.getBudgetPlan).mockResolvedValue({
        ...samplePlan,
        id: 'plan-old',
        name: 'Avril 2026',
        startDate: '2026-04-01',
        endDate: '2026-04-30',
      })

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      vi.mocked(api.getBudgetStatistics).mockClear()

      const historyModal = wrapper.findComponent({
        name: 'BudgetPlansHistoryModal',
      })
      historyModal.vm.$emit('select', 'plan-old')
      await flushPromises()

      expect(api.getBudgetPlan).toHaveBeenCalledWith('plan-old')
      // 1 call for the new plan's stats + 1 call for the year-ago probe
      expect(api.getBudgetStatistics).toHaveBeenCalledTimes(2)
      expect(wrapper.text()).toContain('Avril 2026')
      // The projects follow the plan shown, not the one before it.
      expect(api.getTagBudgetSummary).toHaveBeenLastCalledWith({
        startDate: '2026-04-01',
        endDate: '2026-04-30',
      })

      wrapper.unmount()
    })

    it('falls back to empty state when the displayed plan is deleted and no other current plan exists', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
      vi.mocked(api.getBudgetPlans).mockResolvedValue(planSummaries)

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      // The displayed plan is samplePlan (id: plan-1). Now simulate its deletion.
      // After deletion, fetchPlan will be called again and return null.
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(null)

      const historyModal = wrapper.findComponent({
        name: 'BudgetPlansHistoryModal',
      })
      historyModal.vm.$emit('deleted', 'plan-1')
      await flushPromises()

      // Empty state visible
      expect(wrapper.find('[data-testid="budget-empty-state"]').exists()).toBe(
        true
      )
      wrapper.unmount()
    })

    it('keeps the displayed plan when a different plan is deleted', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
      vi.mocked(api.getBudgetPlans).mockResolvedValue(planSummaries)

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      const historyModal = wrapper.findComponent({
        name: 'BudgetPlansHistoryModal',
      })
      // Delete a different plan than the one currently displayed
      historyModal.vm.$emit('deleted', 'plan-old')
      await flushPromises()

      // Plan still shown
      expect(wrapper.text()).toContain('Mai 2026')
      // No fallback fetch was issued
      expect(api.getCurrentBudgetPlan).toHaveBeenCalledOnce()
      wrapper.unmount()
    })

    it('renders a status badge reflecting the plan position relative to today', async () => {
      // A clearly-past plan
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...samplePlan,
        id: 'plan-past',
        name: 'Plan passé',
        startDate: '2020-01-01',
        endDate: '2020-12-31',
      })
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
      vi.mocked(api.getBudgetPlans).mockResolvedValue([])

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      expect(wrapper.find('[data-testid="plan-status-past"]').exists()).toBe(
        true
      )
      expect(wrapper.text()).toContain('Terminé')
      wrapper.unmount()
    })
  })

  describe("chart income reference (no dilution by the plan's future months)", () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('passes income averaged over elapsed plan months, not the full plan span', async () => {
      // Plan June→Dec 2026 (7 months). Only June has fully elapsed and July is
      // in progress; Aug→Dec are empty. Income = 1232.28 in June and July.
      // planIncomeAvg would dilute to 2464.56 / 7 ≈ 352.08 — the bug. The
      // "Revenus" reference must instead reflect ~1232.28 (elapsed months).
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-07-15T12:00:00Z'))

      const months = [
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12',
      ]
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...samplePlan,
        id: 'plan-jun-dec',
        name: 'Juin–Déc 2026',
        startDate: '2026-06-01',
        endDate: '2026-12-31',
        monthCount: 7,
      })
      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        periodMonths: 7,
        monthLabels: months,
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 3418,
            transactionCount: 10,
            averagePerMonth: 488,
            monthlyAmounts: [1709, 1709, 0, 0, 0, 0, 0],
          },
        ],
        incomeByCategory: [
          {
            categoryId: 'cat-salary',
            categoryName: 'Salaire',
            totalAmount: 2464.56,
            transactionCount: 2,
            averagePerMonth: 1232.28,
            monthlyAmounts: [1232.28, 1232.28, 0, 0, 0, 0, 0],
          },
        ],
      })

      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      const chart = wrapper.findComponent({ name: 'MonthlyExpensesChart' })
      expect(chart.exists()).toBe(true)
      // Elapsed-month average (June only), not the diluted 352.08.
      expect(chart.props('averageIncome')).toBeCloseTo(1232.28, 2)
      wrapper.unmount()
    })
  })

  describe('editing budgets', () => {
    beforeEach(() => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)
    })

    async function mountEditing() {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await wrapper.find('[data-testid="budget-edit-button"]').trigger('click')
      return wrapper
    }

    it('gives every envelope of the plan its line, spent on or not, and every category one while editing', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...samplePlan,
        entries: [
          ...samplePlan.entries,
          {
            id: 'e2',
            categoryId: 'cat-gifts',
            categoryName: 'Cadeaux',
            categoryIcon: null,
            amount: 40,
          },
        ],
      })
      vi.mocked(api.getCategories).mockResolvedValue([
        { id: 'cat-pets', name: 'Animaux', type: 'EXPENSE', createdAt: '' },
        { id: 'cat-gifts', name: 'Cadeaux', type: 'EXPENSE', createdAt: '' },
        { id: 'cat-salary', name: 'Salaire', type: 'INCOME', createdAt: '' },
      ])
      vi.mocked(api.updateBudgetPlan).mockResolvedValue(samplePlan)
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const rows = () =>
        wrapper.findAll('[data-testid^="budget-name-"]').map(row => row.text())
      expect(rows()).toEqual(['Alimentation', 'Transport', 'Cadeaux'])

      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      expect(rows()).toEqual([
        'Alimentation',
        'Transport',
        'Cadeaux',
        'Animaux',
      ])

      await wrapper.get('[data-testid="budget-input-Animaux"]').setValue('30')
      await wrapper.get('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()
      expect(
        vi.mocked(api.updateBudgetPlan).mock.calls[0]?.[1].entries
      ).toEqual([
        { categoryId: 'cat-food', amount: 250 },
        { categoryId: 'cat-gifts', amount: 40 },
        { categoryId: 'cat-pets', amount: 30 },
      ])
    })

    it('holds the save on an amount that cannot be read, and changes nothing', async () => {
      const wrapper = await mountEditing()
      const field = wrapper.get('[data-testid="budget-input-Alimentation"]')
      await field.setValue('abc')
      const save = () =>
        wrapper.get<HTMLButtonElement>('[data-testid="budget-save-button"]')
          .element.disabled
      expect(save()).toBe(true)
      expect(
        wrapper.find('[data-testid="budget-invalid-Alimentation"]').exists()
      ).toBe(true)
      expect(
        wrapper.get('[data-testid="budget-edit-invalid"]').text()
      ).toContain('Un montant illisible')

      await field.setValue('12,5')
      expect(save()).toBe(false)
      vi.mocked(api.updateBudgetPlan).mockResolvedValue(samplePlan)
      await wrapper.get('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()
      expect(
        vi.mocked(api.updateBudgetPlan).mock.calls[0]?.[1].entries
      ).toEqual([{ categoryId: 'cat-food', amount: 12.5 }])
    })

    it('forgets an income that cannot be read once the draft is dropped', async () => {
      const wrapper = await mountEditing()
      await wrapper
        .get('[data-testid="budget-reference-income-input"]')
        .setValue('abc')
      await wrapper.get('[data-testid="budget-cancel-button"]').trigger('click')
      await confirmCancel(wrapper)

      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      await wrapper
        .get('[data-testid="budget-input-Alimentation"]')
        .setValue('30')
      expect(wrapper.find('[data-testid="budget-edit-invalid"]').exists()).toBe(
        false
      )
      expect(
        wrapper.get<HTMLButtonElement>('[data-testid="budget-save-button"]')
          .element.disabled
      ).toBe(false)
    })

    it('saves the savings decided, set after the creation', async () => {
      const wrapper = await mountEditing()
      await wrapper
        .get('[data-testid="budget-savings-target-input"]')
        .setValue('400')
      vi.mocked(api.updateBudgetPlan).mockResolvedValue(samplePlan)
      await wrapper.get('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()
      expect(vi.mocked(api.updateBudgetPlan).mock.calls[0]?.[1]).toEqual(
        expect.objectContaining({ savingsTarget: 400 })
      )
    })

    it('keeps the draft when « Annuler » was a slip', async () => {
      const wrapper = await mountEditing()
      const field = () =>
        wrapper.get<HTMLInputElement>(
          '[data-testid="budget-input-Alimentation"]'
        )
      await field().setValue('300')
      await wrapper.get('[data-testid="budget-cancel-button"]').trigger('click')
      cancelDialog(wrapper)?.vm.$emit('cancel')
      await flushPromises()
      expect(cancelDialog(wrapper)?.props('open')).toBe(false)
      expect(field().element.value).toBe('300')
    })

    it('takes the tab bar’s place while the edit bar shows', async () => {
      resetMobileNavigation()
      const wrapper = await mountEditing()
      expect(isTabBarSuppressed()).toBe(true)

      await wrapper.get('[data-testid="budget-cancel-button"]').trigger('click')
      expect(wrapper.find('[data-testid="budget-edit-bar"]').exists()).toBe(
        false
      )
      expect(isTabBarSuppressed()).toBe(false)
    })

    it('writes nothing until "Enregistrer" is pressed', async () => {
      const wrapper = await mountEditing()

      await wrapper
        .find('[data-testid="budget-input-Alimentation"]')
        .setValue('300')
      await wrapper
        .find('[data-testid="budget-input-Transport"]')
        .setValue('80')

      expect(api.updateBudgetPlan).not.toHaveBeenCalled()

      vi.mocked(api.updateBudgetPlan).mockResolvedValue(samplePlan)
      await wrapper.find('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()

      expect(api.updateBudgetPlan).toHaveBeenCalledOnce()
      expect(vi.mocked(api.updateBudgetPlan).mock.calls[0]?.[0]).toBe('plan-1')
      expect(
        vi.mocked(api.updateBudgetPlan).mock.calls[0]?.[1]?.entries
      ).toEqual([
        { categoryId: 'cat-food', amount: 300 },
        { categoryId: 'cat-transport', amount: 80 },
      ])
    })

    it('restores the saved envelopes on "Annuler" and leaves the server alone', async () => {
      const wrapper = await mountEditing()

      await wrapper
        .find('[data-testid="budget-input-Alimentation"]')
        .setValue('999')
      await wrapper
        .find('[data-testid="budget-cancel-button"]')
        .trigger('click')
      await confirmCancel(wrapper)

      expect(api.updateBudgetPlan).not.toHaveBeenCalled()
      expect(
        wrapper.find('[data-testid="budget-value-Alimentation"]').text()
      ).toContain('250')
    })

    it('counts what changed and shows the total it would move to', async () => {
      const wrapper = await mountEditing()

      expect(wrapper.find('[data-testid="budget-dirty-count"]').exists()).toBe(
        false
      )
      // Nothing to save yet.
      expect(
        (
          wrapper.find('[data-testid="budget-save-button"]')
            .element as HTMLButtonElement
        ).disabled
      ).toBe(true)

      await wrapper
        .find('[data-testid="budget-input-Alimentation"]')
        .setValue('300')

      expect(
        wrapper.find('[data-testid="budget-dirty-count"]').text()
      ).toContain('1 enveloppe modifiée')
      expect(
        wrapper.find('[data-testid="budget-draft-delta"]').text()
      ).toContain('+')
      expect(
        wrapper.find('[data-testid="budget-was-Alimentation"]').text()
      ).toContain('250')
      expect(
        (
          wrapper.find('[data-testid="budget-save-button"]')
            .element as HTMLButtonElement
        ).disabled
      ).toBe(false)
    })

    it('empties the draft on « Vider toutes les enveloppes » without touching the server', async () => {
      const wrapper = await mountEditing()

      const reset = wrapper.find('[data-testid="budget-clear-envelopes"]')
      expect(reset.text()).toBe('Vider toutes les enveloppes')
      // The scope is written next to it.
      expect(
        wrapper.find('[data-testid="budget-quick-actions"]').text()
      ).toContain('toutes les enveloppes du plan')
      await reset.trigger('click')

      expect(api.updateBudgetPlan).not.toHaveBeenCalled()
      const input = wrapper.find('[data-testid="budget-input-Alimentation"]')
        .element as HTMLInputElement
      expect(input.value).toBe('')

      // And it is undoable, which is what removes the need to confirm it.
      await wrapper
        .find('[data-testid="budget-cancel-button"]')
        .trigger('click')
      await confirmCancel(wrapper)
      expect(
        wrapper.find('[data-testid="budget-value-Alimentation"]').text()
      ).toContain('250')
    })

    it('does not let a reference figure rewrite a budget outside edit mode', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The "Réel" figure is plain text in read mode; the « Reprendre »
      // button under it only exists in edit mode.
      expect(
        wrapper.find('[data-testid="budget-take-actual-Alimentation"]').exists()
      ).toBe(false)

      await wrapper.find('[data-testid="budget-edit-button"]').trigger('click')
      const take = wrapper.find(
        '[data-testid="budget-take-actual-Alimentation"]'
      )
      expect(take.exists()).toBe(true)
      expect(take.text()).toBe('Reprendre')
      expect(take.attributes('aria-label')).toContain('comme budget')
      // The button says which reference the bulk action copies.
      expect(wrapper.find('[data-testid="budget-apply-averages"]').text()).toBe(
        'Reprendre le réel à date'
      )
    })

    it('says how the save went in the edit bar, next to the button', async () => {
      const wrapper = await mountEditing()
      await wrapper
        .find('[data-testid="budget-input-Alimentation"]')
        .setValue('300')

      // The live region exists before anything lands in it.
      const feedback = () =>
        wrapper.find('[data-testid="budget-save-feedback"]')
      expect(feedback().attributes('aria-live')).toBe('polite')
      expect(feedback().text()).toBe('')

      vi.mocked(api.updateBudgetPlan).mockResolvedValue(samplePlan)
      await wrapper.find('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()

      // Edit mode has ended, but the bar stays to say it went through.
      expect(wrapper.find('[data-testid="budget-edit-bar"]').exists()).toBe(
        true
      )
      expect(feedback().text()).toContain('Budget enregistré')
      expect(wrapper.find('[data-testid="budget-save-button"]').exists()).toBe(
        false
      )
      // The header no longer carries a competing « Sauvegardé ».
      expect(wrapper.text()).not.toContain('Sauvegardé')
    })

    it('blocks plan switching while a draft is open', async () => {
      vi.mocked(api.getBudgetPlans).mockResolvedValue([
        {
          id: 'plan-old',
          name: 'Avril 2026',
          startDate: '2026-04-01',
          endDate: '2026-04-30',
          monthCount: 1,
          totalAmount: 200,
          entryCount: 1,
          createdAt: '2026-03-20T00:00:00Z',
        },
      ])
      const wrapper = await mountEditing()

      expect(
        (
          wrapper.find('[data-testid="header-history-button"]')
            .element as HTMLButtonElement
        ).disabled
      ).toBe(true)
      expect(
        (
          wrapper.find('[data-testid="header-new-plan-button"]')
            .element as HTMLButtonElement
        ).disabled
      ).toBe(true)
    })

    describe('routing away from unsaved changes', () => {
      const leaveDialog = (wrapper: Awaited<ReturnType<typeof mountEditing>>) =>
        wrapper
          .findAllComponents(ConfirmDialog)
          .find(d => d.props('title') === 'Quitter sans enregistrer ?')

      async function mountDirty() {
        const wrapper = await mountEditing()
        await wrapper
          .find('[data-testid="budget-input-Alimentation"]')
          .setValue('300')
        return wrapper
      }

      it('is never questioned while nothing is pending', async () => {
        await mountEditing()
        expect(routeLeaveGuard?.()).toBe(true)
      })

      it.each([
        ['confirm', true],
        ['cancel', false],
      ] as const)(
        'holds the navigation until the answer (%s)',
        async (answer, leaves) => {
          const wrapper = await mountDirty()
          expect(leaveDialog(wrapper)?.props('open')).toBe(false)

          const settled = vi.fn()
          void Promise.resolve(routeLeaveGuard?.()).then(settled)
          await flushPromises()

          expect(leaveDialog(wrapper)?.props('open')).toBe(true)
          expect(settled).not.toHaveBeenCalled()

          leaveDialog(wrapper)?.vm.$emit(answer)
          await flushPromises()

          expect(settled).toHaveBeenCalledExactlyOnceWith(leaves)
          expect(leaveDialog(wrapper)?.props('open')).toBe(false)
          expect(
            wrapper.get<HTMLInputElement>(
              '[data-testid="budget-input-Alimentation"]'
            ).element.value
          ).toBe('300')
        }
      )

      it('asks for the wizard’s draft too', async () => {
        const wrapper = mount(BudgetPage)
        await flushPromises()
        wrapper
          .getComponent({ name: 'NewBudgetPlanModal' })
          .vm.$emit('dirty-change', true)
        const answer = routeLeaveGuard?.()
        await flushPromises()
        expect(leaveDialog(wrapper)?.props('open')).toBe(true)
        leaveDialog(wrapper)?.vm.$emit('cancel')
        await expect(answer).resolves.toBe(false)
      })

      it('drops the first navigation when a second one asks', async () => {
        const wrapper = await mountDirty()
        const first = routeLeaveGuard?.()
        const second = routeLeaveGuard?.()

        await expect(first).resolves.toBe(false)
        leaveDialog(wrapper)?.vm.$emit('confirm')
        await expect(second).resolves.toBe(true)
      })
    })

    it('keeps the draft when the save fails', async () => {
      const wrapper = await mountEditing()
      await wrapper
        .find('[data-testid="budget-input-Alimentation"]')
        .setValue('300')

      vi.mocked(api.updateBudgetPlan).mockRejectedValue(new Error('boom'))
      await wrapper.find('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()

      // Said in the bar, where the button is — and the draft is still there.
      const feedback = wrapper.find('[data-testid="budget-save-feedback"]')
      expect(feedback.text()).toContain('boom')
      expect(feedback.text()).toContain('conservées')
      const input = wrapper.find('[data-testid="budget-input-Alimentation"]')
        .element as HTMLInputElement
      expect(input.value).toBe('300')
    })

    it('reads « Planification » in place of « Ce mois-ci » while editing', async () => {
      // Within the plan's month, so the band of the month reads.
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-05-20T12:00:00Z'))
      const wrapper = mount(BudgetPage)
      await flushPromises()
      expect(wrapper.find('[data-testid="budget-month-band"]').exists()).toBe(
        true
      )
      expect(
        wrapper.find('[data-testid="budget-planning-band"]').exists()
      ).toBe(false)

      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      expect(wrapper.find('[data-testid="budget-month-band"]').exists()).toBe(
        false
      )
      const band = wrapper.get('[data-testid="budget-planning-band"]')
      expect(band.text()).toContain('Planification · Mai 2026')
      for (const tile of [
        'reference-income',
        'total',
        'savings-planned',
        'margin',
      ]) {
        expect(band.find(`[data-testid="budget-tile-${tile}"]`).exists()).toBe(
          true
        )
      }

      // Back to the month on « Annuler ».
      await wrapper.get('[data-testid="budget-cancel-button"]').trigger('click')
      expect(wrapper.find('[data-testid="budget-month-band"]').exists()).toBe(
        true
      )
      expect(
        wrapper.find('[data-testid="budget-planning-band"]').exists()
      ).toBe(false)

      // And on « Enregistrer ».
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      await wrapper
        .get('[data-testid="budget-input-Alimentation"]')
        .setValue('300')
      vi.mocked(api.updateBudgetPlan).mockResolvedValue(samplePlan)
      await wrapper.get('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="budget-month-band"]').exists()).toBe(
        true
      )
      expect(
        wrapper.find('[data-testid="budget-planning-band"]').exists()
      ).toBe(false)
    })

    it('says the same total in the band and the bar, at each keystroke', async () => {
      const wrapper = await mountEditing()
      const bandTotal = () =>
        wrapper.get('[data-testid="budget-planning-value-total"]').text()
      expect(bandTotal()).toContain('250')

      await wrapper
        .get('[data-testid="budget-input-Alimentation"]')
        .setValue('300')
      await wrapper.get('[data-testid="budget-input-Transport"]').setValue('80')

      // 300 + 80, over every entry: one sum for both.
      expect(bandTotal()).toContain('380')
      expect(
        wrapper.get('[data-testid="budget-edit-draft-total"]').text()
      ).toContain('380')
      const bandBadge = wrapper.get('[data-testid="budget-badge-total"]')
      const barBadge = wrapper.get('[data-testid="budget-draft-delta"]')
      expect(bandBadge.text()).toContain('+130')
      expect(barBadge.text()).toContain('+130')
      expect(bandBadge.attributes('data-tone')).toBe('over')
      expect(barBadge.attributes('data-tone')).toBe('over')
      expect(
        wrapper.get('[data-testid="budget-detail-total"]').text()
      ).toContain('2 enveloppes modifiées')
    })

    it('saves a reference income typed in « Planification », and « Annuler » drops it', async () => {
      // May still running: no closed month, the savings read the
      // reference income typed.
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-05-15T12:00:00Z'))
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...samplePlan,
        savingsTarget: 400,
        referenceIncome: null,
      })
      const wrapper = await mountEditing()
      const income = () =>
        wrapper.get('[data-testid="budget-reference-income-input"]')
      expect(
        wrapper.get('[data-testid="budget-tile-reference-income"]').text()
      ).toContain('non renseignés')
      expect(
        wrapper
          .find('[data-testid="budget-savings-planned-no-income"]')
          .exists()
      ).toBe(true)

      await income().setValue('2000')
      // 2 000 − 250 planned, 1 350 left for projects a month.
      expect(
        wrapper.get('[data-testid="budget-planning-value-savings"]').text()
      ).toMatch(/1\s750/)
      expect(
        wrapper.get('[data-testid="budget-detail-savings-planned"]').text()
      ).toMatch(/réserve projets 1\s350\s€ × 1 mois = 1\s350\s€/)

      // The income alone is a change worth saving.
      const save = wrapper.get('[data-testid="budget-save-button"]')
      expect((save.element as HTMLButtonElement).disabled).toBe(false)

      await wrapper.get('[data-testid="budget-cancel-button"]').trigger('click')
      await confirmCancel(wrapper)
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      expect((income().element as HTMLInputElement).value).toBe('')

      await income().setValue('2000')
      vi.mocked(api.updateBudgetPlan).mockResolvedValue({
        ...samplePlan,
        referenceIncome: 2000,
      })
      await wrapper.get('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()
      expect(vi.mocked(api.updateBudgetPlan).mock.calls[0]?.[1]).toEqual(
        expect.objectContaining({ referenceIncome: 2000 })
      )
    })

    it('plans the savings on the closed months’ income, whatever reference income is typed', async () => {
      // A May → June plan read mid-June: May closed with 2 500 received,
      // 2 000 typed as the reference.
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-15T12:00:00Z'))
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...samplePlan,
        endDate: '2026-06-30',
        monthCount: 2,
        savingsTarget: 400,
        referenceIncome: 2000,
      })
      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        periodMonths: 2,
        monthLabels: ['2026-05', '2026-06'],
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 400,
            transactionCount: 5,
            averagePerMonth: 200,
            monthlyAmounts: [320, 80],
          },
        ],
        incomeByCategory: [
          {
            categoryId: 'cat-salary',
            categoryName: 'Salaire',
            totalAmount: 2500,
            transactionCount: 1,
            averagePerMonth: 1250,
            monthlyAmounts: [2500, 0],
          },
        ],
      })
      const wrapper = mount(BudgetPage)
      await flushPromises()
      // « Ce mois-ci »: 2 500 − 250.
      expect(
        wrapper.get('[data-testid="budget-month-value-savings"]').text()
      ).toMatch(/2\s250/)
      expect(
        wrapper.get('[data-testid="budget-savings-basis"]').text()
      ).toMatch(/revenus moyens de 1 mois clos \(2\s500\s€\)/)

      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      expect(
        wrapper.get('[data-testid="budget-planning-value-savings"]').text()
      ).toMatch(/2\s250/)
      await wrapper
        .get('[data-testid="budget-reference-income-input"]')
        .setValue('3000')
      // The typed income does not move the savings: the real one does.
      expect(
        wrapper.get('[data-testid="budget-planning-value-savings"]').text()
      ).toMatch(/2\s250/)
      expect(
        wrapper.get('[data-testid="budget-savings-planned-basis"]').text()
      ).toContain('revenus moyens de 1 mois clos')
    })

    it('leaves the reference income out of a save that does not change it', async () => {
      const wrapper = await mountEditing()
      await wrapper
        .get('[data-testid="budget-input-Alimentation"]')
        .setValue('300')
      vi.mocked(api.updateBudgetPlan).mockResolvedValue(samplePlan)
      await wrapper.get('[data-testid="budget-save-button"]').trigger('click')
      await flushPromises()
      expect(
        vi.mocked(api.updateBudgetPlan).mock.calls[0]?.[1]
      ).not.toHaveProperty('referenceIncome')
    })

    it('weighs the draft against the comparison in « Marge vs historique »', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      expect(
        wrapper.get('[data-testid="budget-tile-margin"]').text()
      ).toContain('Aucune comparaison choisie')
      expect(
        wrapper.find('[data-testid="budget-choose-comparison"]').exists()
      ).toBe(true)
      await wrapper.get('[data-testid="budget-cancel-button"]').trigger('click')

      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 1220,
            transactionCount: 20,
            averagePerMonth: 305,
            monthlyAmounts: [300, 300, 300, 320],
          },
          {
            categoryId: 'cat-transport',
            categoryName: 'Transport',
            categoryIcon: '🚗',
            totalAmount: 400,
            transactionCount: 8,
            averagePerMonth: 100,
            monthlyAmounts: [100, 100, 100, 100],
          },
        ],
        monthLabels: ['2026-02', '2026-03', '2026-04', '2026-05'],
      })
      await compareWith(wrapper, '3m')

      // History 400 € a month, the plan 250 €: 150 € tighter, said amber.
      expect(
        wrapper.get('[data-testid="budget-planning-value-margin"]').text()
      ).toContain('−150')
      const badge = wrapper.get('[data-testid="budget-badge-margin"]')
      expect(badge.attributes('data-tone')).toBe('over')
      expect(
        wrapper.get('[data-testid="budget-detail-margin"]').text()
      ).toContain('historique 400')
      wrapper.unmount()
    })

    it('brings « Planification » into view on entering edit mode', async () => {
      const scroll = vi.fn()
      const original = Element.prototype.scrollIntoView
      Element.prototype.scrollIntoView = scroll
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      await flushPromises()
      expect(scroll).toHaveBeenCalled()
      expect(scroll.mock.contexts[0]).toBe(
        wrapper.get('[data-testid="budget-planning-band"]').element
      )
      Element.prototype.scrollIntoView = original
      wrapper.unmount()
    })

    it('warns before editing the envelopes of a finished plan', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...samplePlan,
        startDate: '2020-01-01',
        endDate: '2020-01-31',
      })
      const wrapper = await mountEditing()

      expect(
        wrapper.find('[data-testid="budget-past-plan-warning"]').exists()
      ).toBe(true)
    })
  })

  describe('month-by-month tracking', () => {
    /**
     * Plan June→Dec 2026, read on 20 August. June and July are complete,
     * August is running: three months on offer, and the average covers two.
     */
    const months = [
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]

    const planJunDec: BudgetPlanDto = {
      ...samplePlan,
      id: 'plan-jun-dec',
      name: 'Juin–Déc 2026',
      startDate: '2026-06-01',
      endDate: '2026-12-31',
      monthCount: 7,
      totalAmount: 300,
      entries: [
        {
          id: 'e1',
          categoryId: 'cat-food',
          categoryName: 'Alimentation',
          categoryIcon: '🍽️',
          amount: 300,
        },
      ],
    }

    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-08-20T12:00:00Z'))
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(planJunDec)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        periodMonths: 7,
        monthLabels: months,
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 900,
            transactionCount: 12,
            averagePerMonth: 128,
            //          juin juil août
            monthlyAmounts: [500, 200, 200, 0, 0, 0, 0],
          },
        ],
        incomeByCategory: [
          {
            categoryId: 'cat-salary',
            categoryName: 'Salaire',
            totalAmount: 3000,
            transactionCount: 3,
            averagePerMonth: 1000,
            monthlyAmounts: [1000, 1000, 1000, 0, 0, 0, 0],
          },
        ],
      })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    const foodRow = (w: ReturnType<typeof mount>) =>
      w.find('[data-testid="budget-row-Alimentation"]')

    const foodChart = (w: ReturnType<typeof mount>) =>
      foodRow(w).findComponent(MonthsVsBudgetChart)

    it('draws the started plan months against the envelope', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The actual is the figure, the envelope its reference: August's,
      // the month read by default.
      expect(foodRow(wrapper).text()).toMatch(/200/)
      expect(
        wrapper.get('[data-testid="budget-value-Alimentation"]').text()
      ).toMatch(/^sur 300\s€$/)

      expect(foodChart(wrapper).props()).toMatchObject({
        months: ['2026-06', '2026-07', '2026-08'],
        values: [500, 200, 200],
        budget: 300,
        runningMonth: '2026-08',
        selectedMonth: '2026-08',
      })
      expect(
        wrapper.get('[data-testid="budget-months-header"]').text()
      ).toContain('juin → août')
      wrapper.unmount()
    })

    it('moves the dashed line with the draft while editing', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      await wrapper
        .get('[data-testid="budget-input-Alimentation"]')
        .setValue('450')
      expect(foodChart(wrapper).props('budget')).toBe(450)
      wrapper.unmount()
    })

    it('bands the isolated month and keeps its share to date', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await wrapper
        .find('[data-testid="budget-month-2026-08"]')
        .trigger('click')
      expect(foodChart(wrapper).props('selectedMonth')).toBe('2026-08')
      expect(
        wrapper.get('[data-testid="budget-value-Alimentation"]').text()
      ).toMatch(/^sur 300\s€$/)
      expect(
        wrapper.find('[data-testid="budget-prorata-Alimentation"]').text()
      ).toContain('à ce jour')
      wrapper.unmount()
    })

    it('shows the envelope alone, and no chart, before the plan begins', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...planJunDec,
        startDate: '2026-09-01',
      })
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(foodChart(wrapper).exists()).toBe(false)
      expect(
        wrapper.get('[data-testid="budget-value-Alimentation"]').text()
      ).toMatch(/300,00\s€/)
      expect(
        wrapper.find('[data-testid="budget-actual-link-Alimentation"]').exists()
      ).toBe(false)
      const table = wrapper.get('[data-testid="budget-table"]')
      expect(
        (table.element as HTMLElement).style.getPropertyValue('--row-grid')
      ).toBe('1fr auto auto')
      expect(table.text()).not.toContain('Mois du plan')
      // The band says when it begins, without spending or « Mois lu ».
      const band = wrapper.get('[data-testid="budget-month-band"]')
      expect(band.text()).toContain('Le plan commence le 1er septembre')
      expect(band.find('[data-testid="budget-tile-spent"]').exists()).toBe(
        false
      )
      expect(band.find('[data-testid="budget-month-selector"]').exists()).toBe(
        false
      )
      wrapper.unmount()
    })

    it('offers every started plan month, and only those', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="budget-month-2026-06"]').exists()
      ).toBe(true)
      expect(
        wrapper.find('[data-testid="budget-month-2026-08"]').exists()
      ).toBe(true)
      // September has not started: nothing to look at.
      expect(
        wrapper.find('[data-testid="budget-month-2026-09"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('reads the running month by default, the average on demand', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper
          .get('[data-testid="budget-month-2026-08"]')
          .attributes('aria-checked')
      ).toBe('true')
      expect(foodRow(wrapper).text()).toMatch(/200/)

      // (500 + 200) / 2 = 350 — August is still running and stays out.
      await readAverage(wrapper)
      expect(foodRow(wrapper).text()).toMatch(/350/)
      expect(wrapper.get('[data-testid="budget-month-title"]').text()).toBe(
        'Moyenne du plan · 2 mois clos'
      )
      // The month read is said by the band, no longer under the table.
      expect(
        wrapper.find('[data-testid="budget-actual-period"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('reads a single month untouched once one is picked', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await wrapper
        .find('[data-testid="budget-month-2026-06"]')
        .trigger('click')
      expect(foodRow(wrapper).text()).toMatch(/500/)
      expect(foodRow(wrapper).text()).not.toMatch(/350/)

      await wrapper
        .find('[data-testid="budget-month-2026-07"]')
        .trigger('click')
      expect(foodRow(wrapper).text()).toMatch(/200/)
      wrapper.unmount()
    })

    it('shows the running month, which the average can never reach', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await wrapper
        .find('[data-testid="budget-month-2026-08"]')
        .trigger('click')

      expect(foodRow(wrapper).text()).toMatch(/200/)
      expect(wrapper.get('[data-testid="budget-month-title"]').text()).toBe(
        'Ce mois-ci · août, au 20'
      )
      wrapper.unmount()
    })

    it('prorates the envelope on the running month only', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // A complete month is judged against the whole envelope.
      await wrapper
        .find('[data-testid="budget-month-2026-06"]')
        .trigger('click')
      expect(
        wrapper.find('[data-testid="budget-prorata-Alimentation"]').exists()
      ).toBe(false)

      // The running one gets its share to date: 300 × 20/31 ≈ 194.
      await wrapper
        .find('[data-testid="budget-month-2026-08"]')
        .trigger('click')
      expect(
        wrapper.find('[data-testid="budget-prorata-Alimentation"]').text()
      ).toMatch(/19[34]/)
      wrapper.unmount()
    })

    it('returns to the average when the month is deselected', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await wrapper
        .find('[data-testid="budget-month-2026-06"]')
        .trigger('click')
      expect(foodRow(wrapper).text()).toMatch(/500/)

      await wrapper
        .find('[data-testid="budget-month-average"]')
        .trigger('click')
      expect(foodRow(wrapper).text()).toMatch(/350/)
      wrapper.unmount()
    })

    it('isolates a month from « Mois lu » only — the chart just follows', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // A click on a bar no longer rewrites the page's reading.
      const chart = wrapper.findComponent({ name: 'MonthlyExpensesChart' })
      chart.vm.$emit('select-month', '2026-06')
      await flushPromises()
      expect(foodRow(wrapper).text()).toMatch(/200/)
      expect(foodRow(wrapper).text()).not.toMatch(/500/)

      await wrapper
        .find('[data-testid="budget-month-2026-06"]')
        .trigger('click')
      expect(foodRow(wrapper).text()).toMatch(/500/)
      wrapper.unmount()
    })

    describe('the chart before the envelopes, the grid folded under them', () => {
      const originalMatchMedia = window.matchMedia

      function stubWidth(belowMd: boolean): void {
        Object.defineProperty(window, 'matchMedia', {
          value: vi.fn(() => ({
            matches: belowMd,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          })),
          writable: true,
          configurable: true,
        })
      }

      afterEach(() => {
        Object.defineProperty(window, 'matchMedia', {
          value: originalMatchMedia,
          writable: true,
          configurable: true,
        })
      })

      const detailsOf = (w: ReturnType<typeof mount>, id: string) =>
        w.get(`[data-testid="${id}"]`).element as HTMLDetailsElement

      it('sets the chart in its card between the band and the envelopes, the grid last of the folded lines', async () => {
        const wrapper = mount(BudgetPage)
        await flushPromises()

        const folded = wrapper.get('[data-testid="budget-folded-lines"]')
        const ids = [...folded.element.children].map(el =>
          el.getAttribute('data-testid')
        )
        expect(ids.at(-1)).toBe('budget-matrix-details')
        expect(ids).not.toContain('budget-chart-details')
        const card = wrapper.get('[data-testid="budget-chart-card"]')
        expect(card.element.tagName).toBe('SECTION')
        expect(detailsOf(wrapper, 'budget-chart-details').tagName).toBe(
          'DETAILS'
        )
        expect(
          wrapper.get('[data-testid="budget-chart-toggle"]').text()
        ).toContain('Dépenses et enveloppe par mois')
        expect(
          wrapper.get('[data-testid="budget-matrix-toggle"]').text()
        ).toContain('Mois par mois')
        const follows = (a: Element, b: Element) =>
          (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !==
          0
        const band = wrapper.get('[data-testid="budget-month-band"]').element
        const table = wrapper.get('[data-testid="budget-table"]').element
        expect(follows(band, card.element)).toBe(true)
        expect(follows(card.element, table)).toBe(true)
        wrapper.unmount()
      })

      it('opens the chart on a desk and folds the grid', async () => {
        stubWidth(false)
        const wrapper = mount(BudgetPage)
        await flushPromises()

        expect(detailsOf(wrapper, 'budget-chart-details').open).toBe(true)
        expect(
          wrapper.findComponent({ name: 'MonthlyExpensesChart' }).exists()
        ).toBe(true)
        expect(detailsOf(wrapper, 'budget-matrix-details').open).toBe(false)
        // The grid is there, folded: the details hides it.
        expect(
          wrapper
            .get('[data-testid="budget-matrix-details"]')
            .find('[data-testid="budget-monthly-matrix"]')
            .exists()
        ).toBe(true)
        wrapper.unmount()
      })

      it('folds both below md, and draws the chart once opened', async () => {
        stubWidth(true)
        const wrapper = mount(BudgetPage)
        await flushPromises()

        const chart = detailsOf(wrapper, 'budget-chart-details')
        expect(chart.open).toBe(false)
        expect(detailsOf(wrapper, 'budget-matrix-details').open).toBe(false)
        expect(
          wrapper.findComponent({ name: 'MonthlyExpensesChart' }).exists()
        ).toBe(false)

        chart.open = true
        await wrapper
          .get('[data-testid="budget-chart-details"]')
          .trigger('toggle')
        expect(
          wrapper.findComponent({ name: 'MonthlyExpensesChart' }).exists()
        ).toBe(true)
        wrapper.unmount()
      })

      it('hands the chart the page’s month, read in UTC like the plan', async () => {
        // The last half hour of August in UTC: already September in Paris.
        vi.setSystemTime(new Date('2026-08-31T23:30:00Z'))
        const wrapper = mount(BudgetPage)
        await flushPromises()

        expect(
          wrapper.findComponent({ name: 'MonthlyExpensesChart' }).props()
            .currentMonth
        ).toBe('2026-08')
        wrapper.unmount()
      })

      it('hands the chart the comparison chosen in tracking, and keeps it out of edit mode', async () => {
        const wrapper = mount(BudgetPage)
        await flushPromises()

        const chartProps = () =>
          wrapper.findComponent({ name: 'MonthlyExpensesChart' }).props()
        expect(chartProps().planStartMonth).toBe('2026-06')
        expect(chartProps().comparisonStartMonth).toBeUndefined()

        // « Comparer avec » on the chart's card, without editing.
        const card = wrapper.get('[data-testid="budget-chart-card"]')
        await card.get('[data-testid="comparison-option-3m"]').trigger('click')
        await flushPromises()
        expect(chartProps().comparisonStartMonth).toBe('2026-03')
        expect(chartProps().comparisonEndMonth).toBe('2026-05')

        // In and out of edit mode: the choice stays.
        await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
        await wrapper
          .get('[data-testid="budget-cancel-button"]')
          .trigger('click')
        await flushPromises()
        expect(chartProps().comparisonStartMonth).toBe('2026-03')
        expect(
          card
            .get('[data-testid="comparison-option-3m"]')
            .attributes('aria-checked')
        ).toBe('true')

        // « Aucune » takes it off.
        await card
          .get('[data-testid="comparison-option-none"]')
          .trigger('click')
        await flushPromises()
        expect(chartProps().comparisonStartMonth).toBeUndefined()
        wrapper.unmount()
      })

      it('hands the chart the events of each month in « Tout » only', async () => {
        vi.mocked(api.getBudgetStatistics).mockResolvedValue({
          ...sampleStatistics,
          periodMonths: 7,
          monthLabels: [
            '2026-06',
            '2026-07',
            '2026-08',
            '2026-09',
            '2026-10',
            '2026-11',
            '2026-12',
          ],
          expensesByCategory: [
            {
              categoryId: 'cat-food',
              categoryName: 'Alimentation',
              categoryIcon: '🍽️',
              totalAmount: 900,
              transactionCount: 12,
              averagePerMonth: 128,
              monthlyAmounts: [500, 200, 200, 0, 0, 0, 0],
              // June held a 300 € holiday.
              everydayMonthlyAmounts: [200, 200, 200, 0, 0, 0, 0],
            },
          ],
        })
        const wrapper = mount(BudgetPage)
        await flushPromises()
        const chartProps = () =>
          wrapper.findComponent({ name: 'MonthlyExpensesChart' }).props()

        // « Vie courante »: the events are out of the columns.
        expect(chartProps().exceptionalTotals).toBeUndefined()

        await readAll(wrapper)
        expect(chartProps().exceptionalTotals).toEqual([300, 0, 0, 0, 0, 0, 0])
        expect(chartProps().monthlyTotals?.[0]).toBe(500)
        wrapper.unmount()
      })

      it('keeps the chart’s card for its selector on a plan with a single started month', async () => {
        vi.setSystemTime(new Date('2026-06-10T12:00:00Z'))
        const wrapper = mount(BudgetPage)
        await flushPromises()

        // One column is no chart, but « Comparer avec » can draw a second.
        expect(wrapper.find('[data-testid="budget-chart-card"]').exists()).toBe(
          true
        )
        expect(
          wrapper.find('[data-testid="comparison-selector"]').exists()
        ).toBe(true)
        expect(
          wrapper.findComponent({ name: 'MonthlyExpensesChart' }).exists()
        ).toBe(false)
        expect(
          wrapper.find('[data-testid="budget-chart-one-month"]').exists()
        ).toBe(true)
        expect(
          wrapper.find('[data-testid="budget-matrix-details"]').exists()
        ).toBe(false)
        wrapper.unmount()
      })
    })

    it('lays the plan out month by month, envelope beside spending', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const matrix = wrapper.find('[data-testid="budget-monthly-matrix"]')
      expect(matrix.exists()).toBe(true)
      expect(
        wrapper.find('[data-testid="matrix-cell-Alimentation-2026-06"]').text()
      ).toMatch(/500/)
      expect(
        wrapper.find('[data-testid="matrix-cell-Alimentation-2026-08"]').text()
      ).toMatch(/200/)
      // September has not started — it is not a column.
      expect(
        wrapper
          .find('[data-testid="matrix-cell-Alimentation-2026-09"]')
          .exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('shows the isolated month in the grid header without owning the choice', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const header = wrapper.find('[data-testid="matrix-header-2026-06"]')
      expect(header.element.tagName).not.toBe('BUTTON')
      await header.trigger('click')
      expect(foodRow(wrapper).text()).toMatch(/200/)
      expect(foodRow(wrapper).text()).not.toMatch(/500/)

      await wrapper
        .find('[data-testid="budget-month-2026-06"]')
        .trigger('click')
      expect(
        wrapper
          .find('[data-testid="matrix-header-2026-06"]')
          .attributes('aria-current')
      ).toBe('true')
      wrapper.unmount()
    })

    it('hides the grid on a plan with a single started month', async () => {
      vi.setSystemTime(new Date('2026-06-10T12:00:00Z'))
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="budget-monthly-matrix"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('reads the grid through the active breakdown mode', async () => {
      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        periodMonths: 7,
        monthLabels: months,
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 900,
            transactionCount: 12,
            averagePerMonth: 128,
            monthlyAmounts: [500, 200, 200, 0, 0, 0, 0],
            // June's 500 was mostly a one-off event.
            everydayMonthlyAmounts: [180, 200, 200, 0, 0, 0, 0],
          },
        ],
        incomeByCategory: [],
      })

      const wrapper = mount(BudgetPage)
      await flushPromises()

      const june = wrapper.find(
        '[data-testid="matrix-cell-Alimentation-2026-06"]'
      )
      expect(june.text()).toMatch(/180/)
      expect(june.text()).not.toMatch(/500/)
      wrapper.unmount()
    })

    it('leaves the error alone when a running plan’s figures fail to load', async () => {
      vi.mocked(api.getBudgetStatistics).mockRejectedValue(new Error('boom'))

      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(wrapper.get('[data-testid="budget-error"]').text()).toContain(
        'boom'
      )
      expect(wrapper.find('[data-testid="budget-month-band"]').exists()).toBe(
        false
      )
      expect(wrapper.text()).not.toContain('Le plan commence le')
      wrapper.unmount()
    })

    it('keeps the choice of reading when the month read has no event but another plan month has', async () => {
      // Read on 20 August, the running month by default: the event was June’s.
      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        periodMonths: 7,
        monthLabels: months,
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 900,
            transactionCount: 12,
            averagePerMonth: 128,
            monthlyAmounts: [500, 200, 200, 0, 0, 0, 0],
            everydayMonthlyAmounts: [180, 200, 200, 0, 0, 0, 0],
          },
        ],
        incomeByCategory: [],
      })

      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.get('[data-testid="budget-month-title"]').text()
      ).toContain('Ce mois-ci')
      await wrapper.get('[data-testid="reading-menu-button"]').trigger('click')
      expect(wrapper.find('[data-testid="breakdown-mode-real"]').exists()).toBe(
        true
      )
      wrapper.unmount()
    })

    it('names the isolated month in the band of the month', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await wrapper
        .find('[data-testid="budget-month-2026-06"]')
        .trigger('click')

      expect(wrapper.get('[data-testid="budget-month-title"]').text()).toBe(
        'Juin'
      )
      // And the figures follow the same month rather than the average.
      expect(
        wrapper
          .get('[data-testid="budget-month-value-spent"]')
          .text()
          .replace(/\s+/g, ' ')
      ).toBe('500 €')
      wrapper.unmount()
    })

    it('opens on « Ce mois-ci », above the table, in place of the old summary', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const band = wrapper.get('[data-testid="budget-month-band"]')
      expect(
        wrapper.findComponent({ name: 'BudgetSavingsSummary' }).exists()
      ).toBe(false)
      expect(wrapper.find('[data-testid="savings-summary"]').exists()).toBe(
        false
      )
      const table = wrapper.get('[data-testid="budget-table"]')
      expect(
        band.element.compareDocumentPosition(table.element) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
      // « Mois lu » lives in the band, not in the controls of the table.
      expect(band.find('[data-testid="budget-month-selector"]').exists()).toBe(
        true
      )
      expect(band.text()).toContain('Mois lu')
      // August, on its 20th: 200 € against 300 × 20/31 ≈ 194 € to date.
      expect(
        band
          .get('[data-testid="budget-month-value-spent"]')
          .text()
          .replace(/\s+/g, ' ')
      ).toBe('200 €')
      expect(band.get('[data-testid="budget-badge-remaining"]').text()).toBe(
        'pour 11 jours'
      )
      // « Moyenne du plan » stays on offer.
      expect(band.find('[data-testid="budget-month-average"]').exists()).toBe(
        true
      )
      wrapper.unmount()
    })

    it('brings the first envelope spent past into view', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      // June: 500 € on a 300 € envelope.
      await wrapper
        .find('[data-testid="budget-month-2026-06"]')
        .trigger('click')

      const row = document.getElementById('budget-row-cat-food')
      expect(row).not.toBeNull()
      const scroll = vi.fn()
      if (row) row.scrollIntoView = scroll
      expect(wrapper.get('[data-testid="budget-badge-envelopes"]').text()).toBe(
        'Alimentation'
      )
      await wrapper
        .get('[data-testid="budget-envelopes-link"]')
        .trigger('click')
      expect(scroll).toHaveBeenCalledTimes(1)
      wrapper.unmount()
    })

    it('keeps the user’s month across a refetch, and drops it on a plan switch', async () => {
      vi.mocked(api.getBudgetPlan).mockResolvedValue({
        ...planJunDec,
        id: 'plan-other',
      })
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await readAverage(wrapper)

      await wrapper.get('[data-testid="reading-menu-button"]').trigger('click')
      await wrapper
        .get('[data-testid="toggle-deduct-reimbursements"]')
        .trigger('click')
      await flushPromises()
      expect(
        wrapper
          .get('[data-testid="budget-month-average"]')
          .attributes('aria-checked')
      ).toBe('true')

      wrapper
        .findComponent({ name: 'BudgetPlansHistoryModal' })
        .vm.$emit('select', 'plan-other')
      await flushPromises()
      expect(
        wrapper
          .get('[data-testid="budget-month-2026-08"]')
          .attributes('aria-checked')
      ).toBe('true')
      wrapper.unmount()
    })
  })

  describe('everyday vs real tracking', () => {
    /**
     * May 2026 is fully elapsed, so "Réel à date" is shown. Alimentation is
     * budgeted 250 and spent 320, of which 120 belongs to a holiday: the
     * everyday reading (200) is under budget, the raw one (320) is over.
     */
    const statisticsWithEvent: BudgetStatisticsDto = {
      ...sampleStatistics,
      totalExceptionalExpenses: 120,
      expensesByCategory: [
        {
          ...sampleStatistics.expensesByCategory[0]!,
          monthlyAmounts: [320],
          everydayMonthlyAmounts: [200],
        },
        {
          ...sampleStatistics.expensesByCategory[1]!,
          monthlyAmounts: [100],
          everydayMonthlyAmounts: [100],
        },
      ],
    }

    beforeEach(() => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(samplePlan)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(statisticsWithEvent)
    })

    function foodRow(wrapper: ReturnType<typeof mount>) {
      return wrapper.get('[data-testid="budget-row-Alimentation"]')
    }

    it('does not flag an overrun caused by a one-off event', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // Everyday is the default: 200 spent against a 250 envelope.
      expect(foodRow(wrapper).text()).not.toContain('Dépassé')

      wrapper.unmount()
    })

    it('flags the same row as over once the mode includes events', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await readAll(wrapper)

      // 320 spent against a 250 envelope.
      expect(foodRow(wrapper).text()).toContain('Dépassé')

      wrapper.unmount()
    })

    it('keeps a category untouched by any event identical in both modes', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const before = wrapper
        .get('[data-testid="budget-row-Transport"]')
        .text()
        .replace(/\s+/g, ' ')

      await readAll(wrapper)

      const after = wrapper
        .get('[data-testid="budget-row-Transport"]')
        .text()
        .replace(/\s+/g, ' ')

      expect(after).toBe(before)

      wrapper.unmount()
    })

    it('keeps the exceptional share in the drill-down, in both modes', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The row says one figure; the events' share waits a click away.
      expect(
        wrapper.find('[data-testid="budget-exceptional-Alimentation"]').exists()
      ).toBe(false)
      await foodRow(wrapper).get('button').trigger('click')

      const chip = wrapper.get(
        '[data-testid="budget-exceptional-Alimentation"]'
      )
      expect(chip.text()).toContain('hors')
      expect(chip.text()).toMatch(/120/)

      await readAll(wrapper)

      expect(
        wrapper.get('[data-testid="budget-exceptional-Alimentation"]').text()
      ).toContain('dont')

      // Never on a category no event touched.
      await wrapper
        .get('[data-testid="budget-row-Transport"]')
        .get('button')
        .trigger('click')
      expect(
        wrapper.find('[data-testid="budget-exceptional-Transport"]').exists()
      ).toBe(false)

      wrapper.unmount()
    })

    it('stacks the events hatched on the drill-down chart in the real reading only', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const foodProps = () =>
        wrapper
          .findAllComponents({ name: 'BudgetCategoryRow' })
          .find(row => row.props('category').categoryName === 'Alimentation')
          ?.props()

      // « Vie courante »: the events are out of the figures, out of the chart.
      expect(foodProps()?.chartOverlay).toBeUndefined()
      expect(foodProps()?.chartData.values).toEqual([200])

      await readAll(wrapper)

      // « Tout »: the rest of the month, the events stacked on it.
      expect(foodProps()?.chartOverlay).toEqual({
        values: [120],
        label: 'événements',
      })
      expect(foodProps()?.chartData.values).toEqual([200])
      // Never on a category no event touched.
      expect(
        wrapper
          .findAllComponents({ name: 'BudgetCategoryRow' })
          .find(row => row.props('category').categoryName === 'Transport')
          ?.props('chartOverlay')
      ).toBeUndefined()

      wrapper.unmount()
    })

    it('offers the reading in the « Lecture » menu of the header, not in a band of the table', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The same menu as the dashboard's, saying the state on its button.
      const button = wrapper.get('[data-testid="reading-menu-button"]')
      expect(button.text()).toBe(
        'Lecture : vie courante · remboursements reçus déduits'
      )
      // No grey band, no chips of events above the table.
      expect(
        wrapper.find('[data-testid="budget-breakdown-mode"]').exists()
      ).toBe(false)
      expect(wrapper.find('[data-testid="budget-mode-real"]').exists()).toBe(
        false
      )
      expect(wrapper.find('[data-testid^="budget-event-"]').exists()).toBe(
        false
      )

      // « Tout » is written to the store, the one reading of every page.
      await readAll(wrapper)
      expect(filters.breakdownMode).toBe('real')
      expect(foodRow(wrapper).text()).toContain('Dépassé')

      wrapper.unmount()
    })

    it('opens on the reading the store keeps', async () => {
      filters.breakdownMode = 'real'

      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(foodRow(wrapper).text()).toContain('Dépassé')
      wrapper.unmount()
    })

    it('does not offer the choice of reading when no event touches the plan', async () => {
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)

      const wrapper = mount(BudgetPage)
      await flushPromises()

      const button = wrapper.get('[data-testid="reading-menu-button"]')
      expect(button.text()).toBe('Lecture : remboursements reçus déduits')
      await button.trigger('click')
      expect(wrapper.find('[data-testid="breakdown-mode-real"]').exists()).toBe(
        false
      )

      wrapper.unmount()
    })

    it('refetches the figures from the menu’s switches, kept in the store', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      vi.mocked(api.getBudgetStatistics).mockClear()

      await wrapper.get('[data-testid="reading-menu-button"]').trigger('click')
      await wrapper
        .get('[data-testid="toggle-deduct-reimbursements"]')
        .trigger('click')
      await flushPromises()

      expect(filters.deductReimbursements).toBe(false)
      expect(api.getBudgetStatistics).toHaveBeenLastCalledWith(
        expect.objectContaining({ deductReimbursements: false })
      )

      await wrapper
        .get('[data-testid="toggle-deduct-pending"]')
        .trigger('click')
      await flushPromises()
      expect(filters.deductPendingReimbursements).toBe(true)
      expect(api.getBudgetStatistics).toHaveBeenLastCalledWith(
        expect.objectContaining({ deductPendingReimbursements: true })
      )

      wrapper.unmount()
    })

    it('weighs the planned savings against the decided ones in the band, not the header', async () => {
      // « Ce mois-ci » reads a running plan: a finished one reads its review.
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-05-20T12:00:00Z'))
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...samplePlan,
        savingsTarget: 1900,
        referenceIncome: 2000,
        projectReserve: -200,
      })

      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The header no longer carries the equation.
      expect(
        wrapper.find('[data-testid="plan-project-reserve"]').exists()
      ).toBe(false)
      // 2 000 − 250 = 1 750 planned, 150 short of the 1 900 decided.
      const tile = wrapper.get('[data-testid="budget-tile-savings"]')
      expect(tile.text().replace(/\s+/g, ' ')).toContain(
        '1 750 € par mois prévus'
      )
      const badge = tile.get('[data-testid="budget-badge-savings"]')
      expect(badge.text().replace(/\s+/g, ' ')).toBe(
        '−150 € vs 1 900 € décidés'
      )
      expect(badge.attributes('data-tone')).toBe('over')

      wrapper.unmount()
    })

    it('says a plan created without a reference income, with the way to edit it', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-05-20T12:00:00Z'))
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="plan-project-reserve"]').exists()
      ).toBe(false)
      const tile = wrapper.get('[data-testid="budget-tile-savings"]')
      expect(tile.text()).toContain('Revenus de référence non renseignés')
      await tile.get('[data-testid="budget-savings-edit"]').trigger('click')
      expect(
        wrapper.find('[data-testid="budget-input-Alimentation"]').exists()
      ).toBe(true)
      // The way leads to the field: « Planification » carries it.
      expect(
        wrapper.find('[data-testid="budget-reference-income-input"]').exists()
      ).toBe(true)

      wrapper.unmount()
    })

    it('charges the projects against the plan reserve', async () => {
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue({
        ...samplePlan,
        savingsTarget: 400,
        referenceIncome: 2000,
        projectReserve: 1300,
      })
      vi.mocked(api.getTagBudgetSummary).mockResolvedValue({
        items: [
          {
            id: 'tag-trip',
            name: 'Vacances Italie',
            color: '#06b6d4',
            icon: null,
            eventStartDate: '2026-05-10',
            eventEndDate: '2026-05-14',
            budgetAmount: 1500,
            spent: 1259,
          },
        ],
        families: [],
        totalBudget: 1500,
        totalSpent: 1259,
      })

      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The window matches the plan, not the wider stats range.
      expect(api.getTagBudgetSummary).toHaveBeenCalledWith({
        startDate: samplePlan.startDate,
        endDate: samplePlan.endDate,
      })

      // 1 500 committed against 1 300 of reserve → 200 over.
      const remaining = wrapper
        .get('[data-testid="reserve-remaining"]')
        .text()
        .replace(/\s+/g, ' ')
      expect(remaining).toContain('dépassement')
      expect(remaining).toMatch(/200/)

      wrapper.unmount()
    })

    it('links a project chip to its analysis', async () => {
      vi.mocked(api.getTagBudgetSummary).mockResolvedValue({
        items: [
          {
            id: 'tag-trip',
            name: 'Vacances Italie',
            color: null,
            icon: null,
            eventStartDate: '2026-05-10',
            eventEndDate: '2026-05-14',
            budgetAmount: null,
            spent: 450,
          },
        ],
        families: [],
        totalBudget: 0,
        totalSpent: 450,
      })

      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The projects wait folded under the envelopes.
      expect(
        wrapper.find('[data-testid="project-Vacances Italie"]').exists()
      ).toBe(false)
      await wrapper
        .get('[data-testid="budget-projects-toggle"]')
        .trigger('click')
      const chip = wrapper.get('[data-testid="project-Vacances Italie"]')
      // A project with no envelope is shown as such, not as a zero.
      expect(chip.text()).toContain('sans enveloppe')

      await chip.trigger('click')
      expect(routerPush).toHaveBeenCalledWith('/tags/tag-trip')

      wrapper.unmount()
    })

    it('hides the projects line when nothing overlaps the plan', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="budget-projects-line"]').exists()
      ).toBe(false)

      wrapper.unmount()
    })

    it('lists the plan’s events in the projects line, the others left out', async () => {
      vi.mocked(api.getTags).mockResolvedValue([
        {
          id: 'tag-trip',
          name: 'Vacances Italie',
          color: '#06b6d4',
          isExceptional: true,
          eventStartDate: '2026-05-10',
          eventEndDate: '2026-05-14',
        },
        {
          id: 'tag-old',
          name: 'Noël 2025',
          color: null,
          isExceptional: true,
          eventStartDate: '2025-12-20',
          eventEndDate: '2025-12-26',
        },
        {
          id: 'tag-party',
          name: 'Soirée',
          color: null,
          isExceptional: true,
          eventStartDate: null,
          eventEndDate: null,
        },
        {
          id: 'tag-plain',
          name: 'Courses',
          color: null,
          isExceptional: false,
          eventStartDate: '2026-05-01',
          eventEndDate: '2026-05-02',
        },
      ] as Awaited<ReturnType<typeof api.getTags>>)

      const wrapper = mount(BudgetPage)
      await flushPromises()

      const line = wrapper.get('[data-testid="budget-projects-line"]')
      await line.get('[data-testid="budget-projects-toggle"]').trigger('click')
      expect(
        line
          .findAll('[data-testid^="project-event-"]')
          .map(el => el.attributes('data-testid'))
      ).toEqual(['project-event-Vacances Italie'])
      await line
        .get('[data-testid="project-event-Vacances Italie"]')
        .trigger('click')
      expect(routerPush).toHaveBeenCalledWith('/tags/tag-trip')

      wrapper.unmount()
    })

    it('omits the reserve line on a plan without an equation', async () => {
      vi.mocked(api.getTagBudgetSummary).mockResolvedValue({
        items: [
          {
            id: 'tag-trip',
            name: 'Vacances Italie',
            color: null,
            icon: null,
            eventStartDate: '2026-05-10',
            eventEndDate: '2026-05-14',
            budgetAmount: 1500,
            spent: 1259,
          },
        ],
        families: [],
        totalBudget: 1500,
        totalSpent: 1259,
      })

      const wrapper = mount(BudgetPage)
      await flushPromises()

      // The line still lists the project…
      expect(
        wrapper.find('[data-testid="budget-projects-line"]').exists()
      ).toBe(true)
      // …but there is no reserve to charge it against.
      expect(wrapper.find('[data-testid="reserve-remaining"]').exists()).toBe(
        false
      )
      expect(wrapper.get('[data-testid="projects-no-reserve"]').text()).toBe(
        'pas de réserve'
      )

      wrapper.unmount()
    })

    it('degrades to the raw series when the backend sent no split', async () => {
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(sampleStatistics)

      const wrapper = mount(BudgetPage)
      await flushPromises()

      // 320 shown, not 0 — the everyday mode must not read missing data.
      expect(foodRow(wrapper).text()).toMatch(/320/)

      wrapper.unmount()
    })
  })

  describe('links to the Transactions page', () => {
    const planJunDec: BudgetPlanDto = {
      ...samplePlan,
      id: 'plan-jun-dec',
      startDate: '2026-06-01',
      endDate: '2026-12-31',
      monthCount: 7,
      totalAmount: 300,
      entries: [
        {
          id: 'e1',
          categoryId: 'cat-food',
          categoryName: 'Alimentation',
          categoryIcon: '🍽️',
          amount: 300,
        },
      ],
    }

    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-08-20T12:00:00Z'))
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(planJunDec)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        periodMonths: 7,
        monthLabels: [
          '2026-06',
          '2026-07',
          '2026-08',
          '2026-09',
          '2026-10',
          '2026-11',
          '2026-12',
        ],
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 900,
            transactionCount: 12,
            averagePerMonth: 128,
            monthlyAmounts: [500, 200, 200, 0, 0, 0, 0],
          },
        ],
      })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('links the « Réel » figure to the month read, gross', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const link = wrapper.get(
        '[data-testid="budget-actual-link-Alimentation"]'
      )
      expect(
        JSON.parse(link.attributes('data-to') ?? '{}').query
      ).toMatchObject({
        category: 'cat-food',
        from: '2026-08-01',
        to: '2026-08-31',
        gross: '1',
      })
    })

    it('links the « Réel » figure to the plan so far on the average, gross', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await readAverage(wrapper)

      const link = wrapper.get(
        '[data-testid="budget-actual-link-Alimentation"]'
      )
      expect(JSON.parse(link.attributes('data-to') ?? '{}')).toEqual({
        path: '/transactions',
        query: {
          type: 'EXPENSE',
          category: 'cat-food',
          from: '2026-06-01',
          to: '2026-08-20',
          exceptional: 'exclude',
          label: 'Alimentation · plan',
          gross: '1',
        },
      })
      expect(link.attributes('aria-label')).toBe(
        'Voir les transactions de Alimentation · plan'
      )
    })

    it('keeps the historical figure in its column and its link in the drill-down', async () => {
      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        periodMonths: 6,
        monthLabels: [
          '2026-03',
          '2026-04',
          '2026-05',
          '2026-06',
          '2026-07',
          '2026-08',
        ],
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 1500,
            transactionCount: 20,
            averagePerMonth: 250,
            monthlyAmounts: [100, 100, 100, 500, 200, 200],
          },
        ],
      })
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // Tracking: no comparison chosen, no Historique column.
      const grid = () =>
        (
          wrapper.get('[data-testid="budget-table"]').element as HTMLElement
        ).style.getPropertyValue('--row-grid')
      expect(
        wrapper
          .get('[data-testid="comparison-option-none"]')
          .attributes('aria-checked')
      ).toBe('true')
      expect(grid()).toBe('1fr auto auto auto')
      expect(
        wrapper.get('[data-testid="budget-table-header"]').text()
      ).not.toContain('Historique')

      // Editing, « Comparer avec » sets the past the envelopes are set against.
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')
      wrapper
        .findComponent({ name: 'ComparisonSelector' })
        .vm.$emit('update:range', {
          startDate: '2026-03-01',
          endDate: '2026-05-31',
          startMonth: '2026-03',
          endMonth: '2026-05',
          label: 'Mars–Mai 2026',
          source: 'custom',
        })
      await flushPromises()

      const row = wrapper.get('[data-testid="budget-row-Alimentation"]')
      // Historique · envelope field · actual · months · link.
      expect(grid()).toBe('1fr auto auto auto auto auto')
      expect(
        wrapper.get('[data-testid="budget-table-header"]').text()
      ).toContain('Historique')
      expect(row.text()).toMatch(/100,00/)
      expect(
        wrapper
          .find('[data-testid="budget-historical-link-Alimentation"]')
          .exists()
      ).toBe(false)
      // The historical figure can be taken as the envelope.
      expect(
        wrapper
          .find('[data-testid="budget-take-historical-Alimentation"]')
          .exists()
      ).toBe(true)

      await row.get('button').trigger('click')
      const historical = JSON.parse(
        wrapper
          .get('[data-testid="budget-historical-link-Alimentation"]')
          .attributes('data-to') ?? '{}'
      )
      expect(historical.query).toMatchObject({
        from: '2026-03-01',
        to: '2026-05-31',
        label: 'Alimentation · Mars–Mai 2026',
      })
    })

    /**
     * Alimentation over June–August: 500 / 170 / 200, of which 320 € of
     * events in June, all on Courses; the lines add up to the category
     * month by month, in both readings.
     */
    const foodWithLines = {
      ...sampleStatistics,
      periodMonths: 7,
      monthLabels: ['2026-06', '2026-07', '2026-08'],
      expensesByCategory: [
        {
          categoryId: 'cat-food',
          categoryName: 'Alimentation',
          totalAmount: 900,
          transactionCount: 12,
          averagePerMonth: 128,
          monthlyAmounts: [500, 170, 200],
          everydayMonthlyAmounts: [180, 170, 200],
          subcategories: [
            {
              subcategoryId: 'sub-courses',
              subcategory: 'Courses',
              totalAmount: 800,
              transactionCount: 10,
              averagePerMonth: 114,
              monthlyAmounts: [450, 170, 180],
              monthlyCounts: [5, 3, 2],
              everydayMonthlyAmounts: [130, 170, 180],
              everydayMonthlyCounts: [4, 3, 2],
            },
            {
              subcategoryId: null,
              subcategory: '',
              totalAmount: 100,
              transactionCount: 2,
              averagePerMonth: 14,
              monthlyAmounts: [50, 0, 20],
              monthlyCounts: [1, 0, 1],
            },
          ],
        },
      ],
    }

    async function openFood(wrapper: ReturnType<typeof mount>) {
      await wrapper
        .get('[data-testid="budget-row-Alimentation"]')
        .find('button')
        .trigger('click')
    }

    const lineText = (
      wrapper: ReturnType<typeof mount>,
      what: 'amount' | 'count',
      line: string
    ) =>
      wrapper
        .get(`[data-testid="budget-subcategory-${what}-Alimentation-${line}"]`)
        .text()

    it('links each subcategory line to its rows over the month read, « none » included', async () => {
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(foodWithLines)
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await openFood(wrapper)

      // The running month, read by default.
      expect(
        wrapper.get('[data-testid="budget-subcategory-window"]').text()
      ).toBe('août 2026')
      const named = wrapper.get(
        '[data-testid="budget-subcategory-link-Alimentation-Courses"]'
      )
      expect(JSON.parse(named.attributes('data-to') ?? '{}')).toEqual({
        path: '/transactions',
        query: {
          type: 'EXPENSE',
          category: 'cat-food',
          subcategory: 'sub-courses',
          from: '2026-08-01',
          to: '2026-08-31',
          exceptional: 'exclude',
          label: 'Alimentation · Courses · août 2026',
          gross: '1',
        },
      })
      const none = wrapper.get(
        '[data-testid="budget-subcategory-link-Alimentation-none"]'
      )
      expect(
        JSON.parse(none.attributes('data-to') ?? '{}').query
      ).toMatchObject({
        subcategory: 'none',
        label: 'Alimentation · sans sous-catégorie · août 2026',
      })
    })

    it('reads the subcategory lines over the month read and in the reading, adding up to the category', async () => {
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(foodWithLines)
      const wrapper = mount(BudgetPage)
      await flushPromises()

      // June, « Vie courante » (the default): the events are out.
      await wrapper.get('[data-testid="budget-month-2026-06"]').trigger('click')
      await openFood(wrapper)
      expect(lineText(wrapper, 'amount', 'Courses')).toMatch(/130/)
      expect(lineText(wrapper, 'count', 'Courses')).toBe('4 tx')
      expect(lineText(wrapper, 'amount', 'none')).toMatch(/50/)
      // 130 + 50 = 180, the category's everyday June.

      // « Tout »: the events are back, 450 + 50 = 500.
      await readAll(wrapper)
      expect(lineText(wrapper, 'amount', 'Courses')).toMatch(/450/)
      expect(lineText(wrapper, 'count', 'Courses')).toBe('5 tx')

      // July: a line with nothing that month is left out.
      await wrapper.get('[data-testid="budget-month-2026-07"]').trigger('click')
      expect(lineText(wrapper, 'amount', 'Courses')).toMatch(/170/)
      expect(lineText(wrapper, 'count', 'Courses')).toBe('3 tx')
      expect(
        wrapper
          .find('[data-testid="budget-subcategory-amount-Alimentation-none"]')
          .exists()
      ).toBe(false)
      // One month: no « /mois ».
      expect(
        wrapper
          .find(
            '[data-testid="budget-subcategory-average-Alimentation-Courses"]'
          )
          .exists()
      ).toBe(false)

      // The plan's average: June and July, the complete months.
      await readAverage(wrapper)
      expect(
        wrapper.get('[data-testid="budget-subcategory-window"]').text()
      ).toBe('2 mois complets')
      expect(lineText(wrapper, 'amount', 'Courses')).toMatch(/620/)
      expect(lineText(wrapper, 'count', 'Courses')).toBe('8 tx')
      expect(
        wrapper
          .get(
            '[data-testid="budget-subcategory-average-Alimentation-Courses"]'
          )
          .text()
      ).toMatch(/310/)
    })

    it('in the real reading, counts everything; the events’ share opens them alone', async () => {
      vi.mocked(api.getBudgetStatistics).mockResolvedValue({
        ...sampleStatistics,
        periodMonths: 7,
        monthLabels: ['2026-06', '2026-07', '2026-08'],
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            totalAmount: 900,
            transactionCount: 12,
            averagePerMonth: 128,
            monthlyAmounts: [500, 200, 200],
            everydayMonthlyAmounts: [180, 200, 200],
          },
        ],
      })
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await readAverage(wrapper)
      await readAll(wrapper)
      await wrapper
        .get('[data-testid="budget-row-Alimentation"]')
        .get('button')
        .trigger('click')

      const actual = JSON.parse(
        wrapper
          .get('[data-testid="budget-actual-link-Alimentation"]')
          .attributes('data-to') ?? '{}'
      )
      expect(actual.query.exceptional).toBeUndefined()
      const events = JSON.parse(
        wrapper
          .get('[data-testid="budget-exceptional-link-Alimentation"]')
          .attributes('data-to') ?? '{}'
      )
      expect(events.query).toEqual({
        type: 'EXPENSE',
        category: 'cat-food',
        from: '2026-06-01',
        to: '2026-08-20',
        exceptional: 'only',
        label: 'Alimentation · événements · plan',
        gross: '1',
      })
    })

    it('opens a month from a bar of the expenses chart', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      wrapper
        .findComponent({ name: 'MonthlyExpensesChart' })
        .vm.$emit('select-month', '2026-07')

      expect(routerPush).toHaveBeenCalledWith({
        path: '/transactions',
        query: {
          type: 'EXPENSE',
          from: '2026-07-01',
          to: '2026-07-31',
          exceptional: 'exclude',
          label: 'Dépenses · juil. 2026',
          gross: '1',
        },
      })
    })

    it('opens a month from a bar of a category’s drill-down chart', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await wrapper
        .get('[data-testid="budget-row-Alimentation"] button')
        .trigger('click')

      wrapper
        .findComponent({ name: 'BudgetCategoryRow' })
        .vm.$emit('select-month', '2026-06')

      expect(routerPush).toHaveBeenCalledWith({
        path: '/transactions',
        query: {
          type: 'EXPENSE',
          category: 'cat-food',
          from: '2026-06-01',
          to: '2026-06-30',
          exceptional: 'exclude',
          label: 'Alimentation · juin 2026',
          gross: '1',
        },
      })
    })
  })

  describe('smoothed purchases', () => {
    /**
     * Plan April→June 2026, read on 15 June. A phone bought in March is
     * smoothed over 24 months: only its slices reach the plan, through a
     * category with nothing real in it. A fridge bought in May is smoothed
     * over 36: the real reading counts it whole in May, the everyday one a
     * slice. No event anywhere.
     */
    const planAprJun: BudgetPlanDto = {
      ...samplePlan,
      id: 'plan-apr-jun',
      name: 'Avr–Juin 2026',
      startDate: '2026-04-01',
      endDate: '2026-06-30',
      monthCount: 3,
      entries: [
        {
          id: 'e1',
          categoryId: 'cat-home',
          categoryName: 'Maison',
          categoryIcon: '🏠',
          amount: 250,
        },
      ],
    }

    const statistics: BudgetStatisticsDto = {
      ...sampleStatistics,
      periodMonths: 3,
      monthLabels: ['2026-04', '2026-05', '2026-06'],
      expensesByCategory: [
        {
          categoryId: 'cat-home',
          categoryName: 'Maison',
          categoryIcon: '🏠',
          totalAmount: 1400,
          transactionCount: 3,
          averagePerMonth: 466.67,
          exceptionalAmount: 0,
          everydayAmount: 266.66,
          monthlyAmounts: [200, 1200, 0],
          everydayMonthlyAmounts: [200, 33.33, 33.33],
          amortizedAmount: 66.66,
          amortizedMonthlyAmounts: [0, 33.33, 33.33],
        },
        {
          categoryId: 'cat-tech',
          categoryName: 'High-tech',
          categoryIcon: '📱',
          totalAmount: 0,
          transactionCount: 0,
          averagePerMonth: 0,
          exceptionalAmount: 0,
          everydayAmount: 162.51,
          monthlyAmounts: [0, 0, 0],
          everydayMonthlyAmounts: [54.17, 54.17, 54.17],
          amortizedAmount: 162.51,
          amortizedMonthlyAmounts: [54.17, 54.17, 54.17],
          subcategories: [
            {
              subcategoryId: 'sub-phone',
              subcategory: 'Téléphone',
              totalAmount: 0,
              transactionCount: 0,
              averagePerMonth: 0,
              everydayAmount: 162.51,
              everydayAveragePerMonth: 54.17,
              amortizedAmount: 162.51,
            },
          ],
        },
      ],
      amortizedPurchases: [
        {
          transactionId: 'tx-phone',
          description: 'Apple Store iPhone',
          date: '2026-03-10',
          months: 24,
          netAmount: 1300,
          monthlyAmount: 54.17,
          firstMonth: '2026-03',
          lastMonth: '2028-02',
          categoryId: 'cat-tech',
          subcategoryId: 'sub-phone',
          amountInPeriod: 162.51,
          sliceMonthsInPeriod: ['2026-04', '2026-05', '2026-06'],
          dateInPeriod: false,
        },
        {
          transactionId: 'tx-fridge',
          description: 'Darty frigo',
          date: '2026-05-05',
          months: 36,
          netAmount: 1200,
          monthlyAmount: 33.33,
          firstMonth: '2026-05',
          lastMonth: '2029-04',
          categoryId: 'cat-home',
          subcategoryId: null,
          amountInPeriod: 66.66,
          sliceMonthsInPeriod: ['2026-05', '2026-06'],
          dateInPeriod: true,
        },
      ],
    }

    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-06-15T12:00:00Z'))
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(planAprJun)
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(statistics)
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    const linkOf = (el: { attributes: (name: string) => string | undefined }) =>
      JSON.parse(el.attributes('data-to') ?? '{}') as {
        query: Record<string, string>
      }

    it('lists the purchases being smoothed, with their slice and what is left', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const section = wrapper.get('[data-testid="budget-amortized-line"]')
      expect(section.text()).toContain('Achats lissés en cours')
      // Folded on load: the list waits behind « Déplier ».
      expect(
        wrapper.find('[data-testid="budget-amortized-tx-phone"]').exists()
      ).toBe(false)
      await section
        .get('[data-testid="budget-amortized-toggle"]')
        .trigger('click')
      const phone = wrapper.get('[data-testid="budget-amortized-tx-phone"]')
      expect(phone.text()).toMatch(/54,17/)
      expect(phone.text()).toContain('21 mois restants')
      expect(
        linkOf(wrapper.get('[data-testid="budget-amortized-link-tx-phone"]'))
          .query
      ).toMatchObject({ ids: 'tx-phone' })
      wrapper.unmount()
    })

    it('folds the projects and the smoothed purchases under the envelopes, in that order', async () => {
      vi.mocked(api.getTagBudgetSummary).mockResolvedValue({
        items: [
          {
            id: 'tag-trip',
            name: 'Vacances Italie',
            color: null,
            icon: null,
            eventStartDate: '2026-05-10',
            eventEndDate: '2026-05-14',
            budgetAmount: 500,
            spent: 450,
          },
        ],
        families: [],
        totalBudget: 500,
        totalSpent: 450,
      })

      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(wrapper.text()).toContain('Les enveloppes')
      expect(
        wrapper.get('[data-testid="budget-envelopes-subtitle"]').text()
      ).toBe('Toutes les catégories du plan, les plus lourdes en tête')

      // The list, then Projets, then Achats lissés.
      const order = wrapper
        .findAll(
          '[data-testid="budget-table"], [data-testid="budget-projects-line"], [data-testid="budget-amortized-line"]'
        )
        .map(el => el.attributes('data-testid'))
      expect(order).toEqual([
        'budget-table',
        'budget-projects-line',
        'budget-amortized-line',
      ])
      // Both folded on load.
      expect(
        wrapper
          .findAll(
            '[data-testid="budget-projects-toggle"], [data-testid="budget-amortized-toggle"]'
          )
          .map(el => el.attributes('aria-expanded'))
      ).toEqual(['false', 'false'])
      // The coloured boxes are gone.
      expect(wrapper.find('[data-testid="budget-projects"]').exists()).toBe(
        false
      )
      expect(wrapper.find('[data-testid="budget-amortized"]').exists()).toBe(
        false
      )
      // Each row carries its anchor, for « Voir la ligne » and « À faire ».
      expect(
        wrapper.get('[data-testid="budget-row-Maison"]').attributes('id')
      ).toMatch(/^budget-row-cat-/)
      wrapper.unmount()
    })

    it('says the slices of a cell and links to their purchase, dated elsewhere', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const cell = wrapper.get('[data-testid="matrix-cell-High-tech-2026-04"]')
      expect(
        wrapper.get('[data-testid="matrix-amortized-High-tech-2026-04"]').text()
      ).toMatch(/dont 54,17\s€ lissés/)
      expect(linkOf(cell.get('a')).query).toMatchObject({
        category: 'cat-tech',
        from: '2026-04-01',
        to: '2026-04-30',
        exceptional: 'exclude',
        also: 'tx-phone',
      })
      wrapper.unmount()
    })

    it('reads a smoothed purchase as a slice, not as an event', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await readAverage(wrapper)

      // The slices are said in the drill-down, not on the row.
      expect(
        wrapper.find('[data-testid="budget-amortized-Maison"]').exists()
      ).toBe(false)
      await wrapper
        .get('[data-testid="budget-row-Maison"]')
        .get('button')
        .trigger('click')

      // The fridge's May is not « hors X € d'événements ».
      expect(
        wrapper.find('[data-testid="budget-exceptional-Maison"]').exists()
      ).toBe(false)
      expect(
        wrapper.get('[data-testid="budget-amortized-Maison"]').text()
        // May's slice over the two complete months.
      ).toMatch(/dont 16,67\s€ lissés/)
      // With the purchase behind the slices.
      expect(
        linkOf(wrapper.get('[data-testid="budget-amortized-row-link-Maison"]'))
          .query
      ).toMatchObject({ ids: 'tx-fridge' })
      // The reading is offered, in the menu, and says the totals are no
      // longer the cash; the table carries no note of its own.
      expect(
        wrapper.find('[data-testid="budget-everyday-amortized-note"]').exists()
      ).toBe(false)
      await wrapper.get('[data-testid="reading-menu-button"]').trigger('click')
      expect(
        wrapper.get('[data-testid="dashboard-amortized-note"]').text()
      ).toContain('ne correspond plus à l’argent sorti du compte')
      wrapper.unmount()
    })

    it('shows the real reading as it was: no carrier, no slice, no list', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await readAll(wrapper)

      expect(
        wrapper.find('[data-testid="budget-row-High-tech"]').exists()
      ).toBe(false)
      expect(
        wrapper.find('[data-testid="matrix-row-High-tech"]').exists()
      ).toBe(false)
      expect(
        wrapper.find('[data-testid="budget-amortized-line"]').exists()
      ).toBe(false)
      expect(wrapper.text()).not.toMatch(/dont [^€]*€ lissés/)
      expect(
        wrapper.get('[data-testid="matrix-cell-Maison-2026-05"]').text()
      ).toMatch(/1\s?200/)
      expect(
        linkOf(
          wrapper.get('[data-testid="matrix-cell-Maison-2026-05"]').get('a')
        ).query.also
      ).toBeUndefined()
      wrapper.unmount()
    })
  })

  describe('« À faire »', () => {
    /**
     * Plan June→Dec 2026, read on 20 August: Alimentation spends 350 € on
     * a 300 € envelope in August, Transport 60 € a month with none.
     */
    const months = [
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]
    const planJunDec: BudgetPlanDto = {
      ...samplePlan,
      id: 'plan-jun-dec',
      name: 'Juin–Déc 2026',
      startDate: '2026-06-01',
      endDate: '2026-12-31',
      monthCount: 7,
      totalAmount: 300,
      entries: [
        {
          id: 'e1',
          categoryId: 'cat-food',
          categoryName: 'Alimentation',
          categoryIcon: '🍽️',
          amount: 300,
        },
      ],
    }

    function statisticsWith(
      food: number[],
      transport: number[] | null
    ): BudgetStatisticsDto {
      return {
        ...sampleStatistics,
        periodMonths: 7,
        monthLabels: months,
        expensesByCategory: [
          {
            categoryId: 'cat-food',
            categoryName: 'Alimentation',
            categoryIcon: '🍽️',
            totalAmount: 0,
            transactionCount: 12,
            averagePerMonth: 0,
            monthlyAmounts: food,
          },
          ...(transport
            ? [
                {
                  categoryId: 'cat-transport',
                  categoryName: 'Transport',
                  categoryIcon: '🚗',
                  totalAmount: 0,
                  transactionCount: 4,
                  averagePerMonth: 0,
                  monthlyAmounts: transport,
                },
              ]
            : []),
        ],
        incomeByCategory: [
          {
            categoryId: 'cat-salary',
            categoryName: 'Salaire',
            totalAmount: 3000,
            transactionCount: 3,
            averagePerMonth: 1000,
            monthlyAmounts: [1000, 1000, 1000, 0, 0, 0, 0],
          },
        ],
      }
    }

    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-08-20T12:00:00Z'))
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(planJunDec)
      vi.mocked(api.getBudgetPlans).mockResolvedValue([])
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(
        statisticsWith([250, 280, 350, 0, 0, 0, 0], [80, 40, 10, 0, 0, 0, 0])
      )
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    const keysOf = (w: ReturnType<typeof mount>) =>
      w
        .findAll('[data-testid^="todo-item-"]')
        .map(a => a.attributes('data-testid'))

    it('sits at the foot of the page, after the envelopes, in the plan’s order', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const card = wrapper.get('[data-testid="todo-card"]')
      const band = wrapper.get('[data-testid="budget-month-band"]')
      const table = wrapper.get('[data-testid="budget-table"]')
      const folded = wrapper.get('[data-testid="budget-folded-lines"]')
      const follows = (a: Element, b: Element) =>
        (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      expect(follows(band.element, table.element)).toBe(true)
      expect(follows(table.element, card.element)).toBe(true)
      // After the folded lines too: the projects, the smoothed purchases,
      // the month-by-month grid.
      expect(follows(folded.element, card.element)).toBe(true)
      expect(folded.element.contains(card.element)).toBe(false)

      expect(keysOf(wrapper)).toEqual([
        'todo-item-envelope-cat-food',
        'todo-item-no-envelope-cat-transport',
      ])
      const envelope = wrapper.get(
        '[data-testid="todo-item-envelope-cat-food"]'
      )
      expect(envelope.text()).toMatch(/Alimentation : enveloppe dépassée de 50/)
      expect(JSON.parse(envelope.attributes('data-to') ?? '{}')).toEqual({
        hash: '#budget-row-cat-food',
      })
      const transport = wrapper.get(
        '[data-testid="todo-item-no-envelope-cat-transport"]'
      )
      // June and July, the complete months: (80 + 40) / 2.
      expect(transport.text()).toMatch(
        /Transport sans enveloppe · 60\s€ par mois/
      )
      expect(JSON.parse(transport.attributes('data-to') ?? '{}')).toEqual({
        path: '/budget',
        query: { edit: '1' },
        hash: '#budget-row-cat-transport',
      })
      wrapper.unmount()
    })

    it('renders nothing when nothing is to do', async () => {
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(
        statisticsWith([250, 280, 120, 0, 0, 0, 0], null)
      )
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(wrapper.find('[data-testid="budget-month-band"]').exists()).toBe(
        true
      )
      expect(wrapper.find('[data-testid="todo-card"]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('is not shown while the envelopes are being edited', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await wrapper.get('[data-testid="budget-edit-button"]').trigger('click')

      expect(wrapper.find('[data-testid="todo-card"]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('asks for the next plan when the one shown is over and none runs', async () => {
      vi.setSystemTime(new Date('2027-02-10T12:00:00Z'))
      vi.mocked(api.getBudgetPlans).mockResolvedValue([
        {
          id: planJunDec.id,
          name: planJunDec.name,
          startDate: planJunDec.startDate,
          endDate: planJunDec.endDate,
          monthCount: 7,
          totalAmount: 300,
          entryCount: 1,
          createdAt: planJunDec.createdAt,
        },
      ])
      const wrapper = mount(BudgetPage)
      await flushPromises()

      const line = wrapper.get('[data-testid="todo-item-no-current-plan"]')
      expect(line.text()).toContain('Aucun plan en cours : créer le suivant')
      expect(JSON.parse(line.attributes('data-to') ?? '{}')).toEqual({
        path: '/budget',
        query: { new: '1' },
      })
      wrapper.unmount()
    })

    /** The plan shown, then « Hiver 2027 », the next one already made. */
    const withNextPlan = () =>
      vi.mocked(api.getBudgetPlans).mockResolvedValue([
        {
          id: planJunDec.id,
          name: planJunDec.name,
          startDate: planJunDec.startDate,
          endDate: planJunDec.endDate,
          monthCount: 7,
          totalAmount: 300,
          entryCount: 1,
          createdAt: planJunDec.createdAt,
        },
        {
          id: 'plan-winter',
          name: 'Hiver 2027',
          startDate: '2027-03-01',
          endDate: '2027-05-31',
          monthCount: 3,
          totalAmount: 300,
          entryCount: 1,
          createdAt: planJunDec.createdAt,
        },
      ])

    it('does not ask to prepare the next plan once it exists', async () => {
      vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(
        statisticsWith([250, 280, 250, 250, 250, 250, 120], null)
      )
      withNextPlan()
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="todo-item-plan-ending"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('does not ask for a plan when the one shown is over and the next is made', async () => {
      vi.setSystemTime(new Date('2027-02-10T12:00:00Z'))
      withNextPlan()
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="todo-item-no-current-plan"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('enters edit mode on ?edit=1, then takes it off the URL', async () => {
      currentRoute.query = { edit: '1', from: 'todo' }
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="budget-input-Alimentation"]').exists()
      ).toBe(true)
      expect(routerReplace).toHaveBeenCalledWith({
        query: { from: 'todo' },
        hash: '',
      })
      wrapper.unmount()
    })

    it('opens « Nouveau budget » on ?new=1, then takes it off the URL', async () => {
      currentRoute.query = { new: '1' }
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(
        wrapper.findComponent({ name: 'NewBudgetPlanModal' }).props('open')
      ).toBe(true)
      expect(routerReplace).toHaveBeenCalledWith({ query: {}, hash: '' })
      wrapper.unmount()
    })

    it('keeps the month read in the URL, and opens on it', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()
      await wrapper.get('[data-testid="budget-month-2026-06"]').trigger('click')
      expect(routerReplace).toHaveBeenLastCalledWith({
        query: { month: '2026-06' },
        hash: '',
      })
      wrapper.unmount()

      currentRoute.query = { month: '2026-06' }
      const back = mount(BudgetPage)
      await flushPromises()
      expect(back.get('[data-testid="budget-month-title"]').text()).toBe('Juin')
    })

    it('opens the plan the URL names, and leaves it when « Budget » is pressed', async () => {
      const past = {
        ...samplePlan,
        id: 'plan-past',
        name: 'Hiver',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
      }
      vi.mocked(api.getBudgetPlan).mockResolvedValue(past)
      currentRoute.query = { plan: 'plan-past' }
      const wrapper = mount(BudgetPage)
      await flushPromises()
      expect(api.getBudgetPlan).toHaveBeenCalledWith('plan-past')
      expect(wrapper.text()).toContain('Hiver')

      liveRoute.query = {}
      await flushPromises()
      expect(wrapper.text()).not.toContain('Hiver')
    })

    it('falls back to today’s plan when the one the URL names is gone', async () => {
      vi.mocked(api.getBudgetPlan).mockRejectedValue(new Error('404'))
      currentRoute.query = { plan: 'plan-gone' }
      const wrapper = mount(BudgetPage)
      await flushPromises()
      expect(wrapper.find('[data-testid="budget-error"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="budget-table"]').exists()).toBe(true)
    })

    it('leads back to today’s plan from another one', async () => {
      vi.mocked(api.getBudgetPlans).mockResolvedValue([
        { ...planJunDec, entryCount: 1 },
      ])
      vi.mocked(api.getBudgetPlan).mockResolvedValueOnce({
        ...samplePlan,
        id: 'plan-past',
      })
      currentRoute.query = { plan: 'plan-past' }
      const wrapper = mount(BudgetPage)
      await flushPromises()
      vi.mocked(api.getBudgetPlan).mockResolvedValue(planJunDec)
      await wrapper.get('[data-testid="header-current-plan"]').trigger('click')
      await flushPromises()
      expect(api.getBudgetPlan).toHaveBeenLastCalledWith(planJunDec.id)
      expect(wrapper.find('[data-testid="header-current-plan"]').exists()).toBe(
        false
      )
    })

    it('reopens the rows left open, back from their transactions', async () => {
      window.history.replaceState(
        {
          budgetLeftAt: {
            rowId: 'budget-row-cat-food',
            top: 120,
            expanded: ['cat-food'],
          },
        },
        ''
      )
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()
      expect(
        wrapper
          .get('[data-testid="budget-row-Alimentation"] button')
          .attributes('aria-expanded')
      ).toBe('true')
    })

    it('leaves the URL alone when it carries no action', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(routerReplace).not.toHaveBeenCalled()
      expect(
        wrapper.find('[data-testid="budget-input-Alimentation"]').exists()
      ).toBe(false)
      wrapper.unmount()
    })

    it('follows a line on the page: edit mode, or the row brought into view', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      const row = document.getElementById('budget-row-cat-food')
      expect(row).not.toBeNull()
      const scroll = vi.fn()
      if (row) row.scrollIntoView = scroll
      liveRoute.hash = '#budget-row-cat-food'
      await flushPromises()
      expect(scroll).toHaveBeenCalledTimes(1)
      expect(routerReplace).toHaveBeenLastCalledWith({ query: {}, hash: '' })

      liveRoute.hash = ''
      liveRoute.query = { edit: '1' }
      await flushPromises()
      expect(
        wrapper.find('[data-testid="budget-input-Alimentation"]').exists()
      ).toBe(true)
      wrapper.unmount()
    })
  })

  describe('a finished plan (« Bilan du plan »)', () => {
    /**
     * « Printemps 2026 », January → March, read on 20 October: the plan is
     * over, no other runs. Alimentation spends past its envelope on
     * average, Transport holds.
     */
    const planSpring: BudgetPlanDto = {
      ...samplePlan,
      id: 'plan-spring',
      name: 'Printemps 2026',
      startDate: '2026-01-01',
      endDate: '2026-03-31',
      monthCount: 3,
      totalAmount: 350,
      projectReserve: 100,
      entries: [
        {
          id: 'e1',
          categoryId: 'cat-food',
          categoryName: 'Alimentation',
          categoryIcon: '🍽️',
          amount: 300,
        },
        {
          id: 'e2',
          categoryId: 'cat-transport',
          categoryName: 'Transport',
          categoryIcon: '🚗',
          amount: 50,
        },
      ],
    }

    const springStatistics: BudgetStatisticsDto = {
      ...sampleStatistics,
      periodMonths: 3,
      monthLabels: ['2026-01', '2026-02', '2026-03'],
      expensesByCategory: [
        {
          categoryId: 'cat-food',
          categoryName: 'Alimentation',
          categoryIcon: '🍽️',
          totalAmount: 1100,
          transactionCount: 12,
          averagePerMonth: 366.67,
          monthlyAmounts: [350, 400, 350],
        },
        {
          categoryId: 'cat-transport',
          categoryName: 'Transport',
          categoryIcon: '🚗',
          totalAmount: 120,
          transactionCount: 3,
          averagePerMonth: 40,
          monthlyAmounts: [40, 40, 40],
        },
      ],
      incomeByCategory: [
        {
          categoryId: 'cat-salary',
          categoryName: 'Salaire',
          totalAmount: 3000,
          transactionCount: 3,
          averagePerMonth: 1000,
          monthlyAmounts: [1000, 1000, 1000],
        },
      ],
    }

    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-10-20T12:00:00Z'))
      vi.mocked(api.getCurrentBudgetPlan).mockResolvedValue(planSpring)
      vi.mocked(api.getBudgetPlans).mockResolvedValue([])
      vi.mocked(api.getBudgetStatistics).mockResolvedValue(springStatistics)
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()

    it('reads the review in place of « Ce mois-ci », the whole plan by default', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(wrapper.find('[data-testid="budget-month-band"]').exists()).toBe(
        false
      )
      const band = wrapper.get('[data-testid="budget-review-band"]')
      expect(band.get('[data-testid="budget-review-title"]').text()).toBe(
        'Bilan du plan · Printemps 2026'
      )
      expect(
        band
          .get('[data-testid="budget-month-average"]')
          .attributes('aria-checked')
      ).toBe('true')
      // (390 + 440 + 390) / 3 ≈ 407 a month on 350 €.
      expect(
        flat(band.get('[data-testid="budget-month-value-spent"]').text())
      ).toBe('407 € par mois')
      // 1 000 − 407 ≈ 593 a month.
      expect(
        flat(band.get('[data-testid="budget-month-value-savings"]').text())
      ).toBe('593 € par mois')
      expect(
        flat(band.get('[data-testid="budget-month-value-envelopes"]').text())
      ).toBe('1 sur 2')
      expect(band.get('[data-testid="budget-badge-envelopes"]').text()).toBe(
        'Alimentation'
      )
      expect(
        flat(band.get('[data-testid="budget-month-value-projects"]').text())
      ).toBe('0 € sur 100 €')
      wrapper.unmount()
    })

    it('reads one of its months once chosen in « Mois lu »', async () => {
      const wrapper = mount(BudgetPage)
      await flushPromises()

      await wrapper.get('[data-testid="budget-month-2026-02"]').trigger('click')
      await flushPromises()

      const band = wrapper.get('[data-testid="budget-review-band"]')
      expect(
        flat(band.get('[data-testid="budget-month-value-spent"]').text())
      ).toBe('440 €')
      expect(
        band
          .get('[data-testid="budget-month-2026-02"]')
          .attributes('aria-checked')
      ).toBe('true')
      // « À faire » still says the plan's average, not the month read.
      expect(
        wrapper
          .find('[data-testid="todo-item-envelopes-over-average"]')
          .exists()
      ).toBe(true)
      wrapper.unmount()
    })

    it('asks for the next plan, then names the envelopes over on average', async () => {
      const wrapper = mount(BudgetPage, { attachTo: document.body })
      await flushPromises()

      expect(
        wrapper
          .findAll('[data-testid^="todo-item-"]')
          .map(a => a.attributes('data-testid'))
      ).toEqual([
        'todo-item-no-current-plan',
        'todo-item-envelopes-over-average',
      ])
      const line = wrapper.get(
        '[data-testid="todo-item-envelopes-over-average"]'
      )
      expect(line.text()).toContain(
        'Une enveloppe dépassée en moyenne : Alimentation'
      )
      expect(JSON.parse(line.attributes('data-to') ?? '{}')).toEqual({
        hash: '#budget-envelopes-title',
      })

      // The anchor is the list's title: followed, it comes into view.
      const title = document.getElementById('budget-envelopes-title')
      expect(title).not.toBeNull()
      const scroll = vi.fn()
      if (title) title.scrollIntoView = scroll
      liveRoute.hash = '#budget-envelopes-title'
      await flushPromises()
      expect(scroll).toHaveBeenCalledTimes(1)
      wrapper.unmount()
    })

    it('keeps « Ce mois-ci » while the plan runs', async () => {
      vi.setSystemTime(new Date('2026-02-15T12:00:00Z'))
      const wrapper = mount(BudgetPage)
      await flushPromises()

      expect(wrapper.find('[data-testid="budget-month-band"]').exists()).toBe(
        true
      )
      expect(wrapper.find('[data-testid="budget-review-band"]').exists()).toBe(
        false
      )
      wrapper.unmount()
    })
  })
})
