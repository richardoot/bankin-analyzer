<script setup lang="ts">
  import { computed, onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { api } from '@/lib/api'
  import PageShell from '@/components/ui/PageShell.vue'
  import PageHeader from '@/components/ui/PageHeader.vue'
  import ReadingMenu from '@/components/dashboard/ReadingMenu.vue'
  import SpendingTrendsCard from '@/components/dashboard/SpendingTrendsCard.vue'
  import type { TrendTab } from '@/composables/useSpendingTrends'
  import { useReturnPlace } from '@/composables/useReturnPlace'
  import { TREND_GROUPS } from '@/lib/trends'
  import { useDashboardData } from '@/composables/useDashboardData'

  /**
   * « Tendances »: the full « Ce qui change » card, out of the dashboard
   * (agent-os/product/dashboard-refonte.md, lot 2). The month selector, the
   * window, the tabs, the paragraph and the horizons live here; the
   * dashboard keeps the lead sentence and three tiles.
   *
   * The reading and the switches come from the same owner as on the
   * dashboard and the budget, the filters store, through useDashboardData:
   * the reading and « reçus » remembered in this browser, « en attente »
   * kept by the backend. The summary itself is never asked here:
   * useDashboardData only fetches when told to.
   */
  const {
    breakdownMode,
    deductReimbursements,
    deductPendingReimbursements,
    pendingPreferenceSyncError,
  } = useDashboardData()

  const subtitle = computed(() =>
    breakdownMode.value === 'everyday'
      ? 'Ce qui change dans la vie courante'
      : 'Ce qui change dans toutes les dépenses'
  )

  const route = useRoute()
  const router = useRouter()

  // The month and the tab are kept in the address, so that Back from a
  // trend's transactions returns to the tiles it was opened from.
  function setQuery(key: 'month' | 'tab', value: string | null): void {
    const { [key]: _previous, ...rest } = route.query
    void router.replace({ query: value ? { ...rest, [key]: value } : rest })
  }
  const month = computed<string | null>({
    get: () => {
      const value = String(route.query.month ?? '')
      return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null
    },
    set: value => setQuery('month', value),
  })
  const tab = computed<TrendTab>({
    get: () =>
      TREND_GROUPS.find(group => group.key === route.query.tab)?.key ??
      'essential',
    set: value => setQuery('tab', value === 'essential' ? null : value),
  })

  const { restore } = useReturnPlace(() => null)
  let restored = false
  function onLoaded(data: unknown): void {
    if (!data || restored) return
    restored = true
    void restore()
  }

  /** The expense categories' names by id: a tile names a subcategory's parent. */
  const categoryNames = ref<Record<string, string>>({})

  onMounted(async () => {
    try {
      const categories = await api.getCategories()
      categoryNames.value = Object.fromEntries(
        categories.filter(c => c.type === 'EXPENSE').map(c => [c.id, c.name])
      )
    } catch {
      // Without the names a subcategory tile only drops its parent's name.
    }
  })
</script>

<template>
  <PageShell width="wide" data-testid="trends-page">
    <PageHeader title="Tendances" :subtitle="subtitle">
      <template #actions>
        <!-- The same reading as the dashboard's. Events may touch any
             month read here: the choice is always offered. -->
        <ReadingMenu
          v-model:breakdown-mode="breakdownMode"
          v-model:deduct-reimbursements="deductReimbursements"
          v-model:deduct-pending-reimbursements="deductPendingReimbursements"
          :has-exceptional-expenses="true"
          :pending-sync-error="pendingPreferenceSyncError"
        />
      </template>
    </PageHeader>

    <SpendingTrendsCard
      v-model:month="month"
      v-model:tab="tab"
      :reading="breakdownMode"
      :deduct-reimbursements="deductReimbursements"
      :deduct-pending-reimbursements="deductPendingReimbursements"
      :category-names="categoryNames"
      @loaded="onLoaded"
    />
  </PageShell>
</template>
