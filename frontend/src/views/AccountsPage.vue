<script setup lang="ts">
  /**
   * Les comptes, groupés par ce qui les alimente.
   *
   * C'est la source qui décide de la fraîcheur des données, donc la page
   * s'organise par source : une carte par banque connectée (état du
   * consentement, dernière synchro, bouton), une carte pour les comptes
   * alimentés à la main (import CSV). Un compte se consulte en cliquant —
   * la liste des transactions sait déjà se filtrer par compte via l'URL.
   *
   * Consulter se passe ici ; configurer (type, diviseur, liaison,
   * suppression, credentials) reste dans Réglages → Comptes.
   */
  import { computed, onMounted, ref } from 'vue'
  import { api } from '@/lib/api'
  import type { BankConnectionDto, SyncOutcomeDto } from '@/lib/api'
  import { useAccountsStore } from '@/stores/accounts'
  import { useToast } from '@/composables/useToast'
  import {
    formatCurrency,
    formatDate,
    formatDateTime as formatDateTimeShared,
  } from '@/lib/formatters'
  import PageShell from '@/components/ui/PageShell.vue'
  import PageHeader from '@/components/ui/PageHeader.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import SkeletonBlock from '@/components/ui/SkeletonBlock.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import IconChevronRight from '@/components/icons/IconChevronRight.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'
  import { transactionsLink } from '@/lib/transactionsLink'
  import SyncRunSummary from '@/components/settings/SyncRunSummary.vue'
  import { useLastSyncRuns } from '@/composables/useLastSyncRuns'
  import {
    bankSyncError,
    bankSyncMessage,
    isFreshlyRead,
    readsSomething,
    syncOutcomeLabel,
  } from '@/lib/bankSyncMessages'

  const accountsStore = useAccountsStore()
  const toast = useToast()

  const configured = ref(false)
  /**
   * The bank side could not be read. Distinct from `configured`: a failed
   * request says nothing about whether a bank is connected, and must never
   * read as "Aucune banque connectée".
   */
  const banksFailed = ref(false)
  const isRetrying = ref(false)
  const connections = ref<BankConnectionDto[]>([])
  const latestImportDate = ref<string | null>(null)
  const isLoading = ref(true)

  /** Connexion en cours de synchronisation (une seule à la fois). */
  const syncing = ref<string | null>(null)
  const isSyncingAll = ref(false)
  /** Le dernier résultat de synchro, affiché sur la carte concernée. */
  const outcomeById = ref<Map<string, SyncOutcomeDto>>(new Map())
  /** Ce que la dernière synchro a rapporté, la nocturne comprise. */
  const { lastRuns, loadLastRuns } = useLastSyncRuns()

  // ── Groupement : quel compte vit sous quelle banque ───────────────────────
  /** Les comptes locaux liés à cette connexion, dans l'ordre du store. */
  function linkedAccountsOf(connection: BankConnectionDto) {
    const ids = new Set(
      connection.accounts
        .map(a => a.accountId)
        .filter((id): id is string => id !== null)
    )
    return accountsStore.sortedAccounts.filter(a => ids.has(a.id))
  }

  const linkedAccountIds = computed(
    () =>
      new Set(
        connections.value
          .flatMap(c => c.accounts)
          .map(a => a.accountId)
          .filter((id): id is string => id !== null)
      )
  )
  const manualAccounts = computed(() =>
    accountsStore.sortedAccounts.filter(a => !linkedAccountIds.value.has(a.id))
  )

  /**
   * Le solde par compte local, tiré des liens bancaires. Uniquement pour
   * les comptes synchronisés : un compte CSV n'a pas de solde fiable, et
   * l'afficher vide le dirait mieux qu'un zéro trompeur.
   */
  const balanceByAccountId = computed(() => {
    const map = new Map<
      string,
      { amount: number; currency: string | null; at: string | null }
    >()
    for (const connection of connections.value) {
      for (const discovered of connection.accounts) {
        if (discovered.accountId && discovered.balance) {
          map.set(discovered.accountId, discovered.balance)
        }
      }
    }
    return map
  })

  function formatBalanceDate(value: string | null): string | null {
    return value ? formatDate(value, 'medium') : null
  }

  // ── État par connexion, dérivé de ce que la policy backend a déjà décidé ──
  type BadgeTone = 'ok' | 'warn' | 'danger'
  function badgeOf(connection: BankConnectionDto): {
    tone: BadgeTone
    label: string
  } {
    if (connection.action === 'reconnect') {
      return { tone: 'danger', label: 'Reconnexion requise' }
    }
    if (!readsSomething(connection)) {
      return { tone: 'warn', label: 'À terminer' }
    }
    const days = connection.daysUntilConsentExpires
    if (days !== null && days <= 14) {
      return {
        tone: 'warn',
        label:
          days > 0
            ? `Autorisation : encore ${days} j`
            : 'Autorisation : dernier jour',
      }
    }
    if (isFreshlyRead(connection)) return { tone: 'ok', label: 'À jour' }
    if (connection.action === 'skip') {
      return { tone: 'warn', label: 'En attente' }
    }
    return { tone: 'ok', label: 'Active' }
  }

  const BADGE_CLASSES: Record<BadgeTone, string> = {
    ok: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
    warn: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    danger: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  }

  const fetchableConnections = computed(() =>
    connections.value.filter(c => c.action === 'fetch' && readsSomething(c))
  )

  // ── Logos ─────────────────────────────────────────────────────────────────
  // Un GET /aspsps par pays présent dans les connexions (un seul en
  // pratique). Absent ou en échec : l'initiale de la banque tient la tuile.
  const logoByBankName = ref<Map<string, string>>(new Map())

  async function loadLogos(): Promise<void> {
    const countries = [...new Set(connections.value.map(c => c.aspspCountry))]
    const lists = await Promise.allSettled(
      countries.map(country => api.getBanks(country))
    )
    const map = new Map<string, string>()
    for (const list of lists) {
      if (list.status !== 'fulfilled') continue
      for (const bank of list.value) {
        if (bank.logo) map.set(bank.name, bank.logo)
      }
    }
    logoByBankName.value = map
  }

  /**
   * Redimensionné via le suffixe Uploadcare — `preview`, pas `resize` : les
   * logos ont des ratios quelconques et `resize` les écrase dans la boîte.
   */
  function logoUrl(aspspName: string): string | null {
    const logo = logoByBankName.value.get(aspspName)
    return logo ? `${logo}-/preview/96x96/` : null
  }

  // ── Formats ───────────────────────────────────────────────────────────────
  function formatDateTime(value: string | null): string | null {
    return value ? formatDateTimeShared(value) : null
  }

  function formatLongDate(value: string | null): string | null {
    return value ? formatDate(value, 'long') : null
  }

  // ── Actions ───────────────────────────────────────────────────────────────
  async function refresh(): Promise<void> {
    // Both at once: the status only decides whether the list is shown.
    // Without a configured application there is nothing to synchronise,
    // so connections left over from removed credentials stay out of sight.
    const [status, list] = await Promise.allSettled([
      api.getBankSyncStatus(),
      api.getBankConnections(),
    ])
    if (status.status === 'rejected') {
      // Keep what was on screen: a refresh that fails is not a disconnect.
      banksFailed.value = true
      return
    }
    configured.value = status.value.configured
    if (!configured.value) {
      banksFailed.value = false
      connections.value = []
      return
    }
    if (list.status === 'rejected') {
      banksFailed.value = true
      return
    }
    banksFailed.value = false
    connections.value = list.value
  }

  /** Both halves of the page again, after a failed load. */
  async function retry(): Promise<void> {
    isRetrying.value = true
    try {
      await Promise.allSettled([refresh(), accountsStore.load()])
      void loadLogos()
    } finally {
      isRetrying.value = false
    }
  }

  const loadFailed = computed(
    () => banksFailed.value || accountsStore.error !== null
  )

  async function synchronise(connection: BankConnectionDto): Promise<boolean> {
    syncing.value = connection.id
    try {
      const outcome = await api.syncBankConnection(connection.id)
      outcomeById.value = new Map(outcomeById.value).set(connection.id, outcome)
      return true
    } catch (err) {
      toast.error(
        `${connection.aspspName} : ${bankSyncError(err, 'synchronisation impossible')}`
      )
      return false
    } finally {
      syncing.value = null
    }
  }

  async function synchroniseOne(connection: BankConnectionDto): Promise<void> {
    const ok = await synchronise(connection)
    if (ok) {
      const outcome = outcomeById.value.get(connection.id)
      if (outcome) toast.success(syncOutcomeLabel(outcome))
      await Promise.all([refresh(), loadLastRuns()])
    } else {
      // Le refus a pu changer l'état : autorisation expirée, quota atteint.
      await refresh()
    }
  }

  /**
   * Toutes les banques synchronisables, l'une après l'autre. Séquentiel
   * exprès : le quota est par banque et la progression se lit carte par
   * carte. Une banque qui échoue n'arrête pas les suivantes ; celles que la
   * policy a mises en attente ne sont jamais forcées.
   */
  async function synchroniseAll(): Promise<void> {
    isSyncingAll.value = true
    let banks = 0
    let inserted = 0
    try {
      for (const connection of fetchableConnections.value) {
        const ok = await synchronise(connection)
        if (ok) {
          banks += 1
          inserted += outcomeById.value.get(connection.id)?.inserted ?? 0
        }
      }
      if (banks > 0) {
        toast.success(
          `${banks > 1 ? `${banks} banques synchronisées` : '1 banque synchronisée'} : ${syncOutcomeLabel({ inserted, claimed: 0 }).toLowerCase()}`
        )
      }
      await Promise.all([refresh(), loadLastRuns()])
    } finally {
      isSyncingAll.value = false
    }
  }

  /**
   * Repasser par l'autorisation de la banque, comme à la première connexion.
   * Un seul départ à la fois : deux clics ouvraient deux autorisations.
   */
  const reconnecting = ref<string | null>(null)

  async function reconnect(connection: BankConnectionDto): Promise<void> {
    if (reconnecting.value) return
    reconnecting.value = connection.id
    try {
      const { url } = await api.startBankAuthorization({
        aspspName: connection.aspspName,
        redirectUrl: `${window.location.origin}/bank-callback`,
      })
      window.location.href = url
    } catch (err) {
      toast.error(bankSyncError(err, 'Reconnexion impossible'))
      reconnecting.value = null
    }
  }

  onMounted(async () => {
    const [, importDate] = await Promise.allSettled([
      refresh(),
      api.getLatestImportDate(),
      accountsStore.load(),
    ])
    if (importDate.status === 'fulfilled') {
      latestImportDate.value = importDate.value.date
    }
    isLoading.value = false
    // Après le rendu : la page n'attend ni les logos, ni les synchros passées.
    if (connections.value.length > 0) {
      void loadLogos()
      void loadLastRuns()
    }
  })
</script>

<template>
  <PageShell>
    <PageHeader
      title="Comptes"
      subtitle="Vos comptes, groupés par ce qui les alimente"
    >
      <template #actions>
        <BaseButton
          v-if="fetchableConnections.length > 0"
          data-testid="sync-all-button"
          class="flex-1 sm:flex-none"
          :loading="isSyncingAll"
          :disabled="syncing !== null && !isSyncingAll"
          @click="synchroniseAll"
        >
          {{ isSyncingAll ? 'Synchronisation…' : 'Tout synchroniser' }}
        </BaseButton>
        <!-- Only once a bank side exists: before that, the empty state
             below carries the same call, and one is enough. -->
        <BaseButton
          v-if="configured"
          to="/settings/accounts"
          variant="secondary"
          class="flex-1 sm:flex-none"
          data-testid="connect-bank-header"
        >
          Connecter une banque
        </BaseButton>
      </template>
    </PageHeader>

    <!-- Loading: the page's own shape -->
    <div v-if="isLoading" class="space-y-6" aria-busy="true">
      <SkeletonBlock class="h-40 rounded-xl" />
      <SkeletonBlock class="h-40 rounded-xl" />
    </div>

    <div v-else class="space-y-6">
      <!-- A failed load is said as such, with the way out -->
      <InlineAlert
        v-if="loadFailed"
        data-testid="accounts-load-error"
        retry-label="Réessayer"
        retry-test-id="accounts-retry"
        :retrying="isRetrying"
        @retry="retry"
      >
        <template v-if="banksFailed"
          >Vos connexions bancaires n'ont pas pu être chargées.</template
        >
        <template v-else>Vos comptes n'ont pas pu être chargés.</template>
        Ce qui s'affiche peut être incomplet.
      </InlineAlert>

      <!-- One card per bank connection -->
      <BaseCard
        v-for="connection in connections"
        :key="connection.id"
        :data-testid="`connection-${connection.id}`"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex min-w-0 items-start gap-3">
            <!-- Fond blanc même en sombre : les logos de banque sont
                   dessinés pour un fond clair. -->
            <div
              class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-1 ring-1 ring-gray-200 dark:ring-slate-600"
              data-testid="bank-logo-tile"
            >
              <img
                v-if="logoUrl(connection.aspspName)"
                :src="logoUrl(connection.aspspName)!"
                :alt="`Logo ${connection.aspspName}`"
                class="h-full w-full object-contain"
              />
              <span
                v-else
                aria-hidden="true"
                class="text-sm font-semibold text-gray-400"
              >
                {{ connection.aspspName.charAt(0).toUpperCase() }}
              </span>
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h2
                  class="text-lg font-semibold text-gray-900 dark:text-gray-100"
                >
                  {{ connection.aspspName }}
                </h2>
                <span
                  class="rounded-full px-2 py-0.5 text-[11px] font-medium"
                  :class="BADGE_CLASSES[badgeOf(connection).tone]"
                  data-testid="connection-badge"
                >
                  {{ badgeOf(connection).label }}
                </span>
              </div>
              <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
                <template v-if="connection.lastSyncAt">
                  Dernière synchro :
                  {{ formatDateTime(connection.lastSyncAt) }}
                </template>
                <template v-else>Jamais synchronisée</template>
              </p>
              <!-- Ce que la dernière synchro (souvent la nocturne, qui n'a
                   pas d'écran) a laissé comme message d'échec. Un succès
                   l'efface. -->
              <p
                v-if="connection.lastSyncError"
                data-testid="sync-error"
                class="mt-1 text-xs text-red-600 dark:text-red-400"
              >
                Dernière synchronisation en échec<template
                  v-if="connection.lastSyncErrorAt"
                >
                  le
                  {{ formatDateTime(connection.lastSyncErrorAt) }}</template
                >
                : {{ bankSyncMessage(connection.lastSyncError) }}
              </p>
              <!-- La raison de la policy, jamais tue : quota, intervalle,
                   demande de la banque. -->
              <p
                v-if="connection.action === 'skip'"
                class="mt-1 text-xs"
                :class="
                  isFreshlyRead(connection)
                    ? 'text-gray-500 dark:text-gray-400'
                    : 'text-amber-700 dark:text-amber-400'
                "
                data-testid="skip-reason"
              >
                {{ bankSyncMessage(connection.reason) }}
              </p>
              <SyncRunSummary
                :outcome="outcomeById.get(connection.id)"
                :last="lastRuns.get(connection.aspspName)"
              />
            </div>
          </div>

          <!-- Rien n'est lu : synchroniser serait refusé. On finit d'abord. -->
          <BaseButton
            v-if="
              connection.action !== 'reconnect' && !readsSomething(connection)
            "
            to="/settings/accounts"
            size="sm"
            data-testid="choose-accounts-button"
          >
            Choisir les comptes à lire
          </BaseButton>
          <BaseButton
            v-else-if="connection.action === 'fetch'"
            variant="secondary"
            size="sm"
            data-testid="sync-one-button"
            :loading="syncing === connection.id"
            :disabled="
              isSyncingAll || (syncing !== null && syncing !== connection.id)
            "
            @click="synchroniseOne(connection)"
          >
            Synchroniser
          </BaseButton>
          <BaseButton
            v-else-if="connection.action === 'reconnect'"
            variant="danger-outline"
            size="sm"
            data-testid="reconnect-button"
            :loading="reconnecting === connection.id"
            :disabled="reconnecting !== null"
            @click="reconnect(connection)"
          >
            Reconnecter
          </BaseButton>
        </div>

        <!-- Les comptes de cette banque : un clic mène à leurs transactions -->
        <ul
          v-if="linkedAccountsOf(connection).length > 0"
          class="mt-4 divide-y divide-gray-100 border-t border-gray-100 dark:divide-slate-800 dark:border-slate-800"
        >
          <li v-for="account in linkedAccountsOf(connection)" :key="account.id">
            <RouterLink
              :to="transactionsLink({ account: account.name })"
              class="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-gray-50 dark:hover:bg-slate-800/50"
            >
              <span
                class="truncate text-sm font-medium text-gray-900 dark:text-gray-100"
              >
                {{ account.name }}
              </span>
              <span class="flex shrink-0 items-center gap-3">
                <span
                  v-if="balanceByAccountId.get(account.id)"
                  :data-testid="`balance-${account.name}`"
                  class="text-right leading-tight"
                >
                  <span
                    class="block text-sm font-semibold tabular-nums"
                    :class="
                      balanceByAccountId.get(account.id)!.amount < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-gray-900 dark:text-gray-100'
                    "
                  >
                    {{
                      formatCurrency(balanceByAccountId.get(account.id)!.amount)
                    }}
                  </span>
                  <span
                    v-if="
                      formatBalanceDate(balanceByAccountId.get(account.id)!.at)
                    "
                    class="block text-[10px] text-gray-500 dark:text-gray-400"
                  >
                    au
                    {{
                      formatBalanceDate(balanceByAccountId.get(account.id)!.at)
                    }}
                  </span>
                </span>
                <IconChevronRight class="h-4 w-4 shrink-0 text-gray-400" />
              </span>
            </RouterLink>
          </li>
        </ul>
        <p
          v-else
          class="mt-4 border-t border-gray-100 pt-3 text-sm text-gray-500 dark:border-slate-800 dark:text-gray-400"
        >
          Aucun compte relié pour l'instant : rien n'arrive encore de cette
          banque.
        </p>
      </BaseCard>

      <!-- Bank sync not configured at all -->
      <BaseCard
        v-if="!configured && !banksFailed"
        padding="none"
        data-testid="no-bank-connected"
      >
        <EmptyState
          title="Aucune banque connectée"
          :description="
            accountsStore.sortedAccounts.length > 0
              ? 'Connectez votre banque pour recevoir vos transactions chaque nuit. La mise en place, à faire une seule fois, passe par une application Enable Banking à votre nom.'
              : 'Commencez par importer un export CSV ci-dessous : il crée vos comptes, auxquels votre banque pourra ensuite être reliée.'
          "
        >
          <template #action>
            <BaseButton
              to="/settings/accounts"
              :variant="
                accountsStore.sortedAccounts.length > 0
                  ? 'primary'
                  : 'secondary'
              "
              >Connecter une banque</BaseButton
            >
          </template>
        </EmptyState>
      </BaseCard>

      <!-- CSV / manual accounts -->
      <BaseCard data-testid="manual-accounts">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100">
              Comptes alimentés par import CSV
            </h2>
            <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
              <template v-if="latestImportDate">
                Dernière transaction importée :
                {{ formatLongDate(latestImportDate) }}
              </template>
              <template v-else>Aucun import pour l'instant.</template>
            </p>
          </div>
          <BaseButton
            to="/import"
            :variant="
              accountsStore.sortedAccounts.length > 0 ? 'secondary' : 'primary'
            "
            size="sm"
          >
            Importer un CSV
          </BaseButton>
        </div>

        <ul
          v-if="manualAccounts.length > 0"
          class="mt-4 divide-y divide-gray-100 border-t border-gray-100 dark:divide-slate-800 dark:border-slate-800"
        >
          <li v-for="account in manualAccounts" :key="account.id">
            <RouterLink
              :to="transactionsLink({ account: account.name })"
              class="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-gray-50 dark:hover:bg-slate-800/50"
            >
              <span
                class="truncate text-sm font-medium text-gray-900 dark:text-gray-100"
              >
                {{ account.name }}
              </span>
              <IconChevronRight class="h-4 w-4 shrink-0 text-gray-400" />
            </RouterLink>
          </li>
        </ul>
        <p
          v-else-if="accountsStore.error === null"
          class="mt-4 border-t border-gray-100 pt-3 text-sm text-gray-500 dark:border-slate-800 dark:text-gray-400"
        >
          Aucun compte ici. Un import CSV crée ceux qu'il contient.
        </p>
      </BaseCard>

      <!-- Where the rest lives -->
      <nav
        class="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm"
        aria-label="Pages liées aux comptes"
      >
        <RouterLink
          to="/bank-sync/history"
          class="inline-flex min-h-[44px] items-center font-medium text-primary-700 hover:underline sm:min-h-0 dark:text-primary-400"
        >
          Historique des synchronisations
        </RouterLink>
        <RouterLink
          to="/import/history"
          class="inline-flex min-h-[44px] items-center font-medium text-primary-700 hover:underline sm:min-h-0 dark:text-primary-400"
        >
          Historique des imports
        </RouterLink>
        <RouterLink
          to="/settings/accounts"
          class="inline-flex min-h-[44px] items-center font-medium text-primary-700 hover:underline sm:min-h-0 dark:text-primary-400"
        >
          Réglages des comptes
        </RouterLink>
      </nav>
    </div>
  </PageShell>
</template>
