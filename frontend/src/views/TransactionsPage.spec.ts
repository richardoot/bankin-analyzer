import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { createRouter, createWebHistory } from 'vue-router'
import { setActivePinia, createPinia } from 'pinia'
import {
  isTabBarSuppressed,
  resetMobileNavigation,
} from '@/composables/useMobileNavigation'
import TransactionsPage from './TransactionsPage.vue'

// Mock the API
vi.mock('@/lib/api', () => ({
  api: {
    getTransactions: vi.fn(),
    getCategories: vi.fn(),
    getSubcategories: vi.fn(),
    getReimbursements: vi.fn(),
    getAccounts: vi.fn(),
    getPersons: vi.fn(),
    updateTransaction: vi.fn(),
    bulkUpdateTransactions: vi.fn(),
    getSettlement: vi.fn(),
    deleteSettlement: vi.fn(),
    getTags: vi.fn(),
    getTagFamilies: vi.fn(),
    attachTagToTransactions: vi.fn(),
    detachTagFromTransaction: vi.fn(),
    markTransactionRecurring: vi.fn(),
    getRecurrences: vi.fn(),
    linkTransactionToRecurrence: vi.fn(),
    unlinkTransactionFromRecurrence: vi.fn(),
    deleteReimbursement: vi.fn(),
  },
  recurrenceFilterKey: (r: { amountBucket: number; merchantKey: string }) =>
    `${r.amountBucket}:${r.merchantKey}`,
}))

// Mock the toast composable — capture calls for assertions
const mockToast = {
  toasts: { value: [] },
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  remove: vi.fn(),
}
vi.mock('@/composables/useToast', () => ({
  useToast: () => mockToast,
}))

// Mock the formatters
vi.mock('@/lib/formatters', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/formatters')>()),
  formatCurrency: (v: number) => `${v.toFixed(2)} €`,
}))

import { api } from '@/lib/api'
import type { TransactionDto } from '@/lib/api'
import type { VueWrapper } from '@vue/test-utils'
import { nth } from '@/test/nth'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: { template: '<div>Home</div>' },
    },
    {
      path: '/transactions',
      name: 'transactions',
      component: TransactionsPage,
    },
  ],
})

const makeTx = (overrides: Partial<TransactionDto> = {}): TransactionDto => ({
  id: 'tx-1',
  date: '2026-01-15',
  description: 'Cafe',
  amount: -3.5,
  type: 'EXPENSE',
  accountId: 'acc-1',
  account: 'Checking',
  isPointed: false,
  categoryId: 'cat-1',
  categoryName: 'Alimentation',
  categoryIcon: null,
  subcategory: null,
  subcategoryId: null,
  subcategoryName: null,
  note: null,
  createdAt: '2026-01-15T10:00:00.000Z',
  ...overrides,
})

const defaultPaginationMeta = {
  total: 1,
  page: 1,
  limit: 50,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
}

// The router is shared across tests and the page now reacts to its query:
// a page left mounted by an earlier test would answer this one's links.
enableAutoUnmount(afterEach)

describe('TransactionsPage — optimistic updates', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  const setupDefaultMocks = (txList: TransactionDto[] = [makeTx()]) => {
    vi.mocked(api.getTransactions).mockResolvedValue({
      data: txList,
      meta: defaultPaginationMeta,
    })
    vi.mocked(api.getCategories).mockResolvedValue([
      {
        id: 'cat-1',
        name: 'Alimentation',
        type: 'EXPENSE',
        icon: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'cat-2',
        name: 'Transport',
        type: 'EXPENSE',
        icon: '🚗',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    vi.mocked(api.getSubcategories).mockResolvedValue([
      {
        id: 'sub-1',
        categoryId: 'cat-1',
        name: 'Courses',
        icon: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'sub-2',
        categoryId: 'cat-1',
        name: 'Restaurant',
        icon: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'sub-3',
        categoryId: 'cat-2',
        name: 'Essence',
        icon: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    vi.mocked(api.getReimbursements).mockResolvedValue([])
    vi.mocked(api.getAccounts).mockResolvedValue([])
    vi.mocked(api.getPersons).mockResolvedValue([])
    vi.mocked(api.getTags).mockResolvedValue([])
  }

  const mountPage = () => mountWith()

  const mountWith = async (
    txList?: TransactionDto[],
    {
      query = {},
      total,
    }: { query?: Record<string, string>; total?: number } = {}
  ) => {
    setupDefaultMocks(txList)
    if (total !== undefined)
      vi.mocked(api.getTransactions).mockResolvedValue({
        data: txList ?? [makeTx()],
        meta: {
          ...defaultPaginationMeta,
          total,
          totalPages: Math.ceil(total / 20),
        },
      })
    // The page mirrors its filters into the URL and lets a URL override
    // localStorage; the shared test router must not leak one test's query
    // into the next mount.
    await router.replace({ query })
    const wrapper = mount(TransactionsPage, {
      global: {
        plugins: [router],
        stubs: {
          Teleport: true,
          CategorySubcategoryModal: true,
          TransactionReimbursementModal: true,
          BulkCategoryModal: true,
          SettlementDetailModal: true,
        },
      },
    })
    await flushPromises()
    return wrapper
  }

  describe('a line of a subscription', () => {
    it('narrows the list to its series from its badge', async () => {
      setupDefaultMocks()
      const listed = await vi.mocked(api.getTransactions)()
      const [first, ...others] = listed.data
      if (!first) throw new Error('the default mocks list transactions')
      const recurringLine = {
        ...first,
        recurrence: {
          status: 'ACTIVE' as const,
          period: 'MONTHLY' as const,
          merchantKey: 'com netflix',
          amountBucket: 15,
          label: 'CB Netflix.com',
          name: 'Netflix',
          linked: false,
        },
      }
      vi.mocked(api.getTransactions).mockResolvedValue({
        ...listed,
        data: [recurringLine, ...others],
      })
      await router.replace({ query: {} })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      await wrapper.find('[data-testid="recurrence-badge"]').trigger('click')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ recurrence: '15:com netflix' })
      )
      expect(wrapper.text()).toContain('Charge récurrente : Netflix')
    })
  })

  describe('following an expense as a subscription', () => {
    it('asks for the rhythm, then records it', async () => {
      vi.mocked(api.markTransactionRecurring).mockResolvedValue(
        {} as Awaited<ReturnType<typeof api.markTransactionRecurring>>
      )
      vi.mocked(api.getRecurrences).mockResolvedValue({
        recurrences: [],
      } as unknown as Awaited<ReturnType<typeof api.getRecurrences>>)
      const wrapper = await mountPage()

      await wrapper.find('[data-testid="mark-recurring"]').trigger('click')
      await flushPromises()
      await wrapper
        .find('[data-testid="mark-recurring-confirm"]')
        .trigger('click')
      await flushPromises()

      expect(api.markTransactionRecurring).toHaveBeenCalledWith({
        transactionId: expect.any(String),
        period: 'YEARLY',
      })
      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringContaining('suivi comme abonnement')
      )
      expect(
        wrapper.find('[data-testid="mark-recurring-confirm"]').exists()
      ).toBe(false)
    })

    it('names the series as it was chosen, even once its key has moved', async () => {
      vi.mocked(api.getRecurrences).mockResolvedValue({
        recurrences: [
          {
            merchantKey: 'assurance habitation',
            amountBucket: 25,
            name: 'Assurance Habitation',
            amount: 12.25,
            period: 'MONTHLY',
            status: 'ACTIVE',
            categoryId: null,
          },
        ],
      } as unknown as Awaited<ReturnType<typeof api.getRecurrences>>)
      // The attached line's price became the series' own.
      vi.mocked(api.linkTransactionToRecurrence).mockResolvedValue({
        recurrences: [],
      } as unknown as Awaited<
        ReturnType<typeof api.linkTransactionToRecurrence>
      >)
      const wrapper = await mountPage()

      await wrapper.find('[data-testid="mark-recurring"]').trigger('click')
      await flushPromises()
      await wrapper.find('[data-testid="mode-link"]').trigger('click')
      await wrapper
        .find('[data-testid="target-25:assurance habitation"]')
        .setValue(true)
      await wrapper
        .find('[data-testid="mark-recurring-confirm"]')
        .trigger('click')
      await flushPromises()

      expect(mockToast.success).toHaveBeenCalledWith(
        'Rattaché à « Assurance Habitation »'
      )
    })
  })

  describe('smoothing an expense over several months', () => {
    it('asks for a duration, then records it and badges the line', async () => {
      const wrapper = await mountPage()
      vi.mocked(api.updateTransaction).mockResolvedValue(
        makeTx({ amortizationMonths: 24 })
      )

      await wrapper.find('[data-testid="open-amortization"]').trigger('click')
      await flushPromises()
      await wrapper
        .find('[data-testid="amortization-confirm"]')
        .trigger('click')
      await flushPromises()

      expect(api.updateTransaction).toHaveBeenCalledWith('tx-1', {
        amortizationMonths: 24,
      })
      expect(mockToast.success).toHaveBeenCalledWith(
        '« Cafe » étalé sur 24 mois'
      )
      expect(wrapper.find('[data-testid="amortization-modal"]').exists()).toBe(
        false
      )
      expect(
        wrapper.find('[data-testid="amortization-badge"]').text()
      ).toContain('Lissé · 24 mois')
    })

    it('keeps the dialog open on the server refusal, its message shown', async () => {
      const wrapper = await mountPage()
      vi.mocked(api.updateTransaction).mockRejectedValue(
        new Error('Refusé : une raison du serveur')
      )

      await wrapper.find('[data-testid="open-amortization"]').trigger('click')
      await flushPromises()
      await wrapper
        .find('[data-testid="amortization-confirm"]')
        .trigger('click')
      await flushPromises()

      expect(
        wrapper.find('[data-testid="amortization-error"]').text()
      ).toContain('Refusé : une raison du serveur')
      expect(mockToast.success).not.toHaveBeenCalled()
    })

    it('refuses up front a line carrying an exceptional tag, naming it', async () => {
      setupDefaultMocks([
        makeTx({
          tags: [{ id: 'tag-1', name: 'Japon', color: null, icon: null }],
        }),
      ])
      vi.mocked(api.getTags).mockResolvedValue([
        { id: 'tag-1', name: 'Japon', isExceptional: true },
      ] as Awaited<ReturnType<typeof api.getTags>>)
      await router.replace({ query: {} })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      await wrapper.find('[data-testid="open-amortization"]').trigger('click')
      await flushPromises()

      expect(
        wrapper.find('[data-testid="amortization-blocked"]').text()
      ).toContain('« Japon »')
      expect(
        wrapper.find('[data-testid="amortization-confirm"]').exists()
      ).toBe(false)
    })
  })

  describe('the lines of one recurring charge', () => {
    it('reads the series from the URL, names it in a chip, and asks for its lines', async () => {
      setupDefaultMocks()
      await router.replace({
        query: { recurrence: '15:com netflix', recurrenceLabel: 'CB Netflix' },
      })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(api.getTransactions).toHaveBeenCalledWith(
        expect.objectContaining({ recurrence: '15:com netflix' })
      )
      expect(wrapper.text()).toContain('Charge récurrente : CB Netflix')
      expect(router.currentRoute.value.query.recurrence).toBe('15:com netflix')
    })
  })

  describe('the rows of one tag family', () => {
    it('reads the family from the URL, names it in a chip, and asks for its rows', async () => {
      setupDefaultMocks()
      vi.mocked(api.getTagFamilies).mockResolvedValue([
        {
          id: 'fam-1',
          name: 'Voyages',
          color: '#22c55e',
          icon: null,
          annualBudget: null,
          tagCount: 2,
          createdAt: '',
          updatedAt: '',
        },
      ])
      await router.replace({ query: { family: 'fam-1' } })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(api.getTransactions).toHaveBeenCalledWith(
        expect.objectContaining({ tagFamilyId: 'fam-1' })
      )
      expect(wrapper.text()).toContain('Famille : Voyages')
      expect(router.currentRoute.value.query.family).toBe('fam-1')
    })
  })

  describe('initial loading', () => {
    it('should fetch transactions, categories, and reimbursements on mount', async () => {
      await mountPage()

      expect(api.getTransactions).toHaveBeenCalled()
      expect(api.getCategories).toHaveBeenCalled()
      expect(api.getReimbursements).toHaveBeenCalled()
    })

    it('should display transaction data after loading', async () => {
      const wrapper = await mountPage()
      expect(wrapper.text()).toContain('Cafe')
    })

    it('offers both ways in to someone who has no transaction yet', async () => {
      vi.mocked(api.getTransactions).mockResolvedValueOnce({
        data: [],
        meta: { ...defaultPaginationMeta, total: 0 },
      })
      const wrapper = await mountPage()

      const bank = wrapper.find('[data-testid="empty-state-connect-bank"]')
      const csv = wrapper.find('[data-testid="empty-state-import-csv"]')
      expect(bank.attributes('href')).toBe('/settings/accounts')
      expect(csv.attributes('href')).toBe('/import')
    })

    it('keeps the last list under the error and retries on demand', async () => {
      const wrapper = await mountPage()

      vi.mocked(api.getTransactions).mockRejectedValueOnce(
        new Error('Impossible de charger les transactions')
      )
      await wrapper.find('[data-testid="sort-by-date"]').trigger('click')
      await flushPromises()

      expect(
        wrapper.find('[data-testid="transactions-error"]').text()
      ).toContain('Impossible de charger les transactions')
      expect(wrapper.text()).toContain('Cafe')

      await wrapper.find('[data-testid="transactions-retry"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="transactions-error"]').exists()).toBe(
        false
      )
      expect(wrapper.text()).toContain('Cafe')
    })
  })

  describe('filter labels', () => {
    it('names every filter list with the caption drawn above it', async () => {
      const wrapper = await mountPage()
      const captions = {
        'transactions-type-filter': 'Type',
        'transactions-category-filter': 'Catégorie',
        'transactions-subcategory-filter': 'Sous-catégorie',
        'transactions-account-filter': 'Compte',
        'transactions-tag-filter': 'Étiquette',
        'transactions-exceptional-filter': 'Événements',
        'transactions-nature-filter': 'Nature',
        'transactions-rhythm-filter': 'Rythme',
      }
      for (const [testId, caption] of Object.entries(captions)) {
        const id = wrapper.get(`[data-testid="${testId}"]`).attributes('id')
        expect(wrapper.get(`label[for="${id}"]`).text()).toBe(caption)
      }
    })

    it('folds the secondary filters, and counts the active ones', async () => {
      const wrapper = await mountPage()
      const more = wrapper.get('[data-testid="filter-disclosure-more"]')
      for (const folded of ['tag', 'nature', 'rhythm', 'amount-min'])
        expect(
          more.find(`[data-testid="transactions-${folded}-filter"]`).exists()
        ).toBe(true)
      // The everyday filters, and the only sort a tablet has, stay out.
      for (const kept of ['type-filter', 'start-date-filter', 'sort-choice'])
        expect(more.find(`[data-testid="transactions-${kept}"]`).exists()).toBe(
          false
        )

      const count = '[data-testid="filter-disclosure-more-count"]'
      expect(wrapper.find(count).exists()).toBe(false)
      await wrapper
        .get('[data-testid="transactions-nature-filter"]')
        .setValue('PLEASURE')
      await wrapper
        .get('[data-testid="transactions-type-filter"]')
        .setValue('EXPENSE')
      expect(wrapper.get(count).text()).toBe('1')
    })
  })

  describe('togglePointed', () => {
    it('should update UI immediately and call API with inverted isPointed', async () => {
      // API never resolves so we can inspect intermediate state
      let resolveApi!: (value: TransactionDto) => void
      vi.mocked(api.updateTransaction).mockReturnValue(
        new Promise(r => {
          resolveApi = r
        })
      )

      const wrapper = await mountPage()

      // Find the pointed toggle button via its title attribute
      const pointBtn = wrapper.find('button[title="Pointer"]')
      expect(pointBtn.exists()).toBe(true)
      await pointBtn.trigger('click')

      // API should be called with inverted value
      expect(api.updateTransaction).toHaveBeenCalledWith('tx-1', {
        isPointed: true,
      })

      // While API is pending, the button should already reflect the new state
      // (title changes from "Pointer" to "Dépointer")
      expect(wrapper.find('button[title="Dépointer"]').exists()).toBe(true)

      // Now resolve API
      resolveApi(makeTx({ isPointed: true }))
      await flushPromises()

      // State should remain pointed
      expect(wrapper.find('button[title="Dépointer"]').exists()).toBe(true)
    })

    it('should rollback to original state and show error toast on API failure', async () => {
      vi.mocked(api.updateTransaction).mockRejectedValue(
        new Error('Network error')
      )

      const wrapper = await mountPage()

      const pointBtn = wrapper.find('button[title="Pointer"]')
      expect(pointBtn.exists()).toBe(true)
      await pointBtn.trigger('click')
      await flushPromises()

      // Should rollback: button should be back to "Pointer" (unpointed)
      expect(wrapper.find('button[title="Pointer"]').exists()).toBe(true)

      // Should show error toast
      expect(mockToast.error).toHaveBeenCalledWith(
        'Échec de la mise à jour du pointage'
      )
    })

    it('should not show error toast on API success', async () => {
      vi.mocked(api.updateTransaction).mockResolvedValue(
        makeTx({ isPointed: true })
      )

      const wrapper = await mountPage()

      const pointBtn = wrapper.find('button[title="Pointer"]')
      await pointBtn.trigger('click')
      await flushPromises()

      expect(mockToast.error).not.toHaveBeenCalled()
    })
  })

  describe('saveNote', () => {
    const editNote = async (wrapper: VueWrapper, text: string) => {
      await wrapper
        .get('[data-testid="row-grid"] button[title="Ajouter une note"]')
        .trigger('click')
      const field = wrapper.get(
        '[data-testid="row-grid"] input[aria-label="Note de la transaction"]'
      )
      await field.setValue(text)
      await field.trigger('keyup', { key: 'Enter' })
    }

    it('closes the editor and shows the note before the API responds', async () => {
      vi.mocked(api.updateTransaction).mockReturnValue(new Promise(() => {}))
      const wrapper = await mountPage()

      await editNote(wrapper, 'Ma nouvelle note')

      expect(api.updateTransaction).toHaveBeenCalledWith('tx-1', {
        note: 'Ma nouvelle note',
      })
      expect(
        wrapper.find('input[aria-label="Note de la transaction"]').exists()
      ).toBe(false)
      expect(wrapper.get('[data-testid="row-grid"]').text()).toContain(
        'Ma nouvelle note'
      )
    })

    it('puts the old note back and says so when the API fails', async () => {
      vi.mocked(api.updateTransaction).mockRejectedValue(
        new Error('Server error')
      )
      const wrapper = await mountPage()

      await editNote(wrapper, 'Bad note')
      await flushPromises()

      expect(mockToast.error).toHaveBeenCalledWith(
        'Échec de la mise à jour de la note'
      )
      expect(wrapper.text()).not.toContain('Bad note')
    })

    it('does not call the API when the note has not changed', async () => {
      const wrapper = await mountPage()
      await editNote(wrapper, '')
      await flushPromises()
      expect(api.updateTransaction).not.toHaveBeenCalled()
    })

    it('sends an emptied note, so that it really goes away', async () => {
      setupDefaultMocks()
      vi.mocked(api.updateTransaction).mockResolvedValue(makeTx({ note: '' }))
      const wrapper = await mountWith([makeTx({ note: 'à effacer' })])

      await wrapper
        .get('[data-testid="row-grid"] button[title="à effacer"]')
        .trigger('click')
      const field = wrapper.get(
        '[data-testid="row-grid"] input[aria-label="Note de la transaction"]'
      )
      await field.setValue('')
      await field.trigger('keyup', { key: 'Enter' })
      await flushPromises()

      expect(api.updateTransaction).toHaveBeenCalledWith('tx-1', { note: '' })
      expect(wrapper.text()).not.toContain('à effacer')
    })
  })

  /** What the last confirmation offers to take back. */
  const lastAction = () => {
    const action = mockToast.success.mock.lastCall?.[1] as
      { label: string; run: () => void } | undefined
    if (!action) throw new Error('the last confirmation offers nothing')
    return action
  }

  describe('filing a transaction', () => {
    const dialog = (wrapper: VueWrapper) =>
      wrapper.getComponent({ name: 'CategorySubcategoryModal' })
    const unfiled = (id: string) =>
      makeTx({ id, description: id, categoryId: null, categoryName: undefined })
    const answerAsAsked = () =>
      vi.mocked(api.updateTransaction).mockImplementation(async (id, data) => ({
        ...unfiled(id),
        ...data,
        categoryName: data.categoryId ? 'Alimentation' : undefined,
      }))

    it('says where it went and takes it back on demand', async () => {
      const wrapper = await mountWith([unfiled('a')])
      answerAsAsked()
      await wrapper.get('[data-testid="row-card"]').trigger('click')
      expect(dialog(wrapper).props('operation')).toMatchObject({ id: 'a' })

      dialog(wrapper).vm.$emit('select', 'cat-1', 'sub-1')
      await flushPromises()

      expect(dialog(wrapper).props('isOpen')).toBe(false)
      expect(mockToast.success).toHaveBeenCalledWith(
        '« a » classée dans Alimentation › Courses',
        expect.objectContaining({ label: 'Annuler' })
      )

      lastAction().run()
      await flushPromises()
      expect(api.updateTransaction).toHaveBeenLastCalledWith('a', {
        categoryId: null,
        subcategoryId: null,
      })
      expect(wrapper.get('[data-testid="row-grid"]').text()).toContain(
        'Sans catégorie'
      )
    })

    it('puts the line back and offers nothing to undo when the server refuses', async () => {
      const wrapper = await mountWith([unfiled('a')])
      vi.mocked(api.updateTransaction).mockRejectedValue(new Error('non'))
      await wrapper.get('[data-testid="row-card"]').trigger('click')
      dialog(wrapper).vm.$emit('select', 'cat-1', null)
      await flushPromises()

      expect(mockToast.success).not.toHaveBeenCalled()
      expect(mockToast.error).toHaveBeenCalledWith(
        "« a » n'a pas pu être classée"
      )
      expect(wrapper.get('[data-testid="row-grid"]').text()).toContain(
        'Sans catégorie'
      )
    })

    it('files the unfiled lines of the page one after the other', async () => {
      const wrapper = await mountWith([
        unfiled('a'),
        makeTx({ id: 'filed' }),
        unfiled('b'),
        unfiled('c'),
      ])
      answerAsAsked()
      const strip = () => wrapper.get('[data-testid="filing-run-strip"]')
      expect(strip().text()).toContain('3 opérations sans catégorie')

      await wrapper.get('[data-testid="filing-run-start"]').trigger('click')
      expect(dialog(wrapper).props('run')).toEqual({ position: 1, total: 3 })

      dialog(wrapper).vm.$emit('select', 'cat-1', null)
      await flushPromises()
      // Open still, on the next unfiled one; no toast over the dialog.
      expect(dialog(wrapper).props('isOpen')).toBe(true)
      expect(dialog(wrapper).props('operation')).toMatchObject({ id: 'b' })
      expect(mockToast.success).not.toHaveBeenCalled()

      // Back on the first: it shows how it was just filed.
      dialog(wrapper).vm.$emit('previous')
      await flushPromises()
      expect(dialog(wrapper).props('operation')).toMatchObject({
        id: 'a',
        categoryId: 'cat-1',
      })
      dialog(wrapper).vm.$emit('skip')
      dialog(wrapper).vm.$emit('skip')
      await flushPromises()
      expect(dialog(wrapper).props('operation')).toMatchObject({ id: 'c' })
      dialog(wrapper).vm.$emit('select', 'cat-1', null)
      await flushPromises()

      expect(dialog(wrapper).props('isOpen')).toBe(false)
      expect(mockToast.success).toHaveBeenCalledWith('2 opérations classées')
      expect(strip().text()).toContain('1 opération sans catégorie')
    })

    it('offers no run for a single unfiled line', async () => {
      const wrapper = await mountWith([unfiled('a'), makeTx({ id: 'b' })])
      expect(wrapper.find('[data-testid="filing-run-strip"]').exists()).toBe(
        false
      )
    })
  })

  describe('a line edited out of the filter', () => {
    const page = (ids: string[]) => ids.map(id => makeTx({ id }))
    const pointFirst = async (wrapper: VueWrapper) => {
      vi.mocked(api.updateTransaction).mockResolvedValue(
        makeTx({ id: 'a', isPointed: true })
      )
      await wrapper
        .get('[data-testid="row-grid"] button[title="Pointer"]')
        .trigger('click')
      await flushPromises()
    }

    it('stays in place, leaves the count, and goes on demand', async () => {
      const wrapper = await mountWith(page(['a', 'b']), {
        query: { notPointed: '1' },
        total: 2,
      })
      await pointFirst(wrapper)

      expect(wrapper.findAll('[data-testid="row-grid"]')).toHaveLength(2)
      expect(
        wrapper.get('[data-testid="transactions-filter-area"]').text()
      ).toContain('1 résultat')
      expect(
        wrapper.get('[data-testid="transactions-departed"]').text()
      ).toContain('1 ligne traitée ne correspond plus aux filtres')

      vi.mocked(api.getTransactions).mockClear()
      await wrapper
        .get('[data-testid="transactions-departed-drop"]')
        .trigger('click')
      await flushPromises()
      expect(api.getTransactions).toHaveBeenCalledOnce()
      expect(
        wrapper.find('[data-testid="transactions-departed"]').exists()
      ).toBe(false)
    })

    it('says nothing when no filter reads what changed', async () => {
      const wrapper = await mountWith(page(['a', 'b']))
      await pointFirst(wrapper)
      expect(
        wrapper.find('[data-testid="transactions-departed"]').exists()
      ).toBe(false)
    })

    it('reloads the page before turning it, so no line is skipped', async () => {
      const wrapper = await mountWith(page(['a', 'b']), {
        query: { notPointed: '1' },
        total: 60,
      })
      await pointFirst(wrapper)
      vi.mocked(api.getTransactions).mockClear()

      const next = () =>
        wrapper.get('[data-testid="pagination-next"]').trigger('click')
      await next()
      await flushPromises()
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1 })
      )
      expect(mockToast.info).toHaveBeenCalledOnce()

      await next()
      await flushPromises()
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 })
      )
    })

    it('comes back to the last page when the one asked for is gone', async () => {
      setupDefaultMocks()
      vi.mocked(api.getTransactions).mockImplementation(async params => ({
        data: params?.page === 3 ? [] : page(['a']),
        meta: { ...defaultPaginationMeta, total: 40, totalPages: 2 },
      }))
      await router.replace({ query: { notPointed: '1', page: '3' } })
      const wrapper = mount(TransactionsPage, {
        global: { plugins: [router], stubs: { Teleport: true } },
      })
      await flushPromises()

      expect(wrapper.get('[data-testid="pagination-compact"]').text()).toBe(
        '2 / 2'
      )
      expect(wrapper.findAll('[data-testid="row-grid"]')).toHaveLength(1)
    })
  })

  it('keeps the tags of a line the server answers without', async () => {
    vi.mocked(api.updateTransaction).mockResolvedValue(
      makeTx({ isPointed: true })
    )
    const wrapper = await mountWith([
      makeTx({
        tags: [{ id: 'tag-1', name: 'Lisbonne', color: null, icon: null }],
      }),
    ])

    await wrapper.get('button[title="Pointer"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('button[title="Dépointer"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="row-tags"]').text()).toContain('Lisbonne')
  })

  describe('settlement links on income transactions', () => {
    const mountWith = async (txList: TransactionDto[]) => {
      setupDefaultMocks(txList)
      vi.mocked(api.getTransactions).mockResolvedValue({
        data: txList,
        meta: { ...defaultPaginationMeta, total: txList.length },
      })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    const incomeWithSettlements = makeTx({
      id: 'inc-1',
      type: 'INCOME',
      amount: 50,
      description: 'Virement Marie',
      settlements: [
        { id: 'stl-1', personId: 'p-1', personName: 'Marie', amountUsed: 30 },
        { id: 'stl-2', personId: 'p-2', personName: 'Paul', amountUsed: 20 },
      ],
    })

    it('renders one link per settlement for an income transaction', async () => {
      const wrapper = await mountWith([incomeWithSettlements])

      const links = wrapper.findAll('button[title^="Voir le règlement de"]')
      // One button per settlement, rendered in both mobile and desktop layouts
      expect(links.length).toBeGreaterThanOrEqual(2)
      const titles = links.map(l => l.attributes('title'))
      expect(titles).toContain('Voir le règlement de Marie')
      expect(titles).toContain('Voir le règlement de Paul')
    })

    it('fetches the settlement detail when a link is clicked', async () => {
      vi.mocked(api.getSettlement).mockResolvedValue({
        id: 'stl-1',
        personId: 'p-1',
        personName: 'Marie',
        incomeTransactionId: 'inc-1',
        incomeTransactionDescription: 'Virement Marie',
        incomeTransactionDate: '2026-01-15',
        incomeTransactionAmount: 50,
        amountUsed: 30,
        note: null,
        createdAt: '2026-01-15T10:00:00.000Z',
        reimbursements: [],
      })

      const wrapper = await mountWith([incomeWithSettlements])
      const marieLink = nth(
        wrapper.findAll('button[title="Voir le règlement de Marie"]'),
        0
      )
      await marieLink.trigger('click')
      await flushPromises()

      expect(api.getSettlement).toHaveBeenCalledWith('stl-1')
    })

    it('does not render settlement links for expense transactions', async () => {
      const wrapper = await mountWith([makeTx()])
      expect(
        wrapper.findAll('button[title^="Voir le règlement de"]').length
      ).toBe(0)
    })
  })

  describe('subcategory filter', () => {
    beforeEach(() => {
      localStorage.clear()
    })

    it('is disabled until a category is selected', async () => {
      const wrapper = await mountPage()
      const select = wrapper.find(
        '[data-testid="transactions-subcategory-filter"]'
      )

      expect(select.attributes('disabled')).toBeDefined()
      expect(select.text()).toContain('Choisir une catégorie')
    })

    it('lists only the subcategories of the selected category', async () => {
      const wrapper = await mountPage()

      await wrapper
        .find('[data-testid="transactions-category-filter"]')
        .setValue('cat-1')
      await flushPromises()

      const select = wrapper.find(
        '[data-testid="transactions-subcategory-filter"]'
      )
      expect(select.attributes('disabled')).toBeUndefined()
      const options = select.findAll('option').map(o => o.text())
      expect(options).toEqual([
        'Toutes',
        'Sans sous-catégorie',
        'Courses',
        'Restaurant',
      ])
    })

    it('sends the selected subcategory to the API', async () => {
      const wrapper = await mountPage()

      await wrapper
        .find('[data-testid="transactions-category-filter"]')
        .setValue('cat-1')
      await flushPromises()
      vi.mocked(api.getTransactions).mockClear()

      await wrapper
        .find('[data-testid="transactions-subcategory-filter"]')
        .setValue('sub-2')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ categoryId: 'cat-1', subcategoryId: 'sub-2' })
      )
    })

    it('clears the subcategory when the category changes', async () => {
      const wrapper = await mountPage()

      await wrapper
        .find('[data-testid="transactions-category-filter"]')
        .setValue('cat-1')
      await flushPromises()
      await wrapper
        .find('[data-testid="transactions-subcategory-filter"]')
        .setValue('sub-2')
      await flushPromises()
      vi.mocked(api.getTransactions).mockClear()

      await wrapper
        .find('[data-testid="transactions-category-filter"]')
        .setValue('cat-2')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenCalledTimes(1)
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          categoryId: 'cat-2',
          subcategoryId: undefined,
        })
      )
    })
  })

  describe('advanced search filters', () => {
    beforeEach(() => {
      localStorage.clear()
    })

    it('passes the date window to the API immediately', async () => {
      const wrapper = await mountPage()
      vi.mocked(api.getTransactions).mockClear()

      await wrapper
        .find('[data-testid="transactions-start-date-filter"]')
        .setValue('2024-01-01')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ startDate: '2024-01-01' })
      )
    })

    it('filters to rows a bank sync lost the reference to', async () => {
      const wrapper = await mountPage()
      vi.mocked(api.getTransactions).mockClear()

      await wrapper
        .find('[data-testid="needs-bank-review-toggle"]')
        .trigger('click')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ needsBankReview: true })
      )
    })

    it('narrows to the smoothed expenses, in a chip and in the URL', async () => {
      const wrapper = await mountPage()
      vi.mocked(api.getTransactions).mockClear()

      await wrapper
        .find('[data-testid="transactions-amortized-filter"]')
        .trigger('click')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ amortized: true })
      )
      expect(router.currentRoute.value.query.amortized).toBe('1')
      expect(
        wrapper.find('[data-testid="active-filter-chips"]').text()
      ).toContain('Lissées')
    })

    it('debounces the keyword search before calling the API', async () => {
      vi.useFakeTimers()
      try {
        const wrapper = await mountPage()
        vi.mocked(api.getTransactions).mockClear()

        await wrapper
          .find('[data-testid="transactions-search-input"]')
          .setValue('uber')

        // Not fired yet: still within the debounce window.
        expect(api.getTransactions).not.toHaveBeenCalled()

        vi.advanceTimersByTime(350)
        await flushPromises()

        expect(api.getTransactions).toHaveBeenLastCalledWith(
          expect.objectContaining({ search: 'uber' })
        )
      } finally {
        vi.useRealTimers()
      }
    })

    it('sends absolute amount bounds, ignoring empty/negative values', async () => {
      vi.useFakeTimers()
      try {
        const wrapper = await mountPage()
        vi.mocked(api.getTransactions).mockClear()

        await wrapper
          .find('[data-testid="transactions-amount-min-filter"]')
          .setValue('100')
        vi.advanceTimersByTime(350)
        await flushPromises()

        expect(api.getTransactions).toHaveBeenLastCalledWith(
          expect.objectContaining({ amountMin: 100, amountMax: undefined })
        )
      } finally {
        vi.useRealTimers()
      }
    })
  })
  // A deleted bank account leaves its *name* behind in the saved filters, so
  // the page has to notice the filter points at nothing once the real account
  // list arrives.
  describe('selecting beyond the current page', () => {
    /** Mount with a page of `pageSize` rows out of `total` matches. */
    const mountWithPage = async (pageSize: number, total: number) => {
      const rows = Array.from({ length: pageSize }, (_, i) =>
        makeTx({ id: `tx-${i}`, description: `Achat ${i}` })
      )
      setupDefaultMocks(rows)
      vi.mocked(api.getTransactions).mockResolvedValue({
        data: rows,
        meta: {
          ...defaultPaginationMeta,
          total,
          totalPages: Math.ceil(total / pageSize),
          hasNextPage: total > pageSize,
        },
      })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    /** Turn on selection mode, then tick every row on the page. */
    const selectWholePage = async (wrapper: VueWrapper) => {
      await wrapper
        .get('[data-testid="toggle-selection-mode"]')
        .trigger('click')
      await wrapper.get('[data-testid="select-all"]').trigger('change')
      await flushPromises()
    }

    it('pages on a phone through previous / « n / N » / next', async () => {
      const wrapper = await mountWithPage(3, 412)

      expect(wrapper.get('[data-testid="pagination-compact"]').text()).toBe(
        '1 / 138'
      )
      const next = wrapper.get('[data-testid="pagination-next"]')
      expect(next.attributes('aria-label')).toBe('Page suivante')
      expect(
        wrapper
          .get('[data-testid="pagination-previous"]')
          .attributes('disabled')
      ).toBeDefined()

      await next.trigger('click')
      await flushPromises()

      expect(wrapper.get('[data-testid="pagination-compact"]').text()).toBe(
        '2 / 138'
      )
    })

    it('offers to reach the rest of the filter once the page is fully ticked', async () => {
      const wrapper = await mountWithPage(3, 412)
      await selectWholePage(wrapper)

      const banner = wrapper.get('[data-testid="select-whole-filter-banner"]')
      expect(banner.text()).toContain('3')
      expect(banner.text()).toContain('412')
    })

    it('stays quiet when the page already is the whole filter', async () => {
      const wrapper = await mountWithPage(3, 3)
      await selectWholePage(wrapper)

      expect(
        wrapper.find('[data-testid="select-whole-filter-banner"]').exists()
      ).toBe(false)
    })

    it('sends the filter and the count shown, not a list of ids', async () => {
      vi.mocked(api.bulkUpdateTransactions).mockResolvedValue({ updated: 412 })
      const wrapper = await mountWithPage(3, 412)
      await selectWholePage(wrapper)
      await wrapper.get('[data-testid="select-whole-filter"]').trigger('click')

      await wrapper.get('[data-testid="bulk-pointed"]').trigger('click')
      await flushPromises()
      // Lines nobody has on screen: asked before, never after.
      expect(api.bulkUpdateTransactions).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain(
        'Pointer les 412 transactions du filtre ?'
      )
      await wrapper
        .get('[data-testid="confirm-dialog-confirm"]')
        .trigger('click')
      await flushPromises()

      const [selection] =
        vi.mocked(api.bulkUpdateTransactions).mock.calls[0] ?? []
      expect(selection).toMatchObject({ expectedCount: 412 })
      // The whole point: 412 ids were never on screen to send.
      expect(selection).not.toHaveProperty('ids')
    })

    it('confirms a bulk pointing with a toast', async () => {
      vi.mocked(api.bulkUpdateTransactions).mockResolvedValue({ updated: 3 })
      const wrapper = await mountWithPage(3, 412)
      await selectWholePage(wrapper)

      await wrapper.get('[data-testid="bulk-pointed"]').trigger('click')
      await flushPromises()

      expect(mockToast.success).toHaveBeenCalledWith(
        '3 transactions pointées',
        expect.objectContaining({ label: 'Annuler' })
      )

      lastAction().run()
      await flushPromises()
      expect(api.bulkUpdateTransactions).toHaveBeenLastCalledWith(
        { ids: ['tx-0', 'tx-1', 'tx-2'] },
        { isPointed: false }
      )
    })

    it('puts a page moved by mistake back where each line was', async () => {
      const wrapper = await mountWith([
        makeTx({ id: 'a', subcategoryId: 'sub-1' }),
        makeTx({ id: 'b', subcategoryId: 'sub-1' }),
        makeTx({ id: 'c', categoryId: null }),
        makeTx({ id: 'd', categoryId: 'cat-2' }),
      ])
      vi.mocked(api.bulkUpdateTransactions).mockResolvedValue({ updated: 4 })
      vi.mocked(api.updateTransaction).mockResolvedValue(makeTx())
      await selectWholePage(wrapper)
      wrapper
        .getComponent({ name: 'BulkCategoryModal' })
        .vm.$emit('apply', 'cat-2', null)
      await flushPromises()
      vi.mocked(api.bulkUpdateTransactions).mockClear()

      lastAction().run()
      await flushPromises()

      // One request for the two that shared a filing, one for the unfiled;
      // the line that was already there has nothing to undo.
      expect(vi.mocked(api.bulkUpdateTransactions).mock.calls).toEqual([
        [{ ids: ['a', 'b'] }, { categoryId: 'cat-1', subcategoryId: 'sub-1' }],
      ])
      expect(vi.mocked(api.updateTransaction).mock.calls).toEqual([
        ['c', { categoryId: null, subcategoryId: null }],
      ])
    })

    it('reloads and explains in French when the filter moved under the selection', async () => {
      vi.mocked(api.bulkUpdateTransactions).mockRejectedValue(
        new Error('Selection changed: 3 transactions were shown, 2 match now.')
      )
      const wrapper = await mountWithPage(3, 3)
      await selectWholePage(wrapper)
      vi.mocked(api.getTransactions).mockClear()
      await wrapper.get('[data-testid="bulk-pointed"]').trigger('click')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenCalledOnce()
      expect(mockToast.error).toHaveBeenCalledWith(
        expect.stringContaining('La liste a changé')
      )
    })

    it('says so when a bulk pointing fails', async () => {
      vi.mocked(api.bulkUpdateTransactions).mockRejectedValue(
        new Error('Impossible de modifier les transactions')
      )
      const wrapper = await mountWithPage(3, 412)
      await selectWholePage(wrapper)

      await wrapper.get('[data-testid="bulk-pointed"]').trigger('click')
      await flushPromises()

      expect(mockToast.error).toHaveBeenCalledWith(
        'Impossible de modifier les transactions'
      )
    })

    it('falls back to ids when the selection is just this page', async () => {
      vi.mocked(api.bulkUpdateTransactions).mockResolvedValue({ updated: 3 })
      const wrapper = await mountWithPage(3, 412)
      await selectWholePage(wrapper)

      await wrapper.get('[data-testid="bulk-pointed"]').trigger('click')
      await flushPromises()

      const [selection] =
        vi.mocked(api.bulkUpdateTransactions).mock.calls[0] ?? []
      expect(selection).toEqual({ ids: ['tx-0', 'tx-1', 'tx-2'] })
    })

    it('drops the escalation as soon as a row is unticked', async () => {
      const wrapper = await mountWithPage(3, 412)
      await selectWholePage(wrapper)
      await wrapper.get('[data-testid="select-whole-filter"]').trigger('click')
      expect(
        wrapper.find('[data-testid="whole-filter-selected-banner"]').exists()
      ).toBe(true)

      await nth(
        wrapper.findAll('[data-testid="select-row-desktop"]'),
        0,
        'row checkbox'
      ).trigger('change')
      await flushPromises()

      expect(
        wrapper.find('[data-testid="whole-filter-selected-banner"]').exists()
      ).toBe(false)
    })
  })

  describe('loading without losing the list', () => {
    const deferred = () => {
      let resolve!: (value: {
        data: TransactionDto[]
        meta: typeof defaultPaginationMeta
      }) => void
      const promise = new Promise<{
        data: TransactionDto[]
        meta: typeof defaultPaginationMeta
      }>(r => {
        resolve = r
      })
      return { promise, resolve }
    }

    it('shows the skeleton once, then keeps the rows dimmed while it refetches', async () => {
      setupDefaultMocks()
      const first = deferred()
      vi.mocked(api.getTransactions).mockReturnValueOnce(first.promise)
      await router.replace({ query: {} })
      const wrapper = mount(TransactionsPage, {
        global: { plugins: [router], stubs: { Teleport: true } },
      })
      await flushPromises()

      expect(
        wrapper.find('[data-testid="transactions-skeleton"]').exists()
      ).toBe(true)
      expect(wrapper.find('[data-testid="transactions-list"]').exists()).toBe(
        false
      )

      first.resolve({ data: [makeTx()], meta: defaultPaginationMeta })
      await flushPromises()
      expect(
        wrapper.find('[data-testid="transactions-skeleton"]').exists()
      ).toBe(false)
      expect(wrapper.text()).toContain('Cafe')

      const second = deferred()
      vi.mocked(api.getTransactions).mockReturnValueOnce(second.promise)
      await wrapper.get('[data-testid="sort-by-date"]').trigger('click')
      await flushPromises()

      // The rows stay, busy, under a discreet indicator — no skeleton.
      expect(
        wrapper.find('[data-testid="transactions-skeleton"]').exists()
      ).toBe(false)
      const list = wrapper.get('[data-testid="transactions-list"]')
      expect(list.attributes('aria-busy')).toBe('true')
      expect(list.classes()).toContain('opacity-60')
      expect(
        wrapper.find('[data-testid="transactions-refreshing"]').exists()
      ).toBe(true)
      expect(wrapper.text()).toContain('Cafe')

      second.resolve({
        data: [makeTx({ description: 'Boulangerie' })],
        meta: defaultPaginationMeta,
      })
      await flushPromises()
      expect(
        wrapper.get('[data-testid="transactions-list"]').attributes('aria-busy')
      ).toBeUndefined()
      expect(wrapper.text()).toContain('Boulangerie')
      expect(wrapper.text()).not.toContain('Cafe')
    })

    it('lets only the latest answer land when two requests overlap', async () => {
      const wrapper = await mountPage()
      const slow = deferred()
      const fast = deferred()
      vi.mocked(api.getTransactions)
        .mockReturnValueOnce(slow.promise)
        .mockReturnValueOnce(fast.promise)

      await wrapper.get('[data-testid="sort-by-date"]').trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="sort-by-amount"]').trigger('click')
      await flushPromises()

      fast.resolve({
        data: [makeTx({ description: 'Réponse récente' })],
        meta: defaultPaginationMeta,
      })
      await flushPromises()
      slow.resolve({
        data: [makeTx({ description: 'Réponse périmée' })],
        meta: defaultPaginationMeta,
      })
      await flushPromises()

      expect(wrapper.text()).toContain('Réponse récente')
      expect(wrapper.text()).not.toContain('Réponse périmée')
      expect(
        wrapper.get('[data-testid="transactions-list"]').attributes('aria-busy')
      ).toBeUndefined()
    })
  })

  describe('sorting from a phone', () => {
    it('offers the four orders as one choice and mirrors it in the URL', async () => {
      const wrapper = await mountPage()
      const group = wrapper.get('[data-testid="transactions-sort-choice"]')
      expect(group.attributes('role')).toBe('radiogroup')
      expect(
        group.findAll('[role="radio"]').map(r => r.attributes('aria-checked'))
      ).toEqual(['true', 'false', 'false', 'false'])

      await wrapper
        .get('[data-testid="sort-choice-amount-asc"]')
        .trigger('click')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ sortBy: 'amount', sortOrder: 'asc' })
      )
      expect(router.currentRoute.value.query).toMatchObject({
        sort: 'amount',
        dir: 'asc',
      })
      // The table header agrees.
      expect(
        wrapper.get('[data-testid="sort-by-amount"]').attributes('aria-label')
      ).toBe('Trier par montant, décroissant')
    })

    it('names the search field and keeps its placeholder short', async () => {
      const wrapper = await mountPage()
      const search = wrapper.get('[data-testid="transactions-search-input"]')
      expect(search.attributes('aria-label')).toMatch(/^Rechercher/)
      expect(search.attributes('placeholder')?.length).toBeLessThan(20)
    })
  })

  describe('one selection bar', () => {
    it('opens with the toggle, counts, and closes from its single exit', async () => {
      resetMobileNavigation()
      const wrapper = await mountPage()
      expect(wrapper.find('[data-testid="selection-bar"]').exists()).toBe(false)
      expect(isTabBarSuppressed()).toBe(false)

      await wrapper
        .get('[data-testid="toggle-selection-mode"]')
        .trigger('click')
      const bar = wrapper.get('[data-testid="selection-bar"]')
      // Below lg the selection bar takes the tab bar's place.
      expect(isTabBarSuppressed()).toBe(true)
      expect(bar.text()).toContain('Aucune transaction sélectionnée')
      // The entry point steps aside: the bar is the one way out.
      expect(
        wrapper.find('[data-testid="toggle-selection-mode"]').exists()
      ).toBe(false)
      expect(
        bar.findAll('button').filter(b => b.text() === 'Quitter la sélection')
          .length
      ).toBeGreaterThan(0)
      expect(wrapper.find('[data-testid="bulk-pointed"]').text()).toBe(
        'Pointer'
      )
      expect(wrapper.find('[data-testid="bulk-unpointed"]').text()).toBe(
        'Dépointer'
      )

      // A tap on the card ticks it.
      await wrapper.get('[data-testid="row-card"]').trigger('click')
      expect(wrapper.get('[data-testid="selection-bar"]').text()).toContain(
        '1 sélectionnée'
      )

      // The phone ticks — here unticks — the whole page from the bar.
      await wrapper.get('[data-testid="select-all-mobile"]').trigger('change')
      expect(wrapper.get('[data-testid="selection-bar"]').text()).toContain(
        'Aucune transaction sélectionnée'
      )

      await wrapper.get('[data-testid="exit-selection"]').trigger('click')
      expect(wrapper.find('[data-testid="selection-bar"]').exists()).toBe(false)
      expect(
        wrapper.find('[data-testid="toggle-selection-mode"]').exists()
      ).toBe(true)
      expect(isTabBarSuppressed()).toBe(false)
    })

    it('opens the filing dialog from a tap on the card outside selection mode', async () => {
      const wrapper = await mountPage()
      await wrapper.get('[data-testid="row-card"]').trigger('click')
      expect(
        wrapper.find('category-subcategory-modal-stub').attributes('isopen')
      ).toBe('true')
    })
  })

  describe('deleting a reimbursement', () => {
    const reimbursement = {
      id: 'r-1',
      transactionId: 'tx-1',
      personId: 'p-1',
      personName: 'Alice',
      categoryId: null,
      categoryName: null,
      expenseCategoryId: 'cat-1',
      expenseCategoryName: 'Alimentation',
      amount: 2,
      amountReceived: 0,
      amountRemaining: 2,
      status: 'PENDING' as const,
      note: null,
      createdAt: '2026-01-15T00:00:00.000Z',
      updatedAt: '2026-01-15T00:00:00.000Z',
      settlementIds: [],
      incomeTransactionIds: [],
    }

    const mountWithReimbursement = async () => {
      setupDefaultMocks()
      vi.mocked(api.getReimbursements).mockResolvedValue([reimbursement])
      await router.replace({ query: {} })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    it('asks before deleting, then deletes and says so', async () => {
      vi.mocked(api.deleteReimbursement).mockResolvedValue(undefined)
      const wrapper = await mountWithReimbursement()

      const cross = wrapper.findAll(
        'button[aria-label="Supprimer le remboursement de Alice"]'
      )
      expect(cross.length).toBeGreaterThan(0)
      await cross.map(b => b)[0]?.trigger('click')
      await flushPromises()

      // Nothing deleted yet: the question comes first.
      expect(api.deleteReimbursement).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('Supprimer ce remboursement ?')

      const confirm = wrapper
        .findAll('button')
        .filter(b => b.text() === 'Supprimer')
      await confirm.map(b => b)[0]?.trigger('click')
      await flushPromises()

      expect(api.deleteReimbursement).toHaveBeenCalledWith('r-1')
      expect(mockToast.success).toHaveBeenCalledWith('Remboursement supprimé')
    })

    it('keeps the question open and says so when the deletion fails', async () => {
      vi.mocked(api.deleteReimbursement).mockRejectedValue(
        new Error('Impossible de supprimer le remboursement')
      )
      const wrapper = await mountWithReimbursement()

      await wrapper
        .findAll('button[aria-label="Supprimer le remboursement de Alice"]')
        .map(b => b)[0]
        ?.trigger('click')
      await flushPromises()
      await wrapper
        .findAll('button')
        .filter(b => b.text() === 'Supprimer')
        .map(b => b)[0]
        ?.trigger('click')
      await flushPromises()

      expect(mockToast.error).toHaveBeenCalledWith(
        'Impossible de supprimer le remboursement'
      )
      expect(wrapper.text()).toContain('Supprimer ce remboursement ?')
    })
  })

  describe('settling a debt from the expense', () => {
    const debt = {
      id: 'r-1',
      transactionId: 'tx-1',
      personId: 'p-1',
      personName: 'Thomas',
      expenseCategoryId: 'cat-1',
      expenseCategoryName: 'Alimentation',
      amount: 2,
      amountReceived: 0,
      amountRemaining: 2,
      status: 'PENDING' as const,
      note: null,
      createdAt: '2026-01-15T00:00:00.000Z',
      updatedAt: '2026-01-15T00:00:00.000Z',
      settlementIds: [],
      incomeTransactionIds: [],
      transaction: {
        id: 'tx-1',
        date: '2026-01-15',
        description: 'Cafe',
        amount: -3.5,
      },
    }

    const mountWithDebt = async () => {
      setupDefaultMocks()
      vi.mocked(api.getReimbursements).mockResolvedValue([debt])
      await router.replace({ query: {} })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
            SingleSettlementModal: true,
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    it('leads to the settlement instead of dropping a debt partly repaid', async () => {
      const wrapper = await mountWithDebt()
      vi.mocked(api.getReimbursements).mockResolvedValue([
        {
          ...debt,
          amountReceived: 1,
          amountRemaining: 1,
          status: 'PARTIAL',
          settlementIds: ['s-1'],
        },
      ])
      await (
        wrapper.vm as unknown as { fetchReimbursements: () => Promise<void> }
      ).fetchReimbursements()
      await flushPromises()
      const settlement = {
        id: 's-1',
        personId: 'p-1',
        personName: 'Thomas',
        incomeTransactionId: 'tx-in',
        incomeTransactionDescription: 'VIR Thomas',
        incomeTransactionDate: '2026-01-20',
        incomeTransactionAmount: 1,
        amountUsed: 1,
        note: null,
        createdAt: '2026-01-20T00:00:00.000Z',
        reimbursements: [],
      }
      vi.mocked(api.getSettlement).mockResolvedValue(settlement)
      vi.mocked(api.deleteSettlement).mockResolvedValue(undefined)

      await nth(
        wrapper.findAll(
          'button[aria-label="Supprimer le remboursement de Thomas"]'
        ),
        0
      ).trigger('click')
      expect(wrapper.text()).toContain('Un règlement est déjà enregistré')
      expect(wrapper.text()).not.toContain('Supprimer ce remboursement ?')
      await wrapper
        .get('[data-testid="reimbursement-view-settlement"]')
        .trigger('click')
      await flushPromises()

      // Its detail is where it is cancelled, from this page too.
      const detail = wrapper.findComponent({ name: 'SettlementDetailModal' })
      expect(detail.props('settlement')).toEqual(settlement)
      detail.vm.$emit('delete')
      await flushPromises()
      await nth(
        wrapper.findAll('button').filter(b => b.text() === 'Oui, annuler'),
        0
      ).trigger('click')
      await flushPromises()
      expect(api.deleteSettlement).toHaveBeenCalledWith('s-1')
      expect(detail.props('isOpen')).toBe(false)
    })

    it('names the expense on a debt settled right after it was assigned', async () => {
      const wrapper = await mountWithDebt()
      const { transaction: _expense, ...answer } = debt
      const row = nth(wrapper.findAllComponents({ name: 'TransactionRow' }), 0)
      const tx = row.props('transaction')
      row.vm.$emit('open-reimbursement')
      await flushPromises()
      wrapper
        .findComponent({ name: 'TransactionReimbursementModal' })
        .vm.$emit(
          'created',
          { ...answer, id: 'r-new', transactionId: tx.id },
          false
        )
      await flushPromises()

      await nth(
        wrapper.findAll('[data-testid="reimbursement-settle-r-new"]'),
        0
      ).trigger('click')
      expect(
        wrapper
          .findComponent({ name: 'SingleSettlementModal' })
          .props('reimbursement').transaction
      ).toMatchObject({ id: tx.id, description: tx.description, date: tx.date })
    })

    it('opens the single settlement with the debt from the ledger', async () => {
      const wrapper = await mountWithDebt()
      const modal = wrapper.findComponent({ name: 'SingleSettlementModal' })
      expect(modal.props('isOpen')).toBe(false)

      await nth(
        wrapper.findAll('[data-testid="reimbursement-settle-r-1"]'),
        0
      ).trigger('click')

      expect(modal.props('isOpen')).toBe(true)
      expect(modal.props('reimbursement')).toEqual(debt)
    })

    it('says so and reloads both lists once the settlement is recorded', async () => {
      const wrapper = await mountWithDebt()
      await nth(
        wrapper.findAll('[data-testid="reimbursement-settle-r-1"]'),
        0
      ).trigger('click')
      vi.mocked(api.getReimbursements).mockClear()
      vi.mocked(api.getTransactions).mockClear()

      const modal = wrapper.findComponent({ name: 'SingleSettlementModal' })
      modal.vm.$emit('confirm', {
        id: 's-1',
        personId: 'p-1',
        personName: 'Thomas',
        incomeTransactionId: 'tx-in',
        incomeTransactionDescription: 'VIR Thomas',
        incomeTransactionDate: '2026-01-20',
        incomeTransactionAmount: 2,
        amountUsed: 2,
        note: null,
        createdAt: '2026-01-20T00:00:00.000Z',
        reimbursements: [],
      })
      await flushPromises()

      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringContaining('Règlement de Thomas enregistré (2.00 €)'),
        expect.objectContaining({ label: 'Annuler' })
      )
      expect(api.getReimbursements).toHaveBeenCalledOnce()
      expect(api.getTransactions).toHaveBeenCalledOnce()
      expect(modal.props('isOpen')).toBe(false)
    })
  })

  describe('settling a debt from the income', () => {
    const debt = (
      id: string,
      personId: string,
      personName: string,
      amountRemaining: number
    ) => ({
      id,
      transactionId: 'tx-1',
      personId,
      personName,
      expenseCategoryId: 'cat-1',
      expenseCategoryName: 'Alimentation',
      amount: amountRemaining,
      amountReceived: 0,
      amountRemaining,
      status: 'PENDING' as const,
      note: null,
      createdAt: '2026-01-15T00:00:00.000Z',
      updatedAt: '2026-01-15T00:00:00.000Z',
      settlementIds: [],
      incomeTransactionIds: [],
      transaction: {
        id: 'tx-1',
        date: '2026-01-15',
        description: 'Restaurant anniversaire',
        amount: -105,
      },
    })
    const thomas = debt('r-thomas', 'p-thomas', 'Thomas', 52.5)
    const sophie = debt('r-sophie', 'p-sophie', 'Sophie', 306)

    const sure = makeTx({
      id: 'tx-sure',
      type: 'INCOME',
      amount: 52.5,
      description: 'Virement Thomas resto',
    })
    const amountOnly = makeTx({
      id: 'tx-amount',
      type: 'INCOME',
      amount: 52.5,
      description: 'VIREMENT RECU',
    })
    const spent = makeTx({
      id: 'tx-spent',
      type: 'INCOME',
      amount: 52.5,
      description: 'Virement Thomas',
      settlements: [
        { id: 's-0', personId: 'p-j', personName: 'Julien', amountUsed: 52.5 },
      ],
    })

    const mountWithIncomes = async (pending = [thomas, sophie]) => {
      setupDefaultMocks([sure, amountOnly, spent])
      vi.mocked(api.getReimbursements).mockResolvedValue([
        ...pending,
        // A settled debt never counts as pending.
        { ...debt('r-done', 'p-j', 'Julien', 0), status: 'COMPLETED' as const },
      ])
      await router.replace({ query: {} })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
            SingleSettlementModal: true,
            IncomeSettlementModal: true,
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    const rowOf = (wrapper: VueWrapper, id: string) => {
      const row = wrapper
        .findAllComponents({ name: 'TransactionRow' })
        .find(r => (r.props('transaction') as TransactionDto).id === id)
      if (!row) throw new Error(`No row for ${id}`)
      return row
    }

    it('offers « Régler {personne} » only on a sure match', async () => {
      const wrapper = await mountWithIncomes()

      expect(rowOf(wrapper, 'tx-sure').props('settleMatch')).toEqual({
        personId: 'p-thomas',
        personName: 'Thomas',
        reimbursementIds: ['r-thomas'],
        amount: 52.5,
        description: 'Restaurant anniversaire',
      })
      expect(
        rowOf(wrapper, 'tx-sure')
          .find('[data-testid="row-settle-match"]')
          .exists()
      ).toBe(true)
      expect(rowOf(wrapper, 'tx-amount').props('settleMatch')).toBeNull()
      expect(
        rowOf(wrapper, 'tx-amount')
          .find('[data-testid="row-settle-match"]')
          .exists()
      ).toBe(false)
      expect(rowOf(wrapper, 'tx-amount').props('settleAny')).toBe(true)
      // No cash left: nothing at all.
      expect(rowOf(wrapper, 'tx-spent').props('settleMatch')).toBeNull()
      expect(rowOf(wrapper, 'tx-spent').props('settleAny')).toBe(false)
    })

    it('offers nothing on any income without a pending debt', async () => {
      const wrapper = await mountWithIncomes([])

      for (const id of ['tx-sure', 'tx-amount', 'tx-spent']) {
        expect(rowOf(wrapper, id).props('settleMatch')).toBeNull()
        expect(rowOf(wrapper, id).props('settleAny')).toBe(false)
      }
    })

    it('opens the modal with the sure match ticked', async () => {
      const wrapper = await mountWithIncomes()
      const modal = wrapper.findComponent({ name: 'IncomeSettlementModal' })
      expect(modal.props('isOpen')).toBe(false)

      await nth(
        rowOf(wrapper, 'tx-sure').findAll('[data-testid="row-settle-match"]'),
        0
      ).trigger('click')

      expect(modal.props('isOpen')).toBe(true)
      expect(modal.props('transaction')).toEqual(sure)
      expect(modal.props('preselect')).toEqual({
        personId: 'p-thomas',
        reimbursementIds: ['r-thomas'],
      })
      expect(modal.props('pendingReimbursements')).toEqual([thomas, sophie])
    })

    it('opens it with nothing ticked from the hover icon', async () => {
      const wrapper = await mountWithIncomes()

      await rowOf(wrapper, 'tx-amount')
        .get('[data-testid="row-settle-any"]')
        .trigger('click')

      const modal = wrapper.findComponent({ name: 'IncomeSettlementModal' })
      expect(modal.props('isOpen')).toBe(true)
      expect(modal.props('transaction')).toEqual(amountOnly)
      expect(modal.props('preselect')).toBeNull()
    })

    it('says so and reloads both lists once the settlement is recorded', async () => {
      const wrapper = await mountWithIncomes()
      await rowOf(wrapper, 'tx-amount')
        .get('[data-testid="row-settle-any"]')
        .trigger('click')
      vi.mocked(api.getReimbursements).mockClear()
      vi.mocked(api.getTransactions).mockClear()

      const modal = wrapper.findComponent({ name: 'IncomeSettlementModal' })
      modal.vm.$emit('confirm', {
        id: 's-1',
        personId: 'p-thomas',
        personName: 'Thomas',
        incomeTransactionId: 'tx-amount',
        incomeTransactionDescription: 'VIREMENT RECU',
        incomeTransactionDate: '2026-01-20',
        incomeTransactionAmount: 52.5,
        amountUsed: 52.5,
        note: null,
        createdAt: '2026-01-20T00:00:00.000Z',
        reimbursements: [],
      })
      await flushPromises()

      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringContaining('Règlement de Thomas enregistré (52.50 €)'),
        expect.objectContaining({ label: 'Annuler' })
      )
      expect(api.getReimbursements).toHaveBeenCalledOnce()
      expect(api.getTransactions).toHaveBeenCalledOnce()
      expect(modal.props('isOpen')).toBe(false)
    })
  })

  describe('stale account filter', () => {
    const makeAccountDto = (name: string) => ({
      id: `acc-${name}`,
      name,
      type: 'STANDARD' as const,
      divisor: 1,
      isExcludedFromBudget: false,
      isExcludedFromStats: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    const savedFiltersWithAccount = (name: string) =>
      JSON.stringify({ typeFilter: 'ALL', selectedAccount: name })

    afterEach(() => {
      vi.mocked(localStorage.getItem).mockReturnValue(undefined as never)
    })

    const mountWithAccounts = async (
      savedAccount: string,
      accounts: ReturnType<typeof makeAccountDto>[]
    ) => {
      vi.mocked(localStorage.getItem).mockReturnValue(
        savedFiltersWithAccount(savedAccount)
      )
      setupDefaultMocks()
      // Same reset as mountPage: a query left by a previous test would
      // override the localStorage filters this suite is exercising.
      await router.replace({ query: {} })
      vi.mocked(api.getAccounts).mockResolvedValue(accounts)
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    it('drops a saved account that no longer exists and refetches unfiltered', async () => {
      const wrapper = await mountWithAccounts('Compte Supprime', [
        makeAccountDto('Checking'),
      ])

      // First request still carried the stale name; the corrected one does not.
      expect(api.getTransactions).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ account: 'Compte Supprime' })
      )
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ account: undefined })
      )

      // The select falls back on its "Tous" option instead of showing blank.
      const select = wrapper.find<HTMLSelectElement>(
        '[data-testid="transactions-account-filter"]'
      )
      expect(select.element.value).toBe('Tous')
    })

    it('keeps a saved account that still exists', async () => {
      await mountWithAccounts('Checking', [makeAccountDto('Checking')])

      expect(api.getTransactions).toHaveBeenCalledTimes(1)
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ account: 'Checking' })
      )
    })

    it('keeps the saved account when the accounts request fails', async () => {
      vi.mocked(localStorage.getItem).mockReturnValue(
        savedFiltersWithAccount('Checking')
      )
      setupDefaultMocks()
      vi.mocked(api.getAccounts).mockRejectedValue(new Error('API down'))

      mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      // An empty list after a failure means "unknown", not "no accounts".
      expect(api.getTransactions).toHaveBeenCalledTimes(1)
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ account: 'Checking' })
      )
    })
  })

  describe('arriving by a link', () => {
    const savedFilters = JSON.stringify({
      typeFilter: 'EXPENSE',
      selectedAccount: 'Checking',
      searchKeyword: 'uber',
    })

    afterEach(() => {
      vi.mocked(localStorage.getItem).mockReturnValue(undefined as never)
    })

    const mountAt = async (query: Record<string, string>) => {
      vi.mocked(localStorage.getItem).mockReturnValue(savedFilters as never)
      setupDefaultMocks()
      await router.replace({ path: '/transactions', query })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    it('replaces the remembered filters, on screen and in storage', async () => {
      await mountAt({ category: 'cat-1', from: '2026-10-01' })

      expect(api.getTransactions).toHaveBeenCalledTimes(1)
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          categoryId: 'cat-1',
          startDate: '2026-10-01',
          type: undefined,
          account: undefined,
          search: undefined,
        })
      )
      const saved = vi
        .mocked(localStorage.setItem)
        .mock.calls.map(([, value]) => JSON.parse(String(value)))
      expect(saved.at(-1)).toMatchObject({
        selectedCategory: 'cat-1',
        selectedAccount: null,
        searchKeyword: '',
      })
    })

    it('names the context above the list, and says when the figure was netted', async () => {
      const wrapper = await mountAt({
        category: 'cat-1',
        label: 'Alimentation · oct. 2026',
        gross: '1',
      })

      const banner = wrapper.find('[data-testid="transactions-context"]')
      expect(banner.text()).toContain('Alimentation · oct. 2026')
      expect(banner.text()).toContain('Montants complets')
    })

    it('keeps quiet about gross amounts on an exact list', async () => {
      const wrapper = await mountAt({ ids: 'tx-1,tx-2' })

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ ids: ['tx-1', 'tx-2'] })
      )
      const banner = wrapper.find('[data-testid="transactions-context"]')
      expect(banner.text()).toContain('2 transactions choisies')
      expect(
        wrapper.find('[data-testid="transactions-context-gross"]').exists()
      ).toBe(false)
    })

    it('adds the smoothed purchases a cell counts by a slice, and says why', async () => {
      const wrapper = await mountAt({
        category: 'cat-1',
        from: '2026-08-01',
        to: '2026-08-31',
        exceptional: 'exclude',
        also: 'tx-9',
        label: 'Alimentation · août',
        gross: '1',
      })

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ categoryId: 'cat-1', alsoIds: ['tx-9'] })
      )
      const banner = wrapper.find('[data-testid="transactions-context"]')
      expect(banner.text()).toContain('Alimentation · août')
      expect(
        wrapper.find('[data-testid="transactions-context-smoothed"]').text()
      ).toContain('S’y ajoute un achat lissé')

      await wrapper
        .find('[data-testid="transactions-context-clear"]')
        .trigger('click')
      await flushPromises()
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ alsoIds: undefined })
      )
    })

    it('reads « sans catégorie » as a choice of the category select', async () => {
      const wrapper = await mountAt({ category: 'none' })

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ categoryId: 'none' })
      )
      expect(wrapper.text()).toContain('Sans catégorie')
      expect(
        wrapper
          .find('[data-testid="transactions-subcategory-filter"]')
          .attributes('disabled')
      ).toBeDefined()
    })

    it('« Effacer » returns to the plain list', async () => {
      const wrapper = await mountAt({ person: 'p-1', reimbursement: 'open' })
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ personId: 'p-1', reimbursement: 'open' })
      )

      await wrapper
        .find('[data-testid="transactions-context-clear"]')
        .trigger('click')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          personId: undefined,
          reimbursement: undefined,
        })
      )
      expect(
        wrapper.find('[data-testid="transactions-context"]').exists()
      ).toBe(false)
      expect(router.currentRoute.value.query).toEqual({})
    })

    it('leaves the exceptional events out, says so in a chip, and lets it go', async () => {
      const wrapper = await mountAt({
        category: 'cat-1',
        exceptional: 'exclude',
      })

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ categoryId: 'cat-1', exceptional: 'exclude' })
      )
      const chips = wrapper.find('[data-testid="active-filter-chips"]')
      expect(chips.text()).toContain('Hors événements exceptionnels')
      expect(
        (
          wrapper.find('[data-testid="transactions-exceptional-filter"]')
            .element as HTMLSelectElement
        ).value
      ).toBe('exclude')

      await chips
        .find('[aria-label="Retirer le filtre Hors événements exceptionnels"]')
        .trigger('click')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ exceptional: undefined })
      )
      expect(router.currentRoute.value.query.exceptional).toBeUndefined()
    })

    it('offers the events alone from the filter panel, mirrored in the URL', async () => {
      const wrapper = await mountAt({ type: 'EXPENSE' })

      await wrapper
        .find('[data-testid="transactions-exceptional-filter"]')
        .setValue('only')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ exceptional: 'only' })
      )
      expect(router.currentRoute.value.query.exceptional).toBe('only')
      expect(wrapper.text()).toContain('Événements exceptionnels seulement')
    })

    it('reads nature and rhythm from the URL, names them, and offers them in the panel', async () => {
      const wrapper = await mountAt({ nature: 'PLEASURE', rhythm: 'none' })

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ nature: 'PLEASURE', rhythm: 'none' })
      )
      const chips = wrapper.find('[data-testid="active-filter-chips"]')
      expect(chips.text()).toContain('Nature : Plaisir')
      expect(chips.text()).toContain('Rythme : À migrer')

      await wrapper
        .find('[data-testid="transactions-rhythm-filter"]')
        .setValue('COMMITTED')
      await flushPromises()
      expect(router.currentRoute.value.query.rhythm).toBe('COMMITTED')

      await chips
        .find('[aria-label="Retirer le filtre Nature : Plaisir"]')
        .trigger('click')
      await flushPromises()
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ nature: undefined, rhythm: 'COMMITTED' })
      )
    })

    it('names several categories and several series in chips, each removable', async () => {
      const wrapper = await mountAt({
        categories: 'cat-1,none',
        recurrences: '15:com netflix,9:spotify',
      })

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          categoryIds: ['cat-1', 'none'],
          recurrences: ['15:com netflix', '9:spotify'],
        })
      )
      const chips = wrapper.find('[data-testid="active-filter-chips"]')
      expect(chips.text()).toMatch(/Catégories : .+, Sans catégorie/)
      expect(chips.text()).toContain('2 charges récurrentes')

      await chips
        .find('[aria-label="Retirer le filtre 2 charges récurrentes"]')
        .trigger('click')
      await flushPromises()
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          categoryIds: ['cat-1', 'none'],
          recurrences: undefined,
        })
      )
      expect(router.currentRoute.value.query.categories).toBe('cat-1,none')
      expect(router.currentRoute.value.query.recurrences).toBeUndefined()
    })

    it('counts a long category list rather than naming it', async () => {
      const wrapper = await mountAt({ categories: 'a,b,c,d,e' })

      expect(
        wrapper.find('[data-testid="active-filter-chips"]').text()
      ).toContain('5 catégories')
    })

    it('follows a link pushed while the page is open, and Back as well', async () => {
      const wrapper = await mountAt({ type: 'EXPENSE' })
      expect(api.getTransactions).toHaveBeenCalledTimes(1)

      await router.push({
        path: '/transactions',
        query: { settlement: 's-1', label: 'Règlement du 12 oct. 2026' },
      })
      await flushPromises()

      expect(api.getTransactions).toHaveBeenCalledTimes(2)
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ settlementId: 's-1', type: undefined })
      )
      expect(wrapper.text()).toContain('Règlement du 12 oct. 2026')

      await router.back()
      await flushPromises()

      expect(api.getTransactions).toHaveBeenCalledTimes(3)
      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ settlementId: undefined, type: 'EXPENSE' })
      )
    })

    it('ignores its own mirroring of the filters into the URL', async () => {
      const wrapper = await mountAt({ type: 'EXPENSE' })

      await wrapper
        .find('[data-testid="transactions-category-filter"]')
        .setValue('cat-2')
      await flushPromises()

      // One request for the change, none for the URL it wrote.
      expect(api.getTransactions).toHaveBeenCalledTimes(2)
      expect(router.currentRoute.value.query).toEqual({
        type: 'EXPENSE',
        category: 'cat-2',
      })
    })

    it('a recurrence badge replaces the filters instead of adding to them', async () => {
      const wrapper = await mountAt({ type: 'EXPENSE', account: 'Checking' })
      const listed = await vi.mocked(api.getTransactions)()
      vi.mocked(api.getTransactions).mockResolvedValue({
        ...listed,
        data: listed.data.map(tx => ({
          ...tx,
          recurrence: {
            status: 'ACTIVE' as const,
            period: 'MONTHLY' as const,
            merchantKey: 'com netflix',
            amountBucket: 15,
            label: 'CB Netflix.com',
            name: 'Netflix',
            linked: false,
          },
        })),
      })
      await wrapper
        .find('[data-testid="transactions-type-filter"]')
        .setValue('ALL')
      await flushPromises()
      await wrapper
        .find('[data-testid="transactions-type-filter"]')
        .setValue('EXPENSE')
      await flushPromises()

      await wrapper.find('[data-testid="recurrence-badge"]').trigger('click')
      await flushPromises()

      expect(api.getTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          recurrence: '15:com netflix',
          type: undefined,
          account: undefined,
        })
      )
      expect(router.currentRoute.value.query).toEqual({
        recurrence: '15:com netflix',
        recurrenceLabel: 'Netflix',
      })
    })
  })

  describe('links from a row to exact lists', () => {
    it('offers the rows a settlement touched, beside the detail it opens', async () => {
      setupDefaultMocks([
        makeTx({
          id: 'inc-1',
          type: 'INCOME',
          amount: 50,
          settlements: [
            {
              id: 'stl-1',
              personId: 'p-1',
              personName: 'Marie',
              amountUsed: 30,
            },
          ],
        }),
      ])
      await router.replace({ query: {} })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      const link = wrapper.find('[data-testid="settlement-rows-link-stl-1"]')
      expect(link.attributes('href')).toBe(
        '/transactions?settlement=stl-1&label=R%C3%A8glement+de+Marie'
      )
      // The link beside it still opens the detail.
      expect(api.getSettlement).not.toHaveBeenCalled()
    })

    it('offers the income that repaid a debt, once cash came in', async () => {
      setupDefaultMocks()
      vi.mocked(api.getReimbursements).mockResolvedValue([
        {
          id: 'r-1',
          transactionId: 'tx-1',
          personId: 'p-1',
          personName: 'Marie',
          expenseCategoryId: 'cat-1',
          expenseCategoryName: 'Alimentation',
          amount: 2,
          amountReceived: 2,
          amountRemaining: 0,
          status: 'COMPLETED',
          note: null,
          settlementIds: ['stl-9'],
          incomeTransactionIds: ['inc-9'],
          createdAt: '2026-01-15T00:00:00.000Z',
          updatedAt: '2026-01-15T00:00:00.000Z',
        },
      ])
      await router.replace({ query: {} })
      const wrapper = mount(TransactionsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            CategorySubcategoryModal: true,
            TransactionReimbursementModal: true,
            BulkCategoryModal: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(
        wrapper
          .find('[data-testid="reimbursement-income-link-r-1"]')
          .attributes('href')
      ).toBe('/transactions?ids=inc-9&label=Revenu+ayant+rembours%C3%A9+Marie')
    })
  })
})
