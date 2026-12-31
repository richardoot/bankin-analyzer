import type { TestingModule } from '@nestjs/testing'
import { Test } from '@nestjs/testing'
import { BadRequestException } from '@nestjs/common'
import { FilterPreferencesService } from '../filter-preferences/filter-preferences.service'
import { PrismaService } from '../prisma/prisma.service'
import {
  RecurrencesService,
  type CachedRecurrence,
} from '../recurrences/recurrences.service'
import { AmortizedSlicesService } from '../transactions/amortized-slices.service'
import { TrendsService } from './trends.service'

const now = new Date('2026-10-07T08:00:00.000Z')

/** The three queries' rows, in the order the reader runs them. */
function lineRows(): unknown[] {
  const rows: unknown[] = []
  for (const month of [
    '2025-09',
    '2025-10',
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
    '2026-03',
    '2026-04',
    '2026-05',
    '2026-06',
    '2026-07',
    '2026-08',
  ]) {
    rows.push({
      id: `r-${month}`,
      date: `${month}-10`,
      amount: 226,
      category_id: 'restaurants',
      subcategory_id: 'restaurant',
      nature: 'PLEASURE',
      rhythm: 'VARIABLE',
      is_recurring: false,
      is_exceptional: false,
      description: 'CB LE BISTROT',
    })
  }
  rows.push({
    id: 'r-2026-09',
    date: '2026-09-10',
    amount: 312,
    category_id: 'restaurants',
    subcategory_id: 'restaurant',
    nature: 'PLEASURE',
    rhythm: 'VARIABLE',
    is_recurring: false,
    is_exceptional: false,
    description: 'CB LE BISTROT',
  })
  return rows
}

describe('TrendsService', () => {
  let service: TrendsService
  const calls: string[] = []
  const prisma = { $queryRaw: vi.fn() }
  const recurrences = {
    refreshQuietly: vi.fn(() => {
      calls.push('refresh')
      return Promise.resolve()
    }),
    readCache: vi.fn((): Promise<CachedRecurrence[]> => {
      calls.push('recurrences')
      return Promise.resolve([])
    }),
  }
  const filterPreferences = { deductsPendingByDefault: vi.fn() }
  const amortizedSlices = { read: vi.fn() }

  beforeEach(async () => {
    calls.length = 0
    vi.clearAllMocks()
    prisma.$queryRaw
      .mockImplementationOnce(() => {
        calls.push('lines')
        return Promise.resolve(lineRows())
      })
      .mockResolvedValueOnce([
        {
          id: 'restaurants',
          name: 'Restaurants et bars',
          icon: 'utensils',
          nature: 'PLEASURE',
          rhythm: 'VARIABLE',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'restaurant',
          category_id: 'restaurants',
          name: 'Restaurant',
          icon: null,
          nature: 'PLEASURE',
          rhythm: 'VARIABLE',
        },
      ])
      .mockResolvedValueOnce([{ start: '2025-09-01' }])
      .mockResolvedValueOnce([])
    filterPreferences.deductsPendingByDefault.mockResolvedValue(true)
    amortizedSlices.read.mockResolvedValue([])

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TrendsService,
        { provide: PrismaService, useValue: prisma },
        { provide: RecurrencesService, useValue: recurrences },
        { provide: FilterPreferencesService, useValue: filterPreferences },
        { provide: AmortizedSlicesService, useValue: amortizedSlices },
      ],
    }).compile()
    service = module.get(TrendsService)
  })

  it('brings the recurrences up to date before reading the registry and the series', async () => {
    await service.getTrends('user-1', {}, now)

    expect(calls).toEqual(['refresh', 'lines', 'recurrences'])
    expect(recurrences.refreshQuietly).toHaveBeenCalledWith('user-1')
    expect(recurrences.readCache).toHaveBeenCalledWith('user-1')
  })

  it('reads a subscription that appeared out of the recurrence cache (trend 9)', async () => {
    const charge = (date: string): CachedRecurrence['charges'][number] => ({
      transactionId: `gym-${date}`,
      date,
      amount: 29.99,
      share: 29.99,
    })
    recurrences.readCache.mockResolvedValueOnce([
      {
        id: 'rec-1',
        merchantKey: 'basic fit',
        amountBucket: 30,
        name: 'Basic Fit',
        status: 'ACTIVE',
        period: 'MONTHLY',
        amount: 29.99,
        monthlyEquivalent: 29.99,
        firstDate: '2026-07-03',
        lastDate: '2026-09-03',
        nextExpected: '2026-10-03',
        categoryId: 'restaurants',
        subcategoryId: null,
        charges: ['2026-07-03', '2026-08-03', '2026-09-03'].map(charge),
      },
    ])

    const result = await service.getTrends('user-1', {}, now)

    expect(result.insights.map(i => i.sentence)).toContain(
      'Nouvel abonnement : Basic Fit, 29,99 € par mois depuis juillet.'
    )
  })

  it('reads the income apart and the savings as what the expenses left, for the savings quarter (trend 15)', async () => {
    const months = lineRows().map(r => (r as { date: string }).date.slice(0, 7))
    prisma.$queryRaw.mockReset()
    prisma.$queryRaw
      .mockResolvedValueOnce(lineRows())
      .mockResolvedValueOnce([
        {
          id: 'restaurants',
          name: 'Restaurants et bars',
          icon: 'utensils',
          nature: 'PLEASURE',
          rhythm: 'VARIABLE',
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ start: '2025-09-01' }])
      .mockResolvedValueOnce(
        months.map(month => ({
          month,
          income: month >= '2026-07' ? 1500 : 1000,
        }))
      )

    const result = await service.getTrends('user-1', {}, now)

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(5)
    // Only the income rows: a transfer, to savings or not, moves no rate.
    const [flowQuery] = prisma.$queryRaw.mock.calls[4] as [
      { strings: string[] },
    ]
    const sql = flowQuery.strings.join('')
    expect(sql).toContain("t.type = 'INCOME'")
    expect(sql).not.toContain('TRANSFER')
    // (4 500 − 764) / 4 500 against (3 000 − 678) / 3 000.
    expect(result.insights.find(i => i.kind === 'savings')).toMatchObject({
      unit: { type: 'savings', id: 'savings' },
      current: 83,
      reference: 77.4,
      sentence:
        "Épargne : 83 % du revenu de juillet à septembre, contre 77 % d'avril à juin ; après charges, il reste 1 500 € par mois, contre 1 000 €.",
    })
  })

  it('reads the last closed month against its habit, in the everyday reading', async () => {
    const result = await service.getTrends('user-1', {}, now)

    expect(result).toMatchObject({
      month: '2026-09',
      reading: 'everyday',
      window: 6,
      completeMonths: 12,
      digest: null,
    })
    // One subcategory carries the whole category: it alone is shown.
    expect(result.insights.map(i => i.sentence)).toEqual([
      "Restaurant : 312 € en septembre, +38 % par rapport à l'habitude des 6 mois précédents (226 €).",
    ])
  })

  it('reads the month and the twelve before it, smoothed purchases included', async () => {
    await service.getTrends('user-1', { window: 3 }, now)

    expect(amortizedSlices.read).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        firstMonth: '2025-09-01',
        lastMonth: '2026-09-01',
        start: new Date('2025-09-01T00:00:00.000Z'),
        end: new Date('2026-09-30T23:59:59.999Z'),
      })
    )
  })

  it('takes the pending deduction from the preferences unless told', async () => {
    await service.getTrends('user-1', {}, now)
    expect(filterPreferences.deductsPendingByDefault).toHaveBeenCalledWith(
      'user-1'
    )

    filterPreferences.deductsPendingByDefault.mockClear()
    prisma.$queryRaw
      .mockResolvedValueOnce(lineRows())
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ start: '2025-09-01' }])
      .mockResolvedValueOnce([])
    await service.getTrends(
      'user-1',
      { deductPendingReimbursements: false },
      now
    )
    expect(filterPreferences.deductsPendingByDefault).not.toHaveBeenCalled()
  })

  it('refuses a month not closed yet, before reading anything', async () => {
    await expect(
      service.getTrends('user-1', { month: '2026-10' }, now)
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(recurrences.refreshQuietly).not.toHaveBeenCalled()
    expect(prisma.$queryRaw).not.toHaveBeenCalled()
  })

  it('reads an older closed month on its own window and reading', async () => {
    const result = await service.getTrends(
      'user-1',
      { month: '2026-08', window: 3, reading: 'real' },
      now
    )

    expect(result).toMatchObject({
      month: '2026-08',
      window: 3,
      reading: 'real',
      quietSentence:
        "Rien de notable en août : les dépenses sont dans l'habitude.",
    })
    expect(result.availableMonths[0]).toBe('2026-09')
  })

  it('hands the digest the month totals out of the registry the trends read', async () => {
    const rows = lineRows()
    rows.push({
      ...(rows.at(-1) as Record<string, unknown>),
      id: 'trip',
      amount: 400,
      is_exceptional: true,
    })
    prisma.$queryRaw.mockReset()
    prisma.$queryRaw
      .mockResolvedValueOnce(rows)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ start: '2025-09-01' }])
      .mockResolvedValueOnce([
        { month: '2026-08', income: 2900 },
        { month: '2026-09', income: 3200 },
      ])

    const { trends, totals } = await service.getTrendsAndTotals(
      'user-1',
      {},
      now
    )

    expect(trends.month).toBe('2026-09')
    // The exceptional line is out of the everyday reading, in the real one;
    // the savings are the income less the real expenses, as the dashboard.
    expect(totals).toEqual({
      everyday: 312,
      real: 712,
      income: 3200,
      savings: 2488,
    })
  })
})
