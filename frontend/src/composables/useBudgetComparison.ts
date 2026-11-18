import { computed, ref, type Ref } from 'vue'
import type {
  BudgetPlanDto,
  BudgetStatisticsDto,
  CategoryAverageDto,
} from '@/lib/api'
import {
  readSubcategories,
  type SubcategoryReading,
} from '@/lib/budgetSubcategories'

/** What the user picked in the "Comparer avec…" selector. */
export type ComparisonPreset =
  'none' | '3m' | '6m' | '12m' | 'year-ago' | 'custom'

/** A concrete comparison window resolved from a preset (or custom dates). */
export interface ComparisonRange {
  /** First day of the first month, ISO YYYY-MM-DD */
  startDate: string
  /** Last day of the last month, ISO YYYY-MM-DD */
  endDate: string
  /** YYYY-MM of the first month — handy for client-side classification */
  startMonth: string
  /** YYYY-MM of the last month */
  endMonth: string
  /** Human-readable label, e.g. "Janv–Mars 2026" */
  label: string
  /** Which preset produced the range (for tagging / re-selecting on reload) */
  source: ComparisonPreset
}

/**
 * For each month label in the stats response, which logical zone it belongs to.
 * - `plan`        : month is inside the plan range
 * - `comparison`  : month is inside the comparison range
 * - `gap`         : month falls between the comparison and plan when they
 *                   are not adjacent (only relevant when a comparison exists)
 * - `outside`     : month is outside everything we care about (defensive)
 */
export type MonthZone = 'plan' | 'comparison' | 'gap' | 'outside'

/**
 * Which expense series the aggregates read.
 * - `real`     : everything that left the account
 * - `everyday` : the recurring lifestyle, with one-off events removed
 *
 * Income is never segmented — only expenses carry the split.
 */
export type BreakdownMode = 'real' | 'everyday'

interface UseBudgetComparisonDeps {
  plan: Ref<BudgetPlanDto | null>
  comparison: Ref<ComparisonRange | null>
  statistics: Ref<BudgetStatisticsDto | null>
  /** Inject the current date (for testability). Defaults to `new Date()`. */
  now?: () => Date
  /** Active breakdown mode. Defaults to `real`. */
  mode?: Ref<BreakdownMode>
  /**
   * A single plan month (YYYY-MM) to read instead of averaging. Null — the
   * default — keeps the historical behaviour: every complete plan month,
   * averaged.
   */
  selectedMonth?: Ref<string | null>
}

export function useBudgetComparison({
  plan,
  comparison,
  statistics,
  now = () => new Date(),
  mode = ref<BreakdownMode>('real'),
  selectedMonth = ref<string | null>(null),
}: UseBudgetComparisonDeps) {
  /** Plan span as YYYY-MM bounds (null when no plan). */
  const planMonthRange = computed<{
    startMonth: string
    endMonth: string
  } | null>(() => {
    if (!plan.value) return null
    return {
      startMonth: plan.value.startDate.slice(0, 7),
      endMonth: plan.value.endDate.slice(0, 7),
    }
  })

  /**
   * Date range to pass to `getBudgetStatistics`. Always envelops both the
   * plan and the comparison so the response carries every month we need
   * (including the gap months in between).
   */
  const widerRange = computed<{
    startDate: string
    endDate: string
  } | null>(() => {
    if (!plan.value) return null
    if (!comparison.value) {
      return {
        startDate: plan.value.startDate,
        endDate: plan.value.endDate,
      }
    }
    const startDate =
      comparison.value.startDate < plan.value.startDate
        ? comparison.value.startDate
        : plan.value.startDate
    const endDate =
      comparison.value.endDate > plan.value.endDate
        ? comparison.value.endDate
        : plan.value.endDate
    return { startDate, endDate }
  })

  /** Classify any YYYY-MM month against the plan + comparison. */
  function classifyMonth(ym: string): MonthZone {
    if (!planMonthRange.value) return 'outside'
    const { startMonth, endMonth } = planMonthRange.value
    if (ym >= startMonth && ym <= endMonth) return 'plan'
    if (
      comparison.value &&
      ym >= comparison.value.startMonth &&
      ym <= comparison.value.endMonth
    ) {
      return 'comparison'
    }
    // Only consider "gap" when a comparison is set AND this month is between
    // the two ranges. Otherwise the month is just outside our scope.
    if (comparison.value && planMonthRange.value) {
      const earliest =
        comparison.value.startMonth < planMonthRange.value.startMonth
          ? comparison.value.startMonth
          : planMonthRange.value.startMonth
      const latest =
        comparison.value.endMonth > planMonthRange.value.endMonth
          ? comparison.value.endMonth
          : planMonthRange.value.endMonth
      if (ym > earliest && ym < latest) return 'gap'
    }
    return 'outside'
  }

  /** Months returned by the backend, in chronological order. */
  const monthLabels = computed<string[]>(
    () => statistics.value?.monthLabels ?? []
  )

  /** Indices of the `monthLabels` array that belong to the plan. */
  const planIndices = computed<number[]>(() => {
    const out: number[] = []
    monthLabels.value.forEach((ym, i) => {
      if (classifyMonth(ym) === 'plan') out.push(i)
    })
    return out
  })

  /** Indices belonging to the comparison. Empty when no comparison set. */
  const comparisonIndices = computed<number[]>(() => {
    if (!comparison.value) return []
    const out: number[] = []
    monthLabels.value.forEach((ym, i) => {
      if (classifyMonth(ym) === 'comparison') out.push(i)
    })
    return out
  })

  /**
   * Indices of plan months that have FULLY elapsed (the entire month is in
   * the past). Used to compute averages of "real activity" inside the plan
   * — partial / future months would otherwise distort the figure by zero.
   */
  const completePlanIndices = computed<number[]>(() => {
    if (!planMonthRange.value) return []
    const today = now()
    const todayUtc = Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate()
    )
    const out: number[] = []
    monthLabels.value.forEach((ym, i) => {
      if (classifyMonth(ym) !== 'plan') return
      const parts = ym.split('-')
      const y = Number(parts[0])
      const m = Number(parts[1])
      const monthEnd = Date.UTC(y, m, 0, 23, 59, 59)
      if (monthEnd < todayUtc) out.push(i)
    })
    return out
  })

  /**
   * Indices of plan months that have already STARTED (elapsed months plus the
   * current, still-running month). Unlike `planIndices`, this excludes future
   * months that carry no data yet — so an average taken over these indices is
   * not diluted by empty future months. Used as an income reference for plans
   * whose complete-month average is not yet available.
   */
  const startedPlanIndices = computed<number[]>(() => {
    if (!planMonthRange.value) return []
    const today = now()
    const currentYm = `${today.getUTCFullYear()}-${String(
      today.getUTCMonth() + 1
    ).padStart(2, '0')}`
    const out: number[] = []
    monthLabels.value.forEach((ym, i) => {
      if (classifyMonth(ym) !== 'plan') return
      if (ym <= currentYm) out.push(i)
    })
    return out
  })

  /**
   * Index of the isolated month in `monthLabels`, or null when averaging.
   * A month outside the plan is ignored rather than honoured: the selector
   * only ever offers plan months, and a stale selection left behind by a plan
   * switch must fall back to the average instead of reading someone else's
   * month.
   */
  const selectedMonthIndex = computed<number | null>(() => {
    const ym = selectedMonth.value
    if (!ym) return null
    const index = monthLabels.value.indexOf(ym)
    if (index < 0 || classifyMonth(ym) !== 'plan') return null
    return index
  })

  /**
   * The indices every "actual" figure reads. One month when the user isolated
   * one, otherwise every fully-elapsed plan month — which is what the page did
   * before the selector existed.
   *
   * Averaging over a single index returns that month untouched, so the whole
   * page switches from averages to one month's figures without any of the
   * callers knowing.
   */
  const actualIndices = computed<number[]>(() =>
    selectedMonthIndex.value !== null
      ? [selectedMonthIndex.value]
      : completePlanIndices.value
  )

  /** The `YYYY-MM` behind `actualIndices`, chronological. */
  const actualMonths = computed<string[]>(() =>
    actualIndices.value.map(i => monthLabels.value[i] ?? '').filter(Boolean)
  )

  /**
   * The `YYYY-MM` behind `startedPlanIndices`, in the same order: the plan
   * months that have begun, the running one included. What a row's
   * month-by-month chart draws, one column per month.
   */
  const startedPlanMonths = computed<string[]>(() =>
    startedPlanIndices.value
      .map(i => monthLabels.value[i] ?? '')
      .filter(Boolean)
  )

  /** Plan months the user may isolate: elapsed ones plus the running one. */
  const selectableMonths = startedPlanMonths

  /**
   * How far into the isolated month we are, when it is the running one. Null
   * for a complete month — there is nothing to prorate then. Lets the page
   * show a budget's fair share to date without pretending the month is over.
   */
  const selectedMonthProgress = computed<{
    elapsedDays: number
    totalDays: number
  } | null>(() => {
    const ym = selectedMonth.value
    if (!ym || selectedMonthIndex.value === null) return null
    const today = now()
    const currentYm = `${today.getUTCFullYear()}-${String(
      today.getUTCMonth() + 1
    ).padStart(2, '0')}`
    if (ym !== currentYm) return null
    const parts = ym.split('-')
    const totalDays = new Date(
      Date.UTC(Number(parts[0]), Number(parts[1]), 0)
    ).getUTCDate()
    return { elapsedDays: today.getUTCDate(), totalDays }
  })

  /** Average of a per-category `monthlyAmounts` array over given indices. */
  function avgOverIndices(
    monthlyAmounts: number[] | undefined,
    indices: number[]
  ): number {
    if (!monthlyAmounts || indices.length === 0) return 0
    let sum = 0
    for (const i of indices) sum += monthlyAmounts[i] ?? 0
    return sum / indices.length
  }

  /**
   * Monthly series to read for an expense category, per the active mode.
   * Falls back to the raw series when the backend sent no split, so the page
   * degrades to its previous behaviour rather than reading zeroes.
   */
  function seriesFor(cat: CategoryAverageDto): number[] | undefined {
    if (mode.value === 'everyday' && cat.everydayMonthlyAmounts) {
      return cat.everydayMonthlyAmounts
    }
    return cat.monthlyAmounts
  }

  /** Income is never segmented — always its raw series. */
  function rawSeries(cat: CategoryAverageDto): number[] | undefined {
    return cat.monthlyAmounts
  }

  /** Per-category average over the plan months (incl. partial / future). */
  function planAverage(cat: CategoryAverageDto): number {
    return avgOverIndices(seriesFor(cat), planIndices.value)
  }

  /**
   * Per-category "Réel" inside the plan: the isolated month when there is one,
   * otherwise the average over the fully-elapsed plan months.
   */
  function planActualAverage(cat: CategoryAverageDto): number {
    return avgOverIndices(seriesFor(cat), actualIndices.value)
  }

  /**
   * A category's subcategory lines over the months its « Réel » reads, in
   * the active mode: they add up to it.
   */
  function subcategoriesFor(cat: CategoryAverageDto): SubcategoryReading[] {
    return readSubcategories(cat, {
      indices: actualIndices.value,
      monthLabels: monthLabels.value,
      mode: mode.value,
      purchases: statistics.value?.amortizedPurchases,
    })
  }

  /** Per-category average over the comparison months. */
  function comparisonAverage(cat: CategoryAverageDto): number {
    return avgOverIndices(seriesFor(cat), comparisonIndices.value)
  }

  /**
   * The smoothed purchases each category counted whole at their date, per
   * `YYYY-MM`: what the everyday reading took out to put the slices in.
   */
  const smoothedSourcesByCategory = computed(() => {
    const byCategory = new Map<string, Map<string, number>>()
    for (const p of statistics.value?.amortizedPurchases ?? []) {
      if (!p.dateInPeriod || !p.categoryId) continue
      const months = byCategory.get(p.categoryId) ?? new Map<string, number>()
      const ym = p.date.slice(0, 7)
      months.set(ym, (months.get(ym) ?? 0) + p.netAmount)
      byCategory.set(p.categoryId, months)
    }
    return byCategory
  })

  /**
   * The exceptional share of one month of a category. The everyday series
   * also trades each smoothed purchase for its slices, so the gap between
   * the two series is the events only once that trade is undone: + the
   * slices, − the purchases counted at their date. There, rounded to the
   * cent, a gap below two cents being the rounding of the three series, not
   * an event.
   */
  function exceptionalAt(cat: CategoryAverageDto, index: number): number {
    const real = cat.monthlyAmounts?.[index] ?? 0
    const everyday = cat.everydayMonthlyAmounts?.[index] ?? 0
    // No smoothed purchase in the category: the gap is the events, as ever.
    if (!cat.amortizedMonthlyAmounts) return real - everyday
    const slices = cat.amortizedMonthlyAmounts?.[index] ?? 0
    const ym = monthLabels.value[index] ?? ''
    const sources =
      smoothedSourcesByCategory.value.get(cat.categoryId)?.get(ym) ?? 0
    const gap = Math.round((real - everyday + slices - sources) * 100) / 100
    return Math.abs(gap) < 0.02 ? 0 : gap
  }

  /**
   * Exceptional share of a category's "Réel à date" — how much of the row a
   * one-off event carries. Independent of the active mode: it is what the
   * everyday reading leaves out. Zero when the backend sent no split.
   */
  function planActualExceptionalAverage(cat: CategoryAverageDto): number {
    if (!cat.everydayMonthlyAmounts) return 0
    const indices = actualIndices.value
    if (indices.length === 0) return 0
    let sum = 0
    for (const i of indices) sum += exceptionalAt(cat, i)
    return sum / indices.length
  }

  /**
   * Whether a category carries an event in any started plan month, whichever
   * month is read: what decides that the « Vie courante / Tout » choice is
   * worth offering, the month read being the running one by default.
   */
  function hasPlanExceptional(cat: CategoryAverageDto): boolean {
    if (!cat.everydayMonthlyAmounts) return false
    return startedPlanIndices.value.some(i => exceptionalAt(cat, i) > 0.005)
  }

  /**
   * The events' share of each month of a category, over every month of the
   * window (`monthLabels`): what the drill-down chart stacks hatched on the
   * rest of the month in the real reading. Undefined when the backend sent
   * no split.
   */
  function exceptionalSeriesFor(cat: CategoryAverageDto): number[] | undefined {
    if (!cat.everydayMonthlyAmounts) return undefined
    return monthLabels.value.map((_, i) => exceptionalAt(cat, i))
  }

  /**
   * Slices of smoothed purchases in a category's "Réel à date", read
   * « Vie courante » — the « dont X € lissés ». Zero when none touches it.
   */
  function planActualAmortizedAverage(cat: CategoryAverageDto): number {
    return avgOverIndices(cat.amortizedMonthlyAmounts, actualIndices.value)
  }

  /** Sum across categories at the given month index, for a chosen series. */
  function totalAtIndex(
    categories: CategoryAverageDto[],
    index: number,
    pick: (cat: CategoryAverageDto) => number[] | undefined
  ): number {
    let total = 0
    for (const cat of categories) {
      const series = pick(cat)
      if (!series) continue
      total += series[index] ?? 0
    }
    return total
  }

  /** Average total (across all visible categories) over given indices. */
  function totalAvgOver(
    categories: CategoryAverageDto[],
    indices: number[],
    pick: (cat: CategoryAverageDto) => number[] | undefined
  ): number {
    if (indices.length === 0) return 0
    let sum = 0
    for (const i of indices) sum += totalAtIndex(categories, i, pick)
    return sum / indices.length
  }

  /**
   * Builder for per-zone aggregates restricted to the visible categories
   * (the caller filters out globally-hidden ones).
   *
   * - `planExpenseAvg`         : avg across ALL plan months (incl. partials)
   * - `planActualExpenseAvg`   : avg across COMPLETE plan months only
   * - `comparisonExpenseAvg`   : avg across the comparison range
   */
  function aggregatesFor(visibleExpenseCategories: CategoryAverageDto[]) {
    return {
      planExpenseAvg: totalAvgOver(
        visibleExpenseCategories,
        planIndices.value,
        seriesFor
      ),
      planActualExpenseAvg: totalAvgOver(
        visibleExpenseCategories,
        actualIndices.value,
        seriesFor
      ),
      comparisonExpenseAvg: totalAvgOver(
        visibleExpenseCategories,
        comparisonIndices.value,
        seriesFor
      ),
    }
  }

  function incomeAggregates(visibleIncomeCategories: CategoryAverageDto[]) {
    return {
      planIncomeAvg: totalAvgOver(
        visibleIncomeCategories,
        planIndices.value,
        rawSeries
      ),
      planActualIncomeAvg: totalAvgOver(
        visibleIncomeCategories,
        actualIndices.value,
        rawSeries
      ),
      /** Avg over started plan months (elapsed + current) — not future-diluted. */
      planToDateIncomeAvg: totalAvgOver(
        visibleIncomeCategories,
        startedPlanIndices.value,
        rawSeries
      ),
      comparisonIncomeAvg: totalAvgOver(
        visibleIncomeCategories,
        comparisonIndices.value,
        rawSeries
      ),
    }
  }

  /**
   * How many of the plan's months have fully elapsed (end-of-month < today).
   * Used by the savings summary to decide whether to display "Dépenses
   * réelles" alongside the budget — only meaningful when at least one
   * complete month is available.
   */
  const completePlanMonthsCount = computed<number>(
    () => completePlanIndices.value.length
  )

  /**
   * Total number of plan months declared (irrespective of elapsed state).
   */
  const planMonthsCount = computed<number>(() => planIndices.value.length)

  /**
   * True when every month of the plan is fully behind us — used to switch
   * the "Suivi" block label to "Bilan du plan".
   */
  const isPlanFinished = computed<boolean>(() => {
    if (planMonthsCount.value === 0) return false
    return completePlanMonthsCount.value === planMonthsCount.value
  })

  return {
    planMonthRange,
    widerRange,
    monthLabels,
    classifyMonth,
    planIndices,
    comparisonIndices,
    completePlanIndices,
    startedPlanIndices,
    startedPlanMonths,
    selectedMonthIndex,
    actualIndices,
    actualMonths,
    selectableMonths,
    selectedMonthProgress,
    seriesFor,
    planAverage,
    planActualAverage,
    comparisonAverage,
    subcategoriesFor,
    planActualExceptionalAverage,
    hasPlanExceptional,
    exceptionalSeriesFor,
    planActualAmortizedAverage,
    aggregatesFor,
    incomeAggregates,
    completePlanMonthsCount,
    planMonthsCount,
    isPlanFinished,
  }
}
