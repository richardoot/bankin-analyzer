/**
 * What changes in a user's everyday spending, month against habit.
 *
 * ## Why it exists
 *
 * The dashboard describes a state: what a period cost, month by month and
 * category by category. It never says what *changes*. This reads the ledger
 * the way the dashboard does and says it in a few sentences: « Restaurants et
 * bars : 312 € en septembre, +38 % par rapport à l'habitude », « Livraison de
 * repas : 3 achats contre 9 par mois d'habitude ».
 * See agent-os/product/spending-trends.md.
 *
 * ## How it reads the ledger
 *
 * 1. Every month of the span is aggregated with the dashboard's own
 *    conventions: the amounts arrive net and divided (the caller applied
 *    `netAmountSql`), the everyday reading drops exceptional lines and trades
 *    a smoothed purchase for its slices, an uncategorised line counts in the
 *    month's total and in no unit. The units of a month add up to its total.
 * 2. Only complete months are read. The month read is the last closed one by
 *    default; the reference is the median of the N complete months before it
 *    (N = 3, 6 or 12, shortened to the history, silent under 3).
 * 3. Four trends (the catalogue's 1 to 4): a category or subcategory's amount,
 *    a variable subcategory's frequency and average basket, the pleasure and
 *    committed shares. A committed subcategory, a recurrence line or a
 *    smoothing slice never feeds a frequency or a basket: a charge that moves
 *    at constant frequency is a price, not a behaviour.
 *    And the catalogue's 5, which reads no habit: the month's lines still to
 *    file, which every other trend leaves unread. It comes first, since it
 *    says how much the others can be trusted.
 * 4. An amount trend and its decomposition (Δamount = Δfrequency × reference
 *    basket + frequency × Δbasket) are one line: the dominant term chooses
 *    the sentence.
 * 5. Merchants (the catalogue's 6 to 8), grouped by `merchantKey` and
 *    `groupByMerchant` as the recurrences group them: visited more or less
 *    often (distinct days, against the habit), new over the last two months,
 *    gone this month after five of the six before. A variable subcategory
 *    gone the same way says it too. The lines of a recurrence never make a
 *    habit, nor do committed, exceptional or smoothed ones.
 * 6. Recurrences (the catalogue's 9 and 10), read from the recurrence cache
 *    the caller passes: a series that appeared or stopped over the last three
 *    months, or changed price. An amount trend whose gap is 80 % recurrence
 *    lines gives way to them; without one, it stays neutral.
 * 7. Selection: scored by the gap in euros, a subcategory replaces its
 *    category when it explains 70 % of the category's gap, the category its
 *    subcategories otherwise; a merchant and its unit the same way. Merchants
 *    and recurrences are units of their own, outside the sum of a month.
 * 8. The long run (the catalogue's 11 to 14). A shift: two subcategories of
 *    one category moving opposite ways, each past its thresholds, told as
 *    one line in place of both (and of their category). Then, on each
 *    category and on its own horizon, never the card's window: a drift over
 *    six months (a linear fit, the month read the last), a record over
 *    twelve, the same month a year before. One line per category: a drift
 *    takes the place of a habit amount pointing its way, a record enriches
 *    the line it agrees with, the year before speaks only when it says what
 *    the habit does not. They read the same aggregates as the habits, so a
 *    month still adds up from its units: they add no unit of their own.
 *    `horizons` says which of them the history is still too short for.
 * 9. Savings (the catalogue's 15): the share of the income the expenses
 *    left — income less the real expenses — and what is left to live on,
 *    the last three months against the three before, from the income the
 *    caller reads apart (`flows`) and the real reading of the months, with
 *    the dashboard's conventions. Outside the expenses, so outside the sum
 *    of a month too.
 *
 * ## What it refuses to do
 *
 * Compare the current month (two thirds of a month is always « en baisse »),
 * judge a rise, or call a drop a success anywhere but on a pleasure and
 * variable unit — never on a recurring charge, which is undergone.
 *
 * Pure: no database, no clock. The caller passes the registry and the moment
 * of reading.
 */

import { merchantKey } from '../ai-suggestions/merchant-memory'
import { groupByMerchant } from '../recurrences/recurrence.detection'
import { serviceName } from '../recurrences/recurrence.naming'
import { calendarDayIn } from '../tags/tag-status'

/** Every threshold in one place, tuned on the dry run, not on screen. */
export const TREND_RULES = {
  /** The reference windows the card offers, in complete months. */
  windows: [3, 6, 12] as const,
  defaultWindow: 6,
  /** Under this many complete months, every habit trend is silent. */
  minHistoryMonths: 3,
  /**
   * A history starting on or before this day of its first month counts that
   * month as complete: an export taken on the 2nd still covers the month.
   */
  firstMonthGraceDays: 7,
  /** The months a trend's sparkline shows, the month read included. */
  seriesMonths: 7,
  /** What the card shows before « Voir tout ». */
  shown: 5,
  /** Trend 1: silent under 15 % or under 30 €. */
  amount: { minRatio: 0.15, minEuros: 30 },
  /** Trend 2: silent under 2 lines or 30 %, or when the larger side is under 4 lines. */
  frequency: { minLines: 2, minRatio: 0.3, minPeak: 4 },
  /** Trend 3: silent under 20 %, or with fewer than 3 lines on either side. */
  basket: { minRatio: 0.2, minLines: 3 },
  /** Trend 4: silent under 5 points. */
  share: { minPoints: 5 },
  /** A subcategory replaces its category when it explains this much of its gap. */
  subcategoryExplains: 0.7,
  /** Trend 5: silent under 5 lines and under 10 % of the month's lines. */
  uncategorized: { minLines: 5, minShare: 0.1 },
  /**
   * Trend 6: a merchant's distinct days, on trend 2's thresholds, and at
   * least `minLines` on one side. A merchant making `coversUnit` of its
   * subcategory (or category) is that unit: the unit speaks, not it.
   */
  merchant: { minLines: 3, coversUnit: 0.9 },
  /**
   * Trend 7: at least `minLines` days at the merchant over the last
   * `recentMonths` (the month read included, with a line in it), none in the
   * `unseenMonths` before, of which `minUnseenMonths` at least inside the
   * history.
   */
  newHabit: {
    recentMonths: 2,
    minLines: 3,
    unseenMonths: 6,
    minUnseenMonths: 3,
  },
  /**
   * Trend 8: a line in at least `minPresentMonths` of the
   * `referenceMonths` before the month read, none in it.
   */
  lostHabit: { referenceMonths: 6, minPresentMonths: 5 },
  /**
   * Trends 9 and 10: what a recurrence did over the last `months` months
   * (the month read included) — appeared, stopped, changed price.
   */
  recurrence: { months: 3 },
  /**
   * Trend 10: the previous price held for at least this many charges in a
   * row. A bill that differs every month (electricity) has no price to
   * change.
   */
  price: { stableCharges: 2 },
  /**
   * An amount trend (1) whose gap comes this much from recurrence lines is
   * a charge, not a behaviour: it gives way to the recurrence's 9 or 10, and
   * without one it is never told as « vous avez réduit ».
   */
  recurringShare: 0.8,
  /** How far back the card's month selector goes, in closed months. */
  selectableMonths: 24,
  /**
   * Trend 11: two subcategories of one category moving in opposite ways,
   * each past its own thresholds, are one shift when the smaller gap is at
   * least `minBalance` of the larger — beyond, one side is the story.
   */
  shift: { minBalance: 0.5 },
  /**
   * Trend 12: a category's slope over its own horizon of `months` months,
   * the month read the last of them. Silent under `minR2`, or when the
   * fitted change over the horizon is under `minChange` of the horizon's
   * mean (or under trend 1's euros), or when one month-to-month move makes
   * more than `maxStep` of that change: a step (a subscription stopped in
   * the middle) fits a line well enough, and is no drift.
   */
  drift: { months: 6, minR2: 0.6, minChange: 0.2, maxStep: 0.5 },
  /**
   * Trend 13: the month read the highest or the lowest of `months` months
   * (itself included), at least `minGap` from the median of the months
   * before it (and trend 1's euros).
   */
  record: { months: 12, minGap: 0.25 },
  /**
   * Trend 14: the same month a year before, on trend 1's thresholds;
   * `months` complete months, the month read included.
   */
  yearAgo: { months: 13 },
  /**
   * Trend 15: the savings rate — income less the real expenses, over the
   * income — of the last `quarterMonths` months against the `quarterMonths`
   * before, silent under `minPoints` points.
   */
  savings: { quarterMonths: 3, minPoints: 3 },
} as const

export type TrendWindow = (typeof TREND_RULES.windows)[number]
export type TrendReading = 'everyday' | 'real'
export type TrendReference = 'median' | 'mean'
export type TrendNature = 'ESSENTIAL' | 'PLEASURE'
export type TrendRhythm = 'COMMITTED' | 'VARIABLE'
export type TrendKind =
  | 'amount'
  | 'frequency'
  | 'basket'
  | 'share'
  | 'uncategorized'
  | 'newHabit'
  | 'lostHabit'
  | 'subscription'
  | 'price'
  | 'shift'
  | 'drift'
  | 'record'
  | 'yearAgo'
  | 'savings'
export type TrendUnitType =
  | 'category'
  | 'subcategory'
  | 'structure'
  | 'uncategorized'
  | 'merchant'
  | 'recurrence'
  | 'savings'
export type TrendDirection = 'up' | 'down'
export type TrendTone = 'neutral' | 'success'

/** One expense line, as the dashboard's aggregation reads it. */
export interface TrendLine {
  id: string
  /** `YYYY-MM-DD`, the calendar day the dashboard buckets the line by. */
  date: string
  /**
   * The user's share, net of reimbursements as the filters ask, positive for
   * spending: `netAmountSql` of the line.
   */
  amount: number
  categoryId: string | null
  subcategoryId: string | null
  /** The subcategory's nature, or its category's default. */
  nature: TrendNature | null
  /** `EFFECTIVE_RHYTHM`: COMMITTED for a recurrence line, else the subcategory's. */
  rhythm: TrendRhythm | null
  /** `IS_RECURRING`: the line belongs to an active or stopped recurrence. */
  isRecurring: boolean
  /** The line carries an exceptional tag. */
  isExceptional: boolean
  /** The bank label: what a merchant is read from (`merchantKey`). */
  description: string
}

export type TrendRecurrencePeriod =
  'WEEKLY' | 'FOUR_WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY'

/**
 * A series of the recurrence cache (`RecurrencesService.readCache`), with
 * its charges: what trends 9 and 10 read.
 */
export interface TrendRecurrence {
  id: string
  merchantKey: string
  amountBucket: number
  /** The service's name: the user's, else the one read from its labels. */
  name: string
  status: 'ACTIVE' | 'STOPPED' | 'CANDIDATE'
  period: TrendRecurrencePeriod
  /** The user's share of the latest charge. */
  amount: number
  monthlyEquivalent: number
  /** `YYYY-MM-DD`. */
  firstDate: string
  lastDate: string
  nextExpected: string
  categoryId: string | null
  subcategoryId: string | null
  /** Oldest first: `amount` as the bank charged it, `share` the user's part. */
  charges: Array<{
    transactionId: string
    date: string
    amount: number
    share: number
  }>
}

/** A smoothed purchase, with its slices over the span. */
export interface TrendSmoothedPurchase {
  /** The source line, which the everyday reading replaces by the slices. */
  transactionId: string
  categoryId: string | null
  subcategoryId: string | null
  nature: TrendNature | null
  slices: Array<{ month: string; amount: number }>
}

export interface TrendCategory {
  id: string
  name: string
  icon: string | null
  /** The defaults a line filed at the category alone takes. */
  nature: TrendNature | null
  rhythm: TrendRhythm | null
}

export interface TrendSubcategory {
  id: string
  categoryId: string
  name: string
  icon: string | null
  nature: TrendNature | null
  rhythm: TrendRhythm | null
}

/**
 * One month's income, as the dashboard reads it: the income rows net
 * (`netAmountSql`), divided, stats-excluded accounts out. What the month
 * saved is this less its real expenses, read off the lines.
 */
export interface TrendFlow {
  /** `YYYY-MM`. */
  month: string
  income: number
}

/** Everything detection reads: the lines and what names them. */
export interface TrendRegistry {
  lines: TrendLine[]
  /** Smoothed purchases (never exceptional ones: the tag wins). */
  smoothed: TrendSmoothedPurchase[]
  categories: TrendCategory[]
  subcategories: TrendSubcategory[]
  /** `YYYY-MM-DD` of the user's first transaction, null without any. */
  historyStart: string | null
  /**
   * The recurrence cache, for trends 9 and 10. Read apart from the ledger
   * (`RecurrencesService.readCache`); none, and the two are silent.
   */
  recurrences?: TrendRecurrence[]
  /**
   * Income by month, for trend 15; none, and it is silent. Read apart from
   * the expense lines, like the dashboard's totals.
   */
  flows?: TrendFlow[]
}

export interface DetectTrendsOptions {
  /** The moment of reading: the month read must be closed by then. */
  now: Date
  /** `YYYY-MM`; the last closed month by default. */
  month?: string
  window?: TrendWindow
  reading?: TrendReading
  /** The product reads the median; the dry run compares it with the mean. */
  reference?: TrendReference
}

export interface TrendUnit {
  type: TrendUnitType
  id: string
  /**
   * The category a link opens the unit in: the category itself, or a
   * subcategory's parent. Null for a share and for the lines to file.
   */
  categoryId: string | null
  name: string
  icon: string | null
  /**
   * A merchant only: a word of its labels, for the Transactions page's text
   * search — the page has no merchant filter.
   */
  search?: string
}

/** One of the two subcategories a shift (trend 11) links. */
export interface TrendPart {
  unit: TrendUnit
  /** The trend the subcategory had on its own: what the gap is measured in. */
  kind: TrendKind
  direction: TrendDirection
  /** The gap in that measure: lines for a frequency, euros otherwise. */
  delta: number
  /** The gap of its amount, in euros, whatever the kind. */
  amountDelta: number
}

/** A long comparison the history is still too short for. */
export interface TrendHorizon {
  kind: 'drift' | 'record' | 'yearAgo' | 'savings'
  /** Complete months it reads, the month read included. */
  months: number
  /** How many of them are still missing. */
  missing: number
  /** « La comparaison avec l'an dernier demande 13 mois complets : il en manque 2. » */
  sentence: string
}

export interface TrendPeriod {
  /** `YYYY-MM-DD`, both included. */
  start: string
  end: string
}

/** One trend, shaped as `TrendInsightDto` (lot 1). */
export interface TrendInsight {
  kind: TrendKind
  unit: TrendUnit
  direction: TrendDirection
  tone: TrendTone
  /**
   * The measure of the month read and its reference: euros for an amount or
   * a basket, lines for a frequency, percent of the total for a share. Lines
   * to file (trend 5) read the lines still to file against every line of the
   * month.
   */
  current: number
  reference: number
  delta: number
  /**
   * Relative gap in percent; null on a share (the delta is in points), on
   * lines to file (no habit to compare with) or on a zero reference.
   */
  deltaPct: number | null
  sentence: string
  windows: { current: TrendPeriod; reference: TrendPeriod }
  /** The measure over the 6 months before and the month read, chronological. */
  series: number[]
  /** The gap in euros, what the card sorts by. */
  score: number
  /** A shift (11): the subcategory that went down, then the one that went up. */
  parts?: TrendPart[]
  /**
   * The month read is the highest or the lowest of twelve (13): on a
   * record, and on the category's line a record enriches.
   */
  record?: 'high' | 'low'
  /** Savings (15): what is left to live on per month, the quarter and the one before. */
  remainingToLive?: { current: number; reference: number }
}

/** Shaped as `TrendsResponseDto` (lot 1). */
export interface TrendsResult {
  month: string
  reading: TrendReading
  /** The window read, shortened to the history when it must be. */
  window: number
  /** Complete months of history before the month read. */
  completeMonths: number
  /**
   * Every trend that passes its thresholds, best first; the card shows 5.
   * Lines to file (trend 5) always come first.
   */
  insights: TrendInsight[]
  /**
   * « Rien de notable en septembre : … » when the history is long enough
   * and no habit moved; null otherwise.
   */
  quietSentence: string | null
  /**
   * « Septembre : plus d'achats en restaurant, et vous avez mis plus de
   * côté. » — the two largest gaps of the list in words, without a figure
   * (the figures are on the card's tiles); null when no habit moved.
   */
  headline: string | null
  /**
   * The closed months the card can read, latest first: those with enough
   * history before them, at most `selectableMonths`.
   */
  availableMonths: string[]
  /**
   * The long comparisons (12 to 15) the history cannot make yet for this
   * month, each with what it lacks; empty once it can.
   */
  horizons: TrendHorizon[]
  /** Always null: the written digest (lot 5) is `GET /trends/digest`. */
  digest: null
}

/* ------------------------------------------------------------------ */
/* Months                                                              */
/* ------------------------------------------------------------------ */

const MONTH_NAMES = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
]

/** `YYYY-MM` `count` months after (or before) `month`. */
export function addMonths(month: string, count: number): string {
  const [year, mon] = month.split('-').map(Number)
  const index = (year ?? 0) * 12 + ((mon ?? 1) - 1) + count
  const y = Math.floor(index / 12)
  const m = index - y * 12 + 1
  return `${y}-${String(m).padStart(2, '0')}`
}

/** The month before the one `now` falls in, in Paris. */
export function lastClosedMonth(now: Date): string {
  return addMonths(calendarDayIn(now).slice(0, 7), -1)
}

function lastDayOf(month: string): string {
  const [year, mon] = month.split('-').map(Number)
  const day = new Date(Date.UTC(year ?? 0, mon ?? 1, 0)).getUTCDate()
  return `${month}-${String(day).padStart(2, '0')}`
}

function monthsBetween(first: string, last: string): string[] {
  const months: string[] = []
  for (let m = first; m <= last; m = addMonths(m, 1)) months.push(m)
  return months
}

/** « de septembre », « d'août ». */
function ofMonth(name: string): string {
  return /^[aeiouéâ]/i.test(name) ? `d'${name}` : `de ${name}`
}

/** The first month the history covers whole. */
function firstCompleteMonth(historyStart: string): string {
  const day = Number(historyStart.slice(8, 10))
  const month = historyStart.slice(0, 7)
  return day <= TREND_RULES.firstMonthGraceDays ? month : addMonths(month, 1)
}

/** Complete months of history strictly before `month`. */
export function completeMonthsBefore(
  historyStart: string | null,
  month: string
): number {
  if (!historyStart) return 0
  const first = firstCompleteMonth(historyStart)
  if (first >= month) return 0
  return monthsBetween(first, addMonths(month, -1)).length
}

/**
 * The closed months worth reading, latest first: each has at least
 * `minHistoryMonths` complete months before it.
 */
export function availableMonths(
  historyStart: string | null,
  closed: string
): string[] {
  if (!historyStart) return []
  const first = addMonths(
    firstCompleteMonth(historyStart),
    TREND_RULES.minHistoryMonths
  )
  const months: string[] = []
  for (
    let m = closed;
    m >= first && months.length < TREND_RULES.selectableMonths;
    m = addMonths(m, -1)
  ) {
    months.push(m)
  }
  return months
}

/* ------------------------------------------------------------------ */
/* Aggregation                                                         */
/* ------------------------------------------------------------------ */

/** A unit over one month. */
export interface UnitMonth {
  /** Everything the unit cost, slices included. */
  amount: number
  /** Lines a frequency counts: no recurrence line, no slice. */
  count: number
  /** What those lines cost, for the basket. */
  countedAmount: number
  /** What the recurrence lines cost: how much of a gap is a charge's. */
  recurringAmount: number
}

/** One month, read the way the dashboard reads it. */
export interface MonthAggregate {
  /** `everydayNetExpenses` (or `netExpenses` in the real reading). */
  total: number
  /** Lines with no category: in the total, in no unit. */
  uncategorized: number
  pleasure: number
  committed: number
  /** Keyed `category:<id>` and `subcategory:<id>`. */
  units: Map<string, UnitMonth>
}

const categoryKey = (id: string): string => `category:${id}`
const subcategoryKey = (id: string): string => `subcategory:${id}`

/** A slice runs every month without a decision: committed while it lasts. */
const SLICE_RHYTHM: TrendRhythm = 'COMMITTED'

function emptyMonth(): MonthAggregate {
  return {
    total: 0,
    uncategorized: 0,
    pleasure: 0,
    committed: 0,
    units: new Map(),
  }
}

function addToUnit(
  month: MonthAggregate,
  key: string,
  amount: number,
  counted: boolean,
  recurring: boolean
): void {
  const unit = month.units.get(key) ?? {
    amount: 0,
    count: 0,
    countedAmount: 0,
    recurringAmount: 0,
  }
  unit.amount += amount
  if (counted) {
    unit.count += 1
    unit.countedAmount += amount
  }
  if (recurring) unit.recurringAmount += amount
  month.units.set(key, unit)
}

function addEntry(
  month: MonthAggregate,
  entry: {
    amount: number
    categoryId: string | null
    subcategoryId: string | null
    nature: TrendNature | null
    rhythm: TrendRhythm | null
    /** Feeds a frequency and a basket. */
    counted: boolean
    /** A line of a recurrence. */
    recurring: boolean
  }
): void {
  month.total += entry.amount
  if (entry.nature === 'PLEASURE') month.pleasure += entry.amount
  if (entry.rhythm === 'COMMITTED') month.committed += entry.amount
  if (!entry.categoryId) {
    month.uncategorized += entry.amount
    return
  }
  addToUnit(
    month,
    categoryKey(entry.categoryId),
    entry.amount,
    entry.counted,
    entry.recurring
  )
  if (entry.subcategoryId) {
    addToUnit(
      month,
      subcategoryKey(entry.subcategoryId),
      entry.amount,
      entry.counted,
      entry.recurring
    )
  }
}

/**
 * Every month of `months`, aggregated in `reading`. Exported for the
 * invariant the golden master of lot 1 builds on: a month's units add up to
 * its total.
 */
export function aggregateMonths(
  registry: Pick<TrendRegistry, 'lines' | 'smoothed'>,
  reading: TrendReading,
  months: string[]
): Map<string, MonthAggregate> {
  const result = new Map<string, MonthAggregate>()
  for (const month of months) result.set(month, emptyMonth())

  const everyday = reading === 'everyday'
  const smoothedIds = new Set(
    everyday ? registry.smoothed.map(p => p.transactionId) : []
  )

  for (const line of registry.lines) {
    const month = result.get(line.date.slice(0, 7))
    if (!month) continue
    if (everyday && line.isExceptional) continue
    // The everyday reading counts a smoothed purchase by its slices.
    if (smoothedIds.has(line.id)) continue
    addEntry(month, {
      amount: line.amount,
      categoryId: line.categoryId,
      subcategoryId: line.subcategoryId,
      nature: line.nature,
      rhythm: line.rhythm,
      counted: !line.isRecurring,
      recurring: line.isRecurring,
    })
  }

  if (everyday) {
    for (const purchase of registry.smoothed) {
      for (const slice of purchase.slices) {
        const month = result.get(slice.month)
        if (!month) continue
        addEntry(month, {
          amount: slice.amount,
          categoryId: purchase.categoryId,
          subcategoryId: purchase.subcategoryId,
          nature: purchase.nature,
          rhythm: SLICE_RHYTHM,
          // A slice is not a visit to the shop.
          counted: false,
          recurring: false,
        })
      }
    }
  }
  return result
}

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

const cents = (v: number): number => Math.round(v * 100) / 100
const tenths = (v: number): number => Math.round(v * 10) / 10

/* ------------------------------------------------------------------ */
/* Sentences                                                           */
/* ------------------------------------------------------------------ */

const MINUS = '−'

/** « 312 € », « 4,50 € », « 1 240 € ». */
export function formatEuros(value: number): string {
  const abs = Math.abs(value)
  const text =
    abs >= 20
      ? String(Math.round(abs))
      : abs.toFixed(2).replace(/\.00$/, '').replace('.', ',')
  const grouped = text.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${value < 0 ? MINUS : ''}${grouped} €`
}

/** « 9 », « 4,5 ». */
function formatCount(value: number): string {
  return String(tenths(value)).replace('.', ',')
}

function formatPct(value: number): string {
  const rounded = Math.round(Math.abs(value))
  return `${value < 0 ? MINUS : '+'}${rounded} %`
}

function achats(count: number): string {
  return `${formatCount(count)} achat${count >= 2 ? 's' : ''}`
}

interface SentenceContext {
  monthName: string
  /** « des 6 mois précédents ». */
  windowOf: string
  /** « sur les 6 mois précédents ». */
  windowOn: string
  reading: TrendReading
}

function amountSentence(
  name: string,
  current: number,
  reference: number,
  tone: TrendTone,
  ctx: SentenceContext
): string {
  const cur = current === 0 ? 'rien' : formatEuros(current)
  if (reference === 0) {
    return `${name} : ${cur} en ${ctx.monthName}, contre rien d'habitude ${ctx.windowOn}.`
  }
  const pct = formatPct(((current - reference) / reference) * 100)
  if (tone === 'success') {
    return `${name} : vous avez réduit, ${cur} en ${ctx.monthName} contre ${formatEuros(reference)} d'habitude ${ctx.windowOn} (${pct}).`
  }
  return `${name} : ${cur} en ${ctx.monthName}, ${pct} par rapport à l'habitude ${ctx.windowOf} (${formatEuros(reference)}).`
}

function frequencySentence(
  name: string,
  current: number,
  reference: number,
  tone: TrendTone,
  ctx: SentenceContext,
  amounts: { current: number; reference: number } | null
): string {
  const euros = (v: number): string => (v === 0 ? 'rien' : formatEuros(v))
  const tail = amounts
    ? `, soit ${euros(amounts.current)} contre ${euros(amounts.reference)}`
    : ''
  const cur = current === 0 ? 'aucun achat' : achats(current)
  const ref =
    reference === 0
      ? `aucun d'habitude ${ctx.windowOn}`
      : `${formatCount(reference)} par mois d'habitude ${ctx.windowOn}`
  if (tone === 'success') {
    return `${name} : vous avez réduit la fréquence, ${cur} en ${ctx.monthName} contre ${ref}${tail}.`
  }
  return `${name} : ${cur} en ${ctx.monthName}, contre ${ref}${tail}.`
}

function basketSentence(
  name: string,
  current: number,
  reference: number,
  tone: TrendTone,
  ctx: SentenceContext,
  counts: { current: number; same: boolean }
): string {
  if (tone === 'success') {
    return `${name} : vous avez réduit le panier moyen, ${formatEuros(current)} en ${ctx.monthName} contre ${formatEuros(reference)} d'habitude ${ctx.windowOn}.`
  }
  if (counts.same) {
    return `${name} : autant d'achats, mais ${formatEuros(current)} en moyenne en ${ctx.monthName} contre ${formatEuros(reference)} d'habitude ${ctx.windowOn}.`
  }
  return `${name} : ${achats(counts.current)} en ${ctx.monthName}, à ${formatEuros(current)} en moyenne contre ${formatEuros(reference)} d'habitude ${ctx.windowOn}.`
}

function shareSentence(
  axis: 'pleasure' | 'committed',
  current: number,
  reference: number,
  ctx: SentenceContext
): string {
  const what = axis === 'pleasure' ? 'La part plaisir' : 'La part engagée'
  const of = ctx.reading === 'everyday' ? 'de la vie courante' : 'des dépenses'
  return `${what} ${of} passe à ${Math.round(current)} % en ${ctx.monthName}, contre ${Math.round(reference)} % d'habitude ${ctx.windowOn}.`
}

/* ------------------------------------------------------------------ */
/* Detection                                                           */
/* ------------------------------------------------------------------ */

interface Candidate extends TrendInsight {
  /** The category a subcategory belongs to, for the selection. */
  parentCategoryId: string | null
  /** The unit's amount gap, whatever the kind: what « explains » compares. */
  amountDelta: number
  /**
   * A merchant only: the subcategory and category its lines are mostly
   * filed in, and how much of each unit's spending it makes.
   */
  merchantOf?: {
    subcategoryId: string | null
    categoryId: string | null
    coversSubcategory: number
    coversCategory: number
  }
  /** A shift only: the two subcategory trends it stands for. */
  replaces?: Candidate[]
}

/**
 * A unit's name in a sentence. The catalogue gives every category an
 * « Autre » subcategory: alone, the word says nothing.
 */
function unitName(
  sub: TrendSubcategory | undefined,
  category: TrendCategory | undefined
): string {
  if (!sub) return category?.name ?? 'Autre'
  if (sub.name === 'Autre' && category) return `${category.name}, autre`
  return sub.name
}

/** Tone: a drop is a success only on a pleasure and variable unit. */
function toneOf(
  direction: TrendDirection,
  nature: TrendNature | null,
  rhythm: TrendRhythm | null
): TrendTone {
  return direction === 'down' && nature === 'PLEASURE' && rhythm === 'VARIABLE'
    ? 'success'
    : 'neutral'
}

function passesAmount(delta: number, reference: number): boolean {
  const rule = TREND_RULES.amount
  if (Math.abs(delta) < rule.minEuros) return false
  if (reference > 0 && Math.abs(delta) / reference < rule.minRatio) return false
  return true
}

function passesFrequency(current: number, reference: number): boolean {
  const rule = TREND_RULES.frequency
  const delta = Math.abs(current - reference)
  if (delta < rule.minLines) return false
  if (Math.max(current, reference) < rule.minPeak) return false
  if (reference > 0 && delta / reference < rule.minRatio) return false
  return true
}

function passesBasket(
  current: number | null,
  reference: number | null,
  currentCount: number,
  referenceCount: number
): boolean {
  const rule = TREND_RULES.basket
  if (current === null || reference === null || reference <= 0) return false
  if (currentCount < rule.minLines || referenceCount < rule.minLines) {
    return false
  }
  return Math.abs(current - reference) / reference >= rule.minRatio
}

/** Reads every trend of the month and keeps the ones worth a sentence. */
export function detectTrends(
  registry: TrendRegistry,
  options: DetectTrendsOptions
): TrendsResult {
  const reading = options.reading ?? 'everyday'
  const requested = options.window ?? TREND_RULES.defaultWindow
  const closed = lastClosedMonth(options.now)
  const month = options.month ?? closed
  if (month > closed) {
    throw new Error(
      `Month ${month} is not closed on ${options.now.toISOString()}`
    )
  }
  const completeMonths = completeMonthsBefore(registry.historyStart, month)
  const window = Math.min(requested, completeMonths)

  const referenceMonths = monthsBetween(
    addMonths(month, -window),
    addMonths(month, -1)
  )
  const seriesMonths = monthsBetween(
    addMonths(month, -(TREND_RULES.seriesMonths - 1)),
    month
  )
  const windows = {
    current: { start: `${month}-01`, end: lastDayOf(month) },
    reference: {
      start: `${referenceMonths[0] ?? month}-01`,
      end: lastDayOf(referenceMonths[referenceMonths.length - 1] ?? month),
    },
  }
  const monthIndex = Number(month.slice(5, 7)) - 1
  const monthName = MONTH_NAMES[monthIndex] ?? month

  // Trend 5 reads no habit: it speaks even on a short history.
  const toFile = uncategorizedInsight(
    registry.lines,
    month,
    monthName,
    seriesMonths,
    windows
  )
  const lead: TrendInsight[] = toFile ? [toFile] : []
  const silent: TrendsResult = {
    month,
    reading,
    window,
    completeMonths,
    insights: lead,
    quietSentence: null,
    headline: null,
    availableMonths: availableMonths(registry.historyStart, closed),
    horizons: horizonsOf(completeMonths),
    digest: null,
  }
  if (completeMonths < TREND_RULES.minHistoryMonths) return silent

  // The longest horizon (the same month a year before) reads twelve back.
  const span = monthsBetween(
    [
      referenceMonths[0] ?? month,
      seriesMonths[0] ?? month,
      addMonths(month, -(TREND_RULES.yearAgo.months - 1)),
    ].sort()[0] ?? month,
    month
  )
  const aggregates = aggregateMonths(registry, reading, span)
  const at = (m: string): MonthAggregate => aggregates.get(m) ?? emptyMonth()
  const current = at(month)
  const reference = options.reference === 'mean' ? mean : median

  const ctx: SentenceContext = {
    monthName,
    windowOf: `des ${window} mois précédents`,
    windowOn: `sur les ${window} mois précédents`,
    reading,
  }

  const categories = new Map(registry.categories.map(c => [c.id, c]))
  const subcategories = new Map(registry.subcategories.map(s => [s.id, s]))
  const candidates: Candidate[] = []
  const iconOf = (
    categoryId: string | null,
    subcategoryId: string | null
  ): string | null =>
    (subcategoryId ? subcategories.get(subcategoryId)?.icon : null) ??
    (categoryId ? categories.get(categoryId)?.icon : null) ??
    null

  // Trends 9 and 10 first: an amount trend a charge explains gives way to
  // them, so which units they cover must be known before the units are read.
  const charges = recurrenceInsights(registry, {
    month,
    seriesMonths,
    historyStart: registry.historyStart,
    iconOf,
  })
  candidates.push(...charges.insights)

  const unitOf = (key: string): UnitMonth | undefined => current.units.get(key)
  /** The categories whose amount moved against the habit (trend 1). */
  const habitMoved = new Set<string>()
  const keys = new Set<string>()
  for (const m of [month, ...referenceMonths]) {
    for (const key of at(m).units.keys()) keys.add(key)
  }

  for (const key of [...keys].sort()) {
    const isSub = key.startsWith('subcategory:')
    const id = key.slice(key.indexOf(':') + 1)
    const sub = isSub ? subcategories.get(id) : undefined
    const category = isSub
      ? sub
        ? categories.get(sub.categoryId)
        : undefined
      : categories.get(id)
    if (isSub && !sub) continue
    const name = unitName(sub, category)
    const unit: TrendUnit = {
      type: isSub ? 'subcategory' : 'category',
      id,
      categoryId: isSub ? (sub?.categoryId ?? null) : id,
      name,
      icon: (isSub ? (sub?.icon ?? category?.icon) : category?.icon) ?? null,
    }
    const nature = (isSub ? sub?.nature : category?.nature) ?? null
    const rhythm = (isSub ? sub?.rhythm : category?.rhythm) ?? null
    const parentCategoryId = isSub ? (sub?.categoryId ?? null) : null

    const cur = unitOf(key) ?? {
      amount: 0,
      count: 0,
      countedAmount: 0,
      recurringAmount: 0,
    }
    const refAmounts = referenceMonths.map(
      m => at(m).units.get(key)?.amount ?? 0
    )
    const refAmount = reference(refAmounts)
    const amountDelta = cur.amount - refAmount
    const amountPass = passesAmount(amountDelta, refAmount)
    if (!isSub && amountPass) habitMoved.add(id)

    const base = {
      unit,
      windows,
      parentCategoryId,
      amountDelta,
    }
    // How much of the gap the recurrence lines make: past 80 %, a charge
    // moved, not a habit — trend 9 or 10 says it, or a neutral sentence.
    const refRecurring = reference(
      referenceMonths.map(m => at(m).units.get(key)?.recurringAmount ?? 0)
    )
    const recurringDelta = cur.recurringAmount - refRecurring
    const chargeDriven =
      amountDelta !== 0 &&
      recurringDelta / amountDelta >= TREND_RULES.recurringShare
    const givesWay = chargeDriven && charges.covered.has(key)
    const pushAmount = (): void => {
      if (!givesWay) candidates.push(amountInsight())
    }
    const amountInsight = (): Candidate => {
      const direction: TrendDirection = amountDelta >= 0 ? 'up' : 'down'
      const tone = chargeDriven ? 'neutral' : toneOf(direction, nature, rhythm)
      return {
        ...base,
        kind: 'amount',
        direction,
        tone,
        current: cents(cur.amount),
        reference: cents(refAmount),
        delta: cents(amountDelta),
        deltaPct:
          refAmount > 0 ? tenths((amountDelta / refAmount) * 100) : null,
        sentence: amountSentence(name, cur.amount, refAmount, tone, ctx),
        series: seriesMonths.map(m => cents(at(m).units.get(key)?.amount ?? 0)),
        score: cents(Math.abs(amountDelta)),
      }
    }

    // Frequency and basket: a variable subcategory only, on the lines a
    // person decides — no recurrence line, no slice.
    if (!isSub || rhythm !== 'VARIABLE') {
      if (amountPass) pushAmount()
      continue
    }

    // Trend 8: a variable habit with no line this month says it in one
    // line, in place of its amount or its frequency.
    const lost = lostHabitInsight({
      unit,
      nature,
      month,
      completeMonths,
      monthsBack: m => at(m).units.get(key)?.count ?? 0,
      amountOf: m => at(m).units.get(key)?.amount ?? 0,
      seriesMonths,
      monthName,
    })
    if (lost) {
      candidates.push({ ...lost, parentCategoryId, amountDelta })
      continue
    }

    const refCounts = referenceMonths.map(m => at(m).units.get(key)?.count ?? 0)
    const refCount = reference(refCounts)
    const refBaskets = referenceMonths.flatMap(m => {
      const u = at(m).units.get(key)
      return u && u.count > 0 ? [u.countedAmount / u.count] : []
    })
    const refBasket = refBaskets.length > 0 ? reference(refBaskets) : null
    const curBasket = cur.count > 0 ? cur.countedAmount / cur.count : null

    const frequencyPass = passesFrequency(cur.count, refCount)
    const basketPass = passesBasket(curBasket, refBasket, cur.count, refCount)
    // Δamount = Δfrequency × reference basket + frequency × Δbasket.
    const frequencyEffect =
      (cur.count - refCount) * (refBasket ?? curBasket ?? 0)
    const basketEffect =
      curBasket !== null && refBasket !== null
        ? cur.count * (curBasket - refBasket)
        : 0

    // With the amount moving, the dominant term tells it, and only if it
    // passes its own thresholds and points the same way: fewer purchases
    // never explain an amount that went up.
    const dominant: TrendKind =
      Math.abs(frequencyEffect) >= Math.abs(basketEffect)
        ? 'frequency'
        : 'basket'
    let kind: TrendKind | null = null
    if (amountPass) {
      const effect = dominant === 'frequency' ? frequencyEffect : basketEffect
      const passes = dominant === 'frequency' ? frequencyPass : basketPass
      if (passes && Math.sign(effect) === Math.sign(amountDelta))
        kind = dominant
    } else if (frequencyPass && basketPass) kind = dominant
    else if (frequencyPass) kind = 'frequency'
    else if (basketPass) kind = 'basket'

    if (kind === null) {
      if (amountPass) pushAmount()
      continue
    }

    // One line per unit: the amount gap, when it passes, is the score.
    const score = amountPass
      ? Math.abs(amountDelta)
      : Math.abs(kind === 'frequency' ? frequencyEffect : basketEffect)

    if (kind === 'frequency') {
      const delta = cur.count - refCount
      const direction: TrendDirection = delta >= 0 ? 'up' : 'down'
      const tone = toneOf(direction, nature, rhythm)
      candidates.push({
        ...base,
        kind,
        direction,
        tone,
        current: cur.count,
        reference: tenths(refCount),
        delta: tenths(delta),
        deltaPct: refCount > 0 ? tenths((delta / refCount) * 100) : null,
        sentence: frequencySentence(
          name,
          cur.count,
          refCount,
          tone,
          ctx,
          amountPass ? { current: cur.amount, reference: refAmount } : null
        ),
        series: seriesMonths.map(m => at(m).units.get(key)?.count ?? 0),
        score: cents(score),
      })
    } else {
      const curB = curBasket ?? 0
      const refB = refBasket ?? 0
      const delta = curB - refB
      const direction: TrendDirection = delta >= 0 ? 'up' : 'down'
      const tone = toneOf(direction, nature, rhythm)
      candidates.push({
        ...base,
        kind,
        direction,
        tone,
        current: cents(curB),
        reference: cents(refB),
        delta: cents(delta),
        deltaPct: refB > 0 ? tenths((delta / refB) * 100) : null,
        sentence: basketSentence(name, curB, refB, tone, ctx, {
          current: cur.count,
          same: Math.abs(cur.count - refCount) < TREND_RULES.frequency.minLines,
        }),
        series: seriesMonths.map(m => {
          const u = at(m).units.get(key)
          return u && u.count > 0 ? cents(u.countedAmount / u.count) : 0
        }),
        score: cents(score),
      })
    }
  }

  // Trends 6 to 8 on merchants, the lines of a recurrence left out.
  candidates.push(
    ...merchantInsights(registry, {
      month,
      reading,
      window,
      referenceMonths,
      seriesMonths,
      completeMonths,
      monthName,
      ctx,
      reference,
      windows,
      unitAmount: (m, unitKey) => at(m).units.get(unitKey)?.amount ?? 0,
      iconOf,
    })
  )

  // Trend 4: the pleasure and committed shares of the month's total.
  for (const axis of ['pleasure', 'committed'] as const) {
    const shareOf = (m: MonthAggregate): number | null =>
      m.total > 0 ? (m[axis] / m.total) * 100 : null
    const cur = shareOf(current)
    const refShares = referenceMonths.flatMap(m => {
      const share = shareOf(at(m))
      return share === null ? [] : [share]
    })
    if (cur === null || refShares.length === 0) continue
    const ref = reference(refShares)
    const delta = cur - ref
    if (Math.abs(delta) < TREND_RULES.share.minPoints) continue
    candidates.push({
      kind: 'share',
      unit: {
        type: 'structure',
        id: axis,
        categoryId: null,
        name: axis === 'pleasure' ? 'Part plaisir' : 'Part engagée',
        icon: null,
      },
      direction: delta >= 0 ? 'up' : 'down',
      tone: 'neutral',
      current: tenths(cur),
      reference: tenths(ref),
      delta: tenths(delta),
      deltaPct: null,
      sentence: shareSentence(axis, cur, ref, ctx),
      windows,
      series: seriesMonths.map(m => tenths(shareOf(at(m)) ?? 0)),
      // What the shift of the mix weighs this month, in euros.
      score: cents(Math.abs((delta / 100) * current.total)),
      parentCategoryId: null,
      amountDelta: 0,
    })
  }

  // Trend 11: two subcategories of a category moving in opposite ways.
  candidates.push(
    ...shiftInsights(candidates, {
      categories,
      ctx,
      windows,
      current,
      referenceMonths,
      seriesMonths,
      reference,
      at,
    })
  )

  // Trends 12 to 14 on categories, on their own horizons, then 15.
  const long = longInsights({
    registry,
    month,
    monthName,
    completeMonths,
    seriesMonths,
    keys: [
      ...new Set([...aggregates.values()].flatMap(a => [...a.units.keys()])),
    ],
    categories,
    at,
  })
  const habits = mergeLong(select(candidates), long, habitMoved)
  // Trend 15 reads both readings whatever the card reads, as the
  // dashboard does: the committed spending of the everyday one, every
  // expense of the real one.
  const readingAt = (r: TrendReading): ((m: string) => MonthAggregate) => {
    if (r === reading) return at
    const other = aggregateMonths(registry, r, span)
    return m => other.get(m) ?? emptyMonth()
  }
  const savings = savingsInsight({
    registry,
    month,
    completeMonths,
    seriesMonths,
    everydayAt: readingAt('everyday'),
    realAt: readingAt('real'),
  })
  if (savings) habits.push(savings)
  habits.sort(byScore)
  return {
    ...silent,
    insights: [...lead, ...habits],
    quietSentence: habits.length === 0 ? quietSentence(ctx) : null,
    headline: headlineOf(habits, monthName),
  }
}

/* ------------------------------------------------------------------ */
/* The headline                                                        */
/* ------------------------------------------------------------------ */

/**
 * A unit as a headline names it: a category in lower case (« en
 * restaurant »), a merchant or a series as it is written (« chez Picard »).
 */
function headlineName(unit: TrendUnit): string {
  return unit.type === 'merchant' || unit.type === 'recurrence'
    ? unit.name
    : inSentence(unit.name)
}

/**
 * One short clause per trend, without a figure. The tone is the sentence's:
 * « vous avez réduit » only on a drop the detection called a success (a
 * pleasure and variable unit); a rise is said, never reproached.
 */
function headlineClause(insight: TrendInsight): string {
  const name = headlineName(insight.unit)
  const up = insight.direction === 'up'
  const success = insight.tone === 'success'
  const isMerchant = insight.unit.type === 'merchant'
  switch (insight.kind) {
    case 'amount':
      if (up) return `plus de dépenses en ${name}`
      return success
        ? `vous avez réduit vos dépenses en ${name}`
        : `moins de dépenses en ${name}`
    case 'frequency':
      if (isMerchant) {
        if (up) return `plus souvent chez ${name}`
        return success
          ? `vous avez réduit vos passages chez ${name}`
          : `moins souvent chez ${name}`
      }
      if (up) return `plus d'achats en ${name}`
      return success
        ? `vous avez réduit vos achats en ${name}`
        : `moins d'achats en ${name}`
    case 'basket':
      if (up) return `un panier plus élevé en ${name}`
      return success
        ? `vous avez réduit le panier moyen en ${name}`
        : `un panier plus léger en ${name}`
    case 'share': {
      const what =
        insight.unit.id === 'pleasure' ? 'la part plaisir' : 'la part engagée'
      if (up) return `${what} en hausse`
      return success ? `vous avez réduit ${what}` : `${what} en baisse`
    }
    case 'subscription':
      return up
        ? `un nouvel abonnement (${name})`
        : `un abonnement en moins (${name})`
    case 'price':
      return up ? `${name} plus cher` : `${name} moins cher`
    case 'newHabit':
      return isMerchant
        ? `une nouvelle habitude chez ${name}`
        : `une nouvelle habitude en ${name}`
    case 'lostHabit':
      return isMerchant ? `plus rien chez ${name}` : `plus rien en ${name}`
    case 'shift': {
      const [from, to] = insight.parts ?? []
      return from && to
        ? `un report de ${headlineName(from.unit)} vers ${headlineName(to.unit)}`
        : `un report en ${name}`
    }
    case 'drift':
      if (up) return `une hausse régulière en ${name}`
      return success
        ? `vous avez réduit peu à peu vos dépenses en ${name}`
        : `une baisse régulière en ${name}`
    case 'record':
      if (insight.record !== 'low') return `un record sur un an en ${name}`
      return success
        ? `vous avez réduit vos dépenses en ${name} au plus bas de l'année`
        : `le mois le plus bas de l'année en ${name}`
    case 'yearAgo':
      if (up) return `plus qu'il y a un an en ${name}`
      return success
        ? `vous avez réduit vos dépenses en ${name} sur un an`
        : `moins qu'il y a un an en ${name}`
    case 'savings':
      return up ? 'vous avez mis plus de côté' : 'une épargne en baisse'
    case 'uncategorized':
      return 'des dépenses à classer'
  }
}

/**
 * « Septembre : plus d'achats en restaurant, et vous avez mis plus de
 * côté. » The list's two largest gaps after selection — the list is sorted
 * by them — the lines to file left out; one clause for a single trend, null
 * for none (the card says its quiet sentence instead). No figure: the
 * card's tiles carry them.
 */
export function headlineOf(
  insights: readonly TrendInsight[],
  monthName: string
): string | null {
  const clauses = insights
    .filter(insight => insight.kind !== 'uncategorized')
    .slice(0, 2)
    .map(headlineClause)
  if (clauses.length === 0) return null
  const month = monthName.charAt(0).toUpperCase() + monthName.slice(1)
  return `${month} : ${clauses.join(', et ')}.`
}

/* ------------------------------------------------------------------ */
/* Habits that come and go (trends 7 and 8)                            */
/* ------------------------------------------------------------------ */

/** « septembre 2026 »: the month and its year, for the written digest. */
export function monthLabel(month: string): string {
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month
  return `${name} ${month.slice(0, 4)}`
}

/** « juillet », or « décembre 2025 » when the year is not the month read's. */
function monthIn(month: string, read: string): string {
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month
  return month.slice(0, 4) === read.slice(0, 4)
    ? name
    : `${name} ${month.slice(0, 4)}`
}

/**
 * Trend 8: a habit with no line in the month read, though at least 5 of the
 * 6 months before it had one. Its own horizon, not the card's window: an
 * abandoned habit is read against the half-year it was a habit in. Says how
 * long it has been gone — twice at most, after which the habit is no longer
 * one.
 */
function lostHabitInsight(input: {
  unit: TrendUnit
  nature: TrendNature | null
  month: string
  completeMonths: number
  /** Lines (days, for a merchant) in a month. */
  monthsBack: (month: string) => number
  amountOf: (month: string) => number
  seriesMonths: string[]
  monthName: string
}): TrendInsight | null {
  const rule = TREND_RULES.lostHabit
  const { month, unit } = input
  if (input.completeMonths < rule.referenceMonths) return null
  if (input.monthsBack(month) > 0) return null
  const before = monthsBetween(
    addMonths(month, -rule.referenceMonths),
    addMonths(month, -1)
  )
  const present = before.filter(m => input.monthsBack(m) > 0).length
  if (present < rule.minPresentMonths) return null

  let gone = 1
  while (
    gone < rule.referenceMonths &&
    input.monthsBack(addMonths(month, -gone)) === 0
  ) {
    gone++
  }
  const since = addMonths(month, -(gone - 1))
  const habitCount = median(before.map(input.monthsBack))
  const habitAmount = median(before.map(input.amountOf))
  const tone = toneOf('down', input.nature, 'VARIABLE')
  const when =
    gone === 1 ? `en ${input.monthName}` : `depuis ${monthIn(since, month)}`
  const lead = tone === 'success' ? 'vous avez arrêté, plus' : 'plus'
  return {
    kind: 'lostHabit',
    unit,
    direction: 'down',
    tone,
    current: 0,
    reference: tenths(habitCount),
    delta: tenths(-habitCount),
    deltaPct: null,
    sentence: `${unit.name} : ${lead} aucun achat ${when}, contre ${formatCount(habitCount)} par mois d'habitude sur les ${rule.referenceMonths} mois précédents (${formatEuros(habitAmount)}).`,
    windows: {
      current: { start: `${since}-01`, end: lastDayOf(month) },
      reference: {
        start: `${before[0] ?? month}-01`,
        end: lastDayOf(addMonths(month, -1)),
      },
    },
    series: input.seriesMonths.map(input.monthsBack),
    // What the habit used to cost in a month.
    score: cents(habitAmount),
  }
}

/* ------------------------------------------------------------------ */
/* Merchants (trends 6 to 8)                                           */
/* ------------------------------------------------------------------ */

interface MerchantLine {
  id: string
  date: string
  amount: number
  key: string
  description: string
  categoryId: string
  subcategoryId: string | null
  nature: TrendNature | null
}

/**
 * The lines a merchant habit reads: filed, variable, not a recurrence line
 * (a subscription is not a habit, `EFFECTIVE_RHYTHM` already makes it
 * committed), and in the everyday reading neither exceptional nor smoothed
 * — a smoothed purchase counts by its slices, and a slice is not a visit.
 */
function merchantLines(
  registry: TrendRegistry,
  reading: TrendReading
): MerchantLine[] {
  const everyday = reading === 'everyday'
  const smoothed = new Set(
    everyday ? registry.smoothed.map(p => p.transactionId) : []
  )
  const lines: MerchantLine[] = []
  for (const line of registry.lines) {
    if (!line.categoryId || line.isRecurring) continue
    if (line.rhythm !== 'VARIABLE') continue
    if (everyday && (line.isExceptional || smoothed.has(line.id))) continue
    const key = merchantKey(line.description)
    if (key === '') continue
    lines.push({
      id: line.id,
      date: line.date,
      amount: line.amount,
      key,
      description: line.description,
      categoryId: line.categoryId,
      subcategoryId: line.subcategoryId,
      nature: line.nature,
    })
  }
  return lines.sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
  )
}

/** The key with the most weight, ties broken by key: a merchant's filing. */
function heaviest<K extends string | null>(weights: Map<K, number>): K | null {
  let best: K | null = null
  let bestWeight = -Infinity
  for (const [key, weight] of [...weights].sort(([a], [b]) =>
    String(a).localeCompare(String(b))
  )) {
    if (weight > bestWeight) {
      best = key
      bestWeight = weight
    }
  }
  return best
}

/**
 * The word the Transactions page searches a merchant by: the first word of
 * its name (the brand) when every spelling has it, else the longest word
 * they all share, else its main spelling's longest. The page matches the
 * label, so the link may show a namesake: a way in, not a proof.
 */
function searchWord(name: string, key: string, keys: Set<string>): string {
  const words = key.split(' ').filter(w => w !== '')
  const shared = words.filter(word =>
    [...keys].every(other => other.split(' ').includes(word))
  )
  const brand = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)[0]
  if (brand && shared.includes(brand)) return brand
  const pool = shared.length > 0 ? shared : words
  return (
    [...pool].sort((a, b) => b.length - a.length || a.localeCompare(b))[0] ??
    key
  )
}

interface MerchantContext {
  month: string
  reading: TrendReading
  window: number
  referenceMonths: string[]
  seriesMonths: string[]
  completeMonths: number
  monthName: string
  ctx: SentenceContext
  reference: (values: number[]) => number
  windows: TrendInsight['windows']
  /** A category or subcategory unit's amount in a month, slices included. */
  unitAmount: (month: string, unitKey: string) => number
  iconOf: (
    categoryId: string | null,
    subcategoryId: string | null
  ) => string | null
}

/**
 * Trends 6 to 8 on merchants — `merchantKey`, then `groupByMerchant` as the
 * recurrences fold them. One line per merchant at most: gone (8) before new
 * (7) before more or less often (6). Frequency counts distinct days: two
 * Amazon lines the same day are one order.
 */
function merchantInsights(
  registry: TrendRegistry,
  input: MerchantContext
): Candidate[] {
  const { month, referenceMonths, seriesMonths } = input
  const lines = merchantLines(registry, input.reading)
  const firstObservable = registry.historyStart
    ? firstCompleteMonth(registry.historyStart)
    : month
  const coverMonths = [...referenceMonths, month]
  const candidates: Candidate[] = []

  for (const group of groupByMerchant(lines)) {
    const byMonth = new Map<string, { days: Set<string>; amount: number }>()
    const bySub = new Map<string | null, number>()
    const byCategory = new Map<string, number>()
    const byNature = new Map<TrendNature | null, number>()
    for (const line of group.lines) {
      const m = line.date.slice(0, 7)
      const entry = byMonth.get(m) ?? { days: new Set(), amount: 0 }
      entry.days.add(line.date)
      entry.amount += line.amount
      byMonth.set(m, entry)
      const weight = Math.abs(line.amount)
      bySub.set(
        line.subcategoryId,
        (bySub.get(line.subcategoryId) ?? 0) + weight
      )
      byCategory.set(
        line.categoryId,
        (byCategory.get(line.categoryId) ?? 0) + weight
      )
      byNature.set(line.nature, (byNature.get(line.nature) ?? 0) + weight)
    }
    const daysIn = (m: string): number => byMonth.get(m)?.days.size ?? 0
    const amountIn = (m: string): number => byMonth.get(m)?.amount ?? 0

    const categoryId = heaviest(byCategory)
    const subcategoryId = heaviest(bySub)
    const nature = heaviest(byNature)
    const labels: string[] = []
    for (const line of [...group.lines].reverse()) {
      if (!labels.includes(line.description)) labels.push(line.description)
    }
    const name = serviceName(labels) || group.key
    const unit: TrendUnit = {
      type: 'merchant',
      id: group.key,
      categoryId,
      name,
      icon: input.iconOf(categoryId, subcategoryId),
      search: searchWord(name, group.key, group.keys),
    }

    // What the merchant makes of its units, over the month and the window.
    const merchantTotal = coverMonths.reduce((sum, m) => sum + amountIn(m), 0)
    const covers = (unitKey: string | null): number => {
      if (!unitKey) return 0
      const total = coverMonths.reduce(
        (sum, m) => sum + input.unitAmount(m, unitKey),
        0
      )
      return total > 0 ? Math.min(1, merchantTotal / total) : 0
    }
    const refAmount = input.reference(referenceMonths.map(amountIn))
    const base = {
      parentCategoryId: null,
      amountDelta: amountIn(month) - refAmount,
      merchantOf: {
        subcategoryId,
        categoryId,
        coversSubcategory: covers(
          subcategoryId ? subcategoryKey(subcategoryId) : null
        ),
        coversCategory: covers(categoryId ? categoryKey(categoryId) : null),
      },
    }

    // Trend 8.
    const lost = lostHabitInsight({
      unit,
      nature,
      month,
      completeMonths: input.completeMonths,
      monthsBack: daysIn,
      amountOf: amountIn,
      seriesMonths,
      monthName: input.monthName,
    })
    if (lost) {
      candidates.push({ ...lost, ...base })
      continue
    }

    // Trend 7: new over the last two months, never seen in the six before.
    const rule = TREND_RULES.newHabit
    const recent = monthsBetween(
      addMonths(month, -(rule.recentMonths - 1)),
      month
    )
    const unseen = monthsBetween(
      addMonths(recent[0] ?? month, -rule.unseenMonths),
      addMonths(recent[0] ?? month, -1)
    )
    const recentDays = recent.reduce((sum, m) => sum + daysIn(m), 0)
    if (
      daysIn(month) > 0 &&
      recentDays >= rule.minLines &&
      unseen.every(m => daysIn(m) === 0) &&
      unseen.filter(m => m >= firstObservable).length >= rule.minUnseenMonths
    ) {
      const since = recent.find(m => daysIn(m) > 0) ?? month
      const recentAmount = recent.reduce((sum, m) => sum + amountIn(m), 0)
      const when =
        since === month
          ? `en ${input.monthName}`
          : `depuis ${monthIn(since, month)}`
      candidates.push({
        ...base,
        kind: 'newHabit',
        unit,
        direction: 'up',
        tone: 'neutral',
        current: recentDays,
        reference: 0,
        delta: recentDays,
        deltaPct: null,
        sentence: `${unit.name} : nouveau, ${achats(recentDays)} ${when} (${formatEuros(recentAmount)}), aucun sur les ${rule.unseenMonths} mois précédents.`,
        windows: {
          current: { start: `${since}-01`, end: lastDayOf(month) },
          reference: {
            start: `${unseen[0] ?? month}-01`,
            end: lastDayOf(unseen[unseen.length - 1] ?? month),
          },
        },
        series: seriesMonths.map(daysIn),
        // What the new habit cost in the month read.
        score: cents(Math.abs(amountIn(month))),
      })
      continue
    }

    // Trend 6: more or less often than the habit, in distinct days.
    const current = daysIn(month)
    const refDays = input.reference(referenceMonths.map(daysIn))
    if (Math.max(current, refDays) < TREND_RULES.merchant.minLines) continue
    if (!passesFrequency(current, refDays)) continue
    const refBaskets = referenceMonths.flatMap(m =>
      daysIn(m) > 0 ? [amountIn(m) / daysIn(m)] : []
    )
    const basket =
      refBaskets.length > 0
        ? input.reference(refBaskets)
        : current > 0
          ? amountIn(month) / current
          : 0
    const delta = current - refDays
    const direction: TrendDirection = delta >= 0 ? 'up' : 'down'
    const tone = toneOf(direction, nature, 'VARIABLE')
    candidates.push({
      ...base,
      kind: 'frequency',
      unit,
      direction,
      tone,
      current,
      reference: tenths(refDays),
      delta: tenths(delta),
      deltaPct: refDays > 0 ? tenths((delta / refDays) * 100) : null,
      sentence: frequencySentence(
        unit.name,
        current,
        refDays,
        tone,
        input.ctx,
        {
          current: amountIn(month),
          reference: refAmount,
        }
      ),
      windows: input.windows,
      series: seriesMonths.map(daysIn),
      // Δ days × the reference basket: what the change of rhythm weighs.
      score: cents(Math.abs(delta * basket)),
    })
  }
  return candidates
}

/* ------------------------------------------------------------------ */
/* Recurrences (trends 9 and 10)                                       */
/* ------------------------------------------------------------------ */

const PERIOD_TEXT: Record<TrendRecurrencePeriod, string> = {
  WEEKLY: 'par semaine',
  FOUR_WEEKLY: 'toutes les 4 semaines',
  MONTHLY: 'par mois',
  QUARTERLY: 'par trimestre',
  YEARLY: 'par an',
}

/** A price to the cent: « 44,99 € », « 1 240,00 € ». */
export function formatPrice(value: number): string {
  const [whole, decimals] = Math.abs(value).toFixed(2).split('.')
  const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${value < 0 ? MINUS : ''}${grouped},${decimals ?? '00'} €`
}

type Charge = TrendRecurrence['charges'][number]

/** Consecutive charges at the same price to the cent, oldest first. */
function priceRuns(charges: Charge[]): Charge[][] {
  const runs: Charge[][] = []
  for (const charge of charges) {
    const run = runs[runs.length - 1]
    const last = run?.[run.length - 1]
    if (run && last && Math.abs(last.amount - charge.amount) < 0.005) {
      run.push(charge)
    } else {
      runs.push([charge])
    }
  }
  return runs
}

/**
 * Trends 9 and 10: the recurrence cache over the last three months. A
 * series appeared (its first charge in them, with history before to prove
 * it new), stopped (the charge it was due in them never came) or changed
 * price (a price held for two charges, then another). One line per series,
 * in that order; never a reproach — a dearer charge is undergone, not
 * decided. Scored by what the series weighs in a month (Δ monthly
 * equivalent for a price), on the same scale as an amount trend's gap.
 *
 * `covered` is every category and subcategory unit a line here speaks for:
 * an amount trend there that a charge explains gives way.
 */
function recurrenceInsights(
  registry: TrendRegistry,
  input: {
    month: string
    seriesMonths: string[]
    historyStart: string | null
    iconOf: (
      categoryId: string | null,
      subcategoryId: string | null
    ) => string | null
  }
): { insights: Candidate[]; covered: Set<string> } {
  const { month, seriesMonths } = input
  const recent = monthsBetween(
    addMonths(month, -(TREND_RULES.recurrence.months - 1)),
    month
  )
  const first = recent[0] ?? month
  const firstObservable = input.historyStart
    ? firstCompleteMonth(input.historyStart)
    : month
  const end = lastDayOf(month)
  const insights: Candidate[] = []
  const covered = new Set<string>()

  const recurrences = [...(registry.recurrences ?? [])].sort(
    (a, b) =>
      a.merchantKey.localeCompare(b.merchantKey) ||
      a.amountBucket - b.amountBucket
  )
  for (const r of recurrences) {
    if (r.status === 'CANDIDATE') continue
    const upTo = r.charges.filter(c => c.date <= end)
    const latest = upTo[upTo.length - 1]
    if (!latest) continue
    const perMonth = r.amount > 0 ? r.monthlyEquivalent / r.amount : 1
    const monthly = latest.share * perMonth
    const period = PERIOD_TEXT[r.period]
    const series = seriesMonths.map(m =>
      cents(
        r.charges
          .filter(c => c.date.startsWith(m))
          .reduce((sum, c) => sum + c.share, 0)
      )
    )
    const unit: TrendUnit = {
      type: 'recurrence',
      // The Transactions page's `recurrence` filter, as the list builds it.
      id: `${r.amountBucket}:${r.merchantKey}`,
      categoryId: r.categoryId,
      name: r.name,
      icon: input.iconOf(r.categoryId, r.subcategoryId),
    }
    const base = {
      unit,
      tone: 'neutral' as const,
      series,
      parentCategoryId: null,
      amountDelta: 0,
    }
    const firstMonth = r.firstDate.slice(0, 7)
    const lastMonth = latest.date.slice(0, 7)
    const recentWindows = {
      current: { start: `${first}-01`, end },
      reference: {
        start: `${addMonths(first, -recent.length)}-01`,
        end: lastDayOf(addMonths(first, -1)),
      },
    }

    let insight: Candidate | null = null
    if (
      r.status === 'STOPPED' &&
      recent.includes(r.nextExpected.slice(0, 7)) &&
      r.lastDate <= end
    ) {
      insight = {
        ...base,
        kind: 'subscription',
        direction: 'down',
        current: 0,
        reference: cents(monthly),
        delta: cents(-monthly),
        deltaPct: null,
        sentence: `Abonnement arrêté : ${r.name}, ${formatPrice(latest.share)} ${period}, dernier prélèvement en ${monthIn(lastMonth, month)}.`,
        windows: recentWindows,
        score: cents(monthly),
      }
    } else if (recent.includes(firstMonth) && firstMonth > firstObservable) {
      insight = {
        ...base,
        kind: 'subscription',
        direction: 'up',
        current: cents(monthly),
        reference: 0,
        delta: cents(monthly),
        deltaPct: null,
        sentence: `Nouvel abonnement : ${r.name}, ${formatPrice(latest.share)} ${period} depuis ${monthIn(firstMonth, month)}.`,
        windows: recentWindows,
        score: cents(monthly),
      }
    } else if (r.status === 'ACTIVE') {
      const runs = priceRuns(upTo)
      const now = runs[runs.length - 1]
      const before = runs[runs.length - 2]
      const since = now?.[0]
      const was = before?.[before.length - 1]
      if (
        now &&
        before &&
        since &&
        was &&
        before.length >= TREND_RULES.price.stableCharges &&
        recent.includes(since.date.slice(0, 7))
      ) {
        const delta = latest.share - was.share
        insight = {
          ...base,
          kind: 'price',
          direction: delta >= 0 ? 'up' : 'down',
          current: cents(latest.share),
          reference: cents(was.share),
          delta: cents(delta),
          deltaPct: was.share > 0 ? tenths((delta / was.share) * 100) : null,
          sentence: `${r.name} : ${formatPrice(latest.share)} ${period} depuis ${monthIn(since.date.slice(0, 7), month)}, contre ${formatPrice(was.share)}.`,
          windows: {
            current: { start: `${since.date.slice(0, 7)}-01`, end },
            reference: {
              start: `${(before[0]?.date ?? was.date).slice(0, 7)}-01`,
              end: lastDayOf(was.date.slice(0, 7)),
            },
          },
          // What the new price changes in a month.
          score: cents(Math.abs(delta) * perMonth),
        }
      }
    }
    if (!insight) continue
    insights.push(insight)
    if (r.categoryId) covered.add(categoryKey(r.categoryId))
    if (r.subcategoryId) covered.add(subcategoryKey(r.subcategoryId))
  }
  return { insights, covered }
}

/** What the card says when no habit moved. */
function quietSentence(ctx: SentenceContext): string {
  const what =
    ctx.reading === 'everyday'
      ? "la vie courante est dans l'habitude"
      : "les dépenses sont dans l'habitude"
  return `Rien de notable en ${ctx.monthName} : ${what}.`
}

/**
 * Trend 5: the month's expense lines filed in no category. Every other trend
 * leaves them out, so a month with many of them reads emptier than it was.
 * Counted whatever the reading — a line to file is to file, event or not —
 * and silent under 5 lines and 10 % of the month's lines.
 */
function uncategorizedInsight(
  lines: TrendLine[],
  month: string,
  monthName: string,
  seriesMonths: string[],
  windows: TrendInsight['windows']
): TrendInsight | null {
  const counts = new Map<string, { all: number; toFile: number }>()
  let amount = 0
  for (const line of lines) {
    const key = line.date.slice(0, 7)
    const count = counts.get(key) ?? { all: 0, toFile: 0 }
    count.all += 1
    if (!line.categoryId) {
      count.toFile += 1
      if (key === month) amount += line.amount
    }
    counts.set(key, count)
  }
  const current = counts.get(month) ?? { all: 0, toFile: 0 }
  const rule = TREND_RULES.uncategorized
  if (current.toFile === 0) return null
  if (
    current.toFile < rule.minLines &&
    current.toFile / current.all < rule.minShare
  ) {
    return null
  }
  const n = current.toFile
  const sentence =
    n === 1
      ? `1 dépense ${ofMonth(monthName)} est à classer : les tendances ne la lisent pas.`
      : `${n} dépenses ${ofMonth(monthName)} sont à classer : les tendances ne les lisent pas.`
  return {
    kind: 'uncategorized',
    unit: {
      type: 'uncategorized',
      id: 'uncategorized',
      categoryId: null,
      name: 'À classer',
      icon: null,
    },
    direction: 'up',
    tone: 'neutral',
    current: n,
    reference: current.all,
    delta: n,
    deltaPct: null,
    sentence,
    windows,
    series: seriesMonths.map(m => counts.get(m)?.toFile ?? 0),
    score: cents(Math.abs(amount)),
  }
}

/**
 * A subcategory and its category never show together: the subcategory when
 * it explains 70 % of the category's gap, the category otherwise.
 *
 * A merchant and its unit — its subcategory if that one speaks, else its
 * category — the same way: the merchant when it explains 70 % of the unit's
 * gap, the unit otherwise. Except a merchant that is the unit (90 % of its
 * spending over the month and the window): the unit says the same thing,
 * under the catalogue's name, and stays. And a unit read as a basket (3)
 * stays too: what each visit costs is not explained by where they went.
 *
 * Then the gap in euros orders the list, ties broken by name for a stable
 * card.
 */
function select(candidates: Candidate[]): TrendInsight[] {
  const explains = (child: Candidate, parent: Candidate): boolean =>
    parent.amountDelta !== 0 &&
    child.amountDelta / parent.amountDelta >= TREND_RULES.subcategoryExplains

  const dropped = new Set<Candidate>()
  // A shift (11) speaks for its two subcategories and for their category.
  // Its other subcategories give way too, as they do to a category line
  // they do not explain.
  for (const shift of candidates.filter(c => c.kind === 'shift')) {
    for (const part of shift.replaces ?? []) dropped.add(part)
    for (const c of candidates) {
      if (c === shift) continue
      if (
        (c.unit.type === 'category' && c.unit.id === shift.unit.id) ||
        c.parentCategoryId === shift.unit.id
      ) {
        dropped.add(c)
      }
    }
  }

  const categoryInsights = new Map(
    candidates
      .filter(
        c => c.unit.type === 'category' && c.kind !== 'shift' && !dropped.has(c)
      )
      .map(c => [c.unit.id, c])
  )
  for (const [categoryId, category] of categoryInsights) {
    const children = candidates.filter(
      c => c.parentCategoryId === categoryId && !dropped.has(c)
    )
    if (children.length === 0) continue
    if (children.some(child => explains(child, category))) dropped.add(category)
    else for (const child of children) dropped.add(child)
  }

  const standing = (
    type: TrendUnitType,
    id: string | null
  ): Candidate | undefined =>
    id === null
      ? undefined
      : candidates.find(
          c => c.unit.type === type && c.unit.id === id && !dropped.has(c)
        )
  const merchantsOf = new Map<Candidate, Candidate[]>()
  for (const merchant of candidates) {
    const of = merchant.merchantOf
    if (!of) continue
    const sub = standing('subcategory', of.subcategoryId)
    const parent = sub ?? standing('category', of.categoryId)
    if (!parent) continue
    // A shift already says where the money went inside its category.
    if (parent.kind === 'shift') {
      dropped.add(merchant)
      continue
    }
    const covers = sub ? of.coversSubcategory : of.coversCategory
    if (covers >= TREND_RULES.merchant.coversUnit) {
      dropped.add(merchant)
      continue
    }
    merchantsOf.set(parent, [...(merchantsOf.get(parent) ?? []), merchant])
  }
  for (const [parent, merchants] of merchantsOf) {
    // A dearer visit everywhere is not explained by where the visits went.
    if (
      parent.kind !== 'basket' &&
      merchants.some(merchant => explains(merchant, parent))
    ) {
      dropped.add(parent)
    } else {
      for (const merchant of merchants) dropped.add(merchant)
    }
  }

  return candidates
    .filter(c => !dropped.has(c))
    .sort(byScore)
    .map(
      ({
        parentCategoryId: _p,
        amountDelta: _a,
        merchantOf: _m,
        replaces: _r,
        ...insight
      }) => insight
    )
}

/** The gap in euros first, ties broken by name for a stable card. */
function byScore(a: TrendInsight, b: TrendInsight): number {
  return (
    b.score - a.score ||
    a.unit.name.localeCompare(b.unit.name, 'fr') ||
    a.kind.localeCompare(b.kind) ||
    a.unit.id.localeCompare(b.unit.id)
  )
}

/* ------------------------------------------------------------------ */
/* The long run (trends 11 to 15)                                      */
/* ------------------------------------------------------------------ */

/** « de juillet », « d'avril »; « de high-tech »: an h is never elided. */
function ofWord(text: string): string {
  return /^[aeiouyéèêâîôû]/i.test(text) ? `d'${text}` : `de ${text}`
}

/** « Livraison de repas » → « livraison de repas »; an acronym stays. */
function inSentence(name: string): string {
  if (/^.[A-Z]/.test(name)) return name
  return name.charAt(0).toLowerCase() + name.slice(1)
}

function signedEuros(value: number): string {
  return value >= 0 ? `+${formatEuros(value)}` : formatEuros(value)
}

/** « de juillet à septembre », « d'avril à juin », « de novembre 2025 à janvier ». */
function fromTo(months: string[], read: string): string {
  const first = months[0] ?? read
  const last = months[months.length - 1] ?? read
  return `${ofWord(monthIn(first, read))} à ${monthIn(last, read)}`
}

/** A sentence with one more clause before its full stop. */
function withClause(sentence: string, clause: string): string {
  return sentence.endsWith('.')
    ? `${sentence.slice(0, -1)}, ${clause}.`
    : `${sentence}, ${clause}`
}

/** Ordinary least squares on 0, 1, 2…: the slope a month and how well it fits. */
export function linearFit(values: number[]): {
  slope: number
  intercept: number
  r2: number
} {
  const n = values.length
  if (n < 2) return { slope: 0, intercept: values[0] ?? 0, r2: 0 }
  const xMean = (n - 1) / 2
  const yMean = mean(values)
  let sxx = 0
  let sxy = 0
  let syy = 0
  values.forEach((y, x) => {
    sxx += (x - xMean) ** 2
    sxy += (x - xMean) * (y - yMean)
    syy += (y - yMean) ** 2
  })
  const slope = sxy / sxx
  return {
    slope,
    intercept: yMean - slope * xMean,
    r2: syy === 0 ? 0 : (sxy * sxy) / (sxx * syy),
  }
}

/**
 * The long comparisons the history cannot make yet: each needs that many
 * complete months, the month read included (a closed month is complete).
 */
export function horizonsOf(completeMonths: number): TrendHorizon[] {
  const have = completeMonths + 1
  const all: Array<[TrendHorizon['kind'], number, string]> = [
    [
      'drift',
      TREND_RULES.drift.months,
      `La dérive sur ${TREND_RULES.drift.months} mois demande ${TREND_RULES.drift.months} mois complets`,
    ],
    [
      'savings',
      TREND_RULES.savings.quarterMonths * 2,
      `L'épargne d'un trimestre sur l'autre demande ${TREND_RULES.savings.quarterMonths * 2} mois complets`,
    ],
    [
      'record',
      TREND_RULES.record.months,
      `Les records sur un an demandent ${TREND_RULES.record.months} mois complets`,
    ],
    [
      'yearAgo',
      TREND_RULES.yearAgo.months,
      `La comparaison avec l'an dernier demande ${TREND_RULES.yearAgo.months} mois complets`,
    ],
  ]
  return all
    .filter(([, months]) => months > have)
    .map(([kind, months, text]) => ({
      kind,
      months,
      missing: months - have,
      sentence: `${text} : il en manque ${months - have}.`,
    }))
}

/**
 * Trend 11: in one category, a subcategory down and another up, each past
 * trend 1's amount thresholds against the card's window and its own trend
 * pointing the same way as its amount — fewer deliveries, more
 * supermarket. The two gaps must weigh alike (the smaller at least half the
 * larger): a 300 € rise beside a 40 € drop is a rise, not a shift. One line
 * for the category, in place of its two subcategories and of its own; the
 * strongest pair when several qualify. Neutral: moving money is no merit.
 * Scored by the larger of the two gaps, where its lines would have ranked.
 */
function shiftInsights(
  candidates: Candidate[],
  input: {
    categories: Map<string, TrendCategory>
    ctx: SentenceContext
    windows: TrendInsight['windows']
    current: MonthAggregate
    referenceMonths: string[]
    seriesMonths: string[]
    reference: (values: number[]) => number
    at: (month: string) => MonthAggregate
  }
): Candidate[] {
  const byCategory = new Map<string, Candidate[]>()
  for (const c of candidates) {
    if (c.unit.type !== 'subcategory' || !c.parentCategoryId) continue
    if (c.amountDelta === 0) continue
    // Each side past trend 1's amount thresholds, and its own trend pointing
    // the way its money moved: two fewer outings that cost 12 € more are no
    // half of a shift.
    const key = subcategoryKey(c.unit.id)
    const refAmount = input.reference(
      input.referenceMonths.map(m => input.at(m).units.get(key)?.amount ?? 0)
    )
    if (!passesAmount(c.amountDelta, refAmount)) continue
    if ((c.direction === 'up' ? 1 : -1) !== Math.sign(c.amountDelta)) continue
    byCategory.set(c.parentCategoryId, [
      ...(byCategory.get(c.parentCategoryId) ?? []),
      c,
    ])
  }

  const shifts: Candidate[] = []
  for (const categoryId of [...byCategory.keys()].sort()) {
    const subs = byCategory.get(categoryId) ?? []
    const strongest = (sign: 1 | -1): Candidate | undefined =>
      subs
        .filter(c => Math.sign(c.amountDelta) === sign)
        .sort(
          (a, b) =>
            Math.abs(b.amountDelta) - Math.abs(a.amountDelta) ||
            a.unit.id.localeCompare(b.unit.id)
        )[0]
    const down = strongest(-1)
    const up = strongest(1)
    if (!down || !up) continue
    const smaller = Math.min(-down.amountDelta, up.amountDelta)
    const larger = Math.max(-down.amountDelta, up.amountDelta)
    if (smaller / larger < TREND_RULES.shift.minBalance) continue

    const category = input.categories.get(categoryId)
    const key = categoryKey(categoryId)
    const cur = input.current.units.get(key)?.amount ?? 0
    const ref = input.reference(
      input.referenceMonths.map(m => input.at(m).units.get(key)?.amount ?? 0)
    )
    const delta = cur - ref
    const parts: TrendPart[] = [down, up].map(c => ({
      unit: c.unit,
      kind: c.kind,
      direction: c.amountDelta >= 0 ? 'up' : 'down',
      delta: c.kind === 'frequency' ? c.delta : cents(c.amountDelta),
      amountDelta: cents(c.amountDelta),
    }))
    const gap = (c: Candidate): string => {
      if (c.kind === 'lostHabit') return 'plus aucun achat'
      if (c.kind === 'frequency') {
        const n = Math.abs(c.delta)
        return `${c.delta < 0 ? MINUS : '+'}${formatCount(n)} achat${n >= 2 ? 's' : ''}`
      }
      return signedEuros(c.amountDelta)
    }
    const name = category?.name ?? 'Autre'
    // The catalogue's « Autre » reads as what it is: the rest of the category.
    const what = (c: Candidate): string =>
      c.unit.name === `${name}, autre`
        ? "d'autres dépenses"
        : ofWord(inSentence(c.unit.name))
    const sentence =
      `${name} en ${input.ctx.monthName} : moins ${what(down)} (${gap(down)}), ` +
      `plus ${what(up)} (${gap(up)}) que d'habitude ${input.ctx.windowOn}, ` +
      `un report plutôt qu'une économie.`
    shifts.push({
      kind: 'shift',
      unit: {
        type: 'category',
        id: categoryId,
        categoryId,
        name,
        icon: category?.icon ?? null,
      },
      direction: delta >= 0 ? 'up' : 'down',
      tone: 'neutral',
      current: cents(cur),
      reference: cents(ref),
      delta: cents(delta),
      deltaPct: ref > 0 ? tenths((delta / ref) * 100) : null,
      sentence,
      windows: input.windows,
      series: input.seriesMonths.map(m =>
        cents(input.at(m).units.get(key)?.amount ?? 0)
      ),
      score: cents(larger),
      parts,
      parentCategoryId: null,
      amountDelta: delta,
      replaces: [down, up],
    })
  }
  return shifts
}

/** What trends 12 to 14 found on one category, before the card chooses. */
interface LongOf {
  categoryId: string
  drift: TrendInsight | null
  record: {
    insight: TrendInsight
    clause: string
    which: 'high' | 'low'
  } | null
  yearAgo: { insight: TrendInsight | null; clause: string | null } | null
}

/**
 * Trends 12 to 14 on every category, each on its own horizon, never the
 * card's window: the slope of the last six months (the month read the last
 * of them), the highest or lowest of twelve, the same month a year before.
 * In the reading asked, like the habits; outside the sum of a month, like
 * every trend — a category is still counted once, by its own units.
 */
function longInsights(input: {
  registry: TrendRegistry
  month: string
  monthName: string
  completeMonths: number
  seriesMonths: string[]
  keys: string[]
  categories: Map<string, TrendCategory>
  at: (month: string) => MonthAggregate
}): LongOf[] {
  const { month, monthName, completeMonths } = input
  const rules = TREND_RULES
  const result: LongOf[] = []
  const lastDay = lastDayOf(month)
  const current = { start: `${month}-01`, end: lastDay }

  for (const key of [...input.keys].sort()) {
    if (!key.startsWith('category:')) continue
    const id = key.slice('category:'.length)
    const category = input.categories.get(id)
    if (!category) continue
    const amountIn = (m: string): number =>
      input.at(m).units.get(key)?.amount ?? 0
    const unit: TrendUnit = {
      type: 'category',
      id,
      categoryId: id,
      name: category.name,
      icon: category.icon,
    }
    const series = input.seriesMonths.map(m => cents(amountIn(m)))
    const cur = amountIn(month)
    const curText = cur === 0 ? 'rien' : formatEuros(cur)
    const toneFor = (direction: TrendDirection): TrendTone =>
      toneOf(direction, category.nature, category.rhythm)
    const entry: LongOf = {
      categoryId: id,
      drift: null,
      record: null,
      yearAgo: null,
    }

    // Trend 12: a slow, steady slope no single month shows.
    const n = rules.drift.months
    if (completeMonths >= n - 1) {
      const months = monthsBetween(addMonths(month, -(n - 1)), month)
      const values = months.map(amountIn)
      const average = mean(values)
      const fit = linearFit(values)
      const total = fit.slope * (n - 1)
      const largestStep = Math.max(
        0,
        ...values
          .slice(1)
          .map((v, i) => (v - (values[i] ?? 0)) * Math.sign(total))
      )
      const steady = largestStep <= rules.drift.maxStep * Math.abs(total)
      if (
        average > 0 &&
        total !== 0 &&
        steady &&
        fit.r2 >= rules.drift.minR2 &&
        Math.abs(total) / average >= rules.drift.minChange &&
        Math.abs(total) >= rules.amount.minEuros
      ) {
        const direction: TrendDirection = total >= 0 ? 'up' : 'down'
        // A slope the recurrence lines make is a charge's: never a merit.
        const recurring =
          linearFit(
            months.map(m => input.at(m).units.get(key)?.recurringAmount ?? 0)
          ).slope *
          (n - 1)
        const tone =
          recurring / total >= TREND_RULES.recurringShare
            ? 'neutral'
            : toneFor(direction)
        const perMonth = (fit.slope / average) * 100
        const lead =
          tone === 'success'
            ? 'vous avez réduit régulièrement'
            : `en ${direction === 'up' ? 'hausse' : 'baisse'} régulière`
        entry.drift = {
          kind: 'drift',
          unit,
          direction,
          tone,
          current: cents(cur),
          reference: cents(values[0] ?? 0),
          delta: cents(total),
          deltaPct: tenths(perMonth),
          sentence: `${category.name} : ${lead} depuis ${n} mois, ${formatPct(perMonth)} par mois (${curText} en ${monthName}).`,
          windows: {
            current,
            reference: {
              start: `${months[0] ?? month}-01`,
              end: lastDayOf(addMonths(month, -1)),
            },
          },
          series,
          score: cents(Math.abs(total)),
        }
      }
    }

    // Trend 13: the highest or the lowest month of a year.
    const r = rules.record.months
    if (completeMonths >= r - 1) {
      const before = monthsBetween(
        addMonths(month, -(r - 1)),
        addMonths(month, -1)
      )
      const values = before.map(amountIn)
      const med = median(values)
      const high = cur > Math.max(...values)
      const low = cur < Math.min(...values)
      const gap = cur - med
      if (
        med > 0 &&
        (high || low) &&
        Math.abs(gap) / med >= rules.record.minGap &&
        Math.abs(gap) >= rules.amount.minEuros
      ) {
        const direction: TrendDirection = high ? 'up' : 'down'
        const clause = `le plus ${high ? 'haut' : 'bas'} depuis un an`
        entry.record = {
          clause,
          which: high ? 'high' : 'low',
          insight: {
            kind: 'record',
            unit,
            direction,
            tone: toneFor(direction),
            current: cents(cur),
            reference: cents(med),
            delta: cents(gap),
            deltaPct: tenths((gap / med) * 100),
            sentence: `${category.name} : ${curText} en ${monthName}, ${clause} (${formatEuros(med)} par mois d'habitude sur les ${r - 1} mois précédents).`,
            windows: {
              current,
              reference: {
                start: `${before[0] ?? month}-01`,
                end: lastDayOf(addMonths(month, -1)),
              },
            },
            series,
            score: cents(Math.abs(gap)),
            record: high ? 'high' : 'low',
          },
        }
      }
    }

    // Trend 14: the same month a year before, on trend 1's thresholds.
    if (completeMonths >= rules.yearAgo.months - 1) {
      const ago = addMonths(month, -(rules.yearAgo.months - 1))
      const ref = amountIn(ago)
      const delta = cur - ref
      const agoName = monthIn(ago, month)
      if (passesAmount(delta, ref)) {
        const direction: TrendDirection = delta >= 0 ? 'up' : 'down'
        const pct = ref > 0 ? ` (${formatPct((delta / ref) * 100)})` : ''
        entry.yearAgo = {
          clause: null,
          insight: {
            kind: 'yearAgo',
            unit,
            direction,
            tone: toneFor(direction),
            current: cents(cur),
            reference: cents(ref),
            delta: cents(delta),
            deltaPct: ref > 0 ? tenths((delta / ref) * 100) : null,
            sentence: `${category.name} : ${curText} en ${monthName}, contre ${ref === 0 ? 'rien' : formatEuros(ref)} en ${agoName}${pct}.`,
            windows: {
              current,
              reference: { start: `${ago}-01`, end: lastDayOf(ago) },
            },
            series,
            score: cents(Math.abs(delta)),
          },
        }
      } else if (ref > 0) {
        // The habit moved, last year did not: the season, said in passing.
        entry.yearAgo = {
          insight: null,
          clause: `comme en ${agoName} (${formatEuros(ref)})`,
        }
      }
    }

    if (entry.drift || entry.record || entry.yearAgo) result.push(entry)
  }
  return result
}

/**
 * One line per category, whatever its horizon. On the category's own line
 * (what `select` kept):
 *
 * - a drift (12) takes the place of a habit amount (1) pointing the same
 *   way — the habit itself moves, the slope says it better — and of the
 *   same-direction amount lines of its subcategories; beside a shift or a
 *   line pointing the other way it is silent;
 * - a record (13) enriches the amount or drift line pointing its way
 *   (« …, le plus haut depuis un an »); alone only when nothing else speaks
 *   for the category or its subcategories;
 * - the same month a year before (14) is said only when it says something
 *   the habit does not: alone when the habit did not move but last year
 *   differs, in passing (« comme en décembre 2025 ») when the habit moved
 *   but last year was alike — the season, not a change.
 */
function mergeLong(
  shown: TrendInsight[],
  long: LongOf[],
  habitMoved: Set<string>
): TrendInsight[] {
  const out = [...shown]
  const lineOf = (categoryId: string): number =>
    out.findIndex(i => i.unit.type === 'category' && i.unit.id === categoryId)
  const subsOf = (categoryId: string): TrendInsight[] =>
    out.filter(
      i => i.unit.type === 'subcategory' && i.unit.categoryId === categoryId
    )

  for (const l of long) {
    const id = l.categoryId
    if (l.drift) {
      const drift = l.drift
      const index = lineOf(id)
      const line = out[index]
      if (line?.kind === 'amount' && line.direction === drift.direction) {
        out[index] = drift
      } else if (!line) {
        for (const sub of subsOf(id)) {
          if (sub.kind === 'amount' && sub.direction === drift.direction) {
            out.splice(out.indexOf(sub), 1)
          }
        }
        out.push(drift)
      }
    }
    if (l.record) {
      const index = lineOf(id)
      const line = out[index]
      const { insight, clause, which } = l.record
      if (line) {
        if (
          (line.kind === 'amount' || line.kind === 'drift') &&
          line.direction === insight.direction
        ) {
          out[index] = {
            ...line,
            sentence: withClause(line.sentence, clause),
            record: which,
          }
        }
      } else if (subsOf(id).length === 0) {
        out.push(insight)
      }
    }
    if (l.yearAgo) {
      const index = lineOf(id)
      const line = out[index]
      const { insight, clause } = l.yearAgo
      if (insight) {
        if (!line && subsOf(id).length === 0 && !habitMoved.has(id)) {
          out.push(insight)
        }
      } else if (clause && line?.kind === 'amount') {
        out[index] = { ...line, sentence: withClause(line.sentence, clause) }
      }
    }
  }
  return out
}

/** « 18 % », « −5 % » for a quarter that spent more than it earned. */
function rateText(rate: number): string {
  const rounded = Math.round(Math.abs(rate))
  return `${rate < 0 && rounded > 0 ? MINUS : ''}${rounded} %`
}

/**
 * Trend 15: the share of the income the expenses left — income less every
 * expense, exceptional ones included, the real reading — the last three
 * months against the three before, with what is left to live on (income
 * less the everyday committed spending): the dashboard's `savingsRate` and
 * `remainingToLive`, read on two quarters. A transfer to a savings account
 * moves neither. Silent under 3 points, without income on either side, or
 * without six complete months. Neutral: saving more is a choice, not a
 * score. Scored by what the shift of the rate weighs in a month of the
 * quarter's income.
 */
function savingsInsight(input: {
  registry: TrendRegistry
  month: string
  completeMonths: number
  seriesMonths: string[]
  /** The everyday reading of a month, whatever the card reads: as the dashboard. */
  everydayAt: (month: string) => MonthAggregate
  /** The real reading of a month: every expense, at its date. */
  realAt: (month: string) => MonthAggregate
}): TrendInsight | null {
  const { registry, month } = input
  const q = TREND_RULES.savings.quarterMonths
  if (!registry.flows || input.completeMonths < 2 * q - 1) return null
  const incomes = new Map(registry.flows.map(f => [f.month, f.income]))
  const incomeOf = (m: string): number => incomes.get(m) ?? 0
  const quarter = monthsBetween(addMonths(month, -(q - 1)), month)
  const previous = monthsBetween(
    addMonths(month, -(2 * q - 1)),
    addMonths(month, -q)
  )
  const read = (
    months: string[]
  ): { income: number; rate: number | null; remaining: number } => {
    let income = 0
    let saved = 0
    let committed = 0
    for (const m of months) {
      income += incomeOf(m)
      saved += incomeOf(m) - input.realAt(m).total
      committed += input.everydayAt(m).committed
    }
    return {
      income,
      rate: income > 0 ? (saved / income) * 100 : null,
      remaining: (income - committed) / months.length,
    }
  }
  const cur = read(quarter)
  const prev = read(previous)
  if (cur.rate === null || prev.rate === null) return null
  const delta = cur.rate - prev.rate
  if (Math.abs(delta) < TREND_RULES.savings.minPoints) return null

  const rateOf = (m: string): number => {
    const income = incomeOf(m)
    return income > 0
      ? tenths(((income - input.realAt(m).total) / income) * 100)
      : 0
  }
  return {
    kind: 'savings',
    unit: {
      type: 'savings',
      id: 'savings',
      categoryId: null,
      name: 'Épargne',
      icon: null,
    },
    direction: delta >= 0 ? 'up' : 'down',
    tone: 'neutral',
    current: tenths(cur.rate),
    reference: tenths(prev.rate),
    delta: tenths(delta),
    deltaPct: null,
    sentence:
      `Épargne : ${rateText(cur.rate)} du revenu ${fromTo(quarter, month)}, ` +
      `contre ${rateText(prev.rate)} ${fromTo(previous, month)} ; ` +
      `après charges, il reste ${formatEuros(cur.remaining)} par mois, contre ${formatEuros(prev.remaining)}.`,
    windows: {
      current: { start: `${quarter[0] ?? month}-01`, end: lastDayOf(month) },
      reference: {
        start: `${previous[0] ?? month}-01`,
        end: lastDayOf(previous[previous.length - 1] ?? month),
      },
    },
    series: input.seriesMonths.map(rateOf),
    score: cents((Math.abs(delta) / 100) * (cur.income / q)),
    remainingToLive: {
      current: cents(cur.remaining),
      reference: cents(prev.remaining),
    },
  }
}
