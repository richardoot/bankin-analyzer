import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import ImportRecapPage from './ImportRecapPage.vue'
import type { ImportHistoryDto } from '@/lib/api'

vi.mock('@/lib/api', () => ({
  api: { getImportHistory: vi.fn(), getTransactions: vi.fn() },
}))

import { api } from '@/lib/api'

const history: ImportHistoryDto = {
  id: 'import-1',
  status: 'COMPLETED',
  transactionsImported: 45,
  categoriesCreated: 0,
  duplicatesSkipped: 5,
  totalInFile: 50,
  dateRangeStart: '2024-01-03T00:00:00.000Z',
  dateRangeEnd: '2024-01-28T00:00:00.000Z',
  accounts: ['Compte Courant'],
  fileName: 'export.csv',
  createdAt: '2024-02-01T10:30:00.000Z',
}

/** How many rows of the import have no category. */
function withToFile(total: number) {
  vi.mocked(api.getTransactions).mockResolvedValue({
    data: [],
    meta: {
      total,
      page: 1,
      limit: 1,
      totalPages: total,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  })
}

const stub = { template: '<div />' }
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: stub },
    { path: '/accounts', component: stub },
    { path: '/import', name: 'import', component: stub },
    { path: '/import/history', component: stub },
    { path: '/transactions', component: stub },
    {
      path: '/import/recap/:id',
      name: 'import-recap',
      component: ImportRecapPage,
    },
  ],
})

async function mountPage(id = 'import-1') {
  await router.push(`/import/recap/${id}`)
  await router.isReady()
  const wrapper = mount(ImportRecapPage, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('ImportRecapPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    withToFile(0)
  })

  it('leads to the rows left to file, before the rest of the import', async () => {
    vi.mocked(api.getImportHistory).mockResolvedValue(history)
    withToFile(12)
    const wrapper = await mountPage()

    expect(api.getTransactions).toHaveBeenCalledWith({
      importId: 'import-1',
      categoryId: 'none',
      limit: 1,
    })
    const toFile = wrapper.get('[data-testid="recap-to-file"]')
    expect(toFile.text()).toBe('Classer 12 transactions')
    expect(toFile.attributes('href')).toMatch(
      /^\/transactions\?category=none&import=import-1/
    )
    expect(wrapper.find('[data-testid="recap-transactions"]').exists()).toBe(
      true
    )
  })

  it('offers nothing to file when all is, or when the count cannot be read', async () => {
    vi.mocked(api.getImportHistory).mockResolvedValue(history)
    const filed = await mountPage()
    expect(filed.find('[data-testid="recap-to-file"]').exists()).toBe(false)

    vi.mocked(api.getTransactions).mockRejectedValue(new Error('nope'))
    const unknown = await mountPage()
    expect(unknown.find('[data-testid="recap-to-file"]').exists()).toBe(false)
    expect(unknown.find('[data-testid="recap-error"]').exists()).toBe(false)
  })

  it('links to no transactions when the import brought none', async () => {
    vi.mocked(api.getImportHistory).mockResolvedValue({
      ...history,
      transactionsImported: 0,
      duplicatesSkipped: 50,
    })
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="recap-transactions"]').exists()).toBe(
      false
    )
    expect(api.getTransactions).not.toHaveBeenCalled()
  })

  it('reads the import back from the history and shows its figures', async () => {
    vi.mocked(api.getImportHistory).mockResolvedValue(history)
    const wrapper = await mountPage()

    expect(api.getImportHistory).toHaveBeenCalledWith('import-1')
    expect(wrapper.text()).toContain('Import terminé')
    expect(wrapper.get('[data-testid="recap-imported"]').text()).toBe('45')
    expect(wrapper.get('[data-testid="recap-duplicates"]').text()).toBe('5')
    expect(wrapper.get('[data-testid="recap-total"]').text()).toBe('50')
    expect(wrapper.get('[data-testid="recap-accounts"]').text()).toBe('1')
    expect(wrapper.text()).toContain('export.csv')
    expect(wrapper.text()).toContain('5 transactions en doublon')
    // No invented « catégories » figure any more.
    expect(wrapper.text()).not.toContain('Catégories')
  })

  it('closes the flow: transactions it imported, accounts, history, a new import', async () => {
    vi.mocked(api.getImportHistory).mockResolvedValue(history)
    const wrapper = await mountPage()

    const transactions = wrapper.get('[data-testid="recap-transactions"]')
    // Exactly the rows this import wrote, by its id — not a date window.
    expect(transactions.attributes('href')).toMatch(
      /^\/transactions\?import=import-1&label=Import\+du\+/
    )
    expect(wrapper.get('[data-testid="back-link"]').attributes('href')).toBe(
      '/accounts'
    )
    expect(
      wrapper.get('[data-testid="recap-history"]').attributes('href')
    ).toBe('/import/history')
    expect(
      wrapper.get('[data-testid="recap-new-import"]').attributes('href')
    ).toBe('/import')
  })

  it('stands in with a skeleton, then says when the import cannot be read', async () => {
    let reject: (err: Error) => void = () => {}
    vi.mocked(api.getImportHistory).mockReturnValue(
      new Promise((_, r) => {
        reject = r
      })
    )
    const wrapper = await mountPage('missing')
    expect(wrapper.find('[data-testid="recap-loading"]').exists()).toBe(true)

    reject(new Error('Cet import est introuvable'))
    await flushPromises()
    expect(wrapper.get('[data-testid="recap-error"]').text()).toContain(
      'introuvable'
    )
    expect(wrapper.find('[data-testid="recap-retry"]').exists()).toBe(true)
  })
})
