/**
 * The subcategory lines under a Budget row, read over the months the row
 * reads: the isolated month, or the plan's complete months. Each line sums
 * its own monthly series (the backend sends the category's as the sum of
 * its lines'), so the lines add up to their category's « Réel », in « Tout »
 * as in « Vie courante ».
 */
import type {
  AmortizedPurchaseDto,
  CategoryAverageDto,
  SubcategoryAverageDto,
} from '@/lib/api'
import { isAmortizationCarrier } from '@/lib/amortization'
import type { BreakdownMode } from '@/composables/useBudgetComparison'

export interface SubcategoryReading {
  subcategoryId: string | null
  /** Its name; empty for the rows filed under none. */
  subcategory: string
  /** Sum over the months read. */
  amount: number
  /** `amount` per month read: what adds up to the category's « Réel ». */
  averagePerMonth: number
  /**
   * The transactions behind `amount` — the rows its link lists. « Vie
   * courante »: the rows not tagged exceptional, plus the smoothed
   * purchases dated elsewhere whose slices fall in the months read.
   */
  transactionCount: number
  /** « Vie courante »: the slices of smoothed purchases in `amount`. */
  amortizedAmount: number
}

/** Below a cent and with no transaction, a line has nothing to say. */
const TOLERANCE = 0.005

function sumAt(series: number[] | undefined, indices: number[]): number {
  if (!series) return 0
  let sum = 0
  for (const i of indices) sum += series[i] ?? 0
  return sum
}

/**
 * The smoothed purchases of a line whose slices fall in the months read but
 * whose own date does not: its link adds them, so its count does too.
 */
function slicedFromElsewhere(
  purchases: AmortizedPurchaseDto[],
  categoryId: string,
  sub: SubcategoryAverageDto,
  months: Set<string>
): number {
  return purchases.filter(
    p =>
      p.categoryId === categoryId &&
      p.subcategoryId === sub.subcategoryId &&
      !months.has(p.date.slice(0, 7)) &&
      p.sliceMonthsInPeriod.some(m => months.has(m))
  ).length
}

export function readSubcategories(
  category: CategoryAverageDto,
  options: {
    /** The `monthLabels` indices read. */
    indices: number[]
    monthLabels: string[]
    mode: BreakdownMode
    /** The smoothed purchases of the window; only read « Vie courante ». */
    purchases?: AmortizedPurchaseDto[] | undefined
  }
): SubcategoryReading[] {
  const { indices, monthLabels, mode } = options
  const everyday = mode === 'everyday'
  const months = new Set(
    indices.map(i => monthLabels[i]).filter((m): m is string => !!m)
  )
  const lines: SubcategoryReading[] = []
  for (const sub of category.subcategories ?? []) {
    // The real reading must look as it did before smoothing.
    if (!everyday && isAmortizationCarrier(sub)) continue
    if (!sub.monthlyAmounts) continue
    const amount = sumAt(
      everyday
        ? (sub.everydayMonthlyAmounts ?? sub.monthlyAmounts)
        : sub.monthlyAmounts,
      indices
    )
    const transactionCount = everyday
      ? sumAt(sub.everydayMonthlyCounts ?? sub.monthlyCounts, indices) +
        slicedFromElsewhere(
          options.purchases ?? [],
          category.categoryId,
          sub,
          months
        )
      : sumAt(sub.monthlyCounts, indices)
    if (Math.abs(amount) < TOLERANCE && transactionCount === 0) continue
    lines.push({
      subcategoryId: sub.subcategoryId,
      subcategory: sub.subcategory,
      amount: Math.round(amount * 100) / 100,
      averagePerMonth:
        indices.length > 0
          ? Math.round((amount / indices.length) * 100) / 100
          : 0,
      transactionCount,
      amortizedAmount: everyday
        ? Math.round(sumAt(sub.amortizedMonthlyAmounts, indices) * 100) / 100
        : 0,
    })
  }
  return lines.sort((a, b) => b.amount - a.amount)
}
