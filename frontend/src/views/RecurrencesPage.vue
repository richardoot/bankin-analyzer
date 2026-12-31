<script setup lang="ts">
  /**
   * What the user pays without deciding to each time: subscriptions, rent,
   * insurance — every charge the ledger shows coming back on its own. It is
   * the list a "Subscriptions" category would have given, without filing
   * Netflix by how it is paid rather than by what it is for.
   *
   * The head answers first: what it costs a month and a year, what is
   * charged next, what came and went lately. All read from the list itself.
   *
   * Detection proposes, the user corrects: a row's menu ("Ce n'est pas un
   * abonnement") dismisses a series, after a confirmation — it hides the
   * series until « Rétablir » — and "Confirmer" promotes one seen only
   * twice. A row opens the transactions it was read from.
   *
   * Two tabs: what runs today, and what ran before — each ended charge with
   * when it started, when it stopped, how long it lasted and what it cost.
   */
  import { computed, nextTick, onMounted, ref, watch } from 'vue'
  import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
  import PageShell from '@/components/ui/PageShell.vue'
  import PageHeader from '@/components/ui/PageHeader.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import SkeletonBlock from '@/components/ui/SkeletonBlock.vue'
  import RecurrenceRow from '@/components/recurrences/RecurrenceRow.vue'
  import DivisorBadge from '@/components/recurrences/DivisorBadge.vue'
  import {
    api,
    recurrenceFilterKey,
    type SubscriptionSummaryDto,
    type RecurrenceDto,
    type RecurrenceListDto,
    type RecurrencePeriod,
  } from '@/lib/api'
  import {
    formatCurrency,
    formatDate,
    formatEuros,
    formatMonth,
    plural,
  } from '@/lib/formatters'
  import {
    CHANGE_MONTHS,
    PERIOD_LABELS,
    PERIOD_UNITS,
    dayOf,
    isLate,
    nameList,
    nextCharges,
    recentChanges,
  } from '@/lib/recurrences'
  import { useToast } from '@/composables/useToast'
  import SegmentedControl from '@/components/ui/SegmentedControl.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'
  import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
  import { MAX_LINK_LIST, transactionsLink } from '@/lib/transactionsLink'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'

  const router = useRouter()
  const route = useRoute()

  /**
   * Back from a series' transactions returns to the line it was opened
   * from. The router scrolls before the list is loaded, on a page still too
   * short: the place is kept on the history entry and restored once the
   * list is drawn.
   */
  interface PageState {
    current?: string
    recurrencesTop?: number
  }
  const pageState = (): PageState | null =>
    window.history.state as PageState | null
  const returnTo = pageState()?.recurrencesTop
  onBeforeRouteLeave(() => {
    const state = pageState()
    // Leaving by Back, the entry is already the other page's.
    if (!state?.current?.startsWith('/recurrences')) return
    window.history.replaceState(
      { ...state, recurrencesTop: window.scrollY },
      ''
    )
  })

  const toast = useToast()

  const list = ref<RecurrenceListDto | null>(null)
  const loading = ref(true)
  const failed = ref(false)
  /** The series a decision is being written for, to disable its buttons. */
  const busyKey = ref<string | null>(null)

  const SORTS = ['category', 'amount', 'next', 'age'] as const
  type SortKey = (typeof SORTS)[number]
  const sortBy = ref<SortKey>(
    SORTS.find(key => key === route.query.sort) ?? 'category'
  )

  type Tab = 'current' | 'ended'
  const tab = ref<Tab>(route.query.tab === 'ended' ? 'ended' : 'current')

  // Kept in the address, so that Back from a series' transactions returns
  // to the list it was opened from.
  watch([tab, sortBy], () => {
    void router.replace({
      query: {
        ...(tab.value === 'ended' ? { tab: tab.value } : {}),
        ...(sortBy.value === 'category' ? {} : { sort: sortBy.value }),
      },
    })
  })

  /**
   * The tabs show two different lists, so they are tabs for real: each
   * names its panel, and the panel names its tab back.
   */
  const TAB_IDS: Record<Tab, { tab: string; panel: string }> = {
    current: {
      tab: 'recurrences-tab-current',
      panel: 'recurrences-panel-current',
    },
    ended: { tab: 'recurrences-tab-ended', panel: 'recurrences-panel-ended' },
  }

  const formatMediumDate = (iso: string): string => formatDate(iso, 'medium')
  const formatMonthInline = (iso: string): string =>
    formatMonth(iso, { capitalize: false })

  /** What one charge covers, in months: the last one paid for its period too. */
  const PERIOD_MONTHS: Record<RecurrencePeriod, number> = {
    WEEKLY: 12 / 52,
    FOUR_WEEKLY: 12 / 13,
    MONTHLY: 1,
    QUARTERLY: 3,
    YEARLY: 12,
  }

  /** How long a series ran, from its first charge to the end of its last. */
  function formatDuration(row: RecurrenceDto): string {
    const days =
      (Date.parse(row.lastDate) - Date.parse(row.firstDate)) / 86_400_000
    const months = Math.max(
      1,
      Math.round(days / (365.25 / 12) + PERIOD_MONTHS[row.period])
    )
    if (months < 12) return `${months} mois`
    const years = Math.floor(months / 12)
    const rest = months % 12
    const yearLabel = `${years} an${years > 1 ? 's' : ''}`
    return rest > 0 ? `${yearLabel} ${rest} mois` : yearLabel
  }

  async function load(): Promise<void> {
    loading.value = true
    failed.value = false
    try {
      list.value = await api.getRecurrences()
    } catch {
      failed.value = true
    } finally {
      loading.value = false
    }
  }

  const byStatus = (status: RecurrenceDto['status']): RecurrenceDto[] =>
    list.value?.recurrences.filter(r => r.status === status) ?? []

  const active = computed(() => byStatus('ACTIVE'))
  const candidates = computed(() => byStatus('CANDIDATE'))
  /** Latest ended first. */
  const stopped = computed(() =>
    byStatus('STOPPED').sort((a, b) => b.lastDate.localeCompare(a.lastDate))
  )
  const tabs = computed<Array<{ key: Tab; label: string; count: number }>>(
    () => [
      {
        key: 'current',
        label: 'En cours',
        count: active.value.length,
      },
      { key: 'ended', label: 'Terminés', count: stopped.value.length },
    ]
  )
  const stoppedTotal = computed(() =>
    stopped.value.reduce((sum, r) => sum + r.totalPaid, 0)
  )
  const next = computed(() => nextCharges(active.value))
  const changes = computed(() => recentChanges(list.value?.recurrences ?? []))

  /** « 18 paiements »: three of them at a grocer's is what gives it away. */
  const payments = (row: RecurrenceDto): string =>
    `${row.occurrences} ${plural(row.occurrences, 'paiement')}`

  const fold = (text: string): string =>
    text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
  /** The bank's label, when it says more than the name's case or accents. */
  const bankLabel = (row: RecurrenceDto): string | null =>
    fold(row.name) === fold(row.label) ? null : row.label

  const candidatesSection = ref<HTMLElement | null>(null)
  async function showCandidates(): Promise<void> {
    tab.value = 'current'
    await nextTick()
    candidatesSection.value?.scrollIntoView({ block: 'center' })
    candidatesSection.value?.focus({ preventScroll: true })
  }

  const dismissed = computed(() => list.value?.dismissed ?? [])
  const orphans = computed(() => list.value?.orphans ?? [])

  function sorted(rows: RecurrenceDto[]): RecurrenceDto[] {
    const copy = [...rows]
    if (sortBy.value === 'age') {
      return copy.sort((a, b) => a.firstDate.localeCompare(b.firstDate))
    }
    if (sortBy.value === 'next') {
      return copy.sort((a, b) => a.nextExpected.localeCompare(b.nextExpected))
    }
    return copy.sort((a, b) => b.monthlyEquivalent - a.monthlyEquivalent)
  }

  interface Group {
    key: string
    title: string | null
    icon: string | null
    monthlyTotal: number
    rows: RecurrenceDto[]
  }

  /** By category, heaviest first; one untitled group for the other sorts. */
  const activeGroups = computed<Group[]>(() => {
    if (sortBy.value !== 'category') {
      return [
        {
          key: 'all',
          title: null,
          icon: null,
          monthlyTotal: list.value?.monthlyTotal ?? 0,
          rows: sorted(active.value),
        },
      ]
    }
    const groups = new Map<string, Group>()
    for (const row of active.value) {
      const key = row.categoryId ?? 'none'
      const group = groups.get(key) ?? {
        key,
        title: row.categoryName ?? 'Sans catégorie',
        icon: row.categoryIcon,
        monthlyTotal: 0,
        rows: [],
      }
      group.monthlyTotal += row.monthlyEquivalent
      group.rows.push(row)
      groups.set(key, group)
    }
    return [...groups.values()]
      .map(g => ({ ...g, rows: sorted(g.rows) }))
      .sort((a, b) => b.monthlyTotal - a.monthlyTotal)
  })

  const rowKey = (r: { merchantKey: string; amountBucket: number | null }) =>
    `${r.amountBucket ?? '*'}:${r.merchantKey}`

  function openTransactions(row: RecurrenceDto): void {
    void router.push(
      transactionsLink({
        recurrence: recurrenceFilterKey(row),
        recurrenceLabel: row.name,
      })
    )
  }

  /**
   * A total opens the lines of every series it adds up. Its figure is a
   * monthly equivalent, already the user's share on a joint account: the
   * list shows full amounts, and says so. No link beyond the cap.
   */
  function seriesLink(rows: RecurrenceDto[], label: string) {
    if (rows.length === 0 || rows.length > MAX_LINK_LIST) return null
    return transactionsLink({
      recurrences: rows.map(recurrenceFilterKey),
      gross: true,
      label,
    })
  }

  type Nature = 'ESSENTIAL' | 'PLEASURE' | null
  /**
   * The split of the active total, by the nature the server gave each
   * series: its latest charge's subcategory, else its category. Not the
   * Transactions page's nature filter — a series is read through its latest
   * filing, the page reads each line — so the link names the series.
   */
  function natureLink(nature: Nature, label: string) {
    return seriesLink(
      active.value.filter(r => (r.nature ?? null) === nature),
      `Charges actives · ${label}`
    )
  }

  /**
   * The names dismissed series had on screen. The server names a dismissal
   * nobody renamed by its merchant key, in lower case and sorted words;
   * that is all there is after a reload, given a capital at least.
   */
  const shownNames = new Map<string, string>()
  const subscriptionName = (s: SubscriptionSummaryDto): string =>
    shownNames.get(s.id) ?? s.name.charAt(0).toUpperCase() + s.name.slice(1)

  async function decide(
    row: RecurrenceDto,
    decision: 'CONFIRMED' | 'DISMISSED'
  ): Promise<boolean> {
    if (busyKey.value) return false
    busyKey.value = rowKey(row)
    try {
      const known = new Set(dismissed.value.map(s => s.id))
      const answer = await api.setRecurrenceDecision({
        merchantKey: row.merchantKey,
        amountBucket: row.amountBucket,
        decision,
      })
      const added = answer.dismissed.filter(s => !known.has(s.id))
      if (decision === 'DISMISSED' && added.length === 1) {
        for (const s of added) shownNames.set(s.id, row.name)
      }
      list.value = answer
      toast.success(
        decision === 'DISMISSED'
          ? `« ${row.name} » écarté des récurrences`
          : `« ${row.name} » confirmé et compté dans le total`
      )
      return true
    } catch {
      toast.error("La décision n'a pas pu être enregistrée. Réessayez.")
      return false
    } finally {
      busyKey.value = null
    }
  }

  /**
   * The series about to be dismissed: a dismissal hides it until it is
   * restored from « Écartées », and restoring does not bring a name given
   * by hand back — so it asks first.
   */
  const dismissing = ref<RecurrenceDto | null>(null)

  async function confirmDismiss(): Promise<void> {
    const row = dismissing.value
    if (!row) return
    // A failure leaves the question open, to answer it again.
    if (await decide(row, 'DISMISSED')) dismissing.value = null
  }

  /** The series whose name is being edited, by `rowKey`. */
  const editingKey = ref<string | null>(null)

  const rowRefs = new Map<string, InstanceType<typeof RecurrenceRow>>()
  function setRowRef(row: RecurrenceDto, el: unknown): void {
    if (el) {
      rowRefs.set(rowKey(row), el as InstanceType<typeof RecurrenceRow>)
    } else rowRefs.delete(rowKey(row))
  }

  function stopEditing(row: RecurrenceDto): void {
    editingKey.value = null
    void nextTick(() => rowRefs.get(rowKey(row))?.focusMenu())
  }

  async function rename(
    row: RecurrenceDto,
    name: string | null
  ): Promise<void> {
    if (busyKey.value) return
    busyKey.value = rowKey(row)
    try {
      list.value = await api.renameRecurrence({
        merchantKey: row.merchantKey,
        amountBucket: row.amountBucket,
        name,
      })
      stopEditing(row)
    } catch {
      toast.error("Le nom n'a pas pu être enregistré")
    } finally {
      busyKey.value = null
    }
  }

  /**
   * Take a dismissal back: the series returns as detection reads it, in
   * whichever tab it belongs to, which the message names.
   */
  async function restore(subscription: SubscriptionSummaryDto): Promise<void> {
    if (busyKey.value) return
    busyKey.value = subscription.id
    try {
      const known = new Set(list.value?.recurrences.map(rowKey))
      list.value = await api.deleteSubscription(subscription.id)
      const back = list.value.recurrences.find(r => !known.has(rowKey(r)))
      toast.success(
        back
          ? `« ${back.name} » rétabli dans « ${back.status === 'STOPPED' ? 'Terminés' : 'En cours'} »`
          : `« ${subscriptionName(subscription)} » n'est plus écarté`
      )
    } catch {
      toast.error("La récurrence n'a pas pu être rétablie. Réessayez.")
    } finally {
      busyKey.value = null
    }
  }

  /** Stop following a subscription no series answers any more. */
  async function unfollow(subscription: SubscriptionSummaryDto): Promise<void> {
    if (busyKey.value) return
    busyKey.value = subscription.id
    try {
      list.value = await api.deleteSubscription(subscription.id)
      toast.success(`« ${subscriptionName(subscription)} » n'est plus suivi`)
    } catch {
      toast.error("L'abonnement n'a pas pu être retiré. Réessayez.")
    } finally {
      busyKey.value = null
    }
  }

  onMounted(async () => {
    await load()
    if (!returnTo) return
    await nextTick()
    window.scrollTo({ top: returnTo })
  })
</script>

<template>
  <PageShell>
    <PageHeader
      title="Récurrences"
      subtitle="Abonnements et charges qui reviennent seules, lus dans vos dépenses."
    />

    <div v-if="loading" class="space-y-4" data-testid="recurrences-loading">
      <SkeletonBlock class="h-24 rounded-xl" />
      <SkeletonBlock :lines="6" />
    </div>

    <InlineAlert
      v-else-if="failed"
      data-testid="recurrences-error"
      retry-label="Réessayer"
      @retry="load"
    >
      Les récurrences n'ont pas pu être chargées.
    </InlineAlert>

    <template v-else-if="list">
      <BaseCard class="mb-6" data-testid="recurrences-total">
        <div class="sm:flex sm:items-start sm:justify-between sm:gap-8">
          <div>
            <p class="text-sm text-gray-500 dark:text-gray-400">
              {{ active.length }}
              {{ plural(active.length, 'charge') }} en cours
            </p>
            <p
              class="mt-1 text-3xl font-semibold tabular-nums text-gray-900 dark:text-gray-100"
            >
              {{ formatCurrency(list.monthlyTotal) }}
              <span
                class="text-base font-normal text-gray-500 dark:text-gray-400"
                >/ mois</span
              >
            </p>
            <p
              v-if="list.monthlyTotal > 0"
              class="text-sm tabular-nums text-gray-600 dark:text-gray-400"
              data-testid="recurrences-yearly"
            >
              soit {{ formatEuros(list.monthlyTotal * 12) }} par an
            </p>
            <TransactionsLink
              v-if="seriesLink(active, 'Charges actives')"
              :to="seriesLink(active, 'Charges actives')!"
              subject="toutes les charges actives"
              class="mt-1"
              data-testid="recurrences-total-link"
            >
              Voir les transactions
            </TransactionsLink>
            <p
              v-if="list.monthlyTotal > 0"
              class="mt-2 flex flex-wrap items-center gap-x-1 text-xs text-gray-500 dark:text-gray-400"
            >
              <template
                v-for="(part, index) in [
                  {
                    key: 'essential',
                    nature: 'ESSENTIAL' as Nature,
                    label: 'Essentiel',
                    amount: list.byNature.essential,
                  },
                  {
                    key: 'pleasure',
                    nature: 'PLEASURE' as Nature,
                    label: 'Plaisir',
                    amount: list.byNature.pleasure,
                  },
                  {
                    key: 'unclassified',
                    nature: null as Nature,
                    label: 'Non classé',
                    amount: list.byNature.unclassified,
                  },
                ].filter(p => p.key !== 'unclassified' || p.amount > 0)"
                :key="part.key"
              >
                <span v-if="index > 0" aria-hidden="true">·</span>
                <span class="inline-flex items-center">
                  {{ part.label }} {{ formatCurrency(part.amount) }}
                  <TransactionsLink
                    v-if="natureLink(part.nature, part.label)"
                    :to="natureLink(part.nature, part.label)!"
                    :subject="`Charges actives · ${part.label}`"
                    icon-only
                    class="-my-1 h-6 w-6"
                    :data-testid="`recurrences-nature-link-${part.key}`"
                  />
                </span>
              </template>
            </p>
          </div>
          <dl
            v-if="
              next.length > 0 ||
              changes.appeared.length > 0 ||
              changes.ended.length > 0
            "
            class="mt-4 space-y-3 border-t border-gray-100 pt-4 text-sm sm:mt-0 sm:w-72 sm:shrink-0 sm:border-t-0 sm:pt-0 dark:border-slate-800"
          >
            <div v-if="next[0]" data-testid="recurrences-next">
              <dt class="text-xs text-gray-500 dark:text-gray-400">
                Prochain prélèvement attendu
              </dt>
              <dd class="text-gray-900 dark:text-gray-100">
                {{ nameList(next, 1) }}, vers le
                {{ formatMediumDate(dayOf(next[0].nextExpected)) }}
              </dd>
            </div>
            <div
              v-if="changes.appeared.length > 0"
              data-testid="recurrences-appeared"
            >
              <dt class="text-xs text-gray-500 dark:text-gray-400">
                Apparues depuis {{ CHANGE_MONTHS }} mois
              </dt>
              <dd class="break-words text-gray-900 dark:text-gray-100">
                {{ nameList(changes.appeared) }}
              </dd>
            </div>
            <div v-if="changes.ended.length > 0" data-testid="recurrences-gone">
              <dt class="text-xs text-gray-500 dark:text-gray-400">
                Arrêtées depuis {{ CHANGE_MONTHS }} mois
              </dt>
              <dd class="break-words text-gray-900 dark:text-gray-100">
                {{ nameList(changes.ended) }}
              </dd>
            </div>
          </dl>
        </div>
        <BaseButton
          v-if="candidates.length > 0"
          variant="tinted"
          size="sm"
          class="mt-4"
          data-testid="show-candidates"
          @click="showCandidates"
        >
          {{ candidates.length }}
          {{ plural(candidates.length, 'charge') }} à confirmer
        </BaseButton>
      </BaseCard>

      <EmptyState
        v-if="
          list.recurrences.length === 0 &&
          dismissed.length === 0 &&
          orphans.length === 0
        "
        title="Aucune charge récurrente détectée"
        description="Une charge apparaît ici dès qu'elle revient trois fois au même montant et au même rythme. Vous pouvez aussi en suivre une vous-même : dans Transactions, ouvrez les actions d'une dépense et choisissez « Suivre comme abonnement »."
      >
        <template #action>
          <TransactionsLink :to="{ path: '/transactions' }" size="md">
            Ouvrir Transactions
          </TransactionsLink>
        </template>
      </EmptyState>

      <template v-else>
        <SegmentedControl
          v-model="tab"
          class="mb-4"
          label="Abonnements"
          semantics="tablist"
          :options="
            tabs.map(t => ({
              value: t.key,
              label: `${t.label} (${t.count})`,
              testId: `tab-${t.key}`,
              id: TAB_IDS[t.key].tab,
              controls: TAB_IDS[t.key].panel,
            }))
          "
        />

        <div
          v-if="tab === 'current'"
          :id="TAB_IDS.current.panel"
          role="tabpanel"
          :aria-labelledby="TAB_IDS.current.tab"
        >
          <div
            v-if="active.length > 0"
            class="mb-3 flex items-center justify-end gap-2"
          >
            <label
              for="recurrences-sort"
              class="text-xs text-gray-500 dark:text-gray-400"
              >Affichage</label
            >
            <select
              id="recurrences-sort"
              v-model="sortBy"
              data-testid="recurrences-sort"
              class="min-h-[44px] rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm sm:min-h-0 dark:border-slate-600 dark:bg-slate-900 dark:text-gray-100"
            >
              <option value="category">Grouper par catégorie</option>
              <option value="amount">Trier par montant</option>
              <option value="next">Trier par prochaine date</option>
              <option value="age">Trier par ancienneté</option>
            </select>
          </div>

          <BaseCard
            v-for="group in activeGroups"
            :key="group.key"
            as="section"
            padding="none"
            class="mb-4"
            data-testid="recurrence-group"
          >
            <header
              v-if="group.title"
              class="flex items-center justify-between border-b border-gray-100 px-4 py-2 dark:border-slate-800"
            >
              <h2
                class="text-sm font-semibold text-gray-800 dark:text-gray-200"
              >
                <span v-if="group.icon" class="mr-1">{{ group.icon }}</span>
                {{ group.title }}
              </h2>
              <span
                class="inline-flex shrink-0 items-center gap-1 text-sm whitespace-nowrap tabular-nums text-gray-600 dark:text-gray-400"
              >
                {{ formatCurrency(group.monthlyTotal) }} / mois
                <TransactionsLink
                  v-if="
                    seriesLink(group.rows, `Charges actives · ${group.title}`)
                  "
                  :to="
                    seriesLink(group.rows, `Charges actives · ${group.title}`)!
                  "
                  :subject="`Charges actives · ${group.title}`"
                  icon-only
                  class="-my-1 h-6 w-6"
                  :data-testid="`recurrence-group-link-${group.key}`"
                />
              </span>
            </header>
            <ul class="divide-y divide-gray-100 dark:divide-slate-800">
              <RecurrenceRow
                v-for="row in group.rows"
                :key="row.id"
                :ref="el => setRowRef(row, el)"
                :row="row"
                :editing="editingKey === rowKey(row)"
                :busy="busyKey !== null"
                data-testid="recurrence-row"
                @open="openTransactions(row)"
                @edit="editingKey = rowKey(row)"
                @rename="name => rename(row, name)"
                @cancel-edit="stopEditing(row)"
                @dismiss="dismissing = row"
              >
                <template #amount>
                  {{ formatCurrency(row.amount) }}
                  <span
                    class="text-xs font-normal text-gray-500 dark:text-gray-400"
                    >/ {{ PERIOD_UNITS[row.period] }}</span
                  >
                </template>
                <!-- What it weighs over the horizon its rhythm hides. -->
                <span
                  class="float-right ml-3 tabular-nums"
                  data-testid="recurrence-equivalent"
                >
                  soit
                  {{
                    row.period === 'MONTHLY'
                      ? `${formatEuros(row.monthlyEquivalent * 12)} / an`
                      : `${formatCurrency(row.monthlyEquivalent)} / mois`
                  }}
                </span>
                <p>
                  {{
                    row.subcategoryName ?? row.categoryName ?? 'Sans catégorie'
                  }}
                </p>
                <p>
                  {{ isLate(row) ? 'Attendu depuis le' : 'Prochain vers le' }}
                  {{ formatMediumDate(dayOf(row.nextExpected)) }}
                </p>
                <p>
                  Depuis {{ formatMonthInline(row.firstDate) }} ·
                  {{ formatCurrency(row.totalPaid) }} en
                  {{ payments(row) }}
                </p>
                <p v-if="bankLabel(row)" class="break-words">
                  Libellé : {{ bankLabel(row) }}
                </p>
              </RecurrenceRow>
            </ul>
          </BaseCard>

          <section
            v-if="candidates.length > 0"
            ref="candidatesSection"
            tabindex="-1"
            class="mb-4 rounded-xl border border-dashed border-gray-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
            data-testid="recurrence-candidates"
          >
            <h2 class="text-sm font-semibold text-gray-800 dark:text-gray-200">
              À confirmer
            </h2>
            <p class="mb-2 text-xs text-gray-500 dark:text-gray-400">
              Vues deux fois seulement : confirmez celles qui sont des
              abonnements, elles compteront tout de suite.
            </p>
            <ul class="divide-y divide-gray-100 dark:divide-slate-800">
              <li
                v-for="row in candidates"
                :key="row.id"
                class="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between"
                data-testid="candidate-row"
              >
                <button
                  type="button"
                  class="min-w-0 flex-1 text-left"
                  @click="openTransactions(row)"
                >
                  <span class="flex min-w-0 items-center gap-1.5">
                    <span
                      class="truncate text-sm font-medium text-gray-900 dark:text-gray-100"
                      >{{ row.name }}</span
                    >
                    <DivisorBadge :divisor="row.divisor" />
                  </span>
                  <span class="text-xs text-gray-500 dark:text-gray-400">
                    {{ formatCurrency(row.amount) }}
                    {{ PERIOD_LABELS[row.period] }} · {{ payments(row) }}, le
                    dernier le {{ formatMediumDate(dayOf(row.lastDate)) }}
                  </span>
                </button>
                <div class="flex gap-2">
                  <BaseButton
                    size="sm"
                    :disabled="busyKey !== null"
                    data-testid="confirm-recurrence"
                    @click="decide(row, 'CONFIRMED')"
                  >
                    Confirmer
                  </BaseButton>
                  <BaseButton
                    size="sm"
                    variant="secondary"
                    :disabled="busyKey !== null"
                    :aria-label="`Écarter ${row.name} : ce n'est pas un abonnement`"
                    data-testid="dismiss-recurrence"
                    @click="dismissing = row"
                  >
                    Écarter
                  </BaseButton>
                </div>
              </li>
            </ul>
          </section>
        </div>

        <div
          v-else
          :id="TAB_IDS.ended.panel"
          role="tabpanel"
          :aria-labelledby="TAB_IDS.ended.tab"
        >
          <BaseCard
            v-if="stopped.length === 0"
            class="text-center text-sm text-gray-500 dark:text-gray-400"
            data-testid="ended-empty"
          >
            Aucun abonnement terminé.
          </BaseCard>
          <BaseCard
            v-else
            as="section"
            padding="none"
            class="mb-4"
            data-testid="recurrence-ended"
          >
            <header
              class="flex items-center justify-between border-b border-gray-100 px-4 py-2 text-sm dark:border-slate-800"
            >
              <span class="text-gray-600 dark:text-gray-400">
                {{ stopped.length }}
                {{
                  stopped.length > 1 ? 'charges terminées' : 'charge terminée'
                }}
              </span>
              <span
                class="inline-flex items-center gap-1 tabular-nums text-gray-600 dark:text-gray-400"
              >
                {{ formatCurrency(stoppedTotal) }} payés au total
                <TransactionsLink
                  v-if="seriesLink(stopped, 'Charges terminées')"
                  :to="seriesLink(stopped, 'Charges terminées')!"
                  subject="Charges terminées"
                  icon-only
                  class="-my-1 h-6 w-6"
                  data-testid="recurrences-ended-link"
                />
              </span>
            </header>
            <ul class="divide-y divide-gray-100 dark:divide-slate-800">
              <RecurrenceRow
                v-for="row in stopped"
                :key="row.id"
                :ref="el => setRowRef(row, el)"
                :row="row"
                :editing="editingKey === rowKey(row)"
                :busy="busyKey !== null"
                data-testid="ended-row"
                @open="openTransactions(row)"
                @edit="editingKey = rowKey(row)"
                @rename="name => rename(row, name)"
                @cancel-edit="stopEditing(row)"
                @dismiss="dismissing = row"
              >
                <template #amount>
                  {{ formatCurrency(row.totalPaid) }}
                  <span
                    class="text-xs font-normal text-gray-500 dark:text-gray-400"
                    >en {{ payments(row) }}</span
                  >
                </template>
                <p>
                  {{
                    row.subcategoryName ?? row.categoryName ?? 'Sans catégorie'
                  }}
                </p>
                <p>
                  {{ formatMonthInline(row.firstDate) }} →
                  {{ formatMonthInline(row.lastDate) }} ·
                  {{ formatDuration(row) }} · dernier montant
                  {{ formatCurrency(row.amount) }}
                  {{ PERIOD_LABELS[row.period] }}
                </p>
                <p v-if="bankLabel(row)" class="break-words">
                  Libellé : {{ bankLabel(row) }}
                </p>
              </RecurrenceRow>
            </ul>
          </BaseCard>
        </div>

        <BaseCard
          v-if="dismissed.length > 0"
          padding="sm"
          class="mb-4"
          data-testid="recurrence-dismissed"
        >
          <h2 class="text-sm font-semibold text-gray-800 dark:text-gray-200">
            Écartées ({{ dismissed.length }})
          </h2>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            Vous avez dit que ce ne sont pas des abonnements : elles ne comptent
            plus dans vos charges.
          </p>
          <ul class="mt-2 divide-y divide-gray-100 dark:divide-slate-800">
            <li
              v-for="subscription in dismissed"
              :key="subscription.id"
              class="flex items-center justify-between gap-2 py-2 text-sm"
            >
              <span
                class="min-w-0 break-words text-gray-700 dark:text-gray-300"
              >
                {{ subscriptionName(subscription) }}
              </span>
              <BaseButton
                size="sm"
                variant="tinted"
                :disabled="busyKey !== null"
                data-testid="restore-recurrence"
                @click="restore(subscription)"
              >
                Rétablir
              </BaseButton>
            </li>
          </ul>
        </BaseCard>

        <section
          v-if="orphans.length > 0"
          class="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-900/20"
          data-testid="recurrence-orphans"
        >
          <h2 class="text-sm font-semibold text-amber-900 dark:text-amber-200">
            Suivis sans paiement retrouvé ({{ orphans.length }})
          </h2>
          <p class="mb-2 text-xs text-amber-800 dark:text-amber-300">
            Vous suivez ces abonnements, mais aucune dépense ne leur correspond
            plus : leurs transactions ont peut-être été supprimées ou
            reclassées. Vous pouvez cesser de les suivre.
          </p>
          <ul class="divide-y divide-amber-100 dark:divide-amber-800/50">
            <li
              v-for="subscription in orphans"
              :key="subscription.id"
              class="flex items-center justify-between gap-2 py-2 text-sm"
            >
              <span
                class="min-w-0 break-words text-gray-800 dark:text-gray-200"
              >
                {{ subscriptionName(subscription) }}
              </span>
              <BaseButton
                size="sm"
                variant="secondary"
                :disabled="busyKey !== null"
                data-testid="forget-orphan"
                @click="unfollow(subscription)"
              >
                Ne plus suivre
              </BaseButton>
            </li>
          </ul>
        </section>

        <p
          class="text-xs text-gray-500 dark:text-gray-400"
          data-testid="recurrences-help"
        >
          Une charge manque ? Dans
          <TransactionsLink :to="{ path: '/transactions' }"
            >Transactions</TransactionsLink
          >, ouvrez les actions d'une de ses dépenses et choisissez « Suivre
          comme abonnement ». Une ligne est une simple habitude d'achat, des
          courses par exemple ? Son menu « … » permet de l'écarter.
        </p>
      </template>
    </template>

    <ConfirmDialog
      :open="dismissing !== null"
      title="Écarter cette récurrence ?"
      confirm-label="Écarter"
      cancel-label="Conserver"
      :loading="busyKey !== null"
      @confirm="confirmDismiss"
      @cancel="dismissing = null"
    >
      <span class="font-medium text-gray-900 dark:text-gray-100"
        >« {{ dismissing?.name }} »</span
      >
      ({{ dismissing ? payments(dismissing) : '' }}) sortira de vos récurrences
      et ne comptera plus dans vos charges. Vos transactions ne changent pas, et
      la liste « Écartées » permet de la rétablir<template
        v-if="dismissing?.named"
        >, sans le nom que vous lui avez donné</template
      >.
    </ConfirmDialog>
  </PageShell>
</template>
