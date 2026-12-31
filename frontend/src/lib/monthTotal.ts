import type { TrendReading } from '@/lib/api'
import { median } from '@/lib/shareHabit'
import { gapOf, type StateTone } from '@/lib/stateTints'
import { formatCompactCurrency } from '@/lib/formatters'

/** A month of the summary: both readings of its spending. */
export interface MonthSpending {
  /** `YYYY-MM`. */
  month: string
  netExpenses: number
  everydayNetExpenses: number
}

export interface MonthTotal {
  month: string
  total: number
  /** The median of the reference months. */
  habit: number
  tone: StateTone
  ratio: number
}

/** `YYYY-MM`, `count` months before `month`. */
export function monthsBefore(month: string, count: number): string {
  const [year = 0, index = 1] = month.split('-').map(Number)
  const first = new Date(year, index - 1 - count, 1)
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`
}

/** Whether a list of whole months reaches from the first reference month to the one read. */
export function coversMonths(
  months: readonly MonthSpending[],
  month: string,
  window: number
): boolean {
  const first = months[0]?.month
  const last = months.at(-1)?.month
  if (!first || !last) return false
  return first <= monthsBefore(month, window) && last >= month
}

/**
 * What a closed month cost in all, against the habit: the median of the
 * `window` months before it, the trends' own rule. A trend reads one
 * category or one share; only the total answers « est-ce que je dépense plus
 * qu'avant ? ». A month the summary leaves out is a month with nothing.
 */
export function monthTotal(
  months: readonly MonthSpending[],
  month: string,
  window: number,
  reading: TrendReading
): MonthTotal | null {
  if (window < 1) return null
  const spent = (key: string): number => {
    const found = months.find(m => m.month === key)
    if (!found) return 0
    return reading === 'everyday'
      ? found.everydayNetExpenses
      : found.netExpenses
  }
  const total = spent(month)
  const habit = median(
    Array.from({ length: window }, (_, i) => spent(monthsBefore(month, i + 1)))
  )
  return { month, total, habit, ...gapOf(total, habit) }
}

/**
 * The trends' lead sentence, opening on what the month cost: « Novembre :
 * plus d'achats en restaurant. » becomes « Novembre : 3 390 € de vie
 * courante ; plus d'achats en restaurant. » A sentence that does not open on
 * its month is left as it came.
 */
export function headlineWithTotal(
  headline: string,
  total: MonthTotal,
  reading: TrendReading
): string {
  const spent = `${formatCompactCurrency(total.total)} de ${reading === 'everyday' ? 'vie courante' : 'dépenses'}`
  return headline.replace(
    /^(\p{L}+\s:\s)/u,
    (_match, month: string) => `${month}${spent} ; `
  )
}
