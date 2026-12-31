import { describe, expect, it } from 'vitest'
import type { RecurrenceDto } from '@/lib/api'
import { nameList, nextCharges, recentChanges } from './recurrences'

const now = new Date(2026, 11, 31)
const row = (overrides: Partial<RecurrenceDto>): RecurrenceDto =>
  ({
    name: 'X',
    amount: 10,
    status: 'ACTIVE',
    firstDate: '2025-07-05T00:00:00.000Z',
    lastDate: '2026-12-05T00:00:00.000Z',
    nextExpected: '2027-01-05T00:00:00.000Z',
    ...overrides,
  }) as RecurrenceDto
const names = (rows: RecurrenceDto[]): string[] => rows.map(r => r.name)

describe('nextCharges', () => {
  it('gives the nearest day from today, heaviest first, late ones aside', () => {
    expect(
      names(
        nextCharges(
          [
            row({ name: 'late', nextExpected: '2026-12-30T00:00:00.000Z' }),
            row({ name: 'small', nextExpected: '2026-12-31T00:00:00.000Z' }),
            row({
              name: 'big',
              amount: 50,
              nextExpected: '2026-12-31T00:00:00.000Z',
            }),
            row({ name: 'later' }),
          ],
          now
        )
      )
    ).toEqual(['big', 'small'])
    expect(nextCharges([], now)).toEqual([])
  })
})

describe('recentChanges', () => {
  it('reads what appeared and ended within six months', () => {
    const { appeared, ended } = recentChanges(
      [
        row({ name: 'old' }),
        row({ name: 'new', firstDate: '2026-09-03T00:00:00.000Z' }),
        row({
          name: 'to confirm',
          status: 'CANDIDATE',
          firstDate: '2026-10-03T00:00:00.000Z',
        }),
        row({
          name: 'gone',
          status: 'STOPPED',
          lastDate: '2026-08-15T00:00:00.000Z',
        }),
        row({
          name: 'long gone',
          status: 'STOPPED',
          lastDate: '2026-06-15T00:00:00.000Z',
        }),
      ],
      now
    )
    expect(names(appeared)).toEqual(['new'])
    expect(names(ended)).toEqual(['gone'])
  })

  it('does not call new a charge as old as the ledger', () => {
    const { appeared } = recentChanges(
      [
        row({ name: 'rent', firstDate: '2026-10-02T00:00:00.000Z' }),
        row({ name: 'phone', firstDate: '2026-10-20T00:00:00.000Z' }),
      ],
      now
    )
    expect(appeared).toEqual([])
  })
})

describe('nameList', () => {
  it('cuts a long list and says how many are left', () => {
    const rows = ['A', 'B', 'C', 'D', 'E'].map(name => ({ name }))
    expect(nameList(rows.slice(0, 2))).toBe('A, B')
    expect(nameList(rows)).toBe('A, B, C et 2 autres')
    expect(nameList(rows, 4)).toBe('A, B, C, D et 1 autre')
  })
})
