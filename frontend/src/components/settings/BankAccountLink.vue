<script setup lang="ts">
  /**
   * One bank account, as it appears under the connection that reads it.
   *
   * Identified (mapped to an account here), it is the full account card with
   * the bank's own controls folded in. Not yet identified, there is no
   * account to build a card around — just the lighter question of which one
   * it is.
   *
   * Extracted so the same rendering serves both the accounts shown directly
   * and the card accounts folded under "Comptes masqués": a card account is
   * always ignored — reading it counts every purchase twice, already reported
   * by the account it settles onto — so showing it inline the same way as a
   * real account overstates what needs attention.
   */
  import { computed, ref } from 'vue'
  import type { AccountDto, AccountType, DiscoveredAccountDto } from '@/lib/api'
  import AccountCard from '@/components/settings/AccountCard.vue'
  import CreateBankAccountForm from '@/components/settings/CreateBankAccountForm.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
  import { accountTypeLabel, bankSyncMessage } from '@/lib/bankSyncMessages'

  const props = withDefaults(
    defineProps<{
      discovered: DiscoveredAccountDto
      /** The account this bank account is, once someone has said so. */
      account: AccountDto | null
      bankName: string
      expanded: boolean
      saving: boolean
      accountOptions: AccountDto[]
      /** Passed straight through to the account card — see there for why. */
      needsReviewCount?: number | undefined
      /** Every name in use, which a new account cannot take. */
      takenNames?: string[]
    }>(),
    { needsReviewCount: undefined, takenNames: () => [] }
  )

  const emit = defineEmits<{
    toggle: []
    'ask-delete': []
    assign: [accountId: string]
    create: [input: { name: string; type: AccountType }]
    'toggle-ingestion': []
  }>()

  /** Stands beside the real ids in the list; none can be equal to it. */
  const NEW_ACCOUNT = 'new'
  const creating = ref(false)

  const showsForm = computed(
    () =>
      !isCard(props.discovered) &&
      (creating.value || props.accountOptions.length === 0)
  )

  function answer(value: string): void {
    creating.value = value === NEW_ACCOUNT
    if (value !== '' && value !== NEW_ACCOUNT) emit('assign', value)
  }

  /** Read from a card account and every purchase is counted twice. */
  function isCard(discovered: DiscoveredAccountDto): boolean {
    return discovered.cashAccountType === 'CARD'
  }
</script>

<template>
  <!-- Identified: the full account card, with the bank's own controls
       folded in. -->
  <AccountCard
    v-if="account"
    :account="account"
    :expanded="expanded"
    :needs-review-count="needsReviewCount"
    @toggle="emit('toggle')"
    @ask-delete="emit('ask-delete')"
  >
    <template #extra-badges>
      <span
        class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-700 dark:bg-slate-700 dark:text-gray-300"
      >
        {{ bankName }}
      </span>
    </template>
    <template #bank-summary>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-gray-600 dark:text-gray-400">
          {{ discovered.accountName }}
          <span
            v-if="discovered.cashAccountType"
            class="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-xs font-normal text-gray-700 dark:bg-slate-700 dark:text-gray-300"
          >
            {{ accountTypeLabel(discovered.cashAccountType) }}
          </span>
          <span v-if="discovered.iban"> · {{ discovered.iban }}</span>
        </p>
        <span class="flex shrink-0 items-center gap-2">
          <span class="text-sm text-gray-700 dark:text-gray-300">
            {{ discovered.isIngested ? 'Lu' : 'Pas lu' }}
          </span>
          <ToggleSwitch
            data-testid="ingest-toggle"
            :checked="discovered.isIngested"
            :label="`Lire ${discovered.accountName}`"
            :loading="saving"
            :disabled="isCard(discovered)"
            @change="emit('toggle-ingestion')"
          />
        </span>
      </div>
      <p
        v-if="discovered.warning"
        class="mt-3 rounded bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200"
        data-testid="account-warning"
      >
        {{ bankSyncMessage(discovered.warning) }}
      </p>
    </template>
    <template #bank-link>
      <div>
        <BaseField
          as="select"
          size="sm"
          label="Correspond à"
          data-testid="account-select"
          :model-value="discovered.accountId ?? ''"
          :disabled="saving"
          @update:model-value="emit('assign', String($event))"
        >
          <option value="">— aucun —</option>
          <option
            v-for="option in accountOptions"
            :key="option.id"
            :value="option.id"
          >
            {{ option.name }}
          </option>
        </BaseField>
      </div>
    </template>
  </AccountCard>

  <!-- Not yet identified: no account to build a card around, just the
       lighter question of which one it is. -->
  <li
    v-else
    data-testid="bank-account"
    class="rounded-lg bg-gray-50 p-4 dark:bg-slate-800"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p
          class="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-gray-900 dark:text-gray-100"
        >
          {{ discovered.accountName }}
          <span
            v-if="discovered.cashAccountType"
            class="rounded bg-gray-200 px-1.5 py-0.5 text-xs font-normal text-gray-700 dark:bg-slate-700 dark:text-gray-300"
          >
            {{ accountTypeLabel(discovered.cashAccountType) }}
          </span>
        </p>
        <p class="text-sm text-gray-500 dark:text-gray-400">
          {{ discovered.product ?? '—' }}
          <!-- The IBAN is what tells two identically named accounts apart;
             Boursorama returns two cards with one name. -->
          <span v-if="discovered.iban"> · {{ discovered.iban }}</span>
        </p>
      </div>

      <!-- Locked until the question below has its answer: its
           transactions would have nowhere to go. Gone while an account is
           being created, which switches the reading on itself. -->
      <span v-if="!showsForm" class="flex shrink-0 items-center gap-2">
        <span class="text-sm text-gray-700 dark:text-gray-300">
          {{ discovered.isIngested ? 'Lu' : 'Pas lu' }}
        </span>
        <ToggleSwitch
          data-testid="ingest-toggle"
          :checked="discovered.isIngested"
          :label="`Lire ${discovered.accountName}`"
          :loading="saving"
          :disabled="
            isCard(discovered) ||
            (!discovered.isIngested && !discovered.accountId)
          "
          @change="emit('toggle-ingestion')"
        />
      </span>
    </div>

    <!-- A card account is never read: nothing to ask about it. -->
    <div v-if="!isCard(discovered)" class="mt-3 space-y-3">
      <!-- With no account free to be matched, there is one answer left: a
           new one. -->
      <div v-if="accountOptions.length > 0">
        <BaseField
          as="select"
          size="sm"
          label="Quel compte est-ce, ici ?"
          data-testid="account-select"
          :model-value="creating ? NEW_ACCOUNT : ''"
          :disabled="saving"
          @update:model-value="answer(String($event))"
        >
          <option value="">— choisir —</option>
          <option :value="NEW_ACCOUNT">Nouveau compte</option>
          <option
            v-for="option in accountOptions"
            :key="option.id"
            :value="option.id"
          >
            {{ option.name }}
          </option>
        </BaseField>

        <!-- Stated against the evidence a person can judge, never as "these
           look alike". -->
        <p
          v-if="discovered.suggestion"
          class="mt-2 text-sm text-gray-600 dark:text-gray-400"
          data-testid="account-suggestion"
        >
          {{ discovered.suggestion.matches }} transactions correspondent à
          <strong>{{ discovered.suggestion.accountLabel }}</strong>
          <button
            type="button"
            class="ml-2 font-medium text-primary-700 underline underline-offset-[3px] dark:text-primary-400"
            @click="emit('assign', discovered.suggestion.accountId)"
          >
            associer
          </button>
        </p>
        <p
          v-else-if="!creating"
          class="mt-2 text-xs text-gray-500 dark:text-gray-400"
        >
          Une fois le compte choisi, vous pourrez activer sa lecture.
        </p>
      </div>

      <CreateBankAccountForm
        v-if="showsForm"
        :discovered="discovered"
        :taken-names="takenNames"
        :saving="saving"
        @create="input => emit('create', input)"
      />
    </div>

    <p
      v-if="discovered.warning"
      class="mt-3 rounded bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200"
      data-testid="account-warning"
    >
      {{ bankSyncMessage(discovered.warning) }}
    </p>
  </li>
</template>
