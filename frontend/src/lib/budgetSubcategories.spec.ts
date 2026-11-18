import { describe, expect, it } from 'vitest'
import type { AmortizedPurchaseDto, CategoryAverageDto } from '@/lib/api'
import { readSubcategories } from '@/lib/budgetSubcategories'

const monthLabels = ['2026-06', '2026-07', '2026-08']

/** High-tech: a 1 300 € phone bought in June, smoothed over 24 months. */
const hightech: CategoryAverageDto = {
  categoryId: 'cat-tech',
  categoryName: 'High-tech',
  totalAmount: 1340,
  transactionCount: 2,
  averagePerMonth: 446.67,
  monthlyAmounts: [1300, 40, 0],
  everydayMonthlyAmounts: [54.17, 94.17, 54.17],
  subcategories: [
    {
      subcategoryId: 'sub-phone',
      subcategory: 'Téléphone',
      totalAmount: 1300,
      transactionCount: 1,
      averagePerMonth: 433.33,
      amortizedAmount: 162.51,
      monthlyAmounts: [1300, 0, 0],
      monthlyCounts: [1, 0, 0],
      everydayMonthlyAmounts: [54.17, 54.17, 54.17],
      everydayMonthlyCounts: [1, 0, 0],
      amortizedMonthlyAmounts: [54.17, 54.17, 54.17],
    },
    {
      subcategoryId: 'sub-cables',
      subcategory: 'Câbles',
      totalAmount: 40,
      transactionCount: 1,
      averagePerMonth: 13.33,
      monthlyAmounts: [0, 40, 0],
      monthlyCounts: [0, 1, 0],
    },
  ],
}

const phone: AmortizedPurchaseDto = {
  transactionId: 'tx-phone',
  description: 'IPHONE',
  date: '2026-06-12',
  months: 24,
  netAmount: 1300,
  monthlyAmount: 54.17,
  firstMonth: '2026-06',
  lastMonth: '2028-05',
  categoryId: 'cat-tech',
  subcategoryId: 'sub-phone',
  amountInPeriod: 162.51,
  sliceMonthsInPeriod: monthLabels,
  dateInPeriod: true,
}

describe('readSubcategories', () => {
  it('sums each line over the months read, in the real reading', () => {
    const lines = readSubcategories(hightech, {
      indices: [0, 1],
      monthLabels,
      mode: 'real',
    })
    expect(lines).toEqual([
      expect.objectContaining({
        subcategoryId: 'sub-phone',
        amount: 1300,
        averagePerMonth: 650,
        transactionCount: 1,
        amortizedAmount: 0,
      }),
      expect.objectContaining({
        subcategoryId: 'sub-cables',
        amount: 40,
        transactionCount: 1,
      }),
    ])
  })

  it('drops a line with nothing in the months read', () => {
    const lines = readSubcategories(hightech, {
      indices: [2],
      monthLabels,
      mode: 'real',
    })
    expect(lines).toEqual([])
  })

  it('reads « Vie courante » with its slices, and counts a purchase dated elsewhere', () => {
    const lines = readSubcategories(hightech, {
      indices: [2],
      monthLabels,
      mode: 'everyday',
      purchases: [phone],
    })
    expect(lines).toEqual([
      expect.objectContaining({
        subcategoryId: 'sub-phone',
        amount: 54.17,
        // Bought in June, a slice in August: its link lists it.
        transactionCount: 1,
        amortizedAmount: 54.17,
      }),
    ])
  })

  it('counts a purchase dated in the months read once', () => {
    const lines = readSubcategories(hightech, {
      indices: [0, 1],
      monthLabels,
      mode: 'everyday',
      purchases: [phone],
    })
    expect(lines[0]).toMatchObject({
      subcategoryId: 'sub-phone',
      amount: 108.34,
      transactionCount: 1,
    })
    // A line without its own everyday series reads the real one.
    expect(lines[1]).toMatchObject({ subcategoryId: 'sub-cables', amount: 40 })
  })

  it('leaves out, in the real reading, a line only slices reach', () => {
    const carrier: CategoryAverageDto = {
      ...hightech,
      subcategories: [
        {
          ...hightech.subcategories![0]!,
          transactionCount: 0,
          monthlyAmounts: [0, 0, 0],
          monthlyCounts: [0, 0, 0],
          everydayMonthlyCounts: [0, 0, 0],
        },
      ],
    }
    expect(
      readSubcategories(carrier, { indices: [1], monthLabels, mode: 'real' })
    ).toEqual([])
    expect(
      readSubcategories(carrier, {
        indices: [1],
        monthLabels,
        mode: 'everyday',
      })[0]
    ).toMatchObject({ amount: 54.17 })
  })
})
