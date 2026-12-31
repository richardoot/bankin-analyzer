import { describe, expect, it } from 'vitest'
import type { TransactionDto } from '@/lib/api'
import { mergeSaved, stillMatches } from './transactionEdits'

const tx = (overrides: Partial<TransactionDto> = {}): TransactionDto => ({
  id: 'tx-1',
  date: '2026-11-15',
  description: 'CB VINTED',
  amount: -15,
  type: 'EXPENSE',
  accountId: 'acc-1',
  account: 'Compte courant',
  isPointed: false,
  categoryId: 'cat-1',
  categoryName: 'Shopping',
  subcategoryId: null,
  createdAt: '2026-11-15',
  ...overrides,
})

describe('mergeSaved', () => {
  it('keeps the tags, the settlements and the recurrence the answer leaves out', () => {
    const tags = [{ id: 'tag-1', name: 'Lisbonne', color: null, icon: null }]
    const settlements = [
      { id: 's-1', personId: 'p-1', personName: 'Marie', amountUsed: 10 },
    ]
    const merged = mergeSaved(
      tx({ tags, settlements }),
      tx({ isPointed: true })
    )
    expect(merged).toMatchObject({ isPointed: true, tags, settlements })
  })

  it('drops the category name of a row sent back to be filed', () => {
    const { categoryName: _dropped, ...unfiled } = tx({ categoryId: null })
    expect(mergeSaved(tx(), unfiled).categoryName).toBeUndefined()
  })
})

describe('stillMatches', () => {
  it('reads « none » as unfiled', () => {
    expect(stillMatches(tx({ categoryId: null }), { categoryId: 'none' })).toBe(
      true
    )
    expect(stillMatches(tx(), { categoryId: 'none' })).toBe(false)
    expect(stillMatches(tx(), { categoryIds: ['none', 'cat-2'] })).toBe(false)
    expect(stillMatches(tx(), { categoryIds: ['none', 'cat-1'] })).toBe(true)
    expect(
      stillMatches(tx(), { categoryId: 'cat-1', subcategoryId: 'none' })
    ).toBe(true)
  })

  it('follows the type, the pointing, the tag and the smoothing', () => {
    expect(stillMatches(tx({ type: 'TRANSFER' }), { type: 'EXPENSE' })).toBe(
      false
    )
    expect(stillMatches(tx({ isPointed: true }), { isPointed: false })).toBe(
      false
    )
    expect(stillMatches(tx({ tags: [] }), { tagId: 'tag-1' })).toBe(false)
    expect(
      stillMatches(tx({ amortizationMonths: null }), { amortized: true })
    ).toBe(false)
    expect(stillMatches(tx(), {})).toBe(true)
  })

  it('keeps a row a link shows on top of the filters', () => {
    expect(stillMatches(tx(), { categoryId: 'none', alsoIds: ['tx-1'] })).toBe(
      true
    )
  })
})
