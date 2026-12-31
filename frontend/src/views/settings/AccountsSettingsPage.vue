<script setup lang="ts">
  /**
   * Every account, wherever it comes from — one place instead of two.
   *
   * This used to be two tabs: "Comptes" for an account's own settings (name,
   * type, divisor, exclusions), "Banques" for which bank account feeds it and
   * whether to read from it. Both pages were already looking at the same
   * accounts — the bank tab only offered a bare dropdown of them — so managing
   * one meant visiting both. Here, an account linked to a bank shows its full
   * card grouped under the connection that reads it; an account no bank has
   * ever heard of shows the same card under "Comptes sans banque".
   *
   * Which account here a bank account corresponds to, and whether anything is
   * read from it, both start unanswered — an account arrives switched off,
   * because the alternative is a card account read beside the account it
   * settles onto, which counts every purchase twice.
   *
   * The synchronisation is a button, not a schedule. The server says what
   * pressing it would do right now, so a lapsed consent or an exhausted daily
   * quota is shown before it is met rather than as a failure afterwards.
   */
  import { computed, onMounted, ref } from 'vue'
  import { api } from '@/lib/api'
  import type {
    AccountDto,
    AccountType,
    BankConnectionDto,
    DiscoveredAccountDto,
    SyncOutcomeDto,
  } from '@/lib/api'
  import { useAccountsStore } from '@/stores/accounts'
  import { useToast } from '@/composables/useToast'
  import { useAsyncAction } from '@/composables/useAsyncAction'
  import SettingsCard from '@/components/settings/SettingsCard.vue'
  import AccountCard from '@/components/settings/AccountCard.vue'
  import BankAccountLink from '@/components/settings/BankAccountLink.vue'
  import DeleteBankAccountModal from '@/components/settings/DeleteBankAccountModal.vue'
  import ReassignAccountModal from '@/components/settings/ReassignAccountModal.vue'
  import type { PendingReassignment } from '@/components/settings/ReassignAccountModal.vue'
  import EnableBankingCredentialCard from '@/components/settings/EnableBankingCredentialCard.vue'
  import { formatDate } from '@/lib/formatters'
  import SyncRunSummary from '@/components/settings/SyncRunSummary.vue'
  import { useLastSyncRuns } from '@/composables/useLastSyncRuns'
  import {
    bankSyncError,
    bankSyncMessage,
    INACTIVE_APPLICATION,
    isInactiveApplication,
    readsSomething,
    syncOutcomeLabel,
  } from '@/lib/bankSyncMessages'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import StepIndicator from '@/components/ui/StepIndicator.vue'

  const accountsStore = useAccountsStore()
  const toast = useToast()

  const configured = ref<boolean | null>(null)
  const connections = ref<BankConnectionDto[]>([])
  const banks = ref<{ name: string; beta: boolean; logo: string | null }[]>([])
  /**
   * Why the bank list could not be read, in the server's words. Kept apart
   * from the page's own error: Enable Banking refuses the list until the
   * application is activated, which is where everyone stands right after
   * saving it — and the accounts, the application and its tutorial are
   * exactly what they need on screen then.
   */
  const banksError = ref<string | null>(null)
  const retryingBanks = ref(false)
  const chosenBank = ref('')
  const connecting = ref(false)
  const syncing = ref<string | null>(null)
  const savingLink = ref<string | null>(null)
  const needsReview = ref<
    { accountId: string; accountLabel: string; count: number }[]
  >([])

  const { isLoading, error, run } = useAsyncAction()

  /**
   * The bank onboarding, in three steps the page walks through: an Enable
   * Banking application, a bank connected, an account read. Which one is
   * next is read from the data, and once every step is behind, the trail
   * disappears and the accounts come first — the developer block, needed
   * once, folds to the bottom.
   */
  const ONBOARDING_STEPS = [
    'Application Enable Banking',
    'Connecter une banque',
    'Choisir les comptes à lire',
  ]
  const applicationInactive = computed(
    () => banksError.value !== null && isInactiveApplication(banksError.value)
  )
  const onboardingStep = computed<number | null>(() => {
    if (configured.value === null) return null
    if (!configured.value) return 1
    // Saved but not activated is still the first step: no bank list yet.
    if (connections.value.length === 0) return applicationInactive.value ? 1 : 2
    const anyIngested = connections.value.some(c =>
      c.accounts.some(a => a.isIngested)
    )
    return anyIngested ? null : 3
  })

  const isOnboarding = computed(() => onboardingStep.value !== null)

  /**
   * Two accounts whose names differ only by case, accents or spacing are
   * almost certainly one account twice: the duplicates notice is for them,
   * and for nobody else.
   */
  function normalizeName(name: string): string {
    return name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
  }
  const likelyDuplicates = computed(() => {
    const groups = new Map<string, string[]>()
    for (const account of accountsStore.sortedAccounts) {
      const key = normalizeName(account.name)
      groups.set(key, [...(groups.get(key) ?? []), account.name])
    }
    return [...groups.values()].filter(names => names.length > 1)
  })

  /**
   * One round of fetching, shared by the first load and every refresh.
   *
   * Independent requests go together: the account list and the sync status
   * have nothing to wait on each other for, and neither do the connections,
   * the review counts and the bank list once the status is known.
   */
  async function fetchAll(): Promise<void> {
    const [, status] = await Promise.all([
      accountsStore.load(),
      api.getBankSyncStatus(),
    ])
    configured.value = status.configured
    if (!status.configured) return
    const [freshConnections, freshNeedsReview] = await Promise.all([
      api.getBankConnections(),
      api.getBankSyncNeedsReview(),
      // Only once: the list is long and does not change between two loads.
      banks.value.length === 0 ? loadBanks() : Promise.resolve(),
    ])
    connections.value = freshConnections
    needsReview.value = freshNeedsReview
  }

  async function loadBanks(): Promise<void> {
    try {
      banks.value = await api.getBanks()
      banksError.value = null
    } catch (err) {
      banksError.value =
        err instanceof Error
          ? err.message
          : 'Impossible de charger la liste des banques'
    }
  }

  async function retryBanks(): Promise<void> {
    retryingBanks.value = true
    await loadBanks()
    retryingBanks.value = false
  }

  async function load(): Promise<void> {
    await run(fetchAll, 'Impossible de charger les comptes')
  }

  /**
   * Re-fetch without touching `isLoading` — after an action, the page keeps
   * showing what it has and the fresh data slides in, instead of the whole
   * content being torn down for a "Chargement…" flash.
   */
  async function refresh(): Promise<void> {
    try {
      await fetchAll()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Impossible de recharger'
      )
    }
  }

  onMounted(load)

  /** How many rows on this account are still waiting for the right one. */
  const needsReviewByAccount = computed(
    () => new Map(needsReview.value.map(r => [r.accountId, r.count]))
  )

  // ── Grouping: which account belongs under which bank, and which belongs to
  // none ────────────────────────────────────────────────────────────────────
  const accountById = computed(
    () => new Map(accountsStore.sortedAccounts.map(a => [a.id, a]))
  )
  const linkedAccountIds = computed(
    () =>
      new Set(
        connections.value
          .flatMap(c => c.accounts)
          .map(a => a.accountId)
          .filter((id): id is string => id !== null)
      )
  )
  const unlinkedAccounts = computed(() =>
    accountsStore.sortedAccounts.filter(a => !linkedAccountIds.value.has(a.id))
  )

  const accountNames = computed(() =>
    accountsStore.sortedAccounts.map(a => a.name)
  )

  /**
   * What a bank account can be matched with. One not identified yet is only
   * offered the accounts no other bank account has taken: the server refuses
   * the rest. An identified one keeps them all, its own included.
   */
  function optionsFor(discovered: DiscoveredAccountDto): AccountDto[] {
    return discovered.accountId
      ? accountsStore.sortedAccounts
      : unlinkedAccounts.value
  }

  // ── Expand / collapse, shared by every card on the page ─────────────────────
  const expanded = ref<Set<string>>(new Set())

  function isExpanded(accountId: string): boolean {
    return expanded.value.has(accountId)
  }

  function toggleExpanded(accountId: string): void {
    const next = new Set(expanded.value)
    if (next.has(accountId)) next.delete(accountId)
    else next.add(accountId)
    expanded.value = next
  }

  // ── Bank accounts: which local account they are, and whether to read them ──
  /** Read from a card account and every purchase is counted twice. */
  function isCard(account: DiscoveredAccountDto): boolean {
    return account.cashAccountType === 'CARD'
  }

  /**
   * A card account is always ignored — the toggle is disabled from the
   * moment it appears, since reading it counts every purchase twice, already
   * reported by the account it settles onto. Showing it inline the same way
   * as an account someone might actually act on overstates what needs
   * attention, so it starts folded under "Comptes masqués" instead.
   */
  function visibleAccounts(
    connection: BankConnectionDto
  ): DiscoveredAccountDto[] {
    return connection.accounts.filter(a => !isCard(a))
  }

  function hiddenAccounts(
    connection: BankConnectionDto
  ): DiscoveredAccountDto[] {
    return connection.accounts.filter(isCard)
  }

  const hiddenAccountsShown = ref<Set<string>>(new Set())

  function areHiddenAccountsShown(connectionId: string): boolean {
    return hiddenAccountsShown.value.has(connectionId)
  }

  function toggleHiddenAccounts(connectionId: string): void {
    const next = new Set(hiddenAccountsShown.value)
    if (next.has(connectionId)) next.delete(connectionId)
    else next.add(connectionId)
    hiddenAccountsShown.value = next
  }

  function consentLabel(connection: BankConnectionDto): string {
    // The server only counts the days once they are few: beyond, the date
    // the bank gave is the answer.
    const days = connection.daysUntilConsentExpires
    if (days === null) {
      return connection.consentValidUntil
        ? `Autorisation valable jusqu'au ${formatDate(connection.consentValidUntil)}`
        : 'Autorisation sans échéance connue'
    }
    if (days < 0) {
      return days === -1
        ? 'Autorisation expirée depuis hier'
        : `Autorisation expirée depuis ${-days} jours`
    }
    if (days === 0) return "L'autorisation expire aujourd'hui"
    return `L'autorisation expire dans ${days} jour${days > 1 ? 's' : ''}`
  }

  // ── Logos ─────────────────────────────────────────────────────────────────
  // `GET /aspsps` gives one per bank, already loaded for the picker — reused
  // here rather than fetched again. Public and CORS-open, confirmed by
  // fetching one directly rather than trusting the field description alone.
  const logoByBankName = computed(
    () => new Map(banks.value.map(b => [b.name, b.logo]))
  )

  /**
   * Resized through Uploadcare's suffix rather than shipped full-size — a
   * bank's logo can arrive well over a thousand pixels wide for a 32px icon.
   *
   * `preview`, not `resize`: measured against the real logos, `resize/64x64`
   * stretches to fill the exact box — CIC's, landscape, came back squashed
   * flat; Boursorama's, portrait, came back stretched tall. `preview` fits
   * within the box on the longest side instead, which is what `object-contain`
   * on the `<img>` already expects.
   */
  function logoUrl(aspspName: string): string | null {
    const logo = logoByBankName.value.get(aspspName)
    return logo ? `${logo}-/preview/64x64/` : null
  }

  const pendingReassignment = ref<PendingReassignment | null>(null)

  /**
   * Change which account a bank account is.
   *
   * A plain reassignment when nothing was ever written under the old one —
   * which is every first-time pick, and the common case. Previewed first
   * regardless, because that is the only way to know which case it is: a
   * link a sync has already touched needs a person to see what correcting it
   * would move, merge, unlink or leave alone before it happens.
   */
  async function assign(
    account: DiscoveredAccountDto,
    accountId: string
  ): Promise<void> {
    const targetAccountId = accountId === '' ? null : accountId
    savingLink.value = account.linkId
    try {
      const preview = await api.previewLinkReassignment(
        account.linkId,
        targetAccountId
      )
      const isTrivial = Object.values(preview).every(n => n === 0)
      if (isTrivial) {
        await api.reassignLink(account.linkId, targetAccountId)
        await refresh()
        return
      }
      pendingReassignment.value = {
        linkId: account.linkId,
        bankAccountName: account.accountName,
        currentAccountLabel: account.accountLabel,
        targetAccountId,
        targetAccountLabel:
          accountsStore.sortedAccounts.find(a => a.id === targetAccountId)
            ?.name ?? '— aucun —',
        preview,
      }
    } catch (err) {
      toast.error(bankSyncError(err, 'Association impossible'))
    } finally {
      savingLink.value = null
    }
  }

  /** Open an account for this bank account: named, linked and read at once. */
  async function createAccount(
    discovered: DiscoveredAccountDto,
    input: { name: string; type: AccountType }
  ): Promise<void> {
    savingLink.value = discovered.linkId
    try {
      const { moved } = await api.createAccountFromLink(
        discovered.linkId,
        input
      )
      toast.success(
        moved > 0
          ? `« ${input.name} » créé, avec ${moved} transaction${moved > 1 ? 's' : ''} déjà reçue${moved > 1 ? 's' : ''}`
          : `« ${input.name} » créé : il sera lu à la prochaine synchronisation`
      )
      await refresh()
    } catch (err) {
      toast.error(bankSyncError(err, 'Création impossible'))
    } finally {
      savingLink.value = null
    }
  }

  async function onReassigned(): Promise<void> {
    pendingReassignment.value = null
    toast.success('Compte corrigé')
    await refresh()
  }

  async function toggleIngestion(account: DiscoveredAccountDto): Promise<void> {
    savingLink.value = account.linkId
    try {
      const updated = await api.updateBankAccountLink(account.linkId, {
        isIngested: !account.isIngested,
      })
      // The server answers with the link as it now stands — swapping it in
      // place is the whole update. Nothing else on the page changed, so
      // nothing else is re-fetched.
      for (const connection of connections.value) {
        const index = connection.accounts.findIndex(
          candidate => candidate.linkId === updated.linkId
        )
        if (index !== -1) {
          connection.accounts[index] = updated
          break
        }
      }
    } catch (err) {
      // The server refuses a card account and an unidentified one, and says
      // why. Showing its words beats inventing our own.
      toast.error(bankSyncError(err, 'Modification impossible'))
    } finally {
      savingLink.value = null
    }
  }

  /**
   * Send the user to their bank.
   *
   * The redirect URL is this application's own callback, and it must already
   * be registered in the Enable Banking Control Panel — a bank refuses every
   * other, and says so without naming what it would accept.
   */
  async function connect(): Promise<void> {
    if (!chosenBank.value) return
    connecting.value = true
    try {
      const { url } = await api.startBankAuthorization({
        aspspName: chosenBank.value,
        redirectUrl: `${window.location.origin}/bank-callback`,
      })
      window.location.href = url
    } catch (err) {
      toast.error(bankSyncError(err, 'Connexion impossible'))
      connecting.value = false
    }
  }

  /**
   * A lapsed consent is renewed at the bank, the same way it was first
   * given: one departure at a time.
   */
  const renewing = ref<string | null>(null)

  async function renewConsent(connection: BankConnectionDto): Promise<void> {
    if (renewing.value) return
    renewing.value = connection.id
    try {
      const { url } = await api.startBankAuthorization({
        aspspName: connection.aspspName,
        redirectUrl: `${window.location.origin}/bank-callback`,
      })
      window.location.href = url
    } catch (err) {
      toast.error(bankSyncError(err, 'Renouvellement impossible'))
      renewing.value = null
    }
  }

  /** What a sync made here brought, on the bank's own card. */
  const outcomeById = ref<Map<string, SyncOutcomeDto>>(new Map())
  const { lastRuns, loadLastRuns } = useLastSyncRuns()

  async function synchronise(connection: BankConnectionDto): Promise<void> {
    syncing.value = connection.id
    try {
      const outcome = await api.syncBankConnection(connection.id)
      outcomeById.value = new Map(outcomeById.value).set(connection.id, outcome)
      toast.success(syncOutcomeLabel(outcome))
      await loadLastRuns()
      await refresh()
    } catch (err) {
      toast.error(bankSyncError(err, 'Synchronisation impossible'))
    } finally {
      syncing.value = null
    }
  }

  // ── Deletion ──────────────────────────────────────────────────────────────
  // The modal owns the whole safety sequence (impact preview, name
  // confirmation, error display); the page only says which account is aimed at
  // and reacts once it is gone.
  const accountPendingDeletion = ref<AccountDto | null>(null)

  function askDeletion(account: AccountDto): void {
    accountPendingDeletion.value = account
  }

  function onDeleted(payload: {
    account: AccountDto
    deletedTransactions: number
  }): void {
    accountPendingDeletion.value = null
    const next = new Set(expanded.value)
    next.delete(payload.account.id)
    expanded.value = next
    toast.success(
      `« ${payload.account.name} » supprimé (${payload.deletedTransactions} transaction${
        payload.deletedTransactions > 1 ? 's' : ''
      })`
    )
  }
</script>

<template>
  <div class="space-y-8">
    <SettingsCard
      title="Comptes"
      description="Vos comptes, comment leurs montants sont comptés, et la banque qui les alimente."
    >
      <p v-if="isLoading" class="text-gray-500 dark:text-gray-400">
        Chargement…
      </p>

      <InlineAlert
        v-else-if="error"
        data-testid="accounts-settings-error"
        retry-label="Réessayer"
        retry-test-id="accounts-settings-retry"
        @retry="load"
      >
        {{ error }}
      </InlineAlert>

      <template v-else>
        <!-- The way in, while it is not done: which of the three steps
             comes next, read from the data. -->
        <div
          v-if="isOnboarding"
          class="mb-6 rounded-xl bg-gray-50 p-4 dark:bg-slate-800"
          data-testid="bank-onboarding"
        >
          <StepIndicator
            :steps="ONBOARDING_STEPS"
            :current="onboardingStep ?? 1"
          />
          <p
            class="mt-3 text-center text-sm text-gray-600 dark:text-gray-400"
            data-testid="bank-onboarding-hint"
          >
            <template v-if="applicationInactive">
              Application enregistrée. Il reste à l'activer chez Enable Banking
              pour voir la liste des banques.
            </template>
            <template v-else-if="onboardingStep === 1">
              Enable Banking est le service agréé qui relie cette application à
              votre banque. Il demande à chacun sa propre application : une mise
              en place à faire une seule fois, guidée ci-dessous, de préférence
              sur un ordinateur.
            </template>
            <template v-else-if="onboardingStep === 2">
              Application enregistrée. Choisissez votre banque ci-dessous : vous
              donnerez votre accord chez elle, puis reviendrez ici. Votre mot de
              passe bancaire ne passe jamais par cette application.
            </template>
            <template v-else>
              Banque connectée. Pour chaque compte à lire, créez-le ici ou
              reliez-le à un compte existant : rien n'est lu avant.
            </template>
          </p>
        </div>

        <!-- Nothing else bank-related is offered until this user has their
             own application: a "Connecter" button that only produces a
             puzzling failure is worse than no button. The accounts
             themselves are still fully manageable either way. The block
             leads while it is the next step, and folds to the bottom once
             the application exists. -->
        <div v-if="!configured" class="mb-8">
          <EnableBankingCredentialCard @changed="refresh" />
        </div>

        <template v-if="configured">
          <div v-if="connections.length > 0" class="mb-8 space-y-8">
            <section
              v-for="connection in connections"
              :key="connection.id"
              data-testid="bank-connection"
              class="rounded-xl border border-gray-200 p-4 sm:p-5 dark:border-slate-700"
            >
              <div class="flex flex-wrap items-start justify-between gap-4">
                <div class="flex items-center gap-3">
                  <img
                    v-if="logoUrl(connection.aspspName)"
                    :src="logoUrl(connection.aspspName)!"
                    :alt="`Logo ${connection.aspspName}`"
                    class="h-8 w-8 shrink-0 rounded-md object-contain"
                  />
                  <div>
                    <h3
                      class="text-lg font-semibold text-gray-900 dark:text-gray-100"
                    >
                      {{ connection.aspspName }}
                    </h3>
                    <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      {{ consentLabel(connection) }}
                      <span v-if="connection.lastSyncAt">
                        · dernière synchro
                        {{ formatDate(connection.lastSyncAt) }}
                      </span>
                    </p>
                    <SyncRunSummary
                      :outcome="outcomeById.get(connection.id)"
                      :last="lastRuns.get(connection.aspspName)"
                    />
                  </div>
                </div>

                <div class="w-full text-left sm:w-auto sm:text-right">
                  <!-- A lapsed consent has an action, not a greyed button:
                       the bank must be asked again. -->
                  <BaseButton
                    v-if="connection.action === 'reconnect'"
                    data-testid="renew-consent-button"
                    class="w-full sm:w-auto"
                    :loading="renewing === connection.id"
                    :disabled="renewing !== null"
                    @click="renewConsent(connection)"
                  >
                    Renouveler le consentement
                  </BaseButton>
                  <BaseButton
                    v-else
                    data-testid="sync-button"
                    class="w-full sm:w-auto"
                    :disabled="
                      connection.action !== 'fetch' ||
                      !readsSomething(connection)
                    "
                    :loading="syncing === connection.id"
                    @click="synchronise(connection)"
                  >
                    {{
                      syncing === connection.id
                        ? 'Synchronisation…'
                        : 'Synchroniser'
                    }}
                  </BaseButton>
                  <!-- Why the button is off: a lapsed consent needs the user
                       at their bank, an exhausted quota needs tomorrow, a
                       bank nothing is read from needs a choice below. -->
                  <p
                    v-if="connection.action !== 'fetch'"
                    class="mt-2 max-w-xs text-xs text-gray-500 dark:text-gray-400"
                    data-testid="sync-reason"
                  >
                    {{ bankSyncMessage(connection.reason) }}
                  </p>
                  <p
                    v-else-if="!readsSomething(connection)"
                    class="mt-2 max-w-xs text-xs text-gray-500 dark:text-gray-400"
                    data-testid="sync-reason"
                  >
                    Possible dès qu'un compte est lu.
                  </p>
                  <p
                    v-else-if="!connection.lastSyncAt"
                    class="mt-2 max-w-xs text-xs text-gray-500 dark:text-gray-400"
                    data-testid="first-sync-hint"
                  >
                    Tout est prêt : lancez la première synchronisation. Les
                    suivantes se feront seules, chaque nuit.
                  </p>
                </div>
              </div>

              <ul class="mt-6 space-y-3">
                <BankAccountLink
                  v-for="discovered in visibleAccounts(connection)"
                  :key="discovered.linkId"
                  :discovered="discovered"
                  :account="
                    discovered.accountId
                      ? (accountById.get(discovered.accountId) ?? null)
                      : null
                  "
                  :bank-name="connection.aspspName"
                  :expanded="
                    discovered.accountId
                      ? isExpanded(discovered.accountId)
                      : false
                  "
                  :saving="savingLink === discovered.linkId"
                  :account-options="optionsFor(discovered)"
                  :taken-names="accountNames"
                  :needs-review-count="
                    discovered.accountId
                      ? needsReviewByAccount.get(discovered.accountId)
                      : undefined
                  "
                  @toggle="
                    discovered.accountId && toggleExpanded(discovered.accountId)
                  "
                  @ask-delete="
                    discovered.accountId &&
                    askDeletion(accountById.get(discovered.accountId)!)
                  "
                  @assign="value => assign(discovered, value)"
                  @create="input => createAccount(discovered, input)"
                  @toggle-ingestion="toggleIngestion(discovered)"
                />
              </ul>

              <!-- A card account is always ignored, so folded here rather
                   than shown the same way as an account someone might act
                   on. -->
              <div v-if="hiddenAccounts(connection).length > 0" class="mt-4">
                <button
                  type="button"
                  data-testid="hidden-accounts-toggle"
                  class="text-sm font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                  @click="toggleHiddenAccounts(connection.id)"
                >
                  {{
                    areHiddenAccountsShown(connection.id) ? 'Masquer' : 'Voir'
                  }}
                  les comptes masqués ({{ hiddenAccounts(connection).length }})
                </button>

                <ul
                  v-if="areHiddenAccountsShown(connection.id)"
                  data-testid="hidden-accounts"
                  class="mt-3 space-y-3"
                >
                  <BankAccountLink
                    v-for="discovered in hiddenAccounts(connection)"
                    :key="discovered.linkId"
                    :discovered="discovered"
                    :account="
                      discovered.accountId
                        ? (accountById.get(discovered.accountId) ?? null)
                        : null
                    "
                    :bank-name="connection.aspspName"
                    :expanded="
                      discovered.accountId
                        ? isExpanded(discovered.accountId)
                        : false
                    "
                    :saving="savingLink === discovered.linkId"
                    :account-options="accountsStore.sortedAccounts"
                    @toggle="
                      discovered.accountId &&
                      toggleExpanded(discovered.accountId)
                    "
                    @ask-delete="
                      discovered.accountId &&
                      askDeletion(accountById.get(discovered.accountId)!)
                    "
                    @assign="value => assign(discovered, value)"
                    @toggle-ingestion="toggleIngestion(discovered)"
                  />
                </ul>
              </div>
            </section>
          </div>

          <!-- After the banks already there: what they still need comes
               before adding another. -->
          <InlineAlert
            v-if="banksError"
            :variant="applicationInactive ? 'warning' : 'error'"
            class="mb-8"
            :title="
              applicationInactive
                ? 'Il reste à activer votre application'
                : 'La liste des banques n\'a pas pu être chargée.'
            "
            retry-label="Réessayer"
            retry-test-id="banks-retry"
            :retrying="retryingBanks"
            data-testid="banks-error"
            @retry="retryBanks"
          >
            {{
              applicationInactive
                ? INACTIVE_APPLICATION
                : bankSyncMessage(banksError)
            }}
            <a
              v-if="applicationInactive"
              href="https://enablebanking.com/sign-in/"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-1 block font-medium underline underline-offset-2"
              >Ouvrir Enable Banking</a
            >
          </InlineAlert>
          <div
            v-else
            class="mb-8 flex flex-wrap items-end gap-3 rounded-xl bg-gray-50 p-4 dark:bg-slate-800"
          >
            <div class="min-w-0 flex-1 basis-56">
              <BaseField
                v-model="chosenBank"
                as="select"
                size="sm"
                :label="
                  connections.length > 0
                    ? 'Connecter une autre banque'
                    : 'Votre banque'
                "
                data-testid="bank-picker"
              >
                <option value="">— choisir —</option>
                <option
                  v-for="bank in banks"
                  :key="bank.name"
                  :value="bank.name"
                >
                  {{ bank.name }}{{ bank.beta ? ' (beta)' : '' }}
                </option>
              </BaseField>
            </div>
            <BaseButton
              data-testid="connect-button"
              class="w-full sm:w-auto"
              :disabled="!chosenBank"
              :loading="connecting"
              @click="connect"
            >
              {{ connecting ? 'Redirection…' : 'Connecter' }}
            </BaseButton>
          </div>
        </template>

        <!-- Every account not spoken for by a bank above — the whole list
             when there is no bank sync at all. -->
        <div>
          <!-- Only over a list: with every account under a bank, the
               title used to stand alone above nothing. -->
          <h3
            v-if="configured && unlinkedAccounts.length > 0"
            data-testid="unlinked-accounts-title"
            class="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"
          >
            Comptes sans banque
          </h3>

          <p
            v-if="
              accountsStore.sortedAccounts.length === 0 &&
              connections.length === 0
            "
            class="rounded-lg bg-gray-50 p-4 text-sm italic text-gray-500 dark:bg-slate-800 dark:text-gray-400"
          >
            Aucun compte pour l'instant : ils arrivent avec votre banque, ou
            avec votre premier import.
          </p>

          <ul
            v-else-if="!configured || unlinkedAccounts.length > 0"
            class="space-y-3"
          >
            <AccountCard
              v-for="account in configured
                ? unlinkedAccounts
                : accountsStore.sortedAccounts"
              :key="account.id"
              :account="account"
              :expanded="isExpanded(account.id)"
              :needs-review-count="needsReviewByAccount.get(account.id)"
              @toggle="toggleExpanded(account.id)"
              @ask-delete="askDeletion(account)"
            />
          </ul>
        </div>

        <!-- Only when two names look like one account: a permanent amber
             box about duplicates was a warning about nothing. -->
        <InlineAlert
          v-if="likelyDuplicates.length > 0"
          variant="warning"
          class="mt-6"
          data-testid="duplicate-accounts-notice"
          title="Des comptes semblent en double."
        >
          <span v-for="names in likelyDuplicates" :key="names.join('|')">
            {{ names.join(' / ') }}.
          </span>
          Deux comptes ne se fusionnent pas encore : supprimez celui en trop —
          ses transactions partiront avec lui — puis réimportez-les sur le bon
          compte.
        </InlineAlert>

        <details
          v-if="configured"
          class="mt-8 rounded-xl border border-gray-200 dark:border-slate-700"
          data-testid="developer-block"
        >
          <summary
            class="cursor-pointer px-4 py-3 text-sm font-medium text-gray-700 sm:px-5 dark:text-gray-300"
          >
            Votre application Enable Banking
          </summary>
          <div class="px-4 pb-4 sm:px-5">
            <EnableBankingCredentialCard @changed="refresh" />
          </div>
        </details>
      </template>
    </SettingsCard>

    <DeleteBankAccountModal
      :account="accountPendingDeletion"
      @close="accountPendingDeletion = null"
      @deleted="onDeleted"
    />

    <ReassignAccountModal
      :pending="pendingReassignment"
      @close="pendingReassignment = null"
      @reassigned="onReassigned"
    />
  </div>
</template>
