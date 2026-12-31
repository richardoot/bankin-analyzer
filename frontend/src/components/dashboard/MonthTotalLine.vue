<script setup lang="ts">
  import { computed } from 'vue'
  import type { TrendReading } from '@/lib/api'
  import type { MonthTotal } from '@/lib/monthTotal'
  import { STATE_BADGE_CLASSES } from '@/lib/stateTints'
  import { formatCompactCurrency, formatMonth } from '@/lib/formatters'
  import { transactionsLink } from '@/lib/transactionsLink'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'

  /**
   * The month as a whole, above its trends: « Vie courante en novembre ·
   * 3 390 € · +40 % · d'habitude 2 423 € ». The trends say on what; this
   * line says whether it was more. Same words, same tints and same ±5 % as
   * the spending tile of « Ce mois-ci ».
   */
  const props = defineProps<{
    total: MonthTotal
    reading: TrendReading
    /** Under a sentence that already says the total: the gap alone. */
    gapOnly?: boolean
  }>()

  const PERCENT = new Intl.NumberFormat('fr-FR', {
    style: 'percent',
    maximumFractionDigits: 0,
    signDisplay: 'exceptZero',
  })

  const name = computed(() =>
    props.reading === 'everyday' ? 'Vie courante' : 'Dépenses'
  )
  const monthName = computed(() =>
    formatMonth(props.total.month, {
      style: 'long',
      capitalize: false,
      year: false,
    })
  )
  const badge = computed(() =>
    props.total.tone === 'neutral'
      ? "dans l'habitude"
      : PERCENT.format(props.total.ratio).replace('-', '−')
  )
  const link = computed(() =>
    transactionsLink({
      type: 'EXPENSE',
      month: props.total.month,
      exceptional: props.reading === 'everyday' ? 'exclude' : undefined,
      gross: true,
      label: `${name.value} · ${formatMonth(props.total.month, { style: 'long', capitalize: false })}`,
    })
  )
</script>

<template>
  <p
    class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-gray-600 tabular-nums dark:text-gray-300"
    data-testid="trends-total"
  >
    <template v-if="!gapOnly">
      <span>{{ name }} en {{ monthName }}</span>
      <span class="text-lg font-semibold text-gray-900 dark:text-gray-100">{{
        formatCompactCurrency(total.total)
      }}</span>
    </template>
    <span
      class="rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap"
      :class="STATE_BADGE_CLASSES[total.tone]"
      :data-tone="total.tone"
      data-testid="trends-total-badge"
      >{{ badge }}</span
    >
    <span>d'habitude {{ formatCompactCurrency(total.habit) }}</span>
    <TransactionsLink
      :to="link"
      :subject="`${name} en ${monthName}`"
      data-testid="trends-total-link"
    >
      Transactions
    </TransactionsLink>
  </p>
</template>
