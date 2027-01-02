import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createWebHistory } from 'vue-router'
import ImportPage from './ImportPage.vue'

// Mock the API
vi.mock('@/lib/api', () => ({
  api: {
    previewImport: vi.fn(),
    importTransactions: vi.fn(),
    startImport: vi.fn(),
    finalizeImport: vi.fn(),
    getImportLabels: vi.fn(),
    getAccounts: vi.fn(),
  },
}))

// Mock the hash utils (to avoid crypto.subtle issues in tests)
vi.mock('@/lib/hashUtils', () => ({
  // Pairs, matching the real signature: the hash travels with its
  // transaction rather than in a parallel array.
  computeAllHashes: vi.fn().mockImplementation((transactions: unknown[]) =>
    Promise.resolve(
      transactions.map((transaction, i) => ({
        transaction,
        hash: `hash-${i}`,
      }))
    )
  ),
}))

import { api } from '@/lib/api'
import type { AccountDto } from '@/lib/api'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: { template: '<div>Home</div>' } },
    { path: '/import', name: 'import', component: ImportPage },
    {
      path: '/import/recap/:id',
      name: 'import-recap',
      component: { template: '<div>Recap</div>' },
    },
    { path: '/accounts', name: 'accounts', component: { template: '<div />' } },
  ],
})

describe('ImportPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.getAccounts).mockResolvedValue([])
    vi.mocked(api.getImportLabels).mockImplementation(async labels =>
      labels.map(label => ({ label, accountId: null, accountName: null }))
    )
  })

  it('should render file upload zone', () => {
    const wrapper = mount(ImportPage, {
      global: {
        plugins: [router],
      },
    })

    expect(wrapper.text()).toContain('Import de transactions')
    expect(wrapper.text()).toContain('Glissez-déposez votre fichier CSV')
    expect(wrapper.find('input[type="file"]').exists()).toBe(true)
  })

  it('should reject non-CSV files', async () => {
    const wrapper = mount(ImportPage, {
      global: {
        plugins: [router],
      },
    })

    const file = new File(['test'], 'test.txt', { type: 'text/plain' })
    const input = wrapper.find('input[type="file"]')

    // Simulate file selection
    Object.defineProperty(input.element, 'files', {
      value: [file],
    })
    await input.trigger('change')

    expect(wrapper.text()).toContain('Veuillez sélectionner un fichier CSV')
  })

  describe('CSV parsing', () => {
    it('should parse valid Bankin CSV format', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Restaurant";"Compte Courant";"-45.50";"Alimentation";"Restaurant - Autres";"Note test";"Oui"
"16/01/2024";"Salaire";"Compte Courant";"2500.00";"Entrées d'argent";"Salaires";"";"Non"`

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      // Should show preview
      expect(wrapper.text()).toContain("Aperçu de l'import")
      expect(wrapper.text()).toContain('2') // 2 transactions
      expect(wrapper.text()).toContain('Restaurant')
    })

    it('should convert date from DD/MM/YYYY to ISO format', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"27/11/2025";"Test";"Compte";"−50.00";"Cat";"Sub";"";"Oui"`

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      // Check the date is displayed in French format (converted from ISO)
      expect(wrapper.text()).toContain('27/11/2025')
    })

    it('should classify expenses and income based on amount sign', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Dépense";"Compte";"-100.00";"Cat";"Sub";"";"Oui"
"16/01/2024";"Revenu";"Compte";"500.00";"Cat";"Sub";"";"Oui"`

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      // Should have both expense (red) and income (green) amounts
      expect(wrapper.html()).toContain('text-gray-900') // expense
      expect(wrapper.html()).toContain('text-green-700') // income
    })

    it('should convert Oui/Non to boolean isPointed', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Test Oui";"Compte";"-50.00";"Cat";"Sub";"";"Oui"
"16/01/2024";"Test Non";"Compte";"-30.00";"Cat";"Sub";"";"Non"`

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      expect(wrapper.text()).toContain('2') // 2 transactions parsed
    })

    /** Feed a CSV through the file input and settle. */
    const upload = async (
      csvContent: string
    ): Promise<ReturnType<typeof mount>> => {
      const wrapper = mount(ImportPage, { global: { plugins: [router] } })
      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')
      Object.defineProperty(input.element, 'files', { value: [file] })
      await input.trigger('change')
      await flushPromises()
      return wrapper
    }

    describe('a note written on two lines', () => {
      // Taken from the export that exposed the bug: the note carries a
      // newline, which used to split the record in two and lose it.
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"08/10/2025";"Prlv Sepa Amnesty";"Perso CIC";"-15.0";"Divers";"Dons";"";"Oui"
"08/10/2025";"Prlv Sepa Paypal";"Perso CIC";"-126.0";"Vacances";"Vacances - Autres";"Logement Hyrox Paris (2/2)
Attente Remb. Danaé";"Oui"
"07/10/2025";"Vir Fabron Aubert";"Perso CIC";"6.65";"Entrées d'argent";"Remboursements";"";"Oui"`

      it('imports it instead of dropping it', async () => {
        const wrapper = await upload(csvContent)

        expect(wrapper.text()).toContain("Aperçu de l'import")
        expect(wrapper.text()).toContain('Prlv Sepa Paypal')
      })

      it('keeps all three transactions', async () => {
        const wrapper = await upload(csvContent)

        expect(wrapper.text()).toContain('Prlv Sepa Amnesty')
        expect(wrapper.text()).toContain('Prlv Sepa Paypal')
        expect(wrapper.text()).toContain('Vir Fabron Aubert')
      })

      it('reports nothing as skipped', async () => {
        const wrapper = await upload(csvContent)

        expect(wrapper.find('[data-testid="skipped-rows"]').exists()).toBe(
          false
        )
      })
    })

    describe('rows it cannot use', () => {
      it('names the line and the reason instead of dropping in silence', async () => {
        const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Bon";"Compte";"-45.50";"Cat";"Sub";"";"Oui"
"pas une date";"Mauvaise date";"Compte";"-10.00";"Cat";"Sub";"";"Oui"`

        const wrapper = await upload(csvContent)

        const warning = wrapper.get('[data-testid="skipped-rows"]')
        expect(warning.text()).toContain('Ligne 3')
        expect(warning.text()).toContain('date illisible')
        expect(warning.text()).toContain('Mauvaise date')
      })

      it('says so when a row is short of columns', async () => {
        const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Bon";"Compte";"-45.50";"Cat";"Sub";"";"Oui"
"15/01/2024";"Tronquee"`

        const wrapper = await upload(csvContent)

        expect(wrapper.get('[data-testid="skipped-rows"]').text()).toContain(
          '2 colonnes au lieu de 8'
        )
      })

      it('says so when the amount cannot be read', async () => {
        const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Bon";"Compte";"-45.50";"Cat";"Sub";"";"Oui"
"15/01/2024";"Montant casse";"Compte";"abc";"Cat";"Sub";"";"Oui"`

        const wrapper = await upload(csvContent)

        expect(wrapper.get('[data-testid="skipped-rows"]').text()).toContain(
          'montant illisible'
        )
      })

      it('still imports everything it could read', async () => {
        const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Bon";"Compte";"-45.50";"Cat";"Sub";"";"Oui"
"pas une date";"Mauvaise";"Compte";"-10.00";"Cat";"Sub";"";"Oui"`

        const wrapper = await upload(csvContent)

        expect(wrapper.text()).toContain("Aperçu de l'import")
        expect(wrapper.text()).toContain('Bon')
      })
    })

    it('should handle quoted fields with semicolons', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Description; avec point-virgule";"Compte";"-50.00";"Cat";"Sub";"";"Oui"`

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      expect(wrapper.text()).toContain('Description; avec point-virgule')
    })

    it('should reject invalid CSV format', async () => {
      const csvContent = `Invalid;Header;Format
"data";"data";"data"`

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      expect(wrapper.text()).toContain('Format CSV invalide')
    })

    it('should use subcategory as category for income transactions', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Salaire janvier";"Compte Courant";"2500.00";"Entrées d'argent";"Salaires";"";"Oui"
"16/01/2024";"Restaurant";"Compte Courant";"-45.00";"Alimentation";"Restaurant";"";"Non"`

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      // Income transaction should use subcategory "Salaires" as category
      expect(wrapper.text()).toContain('Salaires')
      // Expense transaction should keep original category "Alimentation"
      expect(wrapper.text()).toContain('Alimentation')
      // The original category "Entrées d'argent" should not appear
      expect(wrapper.text()).not.toContain("Entrées d'argent")
    })
  })

  describe('import submission', () => {
    it('frees the button and says why when the import cannot start', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Test";"Compte";"-50.00";"Cat";"Sub";"";"Oui"`
      vi.mocked(api.previewImport).mockResolvedValue({
        newCount: 1,
        internalDuplicateCount: 0,
        externalDuplicateCount: 0,
        total: 1,
        internalDuplicates: [],
        externalDuplicates: [],
      })
      vi.mocked(api.startImport).mockRejectedValue(
        new Error("Impossible de démarrer l'import")
      )

      const wrapper = mount(ImportPage, { global: { plugins: [router] } })
      const file = new File([csvContent], 'export.CSV', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')
      Object.defineProperty(input.element, 'files', { value: [file] })
      await input.trigger('change')
      await flushPromises()

      // An upper-case extension is still a CSV.
      expect(wrapper.text()).toContain("Aperçu de l'import")

      const submit = wrapper
        .findAll('button')
        .find(b => b.text().startsWith('Importer'))
      await submit?.trigger('click')
      await flushPromises()

      expect(wrapper.text()).toContain("Impossible de démarrer l'import")
      expect(wrapper.text()).not.toContain('Import en cours')
      expect(api.importTransactions).not.toHaveBeenCalled()
    })

    it('keeps the file input reachable from the keyboard', () => {
      const wrapper = mount(ImportPage, { global: { plugins: [router] } })
      const input = wrapper.get('[data-testid="import-file-input"]')
      expect(input.classes()).toContain('sr-only')
      expect(input.classes()).not.toContain('hidden')
    })

    it('should call API and navigate to recap on successful import', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Test";"Compte";"-50.00";"Cat";"Sub";"";"Oui"`

      // Mock preview with no duplicates (triggers direct import)
      vi.mocked(api.previewImport).mockResolvedValue({
        newCount: 1,
        internalDuplicateCount: 0,
        externalDuplicateCount: 0,
        total: 1,
        internalDuplicates: [],
        externalDuplicates: [],
      })

      // Mock startImport to return an import history with ID
      vi.mocked(api.startImport).mockResolvedValue({
        id: 'import-123',
        status: 'IN_PROGRESS',
        transactionsImported: 0,
        categoriesCreated: 0,
        duplicatesSkipped: 0,
        totalInFile: 1,
        dateRangeStart: null,
        dateRangeEnd: null,
        accounts: [],
        fileName: 'export.csv',
        createdAt: new Date().toISOString(),
      })

      vi.mocked(api.importTransactions).mockResolvedValue({
        imported: 1,
        duplicates: 0,
        total: 1,
      })

      vi.mocked(api.finalizeImport).mockResolvedValue({
        id: 'import-123',
        status: 'COMPLETED',
        transactionsImported: 1,
        categoriesCreated: 0,
        duplicatesSkipped: 0,
        totalInFile: 1,
        dateRangeStart: '2024-01-15',
        dateRangeEnd: '2024-01-15',
        accounts: ['Compte'],
        fileName: 'export.csv',
        createdAt: new Date().toISOString(),
      })

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      // Upload file
      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      // Click import button
      const importButton = wrapper
        .findAll('button')
        .find(b => b.text().includes('Importer'))
      expect(importButton).toBeDefined()

      if (importButton) {
        await importButton.trigger('click')
      }
      await flushPromises()

      // Preview is called first, then startImport, then importTransactions, then finalizeImport
      expect(api.previewImport).toHaveBeenCalled()
      expect(api.startImport).toHaveBeenCalled()
      expect(api.importTransactions).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            description: 'Test',
            amount: -50,
            type: 'EXPENSE',
            // Anchored at UTC midnight: a local-midnight Date would serialise
            // to 2024-01-14T23:00:00.000Z in Paris, shifting the transaction
            // into the previous day (and previous month on the 1st).
            date: '2024-01-15T00:00:00.000Z',
          }),
        ]),
        'import-123',
        []
      )
      expect(api.finalizeImport).toHaveBeenCalledWith(
        'import-123',
        expect.objectContaining({
          transactionsImported: 1,
          duplicatesSkipped: 0,
        })
      )
    })

    it('should display error message on import failure', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Test";"Compte";"-50.00";"Cat";"Sub";"";"Oui"`

      // Mock preview to fail
      vi.mocked(api.previewImport).mockRejectedValue(new Error('Server error'))

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      // Upload file
      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      // Click import button
      const importButton = wrapper
        .findAll('button')
        .find(b => b.text().includes('Importer'))
      if (importButton) {
        await importButton.trigger('click')
      }
      await flushPromises()

      expect(wrapper.text()).toContain('Server error')
    })
  })

  describe('what stops a file, and what is already there', () => {
    const HEADER =
      'Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée'

    async function choose(content: string, name = 'export.csv') {
      const wrapper = mount(ImportPage, { global: { plugins: [router] } })
      const input = wrapper.find('input[type="file"]')
      Object.defineProperty(input.element, 'files', {
        value: [new File([content], name, { type: 'text/csv' })],
      })
      await input.trigger('change')
      await flushPromises()
      return wrapper
    }
    const problem = (wrapper: Awaited<ReturnType<typeof choose>>) =>
      wrapper.get('[data-testid="file-problem"]').text()

    it('tells an empty file, one without rows and another format apart', async () => {
      expect(problem(await choose(''))).toContain('Ce fichier est vide')
      expect(problem(await choose(HEADER))).toContain(
        'Aucune transaction dans ce fichier'
      )
      const other = problem(await choose('date_op,label\n2026-01-01,x'))
      expect(other).toContain('Colonnes manquantes : Date, Compte, Montant')
      expect(other).toContain('points-virgules')
    })

    it('refuses rows without an account rather than file them under no name', async () => {
      const wrapper = await choose('Date;Montant\n15/01/2024;-5')
      expect(problem(wrapper)).toContain('Colonne manquante : Compte')
    })

    it('says when the file covers and which accounts before importing', async () => {
      const wrapper = await choose(`${HEADER}
"15/01/2024";"Pain";"Livret";"-5";"Cat";"Sub";"";"Oui"
"02/01/2024";"Lait";"Courant";"-2";"Cat";"Sub";"";"Oui"`)
      const facts = wrapper.get('[data-testid="import-summary-facts"]').text()
      expect(facts).toContain('2 transactions')
      expect(facts).toContain('du 02/01/2024 au 15/01/2024')
      expect(facts).toContain('Courant, Livret')
    })

    it('answers « rien de nouveau » instead of a list of duplicates', async () => {
      vi.mocked(api.previewImport).mockResolvedValue({
        newCount: 0,
        internalDuplicateCount: 0,
        externalDuplicateCount: 1,
        total: 1,
        internalDuplicates: [],
        externalDuplicates: [
          {
            hash: 'h',
            uploaded: {
              index: 0,
              date: '2024-01-15',
              description: 'Pain',
              amount: -5,
              account: 'Courant',
              category: 'Cat',
              type: 'EXPENSE',
            },
            existing: {
              id: 'tx',
              date: '2024-01-15',
              description: 'Pain',
              amount: -5,
              account: 'Courant',
              type: 'EXPENSE',
              createdAt: '2024-01-16',
            },
          },
        ],
      })
      const wrapper = await choose(`${HEADER}
"15/01/2024";"Pain";"Courant";"-5";"Cat";"Sub";"";"Oui"`)
      await wrapper
        .findAll('button')
        .find(b => b.text().startsWith('Importer'))
        ?.trigger('click')
      await flushPromises()

      expect(wrapper.get('[data-testid="nothing-new"]').text()).toContain(
        'Rien de nouveau dans ce fichier'
      )
      expect(api.startImport).not.toHaveBeenCalled()

      await wrapper
        .get('[data-testid="nothing-new-other-file"]')
        .trigger('click')
      expect(wrapper.text()).toContain('Glissez-déposez votre fichier CSV')
    })
  })

  describe('an account of the file nobody here knows', () => {
    const CSV = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Pain";"Perso Bourso";"-5";"Cat";"Sub";"";"Oui"`

    function account(id: string, name: string): AccountDto {
      return {
        id,
        name,
        type: 'STANDARD',
        divisor: 1,
        isExcludedFromBudget: false,
        isExcludedFromStats: false,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      }
    }

    async function choose() {
      vi.mocked(api.previewImport).mockResolvedValue({
        newCount: 1,
        internalDuplicateCount: 0,
        externalDuplicateCount: 0,
        total: 1,
        internalDuplicates: [],
        externalDuplicates: [],
      })
      vi.mocked(api.startImport).mockRejectedValue(new Error('stop ici'))
      const wrapper = mount(ImportPage, { global: { plugins: [router] } })
      const input = wrapper.find('input[type="file"]')
      Object.defineProperty(input.element, 'files', {
        value: [new File([CSV], 'export.csv', { type: 'text/csv' })],
      })
      await input.trigger('change')
      await flushPromises()
      return wrapper
    }
    async function submit(wrapper: Awaited<ReturnType<typeof choose>>) {
      await wrapper
        .findAll('button')
        .find(b => b.text().startsWith('Importer'))
        ?.trigger('click')
      await flushPromises()
    }
    const SELECT = '[data-testid="import-label-select"]'

    it('asks nothing of a first import: it could only be a new account', async () => {
      const wrapper = await choose()
      expect(wrapper.find('[data-testid="import-labels"]').exists()).toBe(false)
      await submit(wrapper)
      expect(api.previewImport).toHaveBeenCalled()
    })

    it('waits for an answer, then sends it with the file', async () => {
      vi.mocked(api.getAccounts).mockResolvedValue([
        account('a1', 'BoursoBank'),
      ])
      const wrapper = await choose()
      document.body.append(wrapper.element)

      await submit(wrapper)
      // The question may be off the screen: the focus brings it back.
      expect(document.activeElement).toBe(wrapper.get(SELECT).element)
      expect(api.previewImport).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain("Choisissez un compte avant d'importer.")

      await wrapper.get(SELECT).setValue('a1')
      await submit(wrapper)
      expect(api.previewImport).toHaveBeenCalledWith(expect.anything(), [
        { label: 'Perso Bourso', accountId: 'a1' },
      ])
    })

    it('sends no choice for a new account', async () => {
      vi.mocked(api.getAccounts).mockResolvedValue([
        account('a1', 'BoursoBank'),
      ])
      const wrapper = await choose()
      await wrapper.get(SELECT).setValue('new')
      await submit(wrapper)
      expect(api.previewImport).toHaveBeenCalledWith(expect.anything(), [])
    })

    it('does not ask about a known one, and says its name here', async () => {
      vi.mocked(api.getAccounts).mockResolvedValue([
        account('a1', 'BoursoBank'),
      ])
      vi.mocked(api.getImportLabels).mockResolvedValue([
        { label: 'Perso Bourso', accountId: 'a1', accountName: 'BoursoBank' },
      ])
      const wrapper = await choose()
      expect(wrapper.find(SELECT).exists()).toBe(false)
      expect(
        wrapper.get('[data-testid="import-summary-facts"]').text()
      ).toContain('Perso Bourso (ici « BoursoBank »)')
    })

    it('imports nothing while it cannot tell which accounts are known', async () => {
      vi.mocked(api.getImportLabels).mockRejectedValue(
        new Error('Impossible de reconnaître les comptes du fichier')
      )
      const wrapper = await choose()
      await submit(wrapper)
      expect(wrapper.text()).toContain('Impossible de reconnaître les comptes')
      expect(api.previewImport).not.toHaveBeenCalled()
    })
  })

  describe('cancel functionality', () => {
    it('should reset state when cancel is clicked', async () => {
      const csvContent = `Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
"15/01/2024";"Test";"Compte";"-50.00";"Cat";"Sub";"";"Oui"`

      const wrapper = mount(ImportPage, {
        global: {
          plugins: [router],
        },
      })

      // Upload file
      const file = new File([csvContent], 'export.csv', { type: 'text/csv' })
      const input = wrapper.find('input[type="file"]')

      Object.defineProperty(input.element, 'files', {
        value: [file],
      })
      await input.trigger('change')
      await flushPromises()

      // Click cancel button
      const cancelButton = wrapper
        .findAll('button')
        .find(b => b.text().includes('Annuler'))
      if (cancelButton) {
        await cancelButton.trigger('click')
      }

      // Should show upload zone again
      expect(wrapper.text()).toContain('Glissez-déposez votre fichier CSV')
    })
  })
})
