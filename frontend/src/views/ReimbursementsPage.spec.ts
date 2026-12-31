import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises, DOMWrapper } from '@vue/test-utils'
import { createRouter, createWebHistory } from 'vue-router'
import { setActivePinia, createPinia } from 'pinia'
import ReimbursementsPage from './ReimbursementsPage.vue'

// Mock the API
vi.mock('@/lib/api', () => ({
  api: {
    getPersons: vi.fn(),
    createPerson: vi.fn(),
    updatePerson: vi.fn(),
    deletePerson: vi.fn(),
    getTransactions: vi.fn(),
    getCategories: vi.fn(),
    getReimbursements: vi.fn(),
    createReimbursement: vi.fn(),
    deleteReimbursement: vi.fn(),
    getSettlements: vi.fn(),
    deleteSettlement: vi.fn(),
  },
  // Re-exported by the module under test; without it the page's category
  // fallbacks silently read `undefined`.
  UNCATEGORIZED_CATEGORY_ID: '__uncategorized__',
}))

const mockToast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}))
vi.mock('@/composables/useToast', () => ({ useToast: () => mockToast }))

const mockSendPersonPdf = vi.hoisted(() => vi.fn())
// Mock the pdf export composable
vi.mock('@/composables/usePdfExport', () => ({
  canShareFiles: () => false,
  usePdfExport: () => ({
    exportReimbursementsToPdf: vi.fn(),
    sendPersonPdf: mockSendPersonPdf,
  }),
}))

import { api } from '@/lib/api'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: { template: '<div>Home</div>' } },
    {
      path: '/reimbursements',
      name: 'reimbursements',
      component: ReimbursementsPage,
    },
    {
      path: '/transactions',
      name: 'transactions',
      component: { template: '<div>Transactions</div>' },
    },
  ],
})

describe('ReimbursementsPage', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  const mockPersons = [
    {
      id: '1',
      name: 'Alice Dupont',
      email: 'alice@example.com',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
    },
    {
      id: '2',
      name: 'Bob Martin',
      email: null,
      createdAt: '2024-01-02T00:00:00.000Z',
      updatedAt: '2024-01-02T00:00:00.000Z',
    },
  ]

  const mockReimbursements = [
    {
      id: 'r1',
      transactionId: '1',
      personId: '1',
      personName: 'Alice Dupont',
      categoryId: null,
      categoryName: null,
      // Debts are grouped by the expense they repay, not by the income
      // category the money was expected on.
      expenseCategoryId: 'cat1',
      expenseCategoryName: 'Alimentation',
      amount: 25,
      amountReceived: 0,
      amountRemaining: 25,
      status: 'PENDING' as const,
      note: null,
      createdAt: '2024-01-15T00:00:00.000Z',
      updatedAt: '2024-01-15T00:00:00.000Z',
      settlementIds: [],
      incomeTransactionIds: [],
    },
    {
      id: 'r2',
      transactionId: '3',
      personId: '1',
      personName: 'Alice Dupont',
      categoryId: null,
      categoryName: null,
      expenseCategoryId: 'cat2',
      expenseCategoryName: 'Sante',
      amount: 20,
      amountReceived: 0,
      amountRemaining: 20,
      status: 'PENDING' as const,
      note: null,
      createdAt: '2024-01-20T00:00:00.000Z',
      updatedAt: '2024-01-20T00:00:00.000Z',
      settlementIds: [],
      incomeTransactionIds: [],
    },
  ]

  // Helper to set up default mocks
  const setupDefaultMocks = () => {
    vi.mocked(api.getPersons).mockResolvedValue([])
    vi.mocked(api.getReimbursements).mockResolvedValue([])
    vi.mocked(api.getSettlements).mockResolvedValue([])
  }

  const mountComponent = async () => {
    setupDefaultMocks()
    const wrapper = mount(ReimbursementsPage, {
      global: {
        plugins: [router],
        stubs: {
          Teleport: true,
          SettlementModal: true,
          SettlementHistorySection: true,
          SettlementDetailModal: true,
        },
      },
    })
    await flushPromises()
    return wrapper
  }

  describe('Page display', () => {
    it('should display page title', async () => {
      const wrapper = await mountComponent()

      expect(wrapper.text()).toContain('Remboursements')
    })

    it('should display page description', async () => {
      const wrapper = await mountComponent()

      expect(wrapper.text()).toContain(
        'Un virement reçu se règle ici, ou depuis sa ligne dans Transactions.'
      )
    })

    it('offers one link to Transactions per screen', async () => {
      // Empty: the empty state carries the link, the header stays quiet.
      const empty = await mountComponent()
      expect(empty.text()).not.toContain('Voir les transactions')
      expect(empty.text()).toContain('Aller aux transactions')

      // With debts: the header carries it, the empty state is gone.
      vi.mocked(api.getReimbursements).mockResolvedValue(mockReimbursements)
      const withDebts = mount(ReimbursementsPage, {
        global: { plugins: [router], stubs: { Teleport: true } },
      })
      await flushPromises()
      expect(withDebts.text()).toContain('Voir les transactions')
      expect(withDebts.text()).not.toContain('Aller aux transactions')
    })

    it('stands in with a skeleton while the first load is in flight', async () => {
      let resolve: (value: never[]) => void = () => {}
      vi.mocked(api.getReimbursements).mockReturnValue(
        new Promise(r => {
          resolve = r
        })
      )
      const wrapper = mount(ReimbursementsPage, {
        global: { plugins: [router], stubs: { Teleport: true } },
      })
      await flushPromises()
      expect(
        wrapper.find('[data-testid="reimbursements-loading"]').exists()
      ).toBe(true)
      expect(wrapper.text()).not.toContain('Aucun remboursement en cours')

      resolve([])
      await flushPromises()
      expect(
        wrapper.find('[data-testid="reimbursements-loading"]').exists()
      ).toBe(false)
      expect(wrapper.text()).toContain('Aucun remboursement en cours')
    })

    it('should fetch persons and reimbursements on mount', async () => {
      await mountComponent()

      expect(api.getPersons).toHaveBeenCalled()
      expect(api.getReimbursements).toHaveBeenCalled()
      expect(api.getSettlements).toHaveBeenCalled()
    })
  })

  describe('Persons section', () => {
    it('renames a person through an explicit pencil, as Récurrences does', async () => {
      setupDefaultMocks()
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      const wrapper = mount(ReimbursementsPage, {
        global: { plugins: [router], stubs: { Teleport: true } },
      })
      await flushPromises()

      // The name is text, not a secret button.
      expect(
        wrapper.find('button[aria-label="Renommer Alice Dupont"]').exists()
      ).toBe(true)
      await wrapper
        .get('button[aria-label="Renommer Alice Dupont"]')
        .trigger('click')
      expect(
        wrapper.find('button[aria-label="Enregistrer le nom"]').exists()
      ).toBe(true)
    })

    it('should display "Personnes" section title', async () => {
      const wrapper = await mountComponent()

      expect(wrapper.text()).toContain('Personnes')
    })

    it('should display empty state when no persons', async () => {
      const wrapper = await mountComponent()

      expect(wrapper.text()).toContain('Aucune personne ajoutée')
    })

    it('should display person cards when persons exist', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(wrapper.text()).toContain('Alice Dupont')
      expect(wrapper.text()).toContain('Bob Martin')
    })

    it('should display person email when available', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(wrapper.text()).toContain('alice@example.com')
    })

    it('should display "Pas d\'email" when email is null', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(wrapper.text()).toContain("Pas d'email")
    })
  })

  describe('Add person', () => {
    it('should have input fields for name and email', async () => {
      const wrapper = await mountComponent()

      const nameInput = wrapper.find('input[placeholder="Nom de la personne"]')
      const emailInput = wrapper.find('input[placeholder="Email (optionnel)"]')

      expect(nameInput.exists()).toBe(true)
      expect(emailInput.exists()).toBe(true)
    })

    it('should have disabled add button when name is empty', async () => {
      const wrapper = await mountComponent()

      const addButton = wrapper.find('button:disabled')
      expect(addButton.text()).toContain('Ajouter')
    })

    it('should enable add button when name is filled', async () => {
      const wrapper = await mountComponent()

      const nameInput = wrapper.find('input[placeholder="Nom de la personne"]')
      await nameInput.setValue('Nouveau Nom')

      const addButton = wrapper
        .findAll('button')
        .find(b => b.text().includes('Ajouter'))
      expect(addButton?.attributes('disabled')).toBeUndefined()
    })

    it('should call createPerson API when adding a person', async () => {
      vi.mocked(api.createPerson).mockResolvedValue({
        id: '3',
        name: 'Charlie',
        email: 'charlie@example.com',
        createdAt: '2024-01-03T00:00:00.000Z',
        updatedAt: '2024-01-03T00:00:00.000Z',
      })

      const wrapper = await mountComponent()

      const nameInput = wrapper.find('input[placeholder="Nom de la personne"]')
      const emailInput = wrapper.find('input[placeholder="Email (optionnel)"]')
      await nameInput.setValue('Charlie')
      await emailInput.setValue('charlie@example.com')

      // Submit the form directly instead of clicking the button
      const form = wrapper.find('form')
      await form.trigger('submit')
      await flushPromises()

      expect(api.createPerson).toHaveBeenCalledWith({
        name: 'Charlie',
        email: 'charlie@example.com',
      })
    })

    it('should clear inputs after successful add', async () => {
      vi.mocked(api.createPerson).mockResolvedValue({
        id: '3',
        name: 'Charlie',
        email: null,
        createdAt: '2024-01-03T00:00:00.000Z',
        updatedAt: '2024-01-03T00:00:00.000Z',
      })

      const wrapper = await mountComponent()

      const nameInput = wrapper.find('input[placeholder="Nom de la personne"]')
      await nameInput.setValue('Charlie')

      // Submit the form directly instead of clicking the button
      const form = wrapper.find('form')
      await form.trigger('submit')
      await flushPromises()

      expect((nameInput.element as HTMLInputElement).value).toBe('')
    })
  })

  describe('Delete person with confirmation modal', () => {
    it('should show confirmation modal when clicking delete', async () => {
      const testPersons = [
        {
          id: 'test-1',
          name: 'Test Person',
          email: 'test@example.com',
          createdAt: '2024-01-01T00:00:00.000Z',
          updatedAt: '2024-01-01T00:00:00.000Z',
        },
      ]
      vi.mocked(api.getPersons).mockResolvedValue(testPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue([])
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: {
              template: '<div><slot /></div>',
            },
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      const deleteButton = wrapper.find('button[aria-label^="Supprimer "]')
      await deleteButton.trigger('click')

      expect(wrapper.text()).toContain('Supprimer cette personne ?')
      expect(wrapper.text()).toContain('Test Person')
      expect(wrapper.text()).toContain('irréversible')
    })

    it('should close modal when clicking cancel', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue([])
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: {
              template: '<div><slot /></div>',
            },
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      const deleteButton = wrapper.find('button[aria-label^="Supprimer "]')
      await deleteButton.trigger('click')

      expect(wrapper.text()).toContain('Supprimer cette personne ?')

      // Find and click the Annuler button in modal
      const modalButtons = wrapper.findAll('button')
      const cancelButton = modalButtons.find(
        b =>
          b.text() === 'Annuler' && b.classes().some(c => c.includes('bg-gray'))
      )
      await cancelButton?.trigger('click')

      expect(wrapper.text()).not.toContain('Supprimer cette personne ?')
    })

    it('should call deletePerson API when confirming delete', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue([])
      vi.mocked(api.getSettlements).mockResolvedValue([])
      vi.mocked(api.deletePerson).mockResolvedValue()

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: {
              template: '<div><slot /></div>',
            },
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      const deleteButton = wrapper.find('button[aria-label^="Supprimer "]')
      await deleteButton.trigger('click')

      // Find and click the Supprimer button in modal
      const modalButtons = wrapper.findAll('button')
      const confirmButton = modalButtons.find(
        b =>
          b.text() === 'Supprimer' &&
          b.classes().some(c => c.includes('bg-red'))
      )
      await confirmButton?.trigger('click')
      await flushPromises()

      expect(api.deletePerson).toHaveBeenCalledWith('1')
    })
  })

  describe('Summary section', () => {
    it('should display summary section when reimbursements exist', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue(mockReimbursements)
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(wrapper.text()).toContain('Récapitulatif des remboursements')
      expect(wrapper.text()).toContain('Total général')
    })

    it('heads each person with what is still owed, not the initial debt', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue(
        mockReimbursements.map(r =>
          r.id === 'r1' ? { ...r, amountReceived: 10, amountRemaining: 15 } : r
        )
      )
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      // 15 + 20 still due, out of 25 + 20 initially, 10 received.
      const big = wrapper.get('[data-testid="person-remaining"]').text()
      expect(big).toContain('35')
      expect(big).not.toContain('45')
      expect(wrapper.text()).toContain('restant dû')
      expect(wrapper.text()).toMatch(/10,00\s*€ reçus sur 45,00\s*€/)
    })

    it('says everything is settled instead of an empty summary', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue(
        mockReimbursements.map(r => ({
          ...r,
          amountReceived: r.amount,
          amountRemaining: 0,
          status: 'COMPLETED' as const,
        }))
      )
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(
        wrapper.find('[data-testid="reimbursements-settled"]').text()
      ).toContain('Tout est soldé')
      expect(wrapper.text()).not.toContain('Récapitulatif des remboursements')
      expect(wrapper.text()).not.toContain('Aucun remboursement en cours')
    })

    it('should display person totals in summary', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue(mockReimbursements)
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      // Alice should appear in summary with her reimbursements
      expect(wrapper.text()).toContain('Alice Dupont')
    })

    it('should display category breakdown in summary', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue(mockReimbursements)
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(wrapper.text()).toContain('Alimentation')
      expect(wrapper.text()).toContain('Sante')
    })

    it('folds a category with v-show and says whether it is open', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue(mockReimbursements)
      vi.mocked(api.getSettlements).mockResolvedValue([])
      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      const toggle = wrapper.get('button[aria-controls="debts-1-cat1"]')
      const region = wrapper.get('[data-testid="debts-1-cat1"]')
      expect(toggle.attributes('aria-expanded')).toBe('false')
      // happy-dom's isVisible() cannot see v-show: read the style.
      expect(region.attributes('style')).toContain('display: none')

      await toggle.trigger('click')

      expect(toggle.attributes('aria-expanded')).toBe('true')
      expect(region.attributes('style') ?? '').not.toContain('display: none')
    })

    it('should not display summary when no reimbursements', async () => {
      const wrapper = await mountComponent()

      expect(wrapper.text()).not.toContain('Récapitulatif des remboursements')
    })

    it('should display empty state message when no reimbursements', async () => {
      const wrapper = await mountComponent()

      expect(wrapper.text()).toContain('Aucun remboursement en cours')
    })

    it('should display link to transactions in empty state', async () => {
      const wrapper = await mountComponent()

      expect(wrapper.text()).toContain('Aller aux transactions')
    })
  })

  describe('Settlement functionality', () => {
    it('should display settlement button for persons with pending reimbursements', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue(mockReimbursements)
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(wrapper.text()).toContain('Enregistrer un règlement')
      // On a phone the amount is already in the card: the button fits a line.
      const amount = wrapper.get('[data-testid="settle-amount"]')
      expect(amount.text()).toContain('en attente')
      expect(amount.classes()).toContain('max-sm:hidden')
    })

    /**
     * The page owns which modal opens and what it is handed. Both are stubbed
     * here, so these assertions are about the wiring alone — the modals'
     * own behaviour lives in their specs.
     */
    describe('routing a click to the right modal', () => {
      // Distinct descriptions so a row can be addressed by its button title.
      const DESCRIPTIONS = ['Monoprix', 'Pharmacie']
      const named = mockReimbursements.map((reimbursement, index) => ({
        ...reimbursement,
        transaction: {
          id: reimbursement.transactionId,
          date: reimbursement.createdAt.slice(0, 10),
          description: DESCRIPTIONS[index] ?? 'Transaction',
          amount: -reimbursement.amount,
        },
      }))

      const mountWithDebts = async (teleport = true) => {
        vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
        vi.mocked(api.getReimbursements).mockResolvedValue(named)
        vi.mocked(api.getSettlements).mockResolvedValue([])

        const wrapper = mount(ReimbursementsPage, {
          global: {
            plugins: [router],
            stubs: {
              Teleport: teleport,
              SettlementModal: true,
              SingleSettlementModal: true,
              SettlementHistorySection: true,
              SettlementDetailModal: true,
            },
          },
        })
        await flushPromises()
        return wrapper
      }

      const single = (wrapper: ReturnType<typeof mount>) =>
        wrapper.findComponent({ name: 'SingleSettlementModal' })
      const multi = (wrapper: ReturnType<typeof mount>) =>
        wrapper.findComponent({ name: 'SettlementModal' })

      it('hands the clicked line to the single-line modal', async () => {
        const wrapper = await mountWithDebts()

        await wrapper
          .get('button[title="Régler uniquement Pharmacie"]')
          .trigger('click')

        expect(single(wrapper).props('isOpen')).toBe(true)
        // The whole debt travels, not just its id: the modal shows the
        // description, the category and what is still due.
        expect(single(wrapper).props('reimbursement')).toMatchObject({
          id: 'r2',
          personId: '1',
          amountRemaining: 20,
        })
        // And the two-step modal stays shut.
        expect(multi(wrapper).props('isOpen')).toBe(false)
      })

      it('opens the multi-line modal on the person, with every pending debt', async () => {
        const wrapper = await mountWithDebts()

        const personButton = wrapper
          .findAll('button')
          .find(button => button.text().includes('Enregistrer un règlement'))
        await personButton?.trigger('click')

        expect(multi(wrapper).props('isOpen')).toBe(true)
        expect(multi(wrapper).props('personName')).toBe('Alice Dupont')
        expect(multi(wrapper).props('pendingReimbursements')).toHaveLength(2)
        expect(single(wrapper).props('isOpen')).toBe(false)
      })

      it('reloads the reimbursements once a settlement lands', async () => {
        const wrapper = await mountWithDebts()
        vi.mocked(api.getReimbursements).mockClear()

        await wrapper
          .get('button[title="Régler uniquement Monoprix"]')
          .trigger('click')
        single(wrapper).vm.$emit('confirm', {
          id: 'settlement-1',
          personId: '1',
          personName: 'Alice Dupont',
          amountUsed: 25,
          reimbursements: [{ reimbursementId: 'r1', amountSettled: 25 }],
        })
        await flushPromises()

        // Without this the page would keep showing a debt that is now settled.
        expect(api.getReimbursements).toHaveBeenCalled()
        expect(mockToast.success).toHaveBeenCalledWith(
          expect.stringMatching(/enregistré .*Reste dû\s: 20,00\s€\.$/),
          expect.objectContaining({ label: 'Annuler' })
        )

        // The toast takes it back, without a trip to the history.
        vi.mocked(api.deleteSettlement).mockResolvedValue(undefined)
        const action = mockToast.success.mock.calls.at(-1)?.[1] as {
          run: () => void
        }
        action.run()
        await flushPromises()
        expect(api.deleteSettlement).toHaveBeenCalledWith('settlement-1')
      })

      it('corrects a debt, up to what the other shares leave of the expense', async () => {
        const wrapper = await mountWithDebts()

        await wrapper.get('[data-testid="debt-edit-r2"]').trigger('click')

        const modal = wrapper.findComponent({
          name: 'TransactionReimbursementModal',
        })
        expect(modal.props('isOpen')).toBe(true)
        expect(modal.props('remainingAmount')).toBe(20)
        expect(modal.props('reimbursement')).toMatchObject({ id: 'r2' })
      })

      it("sends a person's own debts, and says the file was saved", async () => {
        const wrapper = await mountWithDebts()
        mockSendPersonPdf.mockResolvedValue('saved')

        await wrapper.get('[data-testid="person-send-1"]').trigger('click')
        await flushPromises()

        expect(mockSendPersonPdf).toHaveBeenCalledWith(
          expect.objectContaining({ personId: '1', totalRemaining: 45 })
        )
        expect(mockToast.success).toHaveBeenCalledWith(
          'Détail de Alice Dupont téléchargé en PDF',
          undefined
        )
      })

      it('says what goes with a person who owes money, and asks for the name', async () => {
        // The real Teleport: its stub remounts the field on every render,
        // which would lose what was typed.
        const wrapper = await mountWithDebts(false)
        vi.mocked(api.deletePerson).mockResolvedValue()
        const inBody = (testId: string) =>
          new DOMWrapper(
            document.body.querySelector(`[data-testid="${testId}"]`)
          )

        await wrapper
          .get('button[aria-label="Supprimer Alice Dupont"]')
          .trigger('click')

        expect(inBody('person-delete-owed').text()).toMatch(
          /Alice Dupont vous doit encore\s+45,00\s€\./
        )
        expect(document.body.textContent).toContain(
          'Supprimés aussi : 2 remboursements.'
        )
        const confirm = inBody('confirm-dialog-confirm')
        expect(confirm.attributes('disabled')).toBeDefined()

        await inBody('confirm-typed').setValue('Alice Dupont')
        vi.mocked(api.getReimbursements).mockClear()
        await confirm.trigger('click')
        await flushPromises()

        expect(api.deletePerson).toHaveBeenCalledWith('1')
        // Their debts left with them: the summary must not keep them.
        expect(api.getReimbursements).toHaveBeenCalled()
        wrapper.unmount()
      })
    })

    it('should display PDF export button when reimbursements exist', async () => {
      vi.mocked(api.getPersons).mockResolvedValue(mockPersons)
      vi.mocked(api.getReimbursements).mockResolvedValue(mockReimbursements)
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      expect(wrapper.text()).toContain('Export PDF')
    })
  })

  describe('Error handling', () => {
    it('should display error when persons fetch fails', async () => {
      vi.mocked(api.getPersons).mockRejectedValue(new Error('Network error'))
      vi.mocked(api.getReimbursements).mockResolvedValue([])
      vi.mocked(api.getSettlements).mockResolvedValue([])

      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()

      // The error should be displayed via personsStore.error
      // Check that the component renders without crashing
      expect(wrapper.exists()).toBe(true)
    })

    const mountWith = async () => {
      const wrapper = mount(ReimbursementsPage, {
        global: {
          plugins: [router],
          stubs: {
            Teleport: true,
            SettlementModal: true,
            SettlementHistorySection: true,
            SettlementDetailModal: true,
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    it('says the reimbursements failed instead of "nothing owed", and retries', async () => {
      vi.mocked(api.getPersons).mockResolvedValue([])
      vi.mocked(api.getSettlements).mockResolvedValue([])
      vi.mocked(api.getReimbursements).mockRejectedValueOnce(
        new Error('Le serveur est injoignable.')
      )

      const wrapper = await mountWith()

      expect(
        wrapper.find('[data-testid="reimbursements-error"]').text()
      ).toContain("Les remboursements n'ont pas pu être chargés.")
      expect(wrapper.text()).not.toContain('Aucun remboursement en cours')

      vi.mocked(api.getReimbursements).mockResolvedValueOnce(mockReimbursements)
      await wrapper
        .find('[data-testid="reimbursements-retry"]')
        .trigger('click')
      await flushPromises()

      expect(
        wrapper.find('[data-testid="reimbursements-error"]').exists()
      ).toBe(false)
      expect(wrapper.text()).toContain('Alice Dupont')
    })

    describe('cancelling a settlement', () => {
      const settlement = {
        id: 's1',
        personId: '1',
        personName: 'Alice Dupont',
        incomeTransactionId: 't9',
        incomeTransactionDescription: 'Virement Alice',
        incomeTransactionDate: '2024-02-01',
        incomeTransactionAmount: 45,
        amountUsed: 45,
        note: null,
        createdAt: '2024-02-01T00:00:00.000Z',
        reimbursements: [],
      }

      const askToCancel = async () => {
        vi.mocked(api.getPersons).mockResolvedValue([])
        vi.mocked(api.getReimbursements).mockResolvedValue([])
        vi.mocked(api.getSettlements).mockResolvedValue([settlement])
        const wrapper = await mountWith()
        wrapper
          .findComponent({ name: 'SettlementHistorySection' })
          .vm.$emit('delete', 's1')
        await flushPromises()
        const confirm = wrapper
          .findAll('button')
          .find(b => b.text() === 'Oui, annuler')
        await confirm?.trigger('click')
        await flushPromises()
        return wrapper
      }

      it('closes the question only once the server agreed', async () => {
        vi.mocked(api.deleteSettlement).mockResolvedValue(undefined)
        const wrapper = await askToCancel()

        expect(api.deleteSettlement).toHaveBeenCalledWith('s1')
        expect(mockToast.success).toHaveBeenCalled()
        expect(wrapper.text()).not.toContain('Annuler ce règlement ?')
      })

      it('keeps the question open and says why when it fails', async () => {
        vi.mocked(api.deleteSettlement).mockRejectedValue(
          new Error("Impossible d'annuler le règlement")
        )
        const wrapper = await askToCancel()

        expect(mockToast.error).toHaveBeenCalledWith(
          "Impossible d'annuler le règlement"
        )
        expect(wrapper.text()).toContain('Annuler ce règlement ?')
      })
    })

    it('says the settlement history failed, and retries', async () => {
      vi.mocked(api.getPersons).mockResolvedValue([])
      vi.mocked(api.getReimbursements).mockResolvedValue([])
      vi.mocked(api.getSettlements).mockRejectedValueOnce(new Error('boom'))

      const wrapper = await mountWith()

      expect(wrapper.find('[data-testid="settlements-error"]').exists()).toBe(
        true
      )

      vi.mocked(api.getSettlements).mockResolvedValueOnce([])
      await wrapper.find('[data-testid="settlements-retry"]').trigger('click')
      await flushPromises()

      expect(api.getSettlements).toHaveBeenCalledTimes(2)
      expect(wrapper.find('[data-testid="settlements-error"]').exists()).toBe(
        false
      )
    })
  })

  describe('links to exact lists', () => {
    it('links a person, a category of theirs, a debt and the grand total', async () => {
      setupDefaultMocks()
      vi.mocked(api.getReimbursements).mockResolvedValue(mockReimbursements)
      const wrapper = mount(ReimbursementsPage, {
        global: { plugins: [router], stubs: { Teleport: true } },
      })
      await flushPromises()

      const href = (id: string) =>
        wrapper.get(`[data-testid="${id}"]`).attributes('href')
      expect(href('person-transactions-link-1')).toBe(
        '/transactions?person=1&reimbursement=open&label=Dettes+ouvertes+de+Alice+Dupont'
      )
      expect(href('category-transactions-link-1-cat1')).toContain(
        '/transactions?category=cat1&person=1&reimbursement=open'
      )
      expect(href('debt-transaction-link-r1')).toMatch(
        /^\/transactions\?ids=1(&label=.*)?$/
      )
      expect(href('total-transactions-link')).toBe(
        '/transactions?reimbursement=open&label=Toutes+les+dettes+ouvertes'
      )
    })
  })
})
