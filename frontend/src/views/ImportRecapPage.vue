<script setup lang="ts">
  /**
   * The end of an import, read back from the history rather than from the
   * numbers the previous page happened to carry: the page can be reopened,
   * bookmarked, or reached from the history, and shows the same thing each
   * time. It is also where the flow closes — back to the accounts, on to
   * the transactions it brought in, or into the history.
   */
  import { computed, onMounted, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import { api, type ImportHistoryDto } from '@/lib/api'
  import { formatDate, formatDateTime } from '@/lib/formatters'
  import PageShell from '@/components/ui/PageShell.vue'
  import StepIndicator from '@/components/ui/StepIndicator.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'
  import BackLink from '@/components/ui/BackLink.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import SkeletonBlock from '@/components/ui/SkeletonBlock.vue'
  import {
    NO_CATEGORY,
    transactionsLink as linkToTransactions,
  } from '@/lib/transactionsLink'
  import IconCheckCircle from '@/components/icons/IconCheckCircle.vue'

  const route = useRoute()

  const history = ref<ImportHistoryDto | null>(null)
  const isLoading = ref(true)
  const error = ref<string | null>(null)

  const importId = computed(() => String(route.params.id ?? ''))

  async function load(): Promise<void> {
    isLoading.value = true
    error.value = null
    try {
      history.value = await api.getImportHistory(importId.value)
      void countToFile(history.value)
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Impossible de charger le récapitulatif de l'import"
    } finally {
      isLoading.value = false
    }
  }

  onMounted(load)

  /**
   * How many of these rows no category claimed: the next thing to do, and
   * the reason most people come back to the list. Null until known, and
   * when it cannot be read: the recap stands without it.
   */
  const toFile = ref<number | null>(null)

  async function countToFile(h: ImportHistoryDto): Promise<void> {
    toFile.value = null
    if (h.transactionsImported === 0) return
    try {
      const { meta } = await api.getTransactions({
        importId: h.id,
        categoryId: NO_CATEGORY,
        limit: 1,
      })
      toFile.value = meta.total
    } catch {
      // The link to all the rows is there either way.
    }
  }

  const toFileLink = computed(() =>
    linkToTransactions({
      importId: importId.value,
      categoryId: NO_CATEGORY,
      label: 'À classer dans cet import',
    })
  )

  /** The rows this import wrote — exactly those, by the import's id. */
  const transactionsLink = computed(() => {
    const h = history.value
    if (!h) return linkToTransactions()
    return linkToTransactions({
      importId: h.id,
      label: `Import du ${formatDate(h.createdAt)}`,
    })
  })

  const isStillRunning = computed(() => history.value?.status === 'IN_PROGRESS')
</script>

<template>
  <PageShell width="narrow">
    <BackLink to="/accounts" class="mb-4">Comptes et banques</BackLink>
    <StepIndicator
      class="mb-4 sm:mb-8"
      :steps="['Dépôt', 'Aperçu', 'Doublons', 'Récapitulatif']"
      :current="4"
    />

    <BaseCard v-if="isLoading" padding="lg" data-testid="recap-loading">
      <SkeletonBlock class="mx-auto mb-6 h-16 w-16 rounded-full" />
      <SkeletonBlock class="mx-auto mb-8 h-7 w-48" />
      <div class="grid grid-cols-2 gap-4">
        <SkeletonBlock v-for="n in 4" :key="n" class="h-28 rounded-xl" />
      </div>
    </BaseCard>

    <InlineAlert
      v-else-if="error"
      data-testid="recap-error"
      title="Le récapitulatif n'a pas pu être chargé."
      retry-label="Réessayer"
      retry-test-id="recap-retry"
      @retry="load"
    >
      {{ error }}
      <RouterLink
        to="/import/history"
        class="mt-1 block font-medium underline underline-offset-2"
      >
        Ouvrir l'historique des imports
      </RouterLink>
    </InlineAlert>

    <BaseCard v-else-if="history" padding="lg" data-testid="recap-card">
      <div class="flex justify-center mb-4 sm:mb-6">
        <div
          class="flex h-12 w-12 items-center justify-center rounded-full sm:h-16 sm:w-16"
          :class="
            isStillRunning
              ? 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400'
              : 'bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400'
          "
        >
          <IconCheckCircle class="h-6 w-6 sm:h-8 sm:w-8" />
        </div>
      </div>

      <h1
        class="text-2xl font-bold text-gray-900 dark:text-gray-100 text-center mb-2"
      >
        {{ isStillRunning ? 'Import en cours' : 'Import terminé' }}
      </h1>
      <p class="text-gray-600 dark:text-gray-400 text-center mb-4 sm:mb-8">
        {{ formatDateTime(history.createdAt) }}
        <template v-if="history.fileName"> · {{ history.fileName }}</template>
      </p>

      <div class="grid grid-cols-2 gap-3 mb-4 sm:gap-4 sm:mb-6">
        <div
          class="bg-green-50 dark:bg-green-900/20 rounded-xl p-3 sm:p-6 text-center"
        >
          <div
            class="text-2xl sm:text-4xl font-bold text-green-700 dark:text-green-400 mb-1"
            data-testid="recap-imported"
          >
            {{ history.transactionsImported.toLocaleString('fr-FR') }}
          </div>
          <div class="text-sm font-medium text-green-800 dark:text-green-300">
            Transactions importées
          </div>
        </div>

        <div
          class="bg-amber-50 dark:bg-amber-900/20 rounded-xl p-3 sm:p-6 text-center"
        >
          <div
            class="text-2xl sm:text-4xl font-bold text-amber-700 dark:text-amber-400 mb-1"
            data-testid="recap-duplicates"
          >
            {{ history.duplicatesSkipped.toLocaleString('fr-FR') }}
          </div>
          <div class="text-sm font-medium text-amber-800 dark:text-amber-300">
            Doublons ignorés
          </div>
        </div>

        <div
          class="bg-gray-100 dark:bg-slate-800 rounded-xl p-3 sm:p-6 text-center"
        >
          <div
            class="text-2xl sm:text-4xl font-bold text-gray-600 dark:text-gray-300 mb-1"
            data-testid="recap-total"
          >
            {{ history.totalInFile.toLocaleString('fr-FR') }}
          </div>
          <div class="text-sm font-medium text-gray-700 dark:text-gray-400">
            Lignes dans le fichier
          </div>
        </div>

        <div
          class="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-3 sm:p-6 text-center"
        >
          <div
            class="text-2xl sm:text-4xl font-bold text-blue-600 dark:text-blue-400 mb-1"
            data-testid="recap-accounts"
          >
            {{ history.accounts.length }}
          </div>
          <div class="text-sm font-medium text-blue-800 dark:text-blue-300">
            {{
              history.accounts.length > 1
                ? 'Comptes concernés'
                : 'Compte concerné'
            }}
          </div>
        </div>
      </div>

      <p
        v-if="history.dateRangeStart && history.dateRangeEnd"
        class="mb-4 text-center text-sm text-gray-600 sm:mb-6 dark:text-gray-400"
        data-testid="recap-range"
      >
        Du {{ formatDate(history.dateRangeStart) }} au
        {{ formatDate(history.dateRangeEnd) }}
        <template v-if="history.accounts.length > 0">
          · {{ history.accounts.join(', ') }}
        </template>
      </p>

      <p
        v-if="history.duplicatesSkipped > 0"
        class="mb-4 text-center text-sm text-gray-600 sm:mb-6 dark:text-gray-400"
        data-testid="recap-duplicates-note"
      >
        {{
          history.duplicatesSkipped > 1
            ? `${history.duplicatesSkipped.toLocaleString('fr-FR')} transactions en doublon n'ont pas été ajoutées une seconde fois.`
            : "1 transaction en doublon n'a pas été ajoutée une seconde fois."
        }}
      </p>

      <!-- Where to go from here: the rows no category claimed first, the
           others are already in their place. -->
      <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <BaseButton
          v-if="toFile"
          :to="toFileLink"
          class="flex-1"
          data-testid="recap-to-file"
        >
          {{
            toFile > 1
              ? `Classer ${toFile.toLocaleString('fr-FR')} transactions`
              : 'Classer 1 transaction'
          }}
        </BaseButton>
        <BaseButton
          v-if="history.transactionsImported > 0"
          :to="transactionsLink"
          :variant="toFile ? 'secondary' : 'primary'"
          class="flex-1"
          data-testid="recap-transactions"
        >
          Voir les transactions importées
        </BaseButton>
      </div>
      <p
        v-if="toFile"
        class="mt-3 text-center text-sm text-gray-600 dark:text-gray-400"
      >
        {{
          toFile > 1
            ? "Ces transactions n'ont pas encore de catégorie"
            : "Cette transaction n'a pas encore de catégorie"
        }}
        : sans elle, votre budget et vos analyses restent incomplets.
      </p>
      <nav
        class="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm"
        aria-label="Suite de l'import"
      >
        <RouterLink
          to="/accounts"
          class="inline-flex min-h-[44px] items-center font-medium text-primary-700 underline underline-offset-[3px] sm:min-h-0 dark:text-primary-400"
        >
          Retour aux comptes
        </RouterLink>
        <RouterLink
          to="/import"
          class="inline-flex min-h-[44px] items-center font-medium text-primary-700 underline underline-offset-[3px] sm:min-h-0 dark:text-primary-400"
          data-testid="recap-new-import"
        >
          Nouvel import
        </RouterLink>
        <RouterLink
          to="/import/history"
          class="inline-flex min-h-[44px] items-center font-medium text-primary-700 underline underline-offset-[3px] sm:min-h-0 dark:text-primary-400"
          data-testid="recap-history"
        >
          Historique des imports
        </RouterLink>
      </nav>
    </BaseCard>
  </PageShell>
</template>
