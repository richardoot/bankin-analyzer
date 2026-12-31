import { describe, it, expect } from 'vitest'
import {
  coversMonths,
  monthTotal,
  monthsBefore,
  headlineWithTotal,
} from './monthTotal'

const month = (key: string, everyday: number, net = everyday) => ({
  month: key,
  netExpenses: net,
  everydayNetExpenses: everyday,
})

const months = [
  month('2025-11', 900),
  month('2025-12', 1000, 3000),
  month('2026-01', 1100),
  month('2026-02', 1500, 1600),
]

describe('monthTotal', () => {
  it('reads the month against the median of the months before it', () => {
    expect(monthTotal(months, '2026-02', 3, 'everyday')).toMatchObject({
      total: 1500,
      habit: 1000,
      tone: 'over',
      ratio: 0.5,
    })
  })

  it('counts the events in the real reading', () => {
    expect(monthTotal(months, '2026-02', 3, 'real')).toMatchObject({
      total: 1600,
      habit: 1100,
    })
  })

  it('stays neutral within 5 %, as « Ce mois-ci » does', () => {
    const flat = [...months.slice(0, 3), month('2026-02', 1040)]
    expect(monthTotal(flat, '2026-02', 3, 'everyday')?.tone).toBe('neutral')
  })

  it('counts a month the summary leaves out as nothing spent', () => {
    const holed = months.filter(m => m.month !== '2026-01')
    expect(monthTotal(holed, '2026-02', 3, 'everyday')?.habit).toBe(900)
  })

  it('has no habit without a window', () => {
    expect(monthTotal(months, '2026-02', 0, 'everyday')).toBeNull()
  })
})

describe('coversMonths', () => {
  it('wants the first reference month and the one read', () => {
    expect(coversMonths(months, '2026-02', 3)).toBe(true)
    expect(coversMonths(months, '2026-02', 6)).toBe(false)
    expect(coversMonths(months, '2026-03', 3)).toBe(false)
    expect(coversMonths([], '2026-02', 3)).toBe(false)
  })
})

describe('monthsBefore', () => {
  it('crosses a year', () => {
    expect(monthsBefore('2026-02', 3)).toBe('2025-11')
  })
})

describe('headlineWithTotal', () => {
  const total = {
    month: '2026-11',
    total: 3390,
    habit: 2423,
    tone: 'over' as const,
    ratio: 0.4,
  }
  const plain = (text: string) => text.replace(/\s/g, ' ')

  it('opens the sentence on what the month cost', () => {
    const headline = "Novembre : plus d'achats en restaurant."
    expect(plain(headlineWithTotal(headline, total, 'everyday'))).toBe(
      "Novembre : 3 390 € de vie courante ; plus d'achats en restaurant."
    )
    expect(plain(headlineWithTotal(headline, total, 'real'))).toContain(
      'Novembre : 3 390 € de dépenses ; '
    )
  })

  it('reads an accented month, and leaves any other sentence alone', () => {
    expect(
      plain(headlineWithTotal('Décembre : un record.', total, 'everyday'))
    ).toMatch(/^Décembre : 3 390 €/)
    expect(headlineWithTotal('Rien de notable.', total, 'everyday')).toBe(
      'Rien de notable.'
    )
  })
})
