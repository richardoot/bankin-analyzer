import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import CategorySubcategoryModal from './CategorySubcategoryModal.vue'
import type {
  CategoryDto,
  FilingSuggestionDto,
  SubcategoryDto,
  TransactionDto,
} from '@/lib/api'

vi.mock('@/lib/api', () => ({
  api: {
    getCategories: vi.fn(),
    getSubcategories: vi.fn(),
    createSubcategory: vi.fn(),
    getFilingSuggestion: vi.fn(),
  },
}))

import { api } from '@/lib/api'
import { nth } from '@/test/nth'

const catalog = (
  id: string,
  name: string,
  key: string,
  type: 'EXPENSE' | 'INCOME' = 'EXPENSE'
): CategoryDto => ({
  id,
  name,
  type,
  icon: null,
  catalogKey: key,
  isLocked: true,
  defaultNature: type === 'EXPENSE' ? 'ESSENTIAL' : null,
  defaultRhythm: type === 'EXPENSE' ? 'VARIABLE' : null,
  createdAt: '2026-01-01',
})

const mockCategories: CategoryDto[] = [
  catalog('cat-food', 'Alimentation', 'food'),
  catalog('cat-housing', 'Logement', 'housing'),
  catalog('cat-salary', "Revenus d'activité", 'work-income', 'INCOME'),
  {
    id: 'cat-legacy',
    name: 'Abonnements',
    type: 'EXPENSE',
    icon: null,
    catalogKey: null,
    isLocked: false,
    createdAt: '2026-01-01',
  },
]

const mockSubcategories: SubcategoryDto[] = [
  {
    id: 'sub-rent',
    categoryId: 'cat-housing',
    name: 'Loyer ou crédit immobilier',
    icon: null,
    catalogKey: 'housing.rent',
    isLocked: true,
    nature: 'ESSENTIAL',
    rhythm: 'COMMITTED',
    createdAt: '2026-01-01',
  },
  {
    id: 'sub-housing-other',
    categoryId: 'cat-housing',
    name: 'Autre',
    icon: null,
    catalogKey: 'housing.other',
    isLocked: true,
    nature: 'ESSENTIAL',
    rhythm: 'VARIABLE',
    createdAt: '2026-01-01',
  },
  {
    id: 'sub-groceries',
    categoryId: 'cat-food',
    name: 'Supermarché',
    icon: null,
    catalogKey: 'food.supermarket',
    isLocked: true,
    nature: 'ESSENTIAL',
    rhythm: 'VARIABLE',
    createdAt: '2026-01-01',
  },
]

const operation: TransactionDto = {
  id: 'tx-1',
  date: '2026-11-11',
  description: 'CB VINTED',
  amount: -15,
  type: 'EXPENSE',
  accountId: 'acc-1',
  account: 'Compte courant',
  isPointed: false,
  note: 'robe',
  createdAt: '2026-11-11',
}

const baseProps = {
  isOpen: true,
  transactionType: 'EXPENSE' as const,
  currentCategoryId: null,
  currentSubcategoryId: null,
}

const mountModal = async (overrides = {}) => {
  vi.mocked(api.getCategories).mockResolvedValue(
    mockCategories.map(c => ({ ...c }))
  )
  vi.mocked(api.getSubcategories).mockResolvedValue([...mockSubcategories])
  const wrapper = mount(CategorySubcategoryModal, {
    props: { ...baseProps, ...overrides },
    global: { stubs: { Teleport: true } },
  })
  await flushPromises()
  return wrapper
}

describe('CategorySubcategoryModal', () => {
  enableAutoUnmount(afterEach)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(localStorage.getItem).mockReturnValue(null)
    vi.mocked(api.getFilingSuggestion).mockResolvedValue(null)
  })

  describe('the category already given to the same merchant', () => {
    const row = '[data-testid="filing-suggestion"]'
    const pick = '[data-testid="pick-suggestion"]'

    it('is proposed first, and files in one tap', async () => {
      vi.mocked(api.getFilingSuggestion).mockResolvedValue({
        categoryId: 'cat-housing',
        subcategoryId: 'sub-rent',
        matches: 3,
      })
      const wrapper = await mountModal({ operation })

      expect(api.getFilingSuggestion).toHaveBeenCalledExactlyOnceWith('tx-1')
      expect(wrapper.get(pick).text()).toContain(
        'Logement › Loyer ou crédit immobilier'
      )
      await wrapper.get(pick).trigger('click')
      expect(wrapper.emitted('select')).toEqual([['cat-housing', 'sub-rent']])
    })

    it('holds its place while it is read, and when there is none', async () => {
      let answer: (value: null) => void = () => {}
      vi.mocked(api.getFilingSuggestion).mockReturnValue(
        new Promise(resolve => {
          answer = resolve
        })
      )
      const wrapper = await mountModal({ operation })
      expect(wrapper.get(row).text()).toContain('Recherche')

      answer(null)
      await flushPromises()
      expect(wrapper.get(row).text()).toContain('Rien pour le moment')
      expect(wrapper.find(pick).exists()).toBe(false)
    })

    it('never shows on the next operation of a run what the one before asked', async () => {
      const answers = new Map<string, (value: FilingSuggestionDto) => void>()
      vi.mocked(api.getFilingSuggestion).mockImplementation(
        id => new Promise(resolve => answers.set(id, resolve))
      )
      const wrapper = await mountModal({
        operation,
        run: { position: 1, total: 2 },
      })
      await wrapper.setProps({ operation: { ...operation, id: 'tx-2' } })
      answers.get('tx-1')?.({
        categoryId: 'cat-food',
        subcategoryId: null,
        matches: 1,
      })
      await flushPromises()
      expect(wrapper.find(pick).exists()).toBe(false)
    })

    it('is not asked for an operation already filed, and its failure blocks nothing', async () => {
      const filed = await mountModal({
        operation,
        currentCategoryId: 'cat-food',
      })
      expect(api.getFilingSuggestion).not.toHaveBeenCalled()
      expect(filed.find(row).exists()).toBe(false)

      vi.mocked(api.getFilingSuggestion).mockRejectedValue(new Error('down'))
      const wrapper = await mountModal({ operation })
      expect(
        wrapper.find('[data-testid="pick-category-cat-food"]').exists()
      ).toBe(true)
    })
  })

  it('offers the catalogue categories of the transaction type, and no way to create one', async () => {
    const wrapper = await mountModal()

    const picks = wrapper.findAll('[data-testid^="pick-category-"]')
    expect(picks.map(p => p.text())).toEqual([
      expect.stringContaining('Alimentation'),
      expect.stringContaining('Logement'),
    ])
    expect(wrapper.text()).not.toContain("Revenus d'activité")
    expect(wrapper.text()).not.toContain('Nouvelle catégorie')
  })

  it('names the transaction being filed', async () => {
    const wrapper = await mountModal({ operation })

    const named = wrapper.get('[data-testid="filing-operation"]').text()
    expect(named).toContain('CB VINTED')
    expect(named).toContain('15,00')
    expect(named).toContain('Compte courant')
    expect(named).toContain('robe')
  })

  it('shows a category from before the catalogue greyed, not as a pick', async () => {
    const wrapper = await mountModal()

    const legacy = wrapper.find('[data-testid="legacy-category"]')
    expect(legacy.exists()).toBe(true)
    expect(legacy.text()).toContain('Abonnements')
    expect(legacy.text()).toContain('À migrer')
    expect(legacy.element.tagName).not.toBe('BUTTON')
  })

  it('searches subcategory names too, and files in one click from the hit', async () => {
    const wrapper = await mountModal()

    await wrapper.find('[data-testid="category-search"]').setValue('loyer')
    await flushPromises()

    const picks = wrapper.findAll('[data-testid^="pick-category-"]')
    expect(picks).toHaveLength(1)
    expect(picks[0]?.text()).toContain('Logement')
    // A hit is a real button beside the category's own, not a role bolted on
    // a span inside it.
    const hit = wrapper.find('[data-testid="search-hits"] button')
    expect(hit.text()).toContain('Loyer')

    await hit.trigger('click')

    expect(wrapper.emitted('select')).toEqual([['cat-housing', 'sub-rent']])
  })

  it('files the closest match on Enter', async () => {
    const wrapper = await mountModal()
    const search = wrapper.get('[data-testid="category-search"]')

    await search.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('select')).toBeUndefined()

    await search.setValue('super')
    await wrapper
      .get('[data-testid="category-search"]')
      .trigger('keydown', { key: 'Enter' })

    expect(wrapper.emitted('select')).toEqual([['cat-food', 'sub-groceries']])
  })

  it('unfolds a category matched on Enter instead of guessing its subcategory', async () => {
    const wrapper = await mountModal()

    await wrapper.get('[data-testid="category-search"]').setValue('logem')
    await wrapper
      .get('[data-testid="category-search"]')
      .trigger('keydown', { key: 'Enter' })

    expect(wrapper.emitted('select')).toBeUndefined()
    expect(wrapper.find('[data-testid="subcategory-panel"]').exists()).toBe(
      true
    )
  })

  it('unfolds the subcategories of the chosen category, with their attributes, and files on the second click', async () => {
    const wrapper = await mountModal()

    await wrapper
      .find('[data-testid="pick-category-cat-housing"]')
      .trigger('click')
    expect(wrapper.emitted('select')).toBeUndefined()

    const chips = wrapper.findAll('[data-testid^="pick-subcategory-"]')
    expect(chips.map(c => c.text())).toEqual([
      expect.stringContaining('Loyer ou crédit immobilier'),
      expect.stringContaining('Autre'),
    ])
    expect(nth(chips, 0).text()).toContain('Engagé')

    await nth(chips, 0).trigger('click')
    expect(wrapper.emitted('select')).toEqual([['cat-housing', 'sub-rent']])
  })

  it('files under the category alone', async () => {
    const wrapper = await mountModal()

    await wrapper
      .find('[data-testid="pick-category-cat-housing"]')
      .trigger('click')
    const alone = wrapper.get('[data-testid="pick-category-alone"]')
    expect(alone.text()).toBe('Catégorie seule')
    await alone.trigger('click')

    expect(wrapper.emitted('select')).toEqual([['cat-housing', null]])
  })

  it('creates a subcategory inside the chosen category and files under it', async () => {
    const wrapper = await mountModal()
    vi.mocked(api.createSubcategory).mockResolvedValue({
      id: 'sub-new',
      categoryId: 'cat-food',
      name: 'Traiteur',
      icon: null,
      catalogKey: null,
      isLocked: false,
      nature: 'ESSENTIAL',
      rhythm: 'VARIABLE',
      createdAt: '2026-01-01',
    })

    await wrapper
      .find('[data-testid="pick-category-cat-food"]')
      .trigger('click')
    await wrapper
      .find('[data-testid="new-subcategory-name"]')
      .setValue('Traiteur')
    await wrapper.find('[data-testid="create-subcategory"]').trigger('click')
    await flushPromises()

    expect(api.createSubcategory).toHaveBeenCalledWith({
      categoryId: 'cat-food',
      name: 'Traiteur',
    })
    expect(wrapper.emitted('select')).toEqual([['cat-food', 'sub-new']])
  })

  it('opens on the current filing, marked as such', async () => {
    const wrapper = await mountModal({
      currentCategoryId: 'cat-food',
      currentSubcategoryId: 'sub-groceries',
    })

    expect(
      wrapper
        .get('[data-testid="pick-subcategory-sub-groceries"]')
        .attributes('aria-pressed')
    ).toBe('true')
  })

  it('takes the filing off, and offers it only when there is one', async () => {
    const unfiled = await mountModal()
    expect(unfiled.find('[data-testid="unfile"]').exists()).toBe(false)

    const wrapper = await mountModal({ currentCategoryId: 'cat-food' })
    const unfile = wrapper.get('[data-testid="unfile"]')
    expect(unfile.text()).toBe('À classer')
    await unfile.trigger('click')

    expect(wrapper.emitted('select')).toEqual([[null, null]])
  })

  it('offers the last filings in one click, leaving out those that no longer exist', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify([
        { categoryId: 'cat-housing', subcategoryId: 'sub-housing-other' },
        { categoryId: 'cat-gone', subcategoryId: null },
        { categoryId: 'cat-food', subcategoryId: 'sub-gone' },
        { categoryId: 'cat-salary', subcategoryId: null },
        { categoryId: 'cat-food', subcategoryId: 'sub-groceries' },
      ])
    )
    const wrapper = await mountModal()

    const recents = wrapper.findAll('[data-testid="recent-filings"] button')
    // « Autre » is named with its category, and an income is not offered on
    // an expense.
    expect(recents.map(r => r.text())).toEqual([
      'Logement › Autre',
      'Supermarché',
    ])
    await nth(recents, 1).trigger('click')
    expect(wrapper.emitted('select')).toEqual([['cat-food', 'sub-groceries']])
  })

  describe('one transaction after the other', () => {
    it('says where it is, skips and goes back', async () => {
      const wrapper = await mountModal({
        operation,
        run: { position: 1, total: 3 },
      })
      expect(wrapper.text()).toContain('Opération 1 sur 3')
      expect(
        wrapper.get('[data-testid="filing-previous"]').attributes('disabled')
      ).toBeDefined()

      await wrapper.get('[data-testid="filing-skip"]').trigger('click')
      expect(wrapper.emitted('skip')).toHaveLength(1)

      await wrapper.setProps({ run: { position: 2, total: 3 } })
      await wrapper.get('[data-testid="filing-previous"]').trigger('click')
      expect(wrapper.emitted('previous')).toHaveLength(1)
    })

    it('does not read the lists again, nor file the next one on a double tap', async () => {
      const wrapper = await mountModal({
        operation,
        run: { position: 1, total: 2 },
      })
      await wrapper
        .get('[data-testid="pick-category-cat-food"]')
        .trigger('click')

      vi.useFakeTimers()
      try {
        await wrapper.setProps({
          operation: { ...operation, id: 'tx-2' },
          run: { position: 2, total: 2 },
        })
        // The next one starts folded, on its own filing.
        expect(wrapper.find('[data-testid="subcategory-panel"]').exists()).toBe(
          false
        )
        await wrapper
          .get('[data-testid="pick-category-cat-food"]')
          .trigger('click')
        const pick = () =>
          wrapper
            .get('[data-testid="pick-subcategory-sub-groceries"]')
            .trigger('click')
        await pick()
        expect(wrapper.emitted('select')).toBeUndefined()

        vi.advanceTimersByTime(400)
        await pick()
        expect(wrapper.emitted('select')).toHaveLength(1)
      } finally {
        vi.useRealTimers()
      }
      expect(api.getCategories).toHaveBeenCalledOnce()
    })
  })
})
