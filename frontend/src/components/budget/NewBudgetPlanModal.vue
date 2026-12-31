<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import { api } from '@/lib/api'
  import type {
    BudgetPlanDto,
    BudgetPlanSummaryDto,
    BudgetStatisticsDto,
    CategoryAverageDto,
    CategoryDto,
  } from '@/lib/api'
  import BaseModal from '@/components/ui/BaseModal.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import StepIndicator from '@/components/ui/StepIndicator.vue'
  import PlanStepPeriod from './wizard/PlanStepPeriod.vue'
  import type { Preset } from './wizard/PlanStepPeriod.vue'
  import PlanStepSource from './wizard/PlanStepSource.vue'
  import PlanStepEnvelopes from './wizard/PlanStepEnvelopes.vue'
  import type { EnvelopeRow } from './wizard/PlanStepEnvelopes.vue'
  import { useFiltersStore } from '@/stores/filters'
  import { MONTHS_FR_LONG, formatDate } from '@/lib/formatters'

  interface PlanWindow {
    id: string
    name: string
    startDate: string
    endDate: string
  }

  // ── Props / emits ────────────────────────────────────────────────────────
  const props = defineProps<{
    open: boolean
    /**
     * The budgets that exist: two cannot share a month, so the period
     * offered starts after them and a clash is said at step 1, not once
     * every envelope is typed. Undefined while they are not known.
     */
    plans?: PlanWindow[] | undefined
  }>()

  const emit = defineEmits<{
    (e: 'close'): void
    (e: 'created', plan: BudgetPlanDto): void
    /** Whether leaving the page now would lose what the wizard holds. */
    (e: 'dirty-change', dirty: boolean): void
  }>()

  const modalRef = ref<InstanceType<typeof BaseModal> | null>(null)

  const filtersStore = useFiltersStore()

  // ── Step 1 state ─────────────────────────────────────────────────────────
  const preset = ref<Preset>('next-month')
  const startMonth = ref('') // YYYY-MM
  const endMonth = ref('') // YYYY-MM
  const name = ref('')
  const userEditedName = ref(false)

  // ── Step 2 state ─────────────────────────────────────────────────────────
  type InitSource = 'averages' | 'copy' | 'empty'
  const initSource = ref<InitSource>('averages')
  type LookbackOption = '3m' | '6m' | '12m'
  const lookback = ref<LookbackOption>('6m')
  /**
   * Which historical figure seeds the envelopes.
   * - 'everyday' : the recurring lifestyle, with one-off events (holidays,
   *   birthdays) taken out — otherwise a single trip in the lookback window
   *   gets budgeted every month of the plan.
   * - 'all'      : the raw average, events included.
   */
  type SeedBasis = 'everyday' | 'all'
  const seedBasis = ref<SeedBasis>('everyday')
  const copyFromPlanId = ref<string | null>(null)
  const previewEntries = ref<Map<string, number>>(new Map())
  const previewCategories = ref<CategoryAverageDto[]>([])
  /** Months the lookback statistics divide by, for the events' share. */
  const previewPeriodMonths = ref(0)
  // Reimbursement toggles for the averages preview. The debt-still-owed one
  // starts from the preference shared with the dashboard and the budget; the
  // choice made here is for this plan's baseline only.
  const deductReimbursements = ref(true)
  const deductPendingReimbursements = ref(
    filtersStore.deductPendingReimbursements ?? false
  )
  /**
   * Monthly income average over the lookback period — used as the reference
   * for "Épargne prévue" in step 2. We fetch this independently from the
   * categories preview so it stays available even when the user picks
   * "Copier un plan existant" or "Partir de zéro".
   */
  const referenceIncomeAvg = ref(0)
  const referenceIncomeLabel = ref('')

  // ── General state ────────────────────────────────────────────────────────
  const step = ref<1 | 2 | 3>(1)
  const STEP_LABELS = ['Période', 'Base de départ', 'Enveloppes & épargne']
  const isLoadingPreview = ref(false)
  const isSubmitting = ref(false)
  const error = ref<string | null>(null)

  // History for "copy" option (loaded once when the user picks copy)
  const existingPlans = ref<BudgetPlanSummaryDto[]>([])
  const isLoadingPlans = ref(false)

  /**
   * All EXPENSE categories owned by the user (fetched once when step 2 is
   * entered). Used to ensure every category appears in the preview even
   * when there's no historical data for it.
   */
  const allExpenseCategories = ref<CategoryDto[]>([])

  // ── Helpers ──────────────────────────────────────────────────────────────

  function ymToParts(ym: string): { year: number; month: number } | null {
    const match = /^(\d{4})-(\d{2})$/.exec(ym)
    if (!match) return null
    return { year: Number(match[1]), month: Number(match[2]) }
  }

  function startDateOfMonth(ym: string): string {
    return `${ym}-01`
  }

  function endDateOfMonth(ym: string): string {
    const parts = ymToParts(ym)
    if (!parts) return ''
    // Day 0 of the next month gives the last day of the current month
    const last = new Date(Date.UTC(parts.year, parts.month, 0))
    const d = String(last.getUTCDate()).padStart(2, '0')
    return `${ym}-${d}`
  }

  function monthCount(startYm: string, endYm: string): number {
    const s = ymToParts(startYm)
    const e = ymToParts(endYm)
    if (!s || !e) return 0
    return Math.max(0, (e.year - s.year) * 12 + (e.month - s.month) + 1)
  }

  function shiftMonth(year: number, month: number, delta: number) {
    const total = (year - 1) * 12 + (month - 1) + delta
    return { year: Math.floor(total / 12) + 1, month: (total % 12) + 1 }
  }

  function ymOf(year: number, month: number): string {
    return `${year}-${String(month).padStart(2, '0')}`
  }

  function formatMonthLabel(ym: string): string {
    const parts = ymToParts(ym)
    if (!parts) return ym
    return `${MONTHS_FR_LONG[parts.month - 1]} ${parts.year}`
  }

  function suggestedName(startYm: string, endYm: string): string {
    if (!startYm || !endYm) return ''
    if (startYm === endYm) return `Budget ${formatMonthLabel(startYm)}`
    const s = ymToParts(startYm)
    const e = ymToParts(endYm)
    if (s && e && s.year === e.year) {
      return `Budget ${MONTHS_FR_LONG[s.month - 1]}–${MONTHS_FR_LONG[e.month - 1]} ${s.year}`
    }
    return `Budget ${formatMonthLabel(startYm)} → ${formatMonthLabel(endYm)}`
  }

  // ── The months other budgets take ────────────────────────────────────────
  function thisMonth(): string {
    const now = new Date()
    return ymOf(now.getFullYear(), now.getMonth() + 1)
  }

  /** The budget holding a month, if any. */
  function planCovering(ym: string): PlanWindow | undefined {
    return props.plans?.find(
      p => p.startDate.slice(0, 7) <= ym && ym <= p.endDate.slice(0, 7)
    )
  }

  /** Offered only when the budgets are known and none runs today. */
  const thisMonthFree = computed(
    () => props.plans !== undefined && !planCovering(thisMonth())
  )

  /**
   * Where « Mois prochain » and the longer presets start: next month, or
   * the first one after the budgets that already hold it.
   */
  const nextFreeMonth = computed(() => {
    const now = new Date()
    let start = shiftMonth(now.getFullYear(), now.getMonth() + 1, 1)
    let follows: string | null = null
    for (;;) {
      const plan = planCovering(ymOf(start.year, start.month))
      const end = plan && ymToParts(plan.endDate.slice(0, 7))
      if (!plan || !end) return { start, follows }
      follows = plan.name
      start = shiftMonth(end.year, end.month, 1)
    }
  })

  const defaultPreset = computed<Preset>(() =>
    thisMonthFree.value ? 'this-month' : 'next-month'
  )

  /** Two budgets cannot share a month: said while the period is chosen. */
  const overlapError = computed<string | null>(() => {
    if (!startMonth.value || !endMonth.value) return null
    const clash = props.plans?.find(
      p =>
        p.startDate.slice(0, 7) <= endMonth.value &&
        startMonth.value <= p.endDate.slice(0, 7)
    )
    if (!clash) return null
    return `« ${clash.name} » couvre déjà une partie de ces mois (${formatDate(clash.startDate, 'medium')} → ${formatDate(clash.endDate, 'medium')}). Choisissez une autre période.`
  })

  // ── Apply preset ─────────────────────────────────────────────────────────
  function applyPreset(p: Preset) {
    preset.value = p
    if (p === 'custom') return
    const next = nextFreeMonth.value.start
    if (p === 'this-month') {
      startMonth.value = thisMonth()
      endMonth.value = thisMonth()
    } else if (p === 'next-month') {
      const ym = ymOf(next.year, next.month)
      startMonth.value = ym
      endMonth.value = ym
    } else if (p === 'next-quarter') {
      const start = next
      const end = shiftMonth(start.year, start.month, 2)
      startMonth.value = ymOf(start.year, start.month)
      endMonth.value = ymOf(end.year, end.month)
    } else if (p === 'next-year') {
      const start = next
      const end = shiftMonth(start.year, start.month, 11)
      startMonth.value = ymOf(start.year, start.month)
      endMonth.value = ymOf(end.year, end.month)
    }
  }

  // Auto-update name when range changes (unless user manually edited it)
  watch([startMonth, endMonth], ([s, e]) => {
    error.value = null
    if (!userEditedName.value) {
      name.value = suggestedName(s, e)
    }
  })

  // ── Computed validation for step 1 ───────────────────────────────────────
  const step1Error = computed<string | null>(() => {
    if (!startMonth.value || !endMonth.value) return 'Renseignez la plage'
    const s = ymToParts(startMonth.value)
    const e = ymToParts(endMonth.value)
    if (!s || !e) return 'Format de mois invalide'
    if (e.year < s.year || (e.year === s.year && e.month < s.month)) {
      return 'La date de fin doit être après la date de début'
    }
    if (overlapError.value) return overlapError.value
    if (!name.value.trim()) return 'Donnez un nom au budget'
    return null
  })

  const planMonthCount = computed(() =>
    monthCount(startMonth.value, endMonth.value)
  )

  // ── Step 2: load preview ─────────────────────────────────────────────────
  /** The window the step's links open, as `from` / `to`. */
  const referenceWindow = computed<{ from: string; to: string } | null>(() => {
    const range = lookbackRange(lookback.value)
    return range ? { from: range.startDate, to: range.endDate } : null
  })

  function lookbackRange(opt: LookbackOption): {
    startDate: string
    endDate: string
  } | null {
    const startParts = ymToParts(startMonth.value)
    if (!startParts) return null
    // End the lookback at the last day of the most recent FULLY-ELAPSED
    // month — either the month before the plan starts, or the month before
    // today, whichever is earlier. Including the current (incomplete) month
    // would distort the average: the backend divides observed totals by the
    // full month count, so a partial month makes the average look smaller
    // than reality (the symptom is wrong "Revenus moyens" / "Épargne prévue"
    // values in the modal).
    const monthBeforePlan = shiftMonth(startParts.year, startParts.month, -1)
    const today = new Date()
    const monthBeforeToday = shiftMonth(
      today.getFullYear(),
      today.getMonth() + 1, // shiftMonth expects 1-based months
      -1
    )
    const planKey = monthBeforePlan.year * 12 + monthBeforePlan.month
    const todayKey = monthBeforeToday.year * 12 + monthBeforeToday.month
    const endParts = planKey < todayKey ? monthBeforePlan : monthBeforeToday
    const endYm = ymOf(endParts.year, endParts.month)
    const monthsBack = opt === '3m' ? 3 : opt === '6m' ? 6 : 12
    const startBack = shiftMonth(
      endParts.year,
      endParts.month,
      -(monthsBack - 1)
    )
    const startYm = ymOf(startBack.year, startBack.month)
    return {
      startDate: startDateOfMonth(startYm),
      endDate: endDateOfMonth(endYm),
    }
  }

  /**
   * Monthly figure a category is seeded with, per the active basis. Falls back
   * to the raw average when the backend sent no split (copied plans, older
   * responses) so the modal degrades to its previous behaviour.
   */
  function seedBasisAmount(cat: CategoryAverageDto): number {
    if (
      seedBasis.value === 'everyday' &&
      cat.everydayAveragePerMonth !== undefined
    ) {
      return cat.everydayAveragePerMonth
    }
    return cat.averagePerMonth
  }

  /**
   * Only categories that actually have a historical amount get a prefilled
   * input — others stay empty so the user must opt in.
   */
  function seedEntriesFrom(categories: CategoryAverageDto[]): void {
    hasTypedAmounts.value = false
    previewEntries.value = new Map(
      categories
        .filter(c => seedBasisAmount(c) > 0)
        .map(c => [c.categoryId, Math.round(seedBasisAmount(c))])
    )
  }

  /**
   * Exceptional share excluded from a row, 0 when the basis is 'all'. Read
   * from the events' own amount: the everyday average also spreads smoothed
   * purchases, so its gap to the plain average is not the events alone.
   */
  function excludedFromSeed(cat: CategoryAverageDto): number {
    if (seedBasis.value !== 'everyday') return 0
    if (cat.everydayAveragePerMonth === undefined) return 0
    if (cat.amortizedAmount === undefined || previewPeriodMonths.value <= 0)
      return cat.averagePerMonth - cat.everydayAveragePerMonth
    return (cat.exceptionalAmount ?? 0) / previewPeriodMonths.value
  }

  const hasExceptionalInLookback = computed(() =>
    previewCategories.value.some(c => excludedFromSeed(c) > 0.005)
  )

  async function loadAveragesPreview() {
    const range = lookbackRange(lookback.value)
    if (!range) return
    isLoadingPreview.value = true
    error.value = null
    try {
      const statsPromise: Promise<BudgetStatisticsDto> =
        api.getBudgetStatistics({
          startDate: range.startDate,
          endDate: range.endDate,
          deductReimbursements: deductReimbursements.value,
          deductPendingReimbursements: deductPendingReimbursements.value,
          // When deducting pendings during budget planning, include every
          // currently-active pending request — not only those whose linked
          // expense falls inside the lookback window.
          includeAllPendingReimbursements: deductPendingReimbursements.value,
          includeMonthlyBreakdown: false,
        })
      const [stats] = await Promise.all([
        statsPromise,
        loadAllExpenseCategories(),
      ])
      previewPeriodMonths.value = stats.periodMonths
      previewCategories.value = mergeCategoriesWithStats(
        stats.expensesByCategory
      )
      seedEntriesFrom(stats.expensesByCategory)
      // Income reference comes "for free" with this query; keep it for the
      // "Épargne prévue" indicator at the bottom of step 2.
      referenceIncomeAvg.value = computeIncomeReference(stats)
      referenceIncomeLabel.value = lookbackLabel(lookback.value)
      captureExceptionalReference(stats)
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : 'Échec du chargement des moyennes'
    } finally {
      isLoadingPreview.value = false
    }
  }

  /**
   * Fetches just the monthly income average for the lookback period.
   * Called when the user picks a non-"averages" source so the "Épargne
   * prévue" indicator stays useful.
   */
  async function loadIncomeReference() {
    const range = lookbackRange(lookback.value)
    if (!range) return
    try {
      const stats = await api.getBudgetStatistics({
        startDate: range.startDate,
        endDate: range.endDate,
        deductReimbursements: true,
        deductPendingReimbursements: false,
        includeMonthlyBreakdown: false,
      })
      referenceIncomeAvg.value = computeIncomeReference(stats)
      referenceIncomeLabel.value = lookbackLabel(lookback.value)
      captureExceptionalReference(stats)
    } catch {
      referenceIncomeAvg.value = 0
      referenceIncomeLabel.value = ''
      lookbackExceptionalPerMonth.value = 0
    }
  }

  function lookbackLabel(opt: LookbackOption): string {
    if (opt === '3m') return '3 mois précédents'
    if (opt === '6m') return '6 mois précédents'
    return '12 mois précédents'
  }

  /**
   * Average monthly income over the lookback period.
   *
   * Sum of every income category total, minus reimbursement-associated
   * income categories — already excluded by the backend (they live in
   * `reimbursementsByExpenseCategory`, not `incomeByCategory`) — divided by
   * `periodMonths` (calendar months in the lookback).
   *
   * Falls back to the backend's `averageMonthlyIncome` when no income
   * categories are returned (defensive — the backend always populates
   * `incomeByCategory` in practice).
   */
  function computeIncomeReference(stats: BudgetStatisticsDto): number {
    if (stats.periodMonths <= 0) return 0
    if (stats.incomeByCategory.length === 0) {
      return stats.averageMonthlyIncome
    }
    let total = 0
    for (const cat of stats.incomeByCategory) {
      total += cat.totalAmount
    }
    return total / stats.periodMonths
  }

  /** Load every expense category owned by the user once. */
  async function loadAllExpenseCategories() {
    if (allExpenseCategories.value.length > 0) return
    try {
      const all = await api.getCategories()
      allExpenseCategories.value = all.filter(c => c.type === 'EXPENSE')
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : 'Échec du chargement des catégories'
    }
  }

  /**
   * Build the preview list: every visible expense category, enriched with
   * `averagePerMonth` (+ reimbursement metadata) when available in the
   * stats response. Sort by historical average desc, then alpha so the
   * categories with no data fall at the bottom.
   */
  function mergeCategoriesWithStats(
    statsExpenses: CategoryAverageDto[]
  ): CategoryAverageDto[] {
    const statsById = new Map(statsExpenses.map(c => [c.categoryId, c]))
    const merged = allExpenseCategories.value.map<CategoryAverageDto>(cat => {
      const stat = statsById.get(cat.id)
      if (stat) return stat
      // No stats data for this category — minimal placeholder so the row
      // still renders (with "—" for the average and an empty input).
      const placeholder: CategoryAverageDto = {
        categoryId: cat.id,
        categoryName: cat.name,
        totalAmount: 0,
        transactionCount: 0,
        averagePerMonth: 0,
      }
      if (cat.icon) placeholder.categoryIcon = cat.icon
      return placeholder
    })
    return merged.sort((a, b) => {
      const av = a.averagePerMonth
      const bv = b.averagePerMonth
      if (av !== bv) return bv - av
      return a.categoryName.localeCompare(b.categoryName, 'fr')
    })
  }

  async function loadCopyPreview() {
    if (!copyFromPlanId.value) {
      await loadAllExpenseCategories()
      previewCategories.value = mergeCategoriesWithStats([])
      previewEntries.value = new Map()
      return
    }
    isLoadingPreview.value = true
    error.value = null
    try {
      const [source] = await Promise.all([
        api.getBudgetPlan(copyFromPlanId.value),
        loadAllExpenseCategories(),
      ])
      const copiedAsAverages: CategoryAverageDto[] = source.entries.map(e => {
        const dto: CategoryAverageDto = {
          categoryId: e.categoryId,
          categoryName: e.categoryName,
          totalAmount: e.amount,
          transactionCount: 0,
          // We surface the copied amount in the "Moy." column so the user
          // can compare it side-by-side with their input.
          averagePerMonth: e.amount,
        }
        if (e.categoryIcon) dto.categoryIcon = e.categoryIcon
        return dto
      })
      previewCategories.value = mergeCategoriesWithStats(copiedAsAverages)
      hasTypedAmounts.value = false
      previewEntries.value = new Map(
        source.entries.map(e => [e.categoryId, e.amount])
      )
      seedSavings(source.savingsTarget ?? null)
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : 'Échec du chargement du plan source'
    } finally {
      isLoadingPreview.value = false
    }
  }

  async function loadPlansList() {
    if (existingPlans.value.length > 0) return
    isLoadingPlans.value = true
    try {
      existingPlans.value = await api.getBudgetPlans()
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : 'Échec du chargement des plans'
    } finally {
      isLoadingPlans.value = false
    }
  }

  // Switching the basis only re-seeds: the stats already carry both figures,
  // no need to hit the API again.
  watch(seedBasis, () => {
    if (step.value !== 2 || initSource.value !== 'averages') return
    seedEntriesFrom(previewCategories.value)
  })

  /** The months the envelopes were last filled from. */
  let loadedReference = ''

  // Refresh the preview when the source / lookback / source plan / toggles change
  watch(
    [
      initSource,
      lookback,
      copyFromPlanId,
      step,
      deductReimbursements,
      deductPendingReimbursements,
    ],
    async ([source, , , stepValue], [, , , previousStepValue]) => {
      if (stepValue !== 2) return
      // Coming back from the envelopes must not reload: a reload re-seeds
      // the entries and would wipe what was just typed on step 3. Loading
      // happens on 1 → 2 and on any option change while step 2 is active.
      if (previousStepValue === 3) return
      // Nor does going back to the period and forward again, unless the
      // period moved the months the averages are read over.
      const reference = JSON.stringify(lookbackRange(lookback.value))
      if (
        previousStepValue === 1 &&
        hasTypedAmounts.value &&
        reference === loadedReference
      )
        return
      loadedReference = reference
      if (source !== 'copy') seedSavings(null)
      if (source === 'averages') {
        // loadAveragesPreview already populates referenceIncomeAvg
        await loadAveragesPreview()
      } else if (source === 'copy') {
        await loadPlansList()
        // The latest budget is the one most often taken over. Setting it
        // comes back here to load it.
        const latest = [...existingPlans.value].sort((a, b) =>
          b.startDate.localeCompare(a.startDate)
        )[0]
        if (copyFromPlanId.value === null && latest) {
          copyFromPlanId.value = latest.id
          return
        }
        await Promise.all([loadCopyPreview(), loadIncomeReference()])
      } else {
        // "Partir de zéro" — show every visible expense category with empty
        // inputs so the user can fill the ones they care about.
        await Promise.all([loadAllExpenseCategories(), loadIncomeReference()])
        previewCategories.value = mergeCategoriesWithStats([])
        previewEntries.value = new Map()
        hasTypedAmounts.value = false
      }
    }
  )

  // ── Step transitions ─────────────────────────────────────────────────────
  function nextStep() {
    error.value = null
    if (step.value === 1) {
      if (step1Error.value) {
        error.value = step1Error.value
        return
      }
      step.value = 2
    } else if (step.value === 2) {
      step.value = 3
    }
  }

  // The fields go with the step: so does what could not be read in them.
  watch(step, () => invalidFields.value.clear())

  function prevStep() {
    error.value = null
    if (step.value === 3) step.value = 2
    else if (step.value === 2) step.value = 1
  }

  // ── Manual entry edit ────────────────────────────────────────────────────
  /** An amount typed since the base last filled the envelopes. */
  const hasTypedAmounts = ref(false)

  function setEntryAmount(catId: string, amount: number | null) {
    hasTypedAmounts.value = true
    if (amount !== null && amount > 0) {
      previewEntries.value.set(catId, amount)
    } else {
      previewEntries.value.delete(catId)
    }
  }

  function getEntryAmount(catId: string): number {
    return previewEntries.value.get(catId) ?? 0
  }

  /** Ce que l'étape 3 affiche : une ligne précalculée par catégorie. */
  const envelopeRows = computed<EnvelopeRow[]>(() =>
    previewCategories.value.map(category => ({
      category,
      amount: getEntryAmount(category.categoryId),
      seedAverage: seedBasisAmount(category),
      excluded: excludedFromSeed(category),
    }))
  )

  const previewTotal = computed(() => {
    let total = 0
    for (const v of previewEntries.value.values()) total += v
    return total
  })

  /**
   * Projected monthly savings if the user applies this budget — assumes
   * the income observed on the lookback period stays similar.
   */
  const projectedSavings = computed(
    () => referenceIncomeAvg.value - previewTotal.value
  )

  /** True only when we actually have an income reference to display. */
  const showSavingsIndicator = computed(() => referenceIncomeAvg.value > 0)

  /**
   * Monthly amount the user decides to set aside. An input of the plan, not a
   * residual — null means they haven't decided, and the modal falls back to
   * showing the leftover the way it always did.
   */
  const savingsTarget = ref<number | null>(null)

  /** The savings were typed here: no starting point overwrites them. */
  const hasTypedSavings = ref(false)

  function setSavingsTarget(amount: number | null): void {
    hasTypedSavings.value = true
    savingsTarget.value = amount
  }

  /** The savings a starting point brings: a copied budget's, or none. */
  function seedSavings(amount: number | null): void {
    if (!hasTypedSavings.value) savingsTarget.value = amount
  }

  /** The fields that cannot be read: nothing is created on them. */
  const invalidFields = ref(new Set<string>())
  function setInvalid(field: string, invalid: boolean): void {
    if (invalid) invalidFields.value.add(field)
    else invalidFields.value.delete(field)
  }

  /**
   * Exceptional spend per month observed over the lookback window. Kept
   * per-month on purpose: annualising a 3-month window would be a guess.
   */
  const lookbackExceptionalPerMonth = ref(0)

  /** What the plan leaves for one-off projects, per month. */
  const monthlyProjectReserve = computed<number | null>(() => {
    if (savingsTarget.value === null) return null
    return referenceIncomeAvg.value - savingsTarget.value - previewTotal.value
  })

  /** Same figure over the whole plan — a project envelope is a total. */
  const planProjectReserve = computed<number | null>(() => {
    const monthly = monthlyProjectReserve.value
    if (monthly === null) return null
    return monthly * planMonthCount.value
  })

  /**
   * Gap between what the plan affords for projects and what the user's events
   * have actually cost. Negative means the plan is not financeable.
   */
  const reserveGap = computed<number | null>(() => {
    const monthly = monthlyProjectReserve.value
    if (monthly === null || lookbackExceptionalPerMonth.value <= 0) return null
    return monthly - lookbackExceptionalPerMonth.value
  })

  /** Records the observed exceptional spend from a statistics response. */
  function captureExceptionalReference(stats: BudgetStatisticsDto): void {
    if (stats.periodMonths <= 0 || !stats.totalExceptionalExpenses) {
      lookbackExceptionalPerMonth.value = 0
      return
    }
    lookbackExceptionalPerMonth.value =
      stats.totalExceptionalExpenses / stats.periodMonths
  }

  // ── Submit ───────────────────────────────────────────────────────────────
  async function submit() {
    if (isLoadingPreview.value) return
    if (invalidFields.value.size > 0) {
      error.value = 'Corrigez les montants illisibles avant de créer le budget.'
      return
    }
    if (step1Error.value) {
      error.value = step1Error.value
      return
    }
    isSubmitting.value = true
    error.value = null
    try {
      const entries = Array.from(previewEntries.value.entries())
        .filter(([, amount]) => amount > 0)
        .map(([categoryId, amount]) => ({ categoryId, amount }))
      const created = await api.createBudgetPlan({
        name: name.value.trim(),
        startDate: startDateOfMonth(startMonth.value),
        endDate: endDateOfMonth(endMonth.value),
        entries,
        // The income this step showed is the plan's reference, savings
        // decided or not: without it the page can plan no savings. A target
        // never goes alone: it cannot produce a reserve without the income.
        ...(referenceIncomeAvg.value > 0
          ? {
              referenceIncome: round2(referenceIncomeAvg.value),
              ...(savingsTarget.value !== null
                ? { savingsTarget: round2(savingsTarget.value) }
                : {}),
            }
          : {}),
      })
      emit('created', created)
      reset()
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : 'Échec de la création du budget'
    } finally {
      isSubmitting.value = false
    }
  }

  function reset() {
    step.value = 1
    userEditedName.value = false
    applyPreset(defaultPreset.value)
    initSource.value = 'averages'
    lookback.value = '6m'
    copyFromPlanId.value = null
    previewEntries.value = new Map()
    previewCategories.value = []
    allExpenseCategories.value = []
    existingPlans.value = []
    hasTypedAmounts.value = false
    invalidFields.value.clear()
    deductReimbursements.value = true
    deductPendingReimbursements.value =
      filtersStore.deductPendingReimbursements ?? false
    referenceIncomeAvg.value = 0
    referenceIncomeLabel.value = ''
    savingsTarget.value = null
    hasTypedSavings.value = false
    lookbackExceptionalPerMonth.value = 0
    seedBasis.value = 'everyday'
    error.value = null
  }

  function round2(value: number): number {
    return Math.round(value * 100) / 100
  }

  /**
   * Whether the wizard holds anything worth asking about before it is thrown
   * away: a step walked, a name typed, a period chosen by hand. The page
   * protects its draft; the dialog that creates one must too.
   */
  const isDirty = computed(
    () =>
      step.value > 1 ||
      userEditedName.value ||
      preset.value !== defaultPreset.value
  )
  watch(
    () => props.open && isDirty.value,
    dirty => emit('dirty-change', dirty)
  )

  /** Confirmed by the user (or nothing to lose): the draft goes. */
  function onClose() {
    if (isSubmitting.value) return
    reset()
    emit('close')
  }

  /** « Annuler » closes the way the cross does — through the draft guard. */
  function requestClose() {
    modalRef.value?.requestClose()
  }

  // The default period, each time the modal opens
  watch(
    () => props.open,
    open => {
      // Nothing walked yet: the budgets may have changed since the last time.
      if (open && step.value === 1 && !userEditedName.value) {
        applyPreset(defaultPreset.value)
      }
    },
    { immediate: true }
  )
</script>

<template>
  <BaseModal
    ref="modalRef"
    :open="open"
    title="Nouveau budget"
    max-width="2xl"
    :closable="!isSubmitting"
    :dirty="isDirty"
    :back-label="step > 1 ? 'Étape précédente' : undefined"
    back-test-id="prev-step-button"
    data-testid="new-budget-plan-modal"
    @back="prevStep"
    @close="onClose"
  >
    <template #subheader>
      <StepIndicator
        class="justify-start"
        :steps="STEP_LABELS"
        :current="step"
      />
    </template>

    <!-- Step 1 : the period and the name -->
    <PlanStepPeriod
      v-if="step === 1"
      v-model:start-month="startMonth"
      v-model:end-month="endMonth"
      v-model:name="name"
      :preset="preset"
      :plan-month-count="planMonthCount"
      :this-month-free="thisMonthFree"
      :follows-plan="nextFreeMonth.follows"
      @set-preset="applyPreset"
      @name-edited="userEditedName = true"
    />

    <!-- Step 2 : how the envelopes start -->
    <PlanStepSource
      v-else-if="step === 2"
      v-model:init-source="initSource"
      v-model:lookback="lookback"
      v-model:seed-basis="seedBasis"
      v-model:deduct-reimbursements="deductReimbursements"
      v-model:deduct-pending-reimbursements="deductPendingReimbursements"
      v-model:copy-from-plan-id="copyFromPlanId"
      :existing-plans="existingPlans"
      :is-loading-plans="isLoadingPlans"
      :has-exceptional-in-lookback="hasExceptionalInLookback"
      :has-typed-amounts="hasTypedAmounts"
    />

    <!-- Step 3 : the envelopes themselves, and the savings equation -->
    <PlanStepEnvelopes
      v-else
      :rows="envelopeRows"
      :is-loading="isLoadingPreview"
      :copy-without-plan="initSource === 'copy' && !copyFromPlanId"
      :preview-total="previewTotal"
      :show-savings-indicator="showSavingsIndicator"
      :reference-income-avg="referenceIncomeAvg"
      :reference-income-label="referenceIncomeLabel"
      :projected-savings="projectedSavings"
      :savings-target="savingsTarget"
      :monthly-project-reserve="monthlyProjectReserve"
      :plan-project-reserve="planProjectReserve"
      :plan-month-count="planMonthCount"
      :reserve-gap="reserveGap"
      :lookback-exceptional-per-month="lookbackExceptionalPerMonth"
      :reference-window="referenceWindow"
      :everyday="seedBasis === 'everyday'"
      @update-entry="setEntryAmount"
      @set-savings="setSavingsTarget"
      @invalid="setInvalid"
    />

    <InlineAlert
      v-if="error || (step === 1 && overlapError)"
      class="mt-4"
      data-testid="modal-error"
    >
      {{ error ?? overlapError }}
    </InlineAlert>

    <template #footer>
      <BaseButton
        variant="secondary"
        :disabled="isSubmitting"
        @click="requestClose"
      >
        Annuler
      </BaseButton>
      <BaseButton
        v-if="step < 3"
        data-testid="next-step-button"
        @click="nextStep"
      >
        Suivant
      </BaseButton>
      <BaseButton
        v-else
        data-testid="create-plan-button"
        :loading="isSubmitting"
        :disabled="isLoadingPreview || invalidFields.size > 0"
        @click="submit"
      >
        Créer le budget
      </BaseButton>
    </template>
  </BaseModal>
</template>
