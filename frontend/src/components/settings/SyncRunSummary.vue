<script setup lang="ts">
  /**
   * What a bank's last sync brought, and the way on: the rows left to file
   * when there are some, else the rows themselves. Shared by the accounts
   * page and its settings, so a sync ends the same way on both.
   */
  import { computed } from 'vue'
  import type { SyncOutcomeDto } from '@/lib/api'
  import type { LastSyncRun } from '@/composables/useLastSyncRuns'
  import { syncOutcomeLabel } from '@/lib/bankSyncMessages'
  import { NO_CATEGORY, transactionsLink } from '@/lib/transactionsLink'
  import { formatDateTime } from '@/lib/formatters'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'

  const props = defineProps<{
    /** The outcome of a sync just made here; more detailed than the run. */
    outcome?: SyncOutcomeDto | undefined
    last?: LastSyncRun | undefined
  }>()

  const label = computed(() => {
    if (props.outcome) return syncOutcomeLabel(props.outcome)
    return props.last && props.last.run.inserted > 0
      ? syncOutcomeLabel({ inserted: props.last.run.inserted, claimed: 0 })
      : null
  })

  const toFile = computed(() => props.last?.toFile ?? 0)

  const link = computed(() => {
    const run = props.last?.run
    if (!run || run.inserted === 0) return null
    return transactionsLink({
      syncRunId: run.id,
      label: `Synchro du ${formatDateTime(run.fetchedAt)}`,
      ...(toFile.value > 0 ? { categoryId: NO_CATEGORY } : {}),
    })
  })
</script>

<template>
  <p
    v-if="label"
    class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-gray-300"
    aria-live="polite"
    data-testid="sync-outcome"
  >
    <span>{{ label }}</span>
    <TransactionsLink
      v-if="link"
      :to="link"
      :subject="`la dernière synchro de ${last?.run.aspspName}`"
      size="md"
      data-testid="sync-outcome-link"
    >
      <template v-if="toFile > 0">
        {{ toFile.toLocaleString('fr-FR') }} à classer
      </template>
      <template v-else>Les voir</template>
    </TransactionsLink>
  </p>
</template>
