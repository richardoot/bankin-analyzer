import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { api, type TrendsResponseDto } from '@/lib/api'
import {
  coversMonths,
  monthTotal,
  monthsBefore,
  type MonthSpending,
  type MonthTotal,
} from '@/lib/monthTotal'

export interface MonthTotalInputs {
  /** The trends shown: the total reads their month, window and reading. */
  trends: MaybeRefOrGetter<TrendsResponseDto | null>
  /** Whole months the page already holds, when it does. */
  months: MaybeRefOrGetter<readonly MonthSpending[] | undefined>
  deductReimbursements: MaybeRefOrGetter<boolean>
  deductPendingReimbursements: MaybeRefOrGetter<boolean>
}

/**
 * The month's whole spending beside its trends. Read off the months the page
 * already loaded when they reach far enough, asked otherwise — the summary
 * over those months alone, without its breakdown. A failure says nothing:
 * the trends stand without it.
 */
export function useMonthTotal(inputs: MonthTotalInputs) {
  const fetched = ref<{ key: string; months: MonthSpending[] } | null>(null)

  const query = computed(() => {
    const trends = toValue(inputs.trends)
    // No habit yet, or nothing that moved: the card says so in a sentence.
    if (!trends || trends.window < 1) return null
    if (!trends.insights.some(i => i.kind !== 'uncategorized')) return null
    const { month, window } = trends
    const [year = 0, index = 1] = month.split('-').map(Number)
    const lastDay = new Date(year, index, 0).getDate()
    return {
      month,
      window,
      startDate: `${monthsBefore(month, window)}-01`,
      endDate: `${month}-${lastDay}`,
      deductReimbursements: toValue(inputs.deductReimbursements),
      deductPendingReimbursements: toValue(inputs.deductPendingReimbursements),
    }
  })
  const key = computed(() => (query.value ? JSON.stringify(query.value) : null))

  const held = computed(() => {
    const months = toValue(inputs.months)
    const q = query.value
    return months && q && coversMonths(months, q.month, q.window)
      ? months
      : null
  })

  watch(
    [key, () => held.value !== null],
    async () => {
      const asked = key.value
      const q = query.value
      if (!asked || !q || held.value || fetched.value?.key === asked) return
      const { month: _month, window: _window, ...filters } = q
      try {
        const { monthlyData } = await api.getDashboardSummary({
          ...filters,
          includeCategoryBreakdown: false,
        })
        if (key.value === asked)
          fetched.value = { key: asked, months: monthlyData }
      } catch {
        // The trends stand without their total.
      }
    },
    { immediate: true }
  )

  const total = computed<MonthTotal | null>(() => {
    const trends = toValue(inputs.trends)
    const months =
      held.value ??
      (fetched.value?.key === key.value ? fetched.value?.months : null)
    if (!trends || !query.value || !months) return null
    return monthTotal(months, trends.month, trends.window, trends.reading)
  })

  return { total }
}
