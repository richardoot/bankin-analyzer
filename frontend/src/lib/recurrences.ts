import type { RecurrenceDto, RecurrencePeriod } from '@/lib/api'

/** How often a charge comes back, after its amount: « 8,99 € par mois ». */
export const PERIOD_LABELS: Record<RecurrencePeriod, string> = {
  WEEKLY: 'par semaine',
  FOUR_WEEKLY: 'toutes les 4 semaines',
  MONTHLY: 'par mois',
  QUARTERLY: 'par trimestre',
  YEARLY: 'par an',
}

/** The same after a slash, where the line is short: « 8,99 € / mois ». */
export const PERIOD_UNITS: Record<RecurrencePeriod, string> = {
  WEEKLY: 'semaine',
  FOUR_WEEKLY: '4 sem.',
  MONTHLY: 'mois',
  QUARTERLY: 'trimestre',
  YEARLY: 'an',
}

/** The calendar day of an API date: `2026-10-01`, whatever the timezone. */
export const dayOf = (iso: string): string => iso.slice(0, 10)

function isoDay(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * A charge whose expected day has passed without it: still running (the
 * server allows it some delay), but not to be announced as coming.
 */
export function isLate(row: RecurrenceDto, now = new Date()): boolean {
  return dayOf(row.nextExpected) < isoDay(now)
}

/**
 * The charges expected on the nearest day from today on, heaviest first.
 * Empty when every running charge is late or none runs.
 */
export function nextCharges(
  active: RecurrenceDto[],
  now = new Date()
): RecurrenceDto[] {
  const coming = active.filter(r => !isLate(r, now))
  const day = coming.map(r => dayOf(r.nextExpected)).sort()[0]
  return coming
    .filter(r => dayOf(r.nextExpected) === day)
    .sort((a, b) => b.amount - a.amount)
}

/** How far back « ce qui a changé » looks, in months. */
export const CHANGE_MONTHS = 6

/**
 * What came and went lately, latest first. A charge as old as the ledger
 * itself did not appear, its history was cut there: a series starting
 * within the first month known is left out.
 */
export function recentChanges(
  recurrences: RecurrenceDto[],
  now = new Date()
): { appeared: RecurrenceDto[]; ended: RecurrenceDto[] } {
  const since = isoDay(
    new Date(now.getFullYear(), now.getMonth() - CHANGE_MONTHS, now.getDate())
  )
  const first = recurrences.map(r => dayOf(r.firstDate)).sort()[0]
  if (first === undefined) return { appeared: [], ended: [] }
  const [year = 0, month = 1, day = 1] = first.split('-').map(Number)
  const known = isoDay(new Date(year, month, day))
  return {
    appeared: recurrences
      .filter(
        r =>
          r.status === 'ACTIVE' &&
          dayOf(r.firstDate) >= since &&
          dayOf(r.firstDate) > known
      )
      .sort((a, b) => b.firstDate.localeCompare(a.firstDate)),
    ended: recurrences
      .filter(r => r.status === 'STOPPED' && dayOf(r.lastDate) >= since)
      .sort((a, b) => b.lastDate.localeCompare(a.lastDate)),
  }
}

/** A few names in a sentence: « Netflix, Spotify et 2 autres ». */
export function nameList(rows: Array<{ name: string }>, max = 3): string {
  const names = rows.map(r => r.name)
  if (names.length <= max) return names.join(', ')
  const rest = names.length - max
  return `${names.slice(0, max).join(', ')} et ${rest} autre${rest > 1 ? 's' : ''}`
}
