<script setup lang="ts">
  import PageShell from '@/components/ui/PageShell.vue'
  import { computed, ref, watch } from 'vue'
  import { RouterLink, useRoute, useRouter } from 'vue-router'
  import { api } from '@/lib/api'
  import { NO_CATEGORY, transactionsLink } from '@/lib/transactionsLink'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'
  import type {
    TagAnalysisDto,
    TagFamilyAnalysisDto,
    TransactionDto,
  } from '@/lib/api'
  import {
    formatCurrency,
    formatDate,
    formatMonth,
    plural,
  } from '@/lib/formatters'
  import { useToast } from '@/composables/useToast'
  import CategoryPieChart from '@/components/charts/CategoryPieChart.vue'
  import MonthlyBarChart from '@/components/charts/MonthlyBarChart.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseIconButton from '@/components/ui/BaseIconButton.vue'
  import BackLink from '@/components/ui/BackLink.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import IconPencil from '@/components/icons/IconPencil.vue'
  import IconPlus from '@/components/icons/IconPlus.vue'
  import IconTag from '@/components/icons/IconTag.vue'
  import TagAttachModal from '@/components/tags/TagAttachModal.vue'
  import TagFormModal from '@/components/tags/TagFormModal.vue'
  import { previousEdition } from '@/components/tags/tagEditions'
  import IconClose from '@/components/icons/IconClose.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'

  const route = useRoute()
  const router = useRouter()
  const toast = useToast()

  const tagId = computed(() => String(route.params.id))

  /**
   * Links to the Transactions page: the tag, narrowed to a category (the
   * unfiled rows as a word, not an id) or to a month. The figures here are
   * shared and netted; the list is not, so each link carries `gross`.
   */
  function categoryLink(cat: {
    categoryId: string | null
    categoryName: string
    type: 'EXPENSE' | 'INCOME'
  }) {
    return transactionsLink({
      tagId: tagId.value,
      type: cat.type,
      categoryId: cat.categoryId ?? NO_CATEGORY,
      gross: true,
      label: `${analysis.value?.tag.name ?? 'Étiquette'} · ${cat.categoryName}`,
    })
  }

  const monthKeys = computed(() =>
    (analysis.value?.byMonth ?? []).map(r => r.month)
  )

  function openMonth(month: string): void {
    void router.push(
      transactionsLink({
        tagId: tagId.value,
        month,
        gross: true,
        label: `${analysis.value?.tag.name ?? 'Étiquette'} · ${formatMonth(month, { capitalize: false })}`,
      })
    )
  }

  const analysis = ref<TagAnalysisDto | null>(null)
  const transactions = ref<TransactionDto[]>([])
  const isLoading = ref(false)
  const error = ref<string | null>(null)
  const removingId = ref<string | null>(null)

  /** The event's own dates; the payments may reach well before them. */
  const eventDates = computed(() => {
    const { eventStartDate: start, eventEndDate: end } =
      analysis.value?.tag ?? {}
    if (!start || !end) return null
    const from = formatDate(start, 'medium')
    const to = formatDate(end, 'medium')
    return start === end ? from : `${from} – ${to}`
  })

  /** Not over yet: its cost still moves, and the page says so. */
  const isOver = computed(() => {
    const end = analysis.value?.tag.eventEndDate
    if (!end) return true
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
    }).format(new Date())
    return end.slice(0, 10) < today
  })

  const costLabel = computed(() => {
    if (!analysis.value?.tag.isExceptional) return 'Dépensé'
    return isOver.value ? "Coût de l'événement" : 'Coût à ce jour'
  })

  const days = computed(() => analysis.value?.baseline?.eventDays ?? null)

  /** Expense categories only, for the donut breakdown. */
  const expensePie = computed(() => {
    const rows = (analysis.value?.byCategory ?? []).filter(
      c => c.type === 'EXPENSE'
    )
    return {
      labels: rows.map(c => c.categoryName),
      values: rows.map(c => c.amount),
    }
  })

  const monthlyExpenses = computed(() => {
    const rows = analysis.value?.byMonth ?? []
    return {
      labels: rows.map(r => formatMonth(r.month)),
      values: rows.map(r => r.expenses),
    }
  })

  const hasMonthlyBreakdown = computed(
    () => (analysis.value?.byMonth.length ?? 0) > 1
  )

  /** What an ordinary stretch of the same length would have cost. */
  const baselineTotal = computed(() =>
    (analysis.value?.byCategory ?? []).reduce(
      (sum, cat) => sum + (cat.baselineAmount ?? 0),
      0
    )
  )

  /**
   * How much of the envelope the spend has consumed. Compared against what was
   * actually spent, not the surplus: the envelope was decided on the money
   * leaving the account, and it is that money the user has to find.
   */
  const envelopeRatio = computed(() => {
    const budget = analysis.value?.tag.budgetAmount ?? null
    if (!budget || budget <= 0) return 0
    return (analysis.value?.totalExpenses ?? 0) / budget
  })

  /** Envelope minus spend. Negative means the project has overrun. */
  const envelopeRemaining = computed<number | null>(() => {
    const budget = analysis.value?.tag.budgetAmount ?? null
    if (budget === null) return null
    return budget - (analysis.value?.totalExpenses ?? 0)
  })

  /**
   * The figures and the rows, read together. `quiet` after a change made
   * here: the page keeps what it shows until the new figures arrive.
   */
  async function read(): Promise<void> {
    const id = tagId.value
    const [a, txs] = await Promise.all([
      api.getTagAnalysis(id),
      api.getTransactions({ tagId: id, limit: 100 }),
    ])
    if (id !== tagId.value) return
    analysis.value = a
    transactions.value = txs.data
    void loadFamily()
  }

  async function load(): Promise<void> {
    isLoading.value = true
    error.value = null
    try {
      await read()
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Échec du chargement de l'analyse"
    } finally {
      isLoading.value = false
    }
  }

  async function refresh(): Promise<void> {
    try {
      await read()
    } catch {
      toast.error("Les chiffres n'ont pas pu être actualisés")
    }
  }

  /**
   * The event beside its family's others: its previous edition, and what an
   * event of the family costs on average. A supplement: a failure leaves it
   * out.
   */
  const family = ref<TagFamilyAnalysisDto | null>(null)

  async function loadFamily(): Promise<void> {
    const tag = analysis.value?.tag
    if (!tag?.family) {
      family.value = null
      return
    }
    try {
      const read = await api.getTagFamilyAnalysis(tag.family.id)
      if (analysis.value?.tag.id === tag.id) family.value = read
    } catch {
      family.value = null
    }
  }

  const comparison = computed(() => {
    const own = analysis.value
    const read = family.value
    if (!own?.tag.eventStartDate || !read) return null
    const previous = previousEdition(own.tag, read.tags)
    const average =
      read.comparison && read.comparison.editionCount > 1
        ? read.comparison.averageSpent
        : null
    if (!previous && average === null) return null
    return {
      family: read.family,
      average,
      previous,
      gap: previous ? own.totalExpenses - previous.spent : 0,
    }
  })

  const attachOpen = ref(false)
  const editOpen = ref(false)

  async function onAttached(count: number): Promise<void> {
    attachOpen.value = false
    detached.value = null
    toast.success(
      `${count} ${plural(count, 'opération')} ${plural(count, 'rattachée')}`
    )
    await refresh()
  }

  async function onEdited(): Promise<void> {
    editOpen.value = false
    await refresh()
  }

  /** The row last taken out, kept at hand to put it back. */
  const detached = ref<TransactionDto | null>(null)
  const restoring = ref(false)

  /** Remove the tag from a transaction (keeps the transaction). */
  async function detach(tx: TransactionDto): Promise<void> {
    if (removingId.value) return
    removingId.value = tx.id
    try {
      await api.detachTagFromTransaction(tagId.value, tx.id)
      transactions.value = transactions.value.filter(t => t.id !== tx.id)
      detached.value = tx
    } catch {
      toast.error("Échec du retrait de l'étiquette")
      return
    } finally {
      removingId.value = null
    }
    // Refresh aggregates (totals, charts) without a full-page spinner.
    await refresh()
  }

  async function restore(): Promise<void> {
    const tx = detached.value
    if (!tx || restoring.value) return
    restoring.value = true
    try {
      await api.attachTagToTransactions(tagId.value, [tx.id])
      detached.value = null
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Impossible d'ajouter l'étiquette"
      )
      return
    } finally {
      restoring.value = false
    }
    await refresh()
  }

  // The comparison links one event to another: same page, another tag.
  watch(
    tagId,
    () => {
      analysis.value = null
      transactions.value = []
      family.value = null
      detached.value = null
      void load()
    },
    { immediate: true }
  )
</script>

<template>
  <PageShell>
    <BackLink :to="{ name: 'tags' }" class="mb-4">Étiquettes</BackLink>

    <!-- Loading -->
    <div
      v-if="isLoading"
      class="py-12 text-center text-gray-500 dark:text-gray-400"
    >
      Chargement de l'analyse…
    </div>

    <!-- Error -->
    <InlineAlert
      v-else-if="error"
      data-testid="tag-analysis-error"
      retry-label="Réessayer"
      retry-test-id="tag-analysis-retry"
      @retry="load"
    >
      {{ error }}
    </InlineAlert>

    <template v-else-if="analysis">
      <!-- Header -->
      <div
        class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"
      >
        <div class="flex min-w-0 items-start gap-3">
          <span
            class="mt-2 inline-block h-4 w-4 shrink-0 rounded-full sm:mt-2.5"
            :style="{ backgroundColor: analysis.tag.color ?? '#9ca3af' }"
            aria-hidden="true"
          ></span>
          <div class="min-w-0">
            <h1
              class="text-2xl font-bold text-gray-900 sm:text-3xl dark:text-gray-100"
            >
              {{ analysis.tag.name }}
            </h1>
            <div
              class="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-gray-600 dark:text-gray-400"
            >
              <span v-if="eventDates" data-testid="tag-event-dates">{{
                eventDates
              }}</span>
              <RouterLink
                v-if="analysis.tag.family"
                :to="{
                  name: 'tag-family',
                  params: { id: analysis.tag.family.id },
                }"
                class="inline-flex min-h-[44px] items-center font-medium text-primary-700 hover:underline sm:min-h-0 dark:text-primary-400"
                data-testid="tag-family-link"
              >
                Famille {{ analysis.tag.family.name }}
              </RouterLink>
            </div>
          </div>
          <BaseIconButton
            :label="`Modifier ${analysis.tag.name}`"
            data-testid="tag-edit"
            @click="editOpen = true"
          >
            <IconPencil />
          </BaseIconButton>
        </div>
        <BaseButton
          v-if="transactions.length > 0"
          variant="secondary"
          class="shrink-0 self-start"
          data-testid="tag-attach"
          @click="attachOpen = true"
        >
          <IconPlus class="h-4 w-4" />
          Rattacher des opérations
        </BaseButton>
      </div>

      <!-- Taken out by mistake: the way back stays until the next move. -->
      <InlineAlert
        v-if="detached"
        variant="info"
        class="mb-4"
        data-testid="tag-detached"
      >
        « {{ detached.description }} » ne compte plus dans
        {{ analysis.tag.name }}. L'opération est conservée.
        <template #actions>
          <BaseButton
            variant="secondary"
            size="sm"
            :loading="restoring"
            data-testid="tag-detached-undo"
            @click="restore"
          >
            Annuler le retrait
          </BaseButton>
        </template>
      </InlineAlert>

      <!-- Nothing attached yet: four zeros and an empty ring said nothing,
           the next step does. -->
      <BaseCard v-if="transactions.length === 0" padding="none">
        <EmptyState
          title="Aucune opération rattachée"
          :description="
            eventDates
              ? `Les dépenses du ${eventDates} vous sont proposées ; vous ajoutez ensuite ce qui a été payé avant ou après.`
              : 'Choisissez les opérations à rattacher : leur total et leur répartition s’affichent ici.'
          "
          data-testid="tag-empty"
        >
          <template #icon><IconTag class="h-8 w-8" /></template>
          <template #action>
            <BaseButton data-testid="tag-attach" @click="attachOpen = true">
              Rattacher des opérations
            </BaseButton>
          </template>
        </EmptyState>
      </BaseCard>

      <template v-else>
        <!-- What it cost, first and alone at this size -->
        <BaseCard class="mb-4" data-testid="tag-cost">
          <div class="grid gap-5 md:grid-cols-2 md:gap-8">
            <div>
              <h2 class="text-sm text-gray-600 dark:text-gray-400">
                {{ costLabel }}
              </h2>
              <p
                class="mt-1 text-3xl font-bold tabular-nums text-gray-900 sm:text-4xl dark:text-gray-100"
                data-testid="tag-total"
              >
                {{ formatCurrency(analysis.totalExpenses) }}
              </p>
              <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
                {{ analysis.transactionCount }}
                {{ plural(analysis.transactionCount, 'opération') }}
                <template v-if="days">
                  · {{ formatCurrency(analysis.totalExpenses / days) }} par jour
                  sur {{ days }} {{ plural(days, 'jour') }}
                </template>
              </p>
              <p
                v-if="analysis.totalIncome > 0"
                class="mt-1 text-sm text-gray-600 dark:text-gray-400"
                data-testid="tag-income"
              >
                Revenus rattachés
                <span
                  class="font-semibold tabular-nums text-green-700 dark:text-green-400"
                  >{{ formatCurrency(analysis.totalIncome) }}</span
                >
                · solde
                <span class="font-semibold tabular-nums">{{
                  formatCurrency(analysis.net)
                }}</span>
              </p>
            </div>

            <!-- What it added to an ordinary stretch of life -->
            <div
              v-if="analysis.baseline && analysis.totalSurplus !== null"
              class="max-md:border-t max-md:border-gray-100 max-md:pt-4 md:border-l md:border-gray-100 md:pl-8 dark:border-slate-700"
              data-testid="tag-surplus"
            >
              <h2 class="text-sm text-gray-600 dark:text-gray-400">
                Surcoût réel
              </h2>
              <p
                class="mt-1 text-xl font-bold tabular-nums"
                :class="
                  analysis.totalSurplus >= 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-gray-900 dark:text-gray-100'
                "
              >
                {{ formatCurrency(analysis.totalSurplus) }}
              </p>
              <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
                En temps normal, {{ days }} {{ plural(days ?? 0, 'jour') }} vous
                {{ (days ?? 0) > 1 ? 'coûtent' : 'coûte' }}
                {{ formatCurrency(baselineTotal) }} dans ces catégories.
                {{
                  analysis.totalSurplus >= 0
                    ? "Le reste, c'est l'événement qui l'a ajouté."
                    : 'Vous avez dépensé moins que d’habitude.'
                }}
              </p>
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Comparé à vos {{ analysis.baseline.everydayDays }} jours
                ordinaires, du {{ formatDate(analysis.baseline.startDate) }} au
                {{ formatDate(analysis.baseline.endDate) }}.
              </p>
            </div>
            <div
              v-else-if="analysis.tag.isExceptional"
              class="text-sm text-gray-600 dark:text-gray-400"
              data-testid="tag-dates-nudge"
            >
              <p>
                Vous étiez absent de chez vous ? Indiquez les dates de
                l'événement pour savoir ce qu'il a coûté de plus qu'une période
                ordinaire.
              </p>
              <BaseButton
                variant="secondary"
                size="sm"
                class="mt-2"
                data-testid="tag-add-dates"
                @click="editOpen = true"
              >
                Indiquer les dates
              </BaseButton>
            </div>
          </div>

          <!-- Envelope: what the project was allowed to cost -->
          <div
            v-if="analysis.tag.budgetAmount !== null"
            data-testid="tag-envelope"
            class="mt-5 border-t border-gray-100 pt-4 text-sm dark:border-slate-700"
          >
            <div
              class="flex flex-wrap items-baseline justify-between gap-2 text-gray-600 dark:text-gray-400"
            >
              <p>
                Enveloppe
                <span class="tabular-nums">{{
                  formatCurrency(analysis.tag.budgetAmount)
                }}</span>
              </p>
              <p
                class="font-semibold tabular-nums"
                :class="
                  envelopeRemaining !== null && envelopeRemaining < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-gray-900 dark:text-gray-100'
                "
              >
                <template
                  v-if="envelopeRemaining !== null && envelopeRemaining < 0"
                >
                  Dépassement de {{ formatCurrency(-envelopeRemaining) }}
                </template>
                <template v-else>
                  Reste {{ formatCurrency(envelopeRemaining ?? 0) }}
                </template>
              </p>
            </div>
            <div
              class="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700"
              aria-hidden="true"
            >
              <div
                class="h-full rounded-full"
                :class="envelopeRatio > 1 ? 'bg-red-500' : 'bg-primary-600'"
                :style="{ width: `${Math.min(envelopeRatio, 1) * 100}%` }"
              ></div>
            </div>
          </div>
        </BaseCard>

        <!-- Is it more than last time? -->
        <BaseCard
          v-if="comparison"
          padding="sm"
          class="mb-6 text-sm text-gray-600 dark:text-gray-400"
          data-testid="tag-comparison"
        >
          <p v-if="comparison.previous">
            Édition précédente :
            <RouterLink
              :to="{
                name: 'tag-analysis',
                params: { id: comparison.previous.id },
              }"
              class="font-medium text-primary-700 hover:underline dark:text-primary-400"
              data-testid="tag-previous-edition"
              >{{ comparison.previous.name }}</RouterLink>,
            <span
              class="font-semibold tabular-nums text-gray-900 dark:text-gray-100"
              >{{ formatCurrency(comparison.previous.spent) }}</span>.
            <template v-if="Math.abs(comparison.gap) < 0.005"
              >Le même coût.</template
            >
            <template v-else>
              {{ isOver ? 'Celle-ci a coûté' : 'Celle-ci en est à' }}
              <span
                class="font-semibold tabular-nums text-gray-900 dark:text-gray-100"
                >{{ formatCurrency(Math.abs(comparison.gap)) }} de
                {{ comparison.gap > 0 ? 'plus' : 'moins' }}</span
              >.
            </template>
          </p>
          <p v-if="comparison.average !== null">
            En moyenne, un événement de la famille {{ comparison.family.name }}
            coûte
            <span
              class="font-semibold tabular-nums text-gray-900 dark:text-gray-100"
              >{{ formatCurrency(comparison.average) }}</span>.
            <RouterLink
              :to="{ name: 'tag-family', params: { id: comparison.family.id } }"
              class="font-medium text-primary-700 hover:underline dark:text-primary-400"
              data-testid="tag-compare-link"
              >Comparer les éditions</RouterLink
            >
          </p>
        </BaseCard>

        <!-- Charts -->
        <div
          class="grid gap-4 mb-6"
          :class="hasMonthlyBreakdown ? 'lg:grid-cols-2' : ''"
        >
          <!-- Expenses by category -->
          <BaseCard padding="sm">
            <h2
              class="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3"
            >
              Dépenses par catégorie
            </h2>
            <div class="h-64">
              <CategoryPieChart
                :data="expensePie"
                title="Dépenses par catégorie"
              />
            </div>
          </BaseCard>

          <!-- Monthly breakdown -->
          <BaseCard v-if="hasMonthlyBreakdown" padding="sm">
            <h2
              class="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3"
            >
              Dépenses par mois
            </h2>
            <div class="h-64">
              <!-- A bar opens its month; « Voir toutes les transactions »
                 below is the keyboard way to the tag. -->
              <MonthlyBarChart
                :data="monthlyExpenses"
                title="Dépenses par mois"
                color="#ef4444"
                :months="monthKeys"
                @select-month="openMonth"
              />
            </div>
          </BaseCard>
        </div>

        <!-- Per-category detail, with the everyday reference and the surplus -->
        <BaseCard padding="none" class="overflow-hidden mb-6">
          <div
            class="px-4 py-3 border-b border-gray-200 dark:border-slate-700 text-sm font-semibold text-gray-700 dark:text-gray-300"
          >
            Détail par catégorie
          </div>
          <!-- Under md, one card per category: a four-column table scrolled
             sideways in silence is not a reading. -->
          <ul
            class="divide-y divide-gray-100 md:hidden dark:divide-slate-700"
            data-testid="category-cards"
          >
            <li
              v-for="cat in analysis.byCategory"
              :key="`card-${cat.categoryId}-${cat.type}`"
              class="px-4 py-3"
            >
              <div class="flex items-center justify-between gap-3">
                <span
                  class="flex min-w-0 items-center gap-2 text-sm text-gray-700 dark:text-gray-300"
                >
                  <span v-if="cat.categoryIcon">{{ cat.categoryIcon }}</span>
                  <span class="truncate">{{ cat.categoryName }}</span>
                  <span class="shrink-0 text-xs text-gray-400"
                    >({{ cat.transactionCount }})</span
                  >
                  <TransactionsLink
                    :to="categoryLink(cat)"
                    :subject="cat.categoryName"
                    icon-only
                    class="h-6 w-6"
                    :data-testid="`tag-category-card-link-${cat.categoryName}`"
                  />
                </span>
                <span
                  class="shrink-0 text-sm font-medium tabular-nums"
                  :class="
                    cat.type === 'EXPENSE'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-green-700 dark:text-green-400'
                  "
                >
                  {{ formatCurrency(cat.amount) }}
                </span>
              </div>
              <dl
                v-if="analysis.baseline && cat.baselineAmount !== undefined"
                class="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-gray-500 dark:text-gray-400"
              >
                <div class="flex gap-1">
                  <dt>En temps normal</dt>
                  <dd class="tabular-nums">
                    {{ formatCurrency(cat.baselineAmount) }}
                  </dd>
                </div>
                <div v-if="cat.surplusAmount !== undefined" class="flex gap-1">
                  <dt>Surcoût</dt>
                  <dd
                    class="font-semibold tabular-nums"
                    :class="
                      cat.surplusAmount >= 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-green-700 dark:text-green-400'
                    "
                  >
                    {{ cat.surplusAmount >= 0 ? '+' : ''
                    }}{{ formatCurrency(cat.surplusAmount) }}
                  </dd>
                </div>
              </dl>
            </li>
          </ul>

          <div class="overflow-x-auto max-md:hidden">
            <table class="w-full text-sm">
              <thead>
                <tr
                  class="text-left text-xs text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-slate-700"
                >
                  <th class="px-4 py-2 font-medium">Catégorie</th>
                  <th class="px-4 py-2 font-medium text-right">Dépensé</th>
                  <template v-if="analysis.baseline">
                    <th
                      class="px-4 py-2 font-medium text-right whitespace-nowrap"
                    >
                      En temps normal
                      <span class="block text-[10px] font-normal text-gray-400"
                        >sur {{ analysis.baseline.eventDays }}
                        {{ plural(analysis.baseline.eventDays, 'jour') }}</span
                      >
                    </th>
                    <th class="px-4 py-2 font-medium text-right">Surcoût</th>
                  </template>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-slate-700">
                <tr
                  v-for="cat in analysis.byCategory"
                  :key="`${cat.categoryId}-${cat.type}`"
                >
                  <td class="px-4 py-2">
                    <span
                      class="flex items-center gap-2 text-gray-700 dark:text-gray-300"
                    >
                      <span v-if="cat.categoryIcon">{{
                        cat.categoryIcon
                      }}</span>
                      {{ cat.categoryName }}
                      <span class="text-xs text-gray-400"
                        >({{ cat.transactionCount }})</span
                      >
                      <TransactionsLink
                        :to="categoryLink(cat)"
                        :subject="cat.categoryName"
                        icon-only
                        class="h-6 w-6"
                        :data-testid="`tag-category-link-${cat.categoryName}`"
                      />
                    </span>
                  </td>
                  <td
                    class="px-4 py-2 text-right font-medium whitespace-nowrap"
                    :class="
                      cat.type === 'EXPENSE'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-green-700 dark:text-green-400'
                    "
                  >
                    {{ formatCurrency(cat.amount) }}
                  </td>
                  <template v-if="analysis.baseline">
                    <td
                      class="px-4 py-2 text-right text-gray-400 whitespace-nowrap"
                    >
                      {{
                        cat.baselineAmount === undefined
                          ? '—'
                          : formatCurrency(cat.baselineAmount)
                      }}
                    </td>
                    <td
                      class="px-4 py-2 text-right font-semibold whitespace-nowrap"
                      :class="
                        cat.surplusAmount === undefined
                          ? 'text-gray-500 dark:text-gray-400'
                          : cat.surplusAmount >= 0
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-green-700 dark:text-green-400'
                      "
                    >
                      {{
                        cat.surplusAmount === undefined
                          ? '—'
                          : `${cat.surplusAmount >= 0 ? '+' : ''}${formatCurrency(cat.surplusAmount)}`
                      }}
                    </td>
                  </template>
                </tr>
              </tbody>
            </table>
          </div>
          <p
            v-if="analysis.baseline"
            class="px-4 py-2.5 border-t border-gray-100 dark:border-slate-700 text-[11px] text-gray-400"
          >
            « En temps normal » projette votre rythme de dépense habituel sur la
            durée de l'événement. Les charges fixes de la catégorie (assurance,
            abonnements) y sont incluses alors qu'elles continuent d'être
            prélevées : sur ces catégories le surcoût est donc légèrement
            sous-estimé.
          </p>
        </BaseCard>

        <!-- Transactions list -->
        <BaseCard padding="none" class="overflow-hidden">
          <!-- The list below stops at a hundred rows: the whole tag lives on
             the Transactions page. -->
          <div
            class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-gray-200 dark:border-slate-700 text-sm font-semibold text-gray-700 dark:text-gray-300"
          >
            Opérations rattachées
            <TransactionsLink
              :to="
                transactionsLink({
                  tagId,
                  label: analysis.tag.name,
                })
              "
              :subject="analysis.tag.name"
              data-testid="tag-all-transactions-link"
            >
              Voir toutes les transactions
            </TransactionsLink>
          </div>
          <div class="divide-y divide-gray-100 dark:divide-slate-700">
            <div
              v-for="tx in transactions"
              :key="tx.id"
              class="flex items-center justify-between gap-3 px-4 py-2.5"
            >
              <div class="min-w-0">
                <p
                  class="text-sm font-medium text-gray-900 dark:text-gray-100 truncate"
                >
                  {{ tx.description }}
                </p>
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  {{ formatDate(tx.date) }} ·
                  {{ tx.categoryName || 'Sans catégorie' }}
                </p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <span
                  class="text-sm font-semibold"
                  :class="
                    tx.type === 'EXPENSE'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-green-700 dark:text-green-400'
                  "
                >
                  {{ formatCurrency(tx.amount) }}
                </span>
                <BaseIconButton
                  size="sm"
                  variant="danger"
                  :label="`Retirer l'étiquette de ${tx.description}`"
                  :loading="removingId === tx.id"
                  @click="detach(tx)"
                >
                  <IconClose />
                </BaseIconButton>
              </div>
            </div>
          </div>
        </BaseCard>
      </template>

      <TagAttachModal
        :open="attachOpen"
        :tag="analysis.tag"
        :preselect="transactions.length === 0"
        @close="attachOpen = false"
        @attached="onAttached"
      />
      <TagFormModal
        :open="editOpen"
        :tag="analysis.tag"
        @close="editOpen = false"
        @updated="onEdited"
      />
    </template>
  </PageShell>
</template>
