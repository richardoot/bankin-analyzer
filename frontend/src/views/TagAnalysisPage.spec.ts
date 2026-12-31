import { describe, it, expect, vi, beforeEach } from 'vitest'
import { reactive } from 'vue'
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import TagAnalysisPage from './TagAnalysisPage.vue'
import { api } from '@/lib/api'
import type {
  TagAnalysisDto,
  TagFamilyAnalysisDto,
  TagFamilyAnalysisTagDto,
  TransactionDto,
} from '@/lib/api'
import { nth } from '@/test/nth'

vi.mock('vue3-apexcharts/core', () => ({
  default: {
    name: 'VueApexCharts',
    props: ['type', 'height', 'options', 'series'],
    template: '<div class="apexcharts-mock"></div>',
  },
}))

const routerPush = vi.hoisted(() => vi.fn())
const route = reactive({ params: { id: 'tag-1' } })
vi.mock('vue-router', async importOriginal => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => route,
  useRouter: () => ({ push: routerPush }),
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

vi.mock('@/lib/api', () => ({
  api: {
    getTagAnalysis: vi.fn(),
    getTransactions: vi.fn(),
    detachTagFromTransaction: vi.fn(),
    attachTagToTransactions: vi.fn(),
    getTagFamilyAnalysis: vi.fn(),
    getTagFamilies: vi.fn(),
    updateTag: vi.fn(),
  },
}))

/** formatCurrency uses narrow no-break spaces; normalise before matching. */
const norm = (text: string) => text.replace(/\s+/g, ' ')

const baseTag = {
  id: 'tag-1',
  name: 'Vacances Italie',
  color: '#06b6d4',
  icon: null,
  isExceptional: true,
  eventStartDate: '2025-12-10',
  eventEndDate: '2025-12-14',
  budgetAmount: null,
  family: null,
}

const analysisWithBaseline: TagAnalysisDto = {
  tag: baseTag,
  totalExpenses: 1259,
  totalIncome: 50,
  net: -1209,
  transactionCount: 5,
  firstDate: '2025-12-03T00:00:00.000Z',
  lastDate: '2025-12-13T00:00:00.000Z',
  byCategory: [
    {
      categoryId: 'c-travel',
      categoryName: 'Voyages',
      categoryIcon: '✈️',
      type: 'EXPENSE',
      amount: 1163,
      transactionCount: 4,
      baselineAmount: 0,
      surplusAmount: 1163,
    },
    {
      categoryId: 'c-resto',
      categoryName: 'Restaurants',
      categoryIcon: '🍽️',
      type: 'EXPENSE',
      amount: 96,
      transactionCount: 1,
      baselineAmount: 25.83,
      surplusAmount: 70.17,
    },
    {
      categoryId: 'c-remb',
      categoryName: 'Remboursement',
      categoryIcon: null,
      type: 'INCOME',
      amount: 50,
      transactionCount: 1,
    },
  ],
  byMonth: [{ month: '2025-12', expenses: 1259, income: 50 }],
  baseline: {
    startDate: '2025-06-01',
    endDate: '2025-12-09',
    everydayDays: 192,
    eventDays: 5,
  },
  totalSurplus: 1233.17,
}

const transactions: TransactionDto[] = [
  {
    id: 'tx-1',
    date: '2025-12-03T00:00:00.000Z',
    description: "Billets d'avion Rome",
    amount: -428,
    type: 'EXPENSE',
    accountId: 'acc-1',
    account: 'Compte Courant',
    categoryName: 'Voyages',
    isPointed: false,
    createdAt: '2025-12-03T00:00:00.000Z',
  },
]

function mockAnalysis(analysis: TagAnalysisDto): void {
  vi.mocked(api.getTagAnalysis).mockResolvedValue(analysis)
  vi.mocked(api.getTransactions).mockResolvedValue({
    data: transactions,
    meta: {
      total: 1,
      page: 1,
      limit: 100,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  })
}

const noRows = {
  data: [],
  meta: {
    total: 0,
    page: 1,
    limit: 100,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  },
}

async function mountPage() {
  const wrapper = mount(TagAnalysisPage, {
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
  return wrapper
}

describe('TagAnalysisPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('links the tag to its family’s page', async () => {
    mockAnalysis({
      ...analysisWithBaseline,
      tag: {
        ...baseTag,
        family: { id: 'fam-1', name: 'Voyages', color: null },
      },
    })
    const wrapper = await mountPage()

    const link = wrapper
      .findAllComponents(RouterLinkStub)
      .find(s => s.attributes('data-testid') === 'tag-family-link')
    expect(link?.props('to')).toEqual({
      name: 'tag-family',
      params: { id: 'fam-1' },
    })
    expect(link?.text()).toBe('Famille Voyages')
  })

  it('names no family when the tag has none', async () => {
    mockAnalysis(analysisWithBaseline)
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="tag-family-link"]').exists()).toBe(false)
  })

  it('offers a retry when the analysis fails to load', async () => {
    vi.mocked(api.getTagAnalysis).mockRejectedValueOnce(new Error('boom'))
    vi.mocked(api.getTransactions).mockResolvedValue({
      data: [],
      meta: {
        total: 0,
        page: 1,
        limit: 100,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    })

    const wrapper = await mountPage()
    expect(wrapper.find('[data-testid="tag-analysis-error"]').exists()).toBe(
      true
    )

    mockAnalysis(analysisWithBaseline)
    await wrapper.find('[data-testid="tag-analysis-retry"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="tag-analysis-error"]').exists()).toBe(
      false
    )
    expect(wrapper.text()).toContain('Surcoût réel')
  })

  it('answers what the event cost first, with its own dates', async () => {
    mockAnalysis(analysisWithBaseline)
    const wrapper = await mountPage()

    const cost = norm(wrapper.get('[data-testid="tag-cost"]').text())
    expect(cost).toMatch(/^Coût de l'événement ?1 259,00 €/)
    expect(cost).toContain('5 opérations · 251,80 € par jour sur 5 jours')
    expect(cost).toContain('Revenus rattachés 50,00 €')
    // The event's window, not the days its rows were paid.
    expect(norm(wrapper.get('[data-testid="tag-event-dates"]').text())).toBe(
      '10 déc. 2025 – 14 déc. 2025'
    )
  })

  it('says of an event under way that its cost still moves', async () => {
    mockAnalysis({
      ...analysisWithBaseline,
      tag: { ...baseTag, eventEndDate: '2999-01-01' },
    })
    expect((await mountPage()).text()).toContain('Coût à ce jour')
  })

  it('offers the next step, not four zeros, while nothing is attached', async () => {
    mockAnalysis({
      ...analysisWithBaseline,
      transactionCount: 0,
      totalExpenses: 0,
    })
    vi.mocked(api.getTransactions).mockResolvedValue(noRows)
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="tag-cost"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="tag-empty"]').text()).toContain(
      'Rattacher des opérations'
    )
  })

  it('compares the event with its previous edition and its family', async () => {
    const edition = (id: string, name: string, start: string, spent: number) =>
      ({ id, name, eventStartDate: start, spent }) as TagFamilyAnalysisTagDto
    vi.mocked(api.getTagFamilyAnalysis).mockResolvedValue({
      family: { id: 'fam-1', name: 'Voyages' },
      tags: [
        edition('tag-1', 'Vacances Italie 2025', '2025-12-10', 1259),
        edition('old', 'Vacances Italie 2023', '2023-12-10', 900),
        edition('last', 'Vacances Italie 2024', '2024-12-10', 1000),
        edition('other', 'Ski 2025', '2025-02-10', 300),
      ],
      comparison: { editionCount: 4, averageSpent: 864.75 },
    } as TagFamilyAnalysisDto)
    mockAnalysis({
      ...analysisWithBaseline,
      tag: {
        ...baseTag,
        name: 'Vacances Italie 2025',
        family: { id: 'fam-1', name: 'Voyages', color: null },
      },
    })
    const wrapper = await mountPage()

    const text = norm(wrapper.get('[data-testid="tag-comparison"]').text())
    expect(text).toContain('Vacances Italie 2024')
    expect(text).toContain('Celle-ci a coûté 259,00 € de plus')
    expect(text).toContain('de la famille Voyages coûte 864,75 €')
  })

  it('reads the other event when the route changes tag', async () => {
    mockAnalysis(analysisWithBaseline)
    await mountPage()
    route.params.id = 'tag-2'
    await flushPromises()
    expect(api.getTagAnalysis).toHaveBeenLastCalledWith('tag-2')
    route.params.id = 'tag-1'
  })

  it('opens the form to add the missing dates', async () => {
    mockAnalysis({
      ...analysisWithBaseline,
      tag: { ...baseTag, eventStartDate: null, eventEndDate: null },
      baseline: null,
      totalSurplus: null,
    })
    vi.mocked(api.getTagFamilies).mockResolvedValue([])
    const wrapper = mount(TagAnalysisPage, {
      global: { stubs: { RouterLink: RouterLinkStub, Teleport: true } },
    })
    await flushPromises()

    await wrapper.get('[data-testid="tag-add-dates"]').trigger('click')

    expect(wrapper.find('[data-testid="edit-tag-event-start"]').exists()).toBe(
      true
    )
  })

  describe('real surplus', () => {
    it('shows the surplus, the reference spend and the reference window', async () => {
      mockAnalysis(analysisWithBaseline)

      const text = norm((await mountPage()).text())

      expect(text).toContain('Surcoût réel')
      expect(text).toContain('1 233,17 €')
      // Spent vs what an ordinary 5-day stretch would have cost (0 + 25,83).
      expect(text).toContain('1 259,00 €')
      expect(text).toContain('25,83 €')
      expect(text).toContain('5 jours')
      // Reference window, formatted in French.
      expect(text).toContain('01/06/2025')
      expect(text).toContain('09/12/2025')
      expect(text).toContain('192 jours')
    })

    it('lists the baseline and the surplus for each expense category', async () => {
      mockAnalysis(analysisWithBaseline)

      const wrapper = await mountPage()
      const rows = wrapper.findAll('tbody tr')

      expect(rows).toHaveLength(3)

      const travel = norm(rows[0]?.text() ?? '')
      expect(travel).toContain('Voyages')
      expect(travel).toContain('1 163,00 €')
      expect(travel).toContain('+1 163,00 €')

      const resto = norm(rows[1]?.text() ?? '')
      expect(resto).toContain('Restaurants')
      expect(resto).toContain('25,83 €')
      expect(resto).toContain('+70,17 €')
    })

    it('leaves the baseline cells empty for income rows', async () => {
      mockAnalysis(analysisWithBaseline)

      const wrapper = await mountPage()
      const incomeCells =
        nth(wrapper.findAll('tbody tr'), 2)?.findAll('td') ?? []

      // Catégorie | Dépensé | En temps normal | Surcoût
      expect(incomeCells).toHaveLength(4)
      expect(incomeCells[2]?.text()).toBe('—')
      expect(incomeCells[3]?.text()).toBe('—')
    })

    it('renders a negative surplus without a plus sign', async () => {
      mockAnalysis({
        ...analysisWithBaseline,
        byCategory: [
          {
            categoryId: 'c-food',
            categoryName: 'Alimentation',
            categoryIcon: null,
            type: 'EXPENSE',
            amount: 80,
            transactionCount: 2,
            baselineAmount: 210,
            surplusAmount: -130,
          },
        ],
        totalSurplus: -130,
      })

      const text = norm((await mountPage()).text())

      expect(text).toContain('-130,00 €')
      expect(text).not.toContain('+-130')
    })

    it('discloses that fixed charges understate the surplus', async () => {
      mockAnalysis(analysisWithBaseline)

      const text = norm((await mountPage()).text())

      expect(text).toContain('sous-estimé')
    })
  })

  describe('additive events (no period declared)', () => {
    const additive: TagAnalysisDto = {
      ...analysisWithBaseline,
      tag: { ...baseTag, eventStartDate: null, eventEndDate: null },
      byCategory: analysisWithBaseline.byCategory.map(c => ({
        categoryId: c.categoryId,
        categoryName: c.categoryName,
        categoryIcon: c.categoryIcon,
        type: c.type,
        amount: c.amount,
        transactionCount: c.transactionCount,
      })),
      baseline: null,
      totalSurplus: null,
    }

    it('hides the surplus banner and invites declaring a period', async () => {
      mockAnalysis(additive)

      const text = norm((await mountPage()).text())

      expect(text).not.toContain('Surcoût réel')
      expect(text).toContain("Indiquez les dates de l'événement")
    })

    it('drops the baseline columns entirely', async () => {
      mockAnalysis(additive)

      const wrapper = await mountPage()

      const headers = wrapper.findAll('thead th').map(h => h.text())
      expect(headers).toEqual(['Catégorie', 'Dépensé'])
      expect(nth(wrapper.findAll('tbody tr'), 0)?.findAll('td')).toHaveLength(2)
    })

    it('still shows the amounts spent', async () => {
      mockAnalysis(additive)

      const text = norm((await mountPage()).text())

      expect(text).toContain('1 163,00 €')
      expect(text).toContain('Voyages')
    })
  })

  describe('detaching a transaction', () => {
    it('removes the row and refreshes the aggregates', async () => {
      mockAnalysis(analysisWithBaseline)
      vi.mocked(api.detachTagFromTransaction).mockResolvedValue(undefined)

      const wrapper = await mountPage()
      expect(
        wrapper.findAll('button[aria-label^="Retirer l\'étiquette"]')
      ).toHaveLength(1)
      vi.mocked(api.getTransactions).mockResolvedValue(noRows)

      await wrapper
        .get('button[aria-label^="Retirer l\'étiquette"]')
        .trigger('click')
      await flushPromises()

      expect(api.detachTagFromTransaction).toHaveBeenCalledWith('tag-1', 'tx-1')
      // The analysis is refetched so totals and charts stay in sync.
      expect(api.getTagAnalysis).toHaveBeenCalledTimes(2)
      expect(
        wrapper.findAll('button[aria-label^="Retirer l\'étiquette"]')
      ).toHaveLength(0)
    })

    it('puts the row back when the removal was a mistake', async () => {
      mockAnalysis(analysisWithBaseline)
      vi.mocked(api.detachTagFromTransaction).mockResolvedValue(undefined)
      vi.mocked(api.attachTagToTransactions).mockResolvedValue({ attached: 1 })
      const wrapper = await mountPage()
      await wrapper
        .get('button[aria-label^="Retirer l\'étiquette"]')
        .trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="tag-detached"]').text()).toContain(
        "« Billets d'avion Rome » ne compte plus dans"
      )

      await wrapper.get('[data-testid="tag-detached-undo"]').trigger('click')
      await flushPromises()

      expect(api.attachTagToTransactions).toHaveBeenCalledWith('tag-1', [
        'tx-1',
      ])
      expect(wrapper.find('[data-testid="tag-detached"]').exists()).toBe(false)
      expect(
        wrapper.findAll('button[aria-label^="Retirer l\'étiquette"]')
      ).toHaveLength(1)
    })

    it('keeps the row when the call fails', async () => {
      mockAnalysis(analysisWithBaseline)
      vi.mocked(api.detachTagFromTransaction).mockRejectedValue(
        new Error('boom')
      )

      const wrapper = await mountPage()
      await wrapper
        .get('button[aria-label^="Retirer l\'étiquette"]')
        .trigger('click')
      await flushPromises()

      expect(wrapper.text()).toContain("Billets d'avion Rome")
      expect(mockToast.error).toHaveBeenCalled()
    })
  })
})

describe('TagAnalysisPage — project envelope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const withEnvelope = (budgetAmount: number | null): TagAnalysisDto => ({
    ...analysisWithBaseline,
    tag: { ...baseTag, budgetAmount },
  })

  it('weighs the spend against the envelope', async () => {
    mockAnalysis(withEnvelope(1500))

    const wrapper = await mountPage()
    const block = wrapper.get('[data-testid="tag-envelope"]')
    const text = norm(block.text())

    // 1 259 spent of a 1 500 envelope → 241 left.
    expect(text).toContain('241,00 €')
    expect(text).toContain('Reste')
    expect(text).toContain('1 500,00 €')
  })

  it('flags an overrun rather than capping the bar', async () => {
    mockAnalysis(withEnvelope(1000))

    const wrapper = await mountPage()
    const text = norm(wrapper.get('[data-testid="tag-envelope"]').text())

    expect(text).toContain('Dépassement')
    expect(text).toContain('259,00 €')
  })

  it('hides the block when no envelope was declared', async () => {
    mockAnalysis(withEnvelope(null))

    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="tag-envelope"]').exists()).toBe(false)
  })

  it('keeps the period nudge out of the way when a surplus exists', async () => {
    // Regression: the envelope block sits between the surplus banner and the
    // nudge, so the nudge must not chain off it.
    mockAnalysis(withEnvelope(1500))

    const text = norm((await mountPage()).text())

    expect(text).toContain('Surcoût réel')
    expect(text).not.toContain("Indiquez les dates de l'événement")
  })

  describe('links to the Transactions page', () => {
    it('links every category row to the tag’s rows in it, the unfiled ones as a word', async () => {
      mockAnalysis({
        ...analysisWithBaseline,
        byCategory: [
          {
            categoryId: 'cat-resto',
            categoryName: 'Restaurant',
            categoryIcon: null,
            type: 'EXPENSE',
            amount: 300,
            transactionCount: 3,
          },
          {
            categoryId: null,
            categoryName: 'Sans catégorie',
            categoryIcon: null,
            type: 'EXPENSE',
            amount: 12,
            transactionCount: 1,
          },
        ],
      })
      const wrapper = await mountPage()

      const stubs = wrapper.findAllComponents(RouterLinkStub)
      const byTestId = (id: string) =>
        stubs.find(s => s.attributes('data-testid') === id)?.props('to')
      expect(byTestId('tag-category-link-Restaurant')).toEqual({
        path: '/transactions',
        query: {
          type: 'EXPENSE',
          category: 'cat-resto',
          tag: 'tag-1',
          label: 'Vacances Italie · Restaurant',
          gross: '1',
        },
      })
      expect(byTestId('tag-category-link-Sans catégorie')).toMatchObject({
        query: { category: 'none', tag: 'tag-1' },
      })
      expect(byTestId('tag-all-transactions-link')).toEqual({
        path: '/transactions',
        query: { tag: 'tag-1', label: 'Vacances Italie' },
      })
    })

    it('opens a month from a bar of the monthly chart', async () => {
      mockAnalysis({
        ...analysisWithBaseline,
        byMonth: [
          { month: '2026-07', expenses: 100, income: 0 },
          { month: '2026-08', expenses: 200, income: 0 },
        ],
      })
      const wrapper = await mountPage()

      wrapper
        .findComponent({ name: 'MonthlyBarChart' })
        .vm.$emit('select-month', '2026-08')

      expect(routerPush).toHaveBeenCalledWith({
        path: '/transactions',
        query: {
          tag: 'tag-1',
          from: '2026-08-01',
          to: '2026-08-31',
          label: 'Vacances Italie · août 2026',
          gross: '1',
        },
      })
    })
  })
})
