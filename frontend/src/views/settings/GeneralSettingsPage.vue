<script setup lang="ts">
  /**
   * The cross-cutting preferences that belong to neither accounts nor
   * categories: appearance, and the entry points to the pages that own the
   * user's data.
   */
  import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
  import { useThemeStore } from '@/stores/theme'
  import SettingsCard from '@/components/settings/SettingsCard.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import SkeletonBlock from '@/components/ui/SkeletonBlock.vue'
  import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
  import { api } from '@/lib/api'
  import { useToast } from '@/composables/useToast'
  import SegmentedControl from '@/components/ui/SegmentedControl.vue'

  const themeStore = useThemeStore()
  const toast = useToast()

  // Read and written straight through the preferences endpoint rather than the
  // filters store: the update is partial, and this setting has nothing to do
  // with the dashboard's own filtering.
  //
  // Null until the server has answered: a switch drawn on a guess would tell
  // the user their next import does the opposite of what it will do.
  const importCategoriesFromFile = ref<boolean | null>(null)
  const isLoadingPreferences = ref(false)
  const isSavingPreference = ref(false)
  const loadFailed = ref(false)
  const switchId = useId()
  const switchDescriptionId = `${switchId}-description`

  // Counts the saves, so that a reading asked for before one never
  // overwrites what it stored.
  let saves = 0

  async function loadPreferences(): Promise<void> {
    if (isLoadingPreferences.value || isSavingPreference.value) return
    const savesBefore = saves
    isLoadingPreferences.value = true
    try {
      const preferences = await api.getFilterPreferences()
      if (saves === savesBefore) {
        importCategoriesFromFile.value = preferences.importCategoriesFromFile
      }
      loadFailed.value = false
    } catch {
      // A value already on screen stays; without one, the card says so and
      // offers to try again.
      loadFailed.value = importCategoriesFromFile.value === null
    } finally {
      isLoadingPreferences.value = false
    }
  }

  // The setting belongs to the account: another tab or another device may
  // have changed it while this page was in the background.
  function onVisibilityChange(): void {
    if (document.visibilityState === 'visible') void loadPreferences()
  }

  onMounted(() => {
    void loadPreferences()
    document.addEventListener('visibilitychange', onVisibilityChange)
  })
  onBeforeUnmount(() =>
    document.removeEventListener('visibilitychange', onVisibilityChange)
  )

  async function setImportCategories(next: boolean): Promise<void> {
    const previous = importCategoriesFromFile.value
    importCategoriesFromFile.value = next
    isSavingPreference.value = true
    saves += 1
    try {
      await api.updateFilterPreferences({ importCategoriesFromFile: next })
      toast.success(
        next
          ? 'Les catégories du fichier seront importées'
          : 'Les catégories seront déterminées automatiquement'
      )
    } catch {
      importCategoriesFromFile.value = previous
      toast.error(
        previous
          ? 'Réglage non enregistré : les catégories du fichier restent utilisées. Réessayez.'
          : 'Réglage non enregistré : les catégories du fichier restent ignorées. Réessayez.'
      )
    } finally {
      isSavingPreference.value = false
    }
  }

  const THEME_MODES = [
    { value: 'light' as const, label: 'Clair' },
    { value: 'dark' as const, label: 'Sombre' },
    { value: 'system' as const, label: 'Système' },
  ]

  const themeExplanation = computed(() => {
    if (themeStore.mode === 'light') return 'Toujours clair.'
    if (themeStore.mode === 'dark') return 'Toujours sombre.'
    return `Suit le réglage de votre appareil : ${themeStore.isDark ? 'sombre' : 'clair'} en ce moment.`
  })

  const DATA_LINKS = [
    {
      to: '/import',
      label: 'Importer des transactions',
      description: 'Charger un nouvel export Bankin.',
    },
    {
      to: '/import/history',
      label: 'Historique des imports',
      description: 'Consulter et annuler un import passé.',
    },
    {
      to: '/bank-sync/history',
      label: 'Historique des synchronisations',
      description: 'Consulter et annuler une synchronisation bancaire passée.',
    },
    {
      to: '/profile',
      label: 'Mon profil',
      description: 'Votre compte utilisateur et sa suppression.',
    },
  ]
</script>

<template>
  <div class="space-y-8">
    <SettingsCard
      title="Import des catégories"
      description="S'applique à vos prochains imports de fichier, sur tous vos appareils. Les transactions déjà importées et les synchronisations bancaires ne changent pas."
    >
      <InlineAlert
        v-if="loadFailed"
        retry-label="Réessayer"
        :retrying="isLoadingPreferences"
        data-testid="import-categories-load-error"
        @retry="loadPreferences"
      >
        Ce réglage n'a pas pu être chargé. Vos imports suivent toujours votre
        dernier choix enregistré.
      </InlineAlert>
      <SkeletonBlock
        v-else-if="importCategoriesFromFile === null"
        :lines="2"
        data-testid="import-categories-loading"
      />
      <div v-else class="flex items-start justify-between gap-4">
        <div class="min-w-0">
          <label
            :for="switchId"
            class="block cursor-pointer text-sm font-medium text-gray-900 dark:text-gray-100"
          >
            Utiliser les catégories du fichier
          </label>
          <p
            :id="switchDescriptionId"
            class="mt-1 text-sm text-gray-600 dark:text-gray-400"
          >
            <template v-if="importCategoriesFromFile">
              Chaque transaction prend la catégorie et la sous-catégorie écrites
              dans le fichier. Une sous-catégorie inconnue est créée&nbsp;; si
              la catégorie n’existe pas chez vous, la transaction reste à
              classer.
            </template>
            <template v-else>
              Les catégories du fichier sont ignorées. Chaque transaction est
              classée automatiquement parmi vos catégories existantes, sans en
              créer&nbsp;; celles qui n’y trouvent pas leur place restent à
              classer.
            </template>
          </p>
        </div>
        <ToggleSwitch
          :id="switchId"
          :checked="importCategoriesFromFile"
          :loading="isSavingPreference"
          label="Utiliser les catégories du fichier"
          :aria-describedby="switchDescriptionId"
          data-testid="import-categories-toggle"
          @change="setImportCategories"
        />
      </div>
    </SettingsCard>

    <SettingsCard
      title="Apparence"
      description="Le thème vaut pour toute l'application, dans ce navigateur."
    >
      <SegmentedControl
        :model-value="themeStore.mode"
        label="Thème de l'interface"
        :options="THEME_MODES"
        @update:model-value="themeStore.setMode($event)"
      />
      <p
        class="mt-3 text-sm text-gray-600 dark:text-gray-400"
        data-testid="theme-explanation"
      >
        {{ themeExplanation }}
      </p>
      <InlineAlert
        v-if="!themeStore.isRemembered"
        variant="warning"
        class="mt-4"
        data-testid="theme-not-remembered"
      >
        Le thème est appliqué, mais votre navigateur refuse de le
        mémoriser&nbsp;: il sera perdu au prochain chargement de la page.
      </InlineAlert>
    </SettingsCard>

    <SettingsCard
      title="Données"
      description="Vos transactions et votre compte utilisateur se gèrent depuis ces pages."
    >
      <ul class="space-y-2">
        <li v-for="link in DATA_LINKS" :key="link.to">
          <RouterLink
            :to="link.to"
            class="flex items-center gap-3 rounded-lg border border-gray-200 px-4 py-3 transition-colors hover:bg-gray-50 dark:border-slate-700 dark:hover:bg-slate-800/50"
          >
            <span class="min-w-0 flex-1">
              <span
                class="block text-sm font-medium text-gray-900 dark:text-gray-100"
              >
                {{ link.label }}
              </span>
              <span class="block text-xs text-gray-500 dark:text-gray-400">
                {{ link.description }}
              </span>
            </span>
            <svg
              class="h-4 w-4 shrink-0 text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M9 5l7 7-7 7"
              />
            </svg>
          </RouterLink>
        </li>
      </ul>
    </SettingsCard>
  </div>
</template>
