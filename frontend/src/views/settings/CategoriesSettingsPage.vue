<script setup lang="ts">
  /**
   * One row per category, and everything about that category reachable from
   * it: where it shows up, its subcategories, and what the framework lets
   * the user do with it.
   *
   * The vocabulary is the catalogue's: a category carrying a catalogue key
   * cannot be renamed, re-iconed or deleted, and no category is created here
   * any more — the one level the user still writes to is the subcategory,
   * inside a catalogue category, with the two attributes every calculation
   * reads. A category without a key predates the catalogue: it keeps its old
   * powers until the assistant has emptied it, and that is where the page
   * sends it.
   */
  import { computed, nextTick, onMounted, ref } from 'vue'
  import type { Ref } from 'vue'
  import { api } from '@/lib/api'
  import type {
    CategoryDto,
    CategoryNature,
    CategoryRhythm,
    SubcategoryDto,
  } from '@/lib/api'
  import {
    KIND_LABELS,
    NATURE_DEFINITIONS,
    NATURE_LABELS,
    RHYTHM_DEFINITIONS,
    RHYTHM_LABELS,
    isCatalogCategory,
    isLegacyCategory,
    kindOf,
    normalizeForSearch,
  } from '@/lib/categories'
  import type { CategoryKind } from '@/lib/categories'
  import { transactionsLink } from '@/lib/transactionsLink'
  import { useToast } from '@/composables/useToast'
  import CategoryIcon from '@/components/CategoryIcon.vue'
  import CategoryAttributeBadges from '@/components/settings/CategoryAttributeBadges.vue'
  import DeleteCategoryModal from '@/components/settings/DeleteCategoryModal.vue'
  import LegacyMigrationBanner from '@/components/settings/LegacyMigrationBanner.vue'
  import SettingsCard from '@/components/settings/SettingsCard.vue'
  import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
  import SegmentedControl from '@/components/ui/SegmentedControl.vue'
  import type { SegmentedOption } from '@/components/ui/SegmentedControl.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseIconButton from '@/components/ui/BaseIconButton.vue'
  import IconClose from '@/components/icons/IconClose.vue'
  import IconChevronRight from '@/components/icons/IconChevronRight.vue'
  import IconSearch from '@/components/icons/IconSearch.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import SectionLabel from '@/components/ui/SectionLabel.vue'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'

  const toast = useToast()

  const categories = ref<CategoryDto[]>([])
  const subcategories = ref<SubcategoryDto[]>([])
  const isLoadingCategories = ref(false)
  const categoriesLoadFailed = ref(false)
  /** Said on the page: an empty panel would claim there is nothing to see. */
  const subcategoriesLoadFailed = ref(false)
  const isLoadingSubcategories = ref(false)

  /** « 1 transaction », « 18 transactions ». */
  function count(n: number, one: string, many: string): string {
    return `${n} ${n > 1 ? many : one}`
  }

  onMounted(async () => {
    await Promise.all([loadCategories(), loadSubcategories()])
  })

  async function loadCategories(): Promise<void> {
    try {
      isLoadingCategories.value = true
      categoriesLoadFailed.value = false
      categories.value = await api.getCategories()
    } catch (err) {
      console.error('Failed to load categories:', err)
      categoriesLoadFailed.value = true
    } finally {
      isLoadingCategories.value = false
    }
  }

  async function reloadAll(): Promise<void> {
    await Promise.all([loadCategories(), loadSubcategories()])
  }

  async function loadSubcategories(): Promise<void> {
    try {
      isLoadingSubcategories.value = true
      subcategories.value = await api.getSubcategories()
      subcategoriesLoadFailed.value = false
    } catch (err) {
      console.error('Failed to load subcategories:', err)
      subcategoriesLoadFailed.value = true
    } finally {
      isLoadingSubcategories.value = false
    }
  }

  const legacyCategories = computed(() =>
    categories.value.filter(isLegacyCategory)
  )
  const hasLegacy = computed(() => legacyCategories.value.length > 0)

  /** Mark an id as saving in one of the per-row busy sets. */
  function markSaving(
    set: Ref<Set<string>>,
    id: string,
    active: boolean
  ): void {
    const next = new Set(set.value)
    if (active) next.add(id)
    else next.delete(id)
    set.value = next
  }

  // ── Search & quick filters ────────────────────────────────────────────────
  type CategoryStateFilter = 'all' | 'legacy'
  const categorySearch = ref('')
  const categoryStateFilter = ref<CategoryStateFilter>('all')
  /** Offered only while something is left to migrate: one choice is none. */
  const categoryStateOptions: SegmentedOption<CategoryStateFilter>[] = [
    { value: 'all', label: 'Toutes' },
    { value: 'legacy', label: 'À migrer' },
  ]

  /**
   * The subcategories a search found under a category whose own name does not
   * match: the closed row names them, or it would look like a wrong answer.
   */
  function matchedSubcategories(category: CategoryDto): SubcategoryDto[] {
    const term = normalizeForSearch(categorySearch.value)
    if (!term || normalizeForSearch(category.name).includes(term)) return []
    return subcategoriesFor(category.id).filter(sub =>
      normalizeForSearch(sub.name).includes(term)
    )
  }

  /** A category matches when its name does, or one of its subcategories'. */
  function matchesFilters(category: CategoryDto): boolean {
    const term = normalizeForSearch(categorySearch.value)
    if (term) {
      const inName = normalizeForSearch(category.name).includes(term)
      const inSubcategories = subcategoriesFor(category.id).some(sub =>
        normalizeForSearch(sub.name).includes(term)
      )
      if (!inName && !inSubcategories) return false
    }
    // The filter goes with the last legacy category: it must not outlive it.
    if (hasLegacy.value && categoryStateFilter.value === 'legacy')
      return isLegacyCategory(category)
    return true
  }

  /** Alphabetical. */
  function sortForDisplay(list: CategoryDto[]): CategoryDto[] {
    return [...list].sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }

  /**
   * The legacy categories come first, as one section whatever their type:
   * they are what needs doing. The catalogue follows, by kind.
   */
  const categorySections = computed(() => {
    const sections: { key: string; title: string; items: CategoryDto[] }[] = []
    sections.push({
      key: 'legacy',
      title: 'À migrer vers le catalogue',
      items: sortForDisplay(legacyCategories.value.filter(matchesFilters)),
    })
    for (const kind of ['EXPENSE', 'INCOME', 'TRANSFER'] as CategoryKind[]) {
      sections.push({
        key: kind.toLowerCase(),
        title: KIND_LABELS[kind],
        items: sortForDisplay(
          categories.value.filter(
            c => isCatalogCategory(c) && kindOf(c) === kind && matchesFilters(c)
          )
        ),
      })
    }
    return sections
  })

  const totalCategoryCount = computed(() => categories.value.length)
  const filteredCategoryCount = computed(() =>
    categorySections.value.reduce((sum, s) => sum + s.items.length, 0)
  )

  function clearCategoryFilters(): void {
    categorySearch.value = ''
    categoryStateFilter.value = 'all'
  }

  // ── Expand / collapse ─────────────────────────────────────────────────────
  const expanded = ref<Set<string>>(new Set())

  function isExpanded(categoryId: string): boolean {
    return expanded.value.has(categoryId)
  }

  function toggleExpanded(categoryId: string): void {
    const next = new Set(expanded.value)
    if (next.has(categoryId)) next.delete(categoryId)
    else next.add(categoryId)
    expanded.value = next
  }

  // ── Subcategories ─────────────────────────────────────────────────────────
  const subcategoriesByCategory = computed(() => {
    const map = new Map<string, SubcategoryDto[]>()
    for (const sub of subcategories.value) {
      const list = map.get(sub.categoryId)
      if (list) list.push(sub)
      else map.set(sub.categoryId, [sub])
    }
    for (const list of map.values()) {
      // "Autre" last, then by name.
      list.sort((a, b) => {
        const aOther = a.catalogKey?.endsWith('.other') ? 1 : 0
        const bOther = b.catalogKey?.endsWith('.other') ? 1 : 0
        if (aOther !== bOther) return aOther - bOther
        return a.name.localeCompare(b.name, 'fr')
      })
    }
    return map
  })

  function subcategoriesFor(categoryId: string): SubcategoryDto[] {
    return subcategoriesByCategory.value.get(categoryId) ?? []
  }

  function isLockedSubcategory(sub: SubcategoryDto): boolean {
    return typeof sub.catalogKey === 'string' && sub.catalogKey !== ''
  }

  function ownSubcategoriesFor(categoryId: string): SubcategoryDto[] {
    return subcategoriesFor(categoryId).filter(sub => !isLockedSubcategory(sub))
  }

  function catalogSubcategoriesFor(categoryId: string): SubcategoryDto[] {
    return subcategoriesFor(categoryId).filter(isLockedSubcategory)
  }

  /** Nothing is added under a transfer, whatever the catalogue put there. */
  function acceptsSubcategories(category: CategoryDto): boolean {
    return kindOf(category) !== 'TRANSFER'
  }

  const newSubcategoryNames = ref<Record<string, string>>({})
  const newSubcategoryNature = ref<Record<string, CategoryNature>>({})
  const newSubcategoryRhythm = ref<Record<string, CategoryRhythm>>({})
  const newSubcategoryErrors = ref<Record<string, string | undefined>>({})
  const creatingSubcategory = ref<Set<string>>(new Set())

  function onNewSubcategoryName(categoryId: string, value: string): void {
    newSubcategoryNames.value[categoryId] = value
    newSubcategoryErrors.value[categoryId] = undefined
  }

  /**
   * The server tells « padel » from « Padel » and would file under both.
   * Accents do count: « Marche » is not « Marché ».
   */
  function sameName(a: string, b: string): boolean {
    const key = (value: string) =>
      value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr')
    return key(a) === key(b)
  }

  /** The parent's defaults, shown as the initial choice so the user sees them. */
  function natureDraftFor(category: CategoryDto): CategoryNature | '' {
    return (
      newSubcategoryNature.value[category.id] ?? category.defaultNature ?? ''
    )
  }

  function rhythmDraftFor(category: CategoryDto): CategoryRhythm | '' {
    return (
      newSubcategoryRhythm.value[category.id] ?? category.defaultRhythm ?? ''
    )
  }

  /** What the chosen word means, under the field that chooses it. */
  function natureHintFor(category: CategoryDto): string | undefined {
    const nature = natureDraftFor(category)
    return nature ? NATURE_DEFINITIONS[nature] : undefined
  }

  function rhythmHintFor(category: CategoryDto): string | undefined {
    const rhythm = rhythmDraftFor(category)
    return rhythm ? RHYTHM_DEFINITIONS[rhythm] : undefined
  }

  async function addSubcategory(category: CategoryDto): Promise<void> {
    const name = newSubcategoryNames.value[category.id]?.trim() ?? ''
    if (name.length === 0 || creatingSubcategory.value.has(category.id)) return

    const twin = subcategoriesFor(category.id).find(s => sameName(s.name, name))
    if (twin) {
      newSubcategoryErrors.value[category.id] =
        `« ${twin.name} » existe déjà dans ${category.name}.`
      return
    }

    const nature = natureDraftFor(category)
    const rhythm = rhythmDraftFor(category)
    const isExpense = kindOf(category) === 'EXPENSE'
    markSaving(creatingSubcategory, category.id, true)
    try {
      const created = await api.createSubcategory({
        categoryId: category.id,
        name,
        ...(isExpense && nature ? { nature } : {}),
        ...(isExpense && rhythm ? { rhythm } : {}),
      })
      if (subcategories.value.some(s => s.id === created.id)) {
        toast.success(`« ${created.name} » existe déjà dans ${category.name}`)
      } else {
        subcategories.value = [...subcategories.value, created]
        toast.success(`Sous-catégorie « ${created.name} » ajoutée`)
      }
      newSubcategoryNames.value[category.id] = ''
      // Back to the parent's defaults: the attributes picked for one
      // subcategory must not slip, unseen, into the next.
      delete newSubcategoryNature.value[category.id]
      delete newSubcategoryRhythm.value[category.id]
    } catch (err) {
      console.error('Failed to create subcategory:', err)
      newSubcategoryErrors.value[category.id] =
        "La sous-catégorie n'a pas pu être ajoutée. Réessayez."
    } finally {
      markSaving(creatingSubcategory, category.id, false)
    }
  }

  // Deleting a subcategory never loses a transaction: the rows go to the
  // category's "Autre", and the dialog says so before asking.
  const subcategoryPendingDeletion = ref<SubcategoryDto | null>(null)
  const isDeletingSubcategory = ref(false)
  /** How many rows will move; null until known, and if it cannot be. */
  const pendingDeletionCount = ref<number | null>(null)

  const pendingDeletionCategory = computed(() =>
    categories.value.find(
      c => c.id === subcategoryPendingDeletion.value?.categoryId
    )
  )
  /** A legacy category has no « Autre » to fall back to. */
  const pendingDeletionFallback = computed(() =>
    subcategoriesFor(subcategoryPendingDeletion.value?.categoryId ?? '').some(
      s => s.catalogKey?.endsWith('.other')
    )
      ? 'dans « Autre »'
      : 'à la catégorie seule'
  )

  async function askDeleteSubcategory(sub: SubcategoryDto): Promise<void> {
    subcategoryPendingDeletion.value = sub
    pendingDeletionCount.value = null
    try {
      const page = await api.getTransactions({
        categoryId: sub.categoryId,
        subcategoryId: sub.id,
        limit: 1,
      })
      if (subcategoryPendingDeletion.value?.id === sub.id)
        pendingDeletionCount.value = page.meta.total
    } catch (err) {
      // The dialog then says the rule without the figure.
      console.error('Failed to count the transactions to refile:', err)
    }
  }

  async function confirmDeleteSubcategory(): Promise<void> {
    const sub = subcategoryPendingDeletion.value
    if (!sub || isDeletingSubcategory.value) return
    isDeletingSubcategory.value = true
    try {
      const result = await api.deleteSubcategory(sub.id)
      subcategories.value = subcategories.value.filter(s => s.id !== sub.id)
      subcategoryPendingDeletion.value = null
      const where = result.fallbackSubcategoryName
        ? `dans « ${result.fallbackSubcategoryName} »`
        : 'à la catégorie seule'
      const moved = count(
        result.refiledTransactions,
        'transaction reclassée',
        'transactions reclassées'
      )
      toast.success(
        result.refiledTransactions > 0
          ? `« ${sub.name} » supprimée — ${moved} ${where}`
          : `« ${sub.name} » supprimée`
      )
      // Its button left with it: the keyboard goes on from the category.
      await nextTick()
      document.getElementById(`category-toggle-${sub.categoryId}`)?.focus()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Erreur lors de la suppression'
      )
    } finally {
      isDeletingSubcategory.value = false
    }
  }

  // ── Rename (legacy only) ──────────────────────────────────────────────────
  // Transactions and budget plans point at the category by id, so they follow
  // a rename on their own.
  const renameDrafts = ref<Record<string, string>>({})
  const renameErrors = ref<Record<string, string | null>>({})
  const renameSaving = ref<Record<string, boolean>>({})

  function renameDraftFor(category: CategoryDto): string {
    return renameDrafts.value[category.id] ?? category.name
  }

  function onRenameDraftChange(categoryId: string, value: string): void {
    renameDrafts.value[categoryId] = value
    renameErrors.value[categoryId] = null
  }

  function isRenameDirty(category: CategoryDto): boolean {
    const draft = renameDrafts.value[category.id]
    if (draft === undefined) return false
    const trimmed = draft.trim()
    return trimmed !== category.name && trimmed.length > 0
  }

  async function submitRename(category: CategoryDto): Promise<void> {
    const draft = renameDrafts.value[category.id]?.trim() ?? ''
    if (draft.length === 0 || draft === category.name) return
    // The server refuses it too, but says so in English.
    const taken = categories.value.some(
      c => c.id !== category.id && c.type === category.type && c.name === draft
    )
    if (taken) {
      renameErrors.value[category.id] =
        `Une catégorie « ${draft} » existe déjà. Choisissez un autre nom.`
      return
    }

    renameSaving.value[category.id] = true
    renameErrors.value[category.id] = null
    try {
      const updated = await api.updateCategory(category.id, { name: draft })
      category.name = updated.name
      delete renameDrafts.value[category.id]
      toast.success(`Catégorie renommée en « ${updated.name} »`)
    } catch (err) {
      renameErrors.value[category.id] =
        err instanceof Error ? err.message : 'Erreur lors du renommage'
    } finally {
      renameSaving.value[category.id] = false
    }
  }

  function cancelRename(categoryId: string): void {
    delete renameDrafts.value[categoryId]
    renameErrors.value[categoryId] = null
  }

  // ── Icons ─────────────────────────────────────────────────────────────────
  const missingIconCount = computed(
    () =>
      categories.value.filter(c => !c.icon).length +
      subcategories.value.filter(s => !s.icon).length
  )
  const isGeneratingIcons = ref(false)

  async function generateIcons(): Promise<void> {
    if (isGeneratingIcons.value) return
    try {
      isGeneratingIcons.value = true
      const result = await api.generateCategoryIcons()
      toast.success(count(result.updated, 'icône générée', 'icônes générées'))
      await reloadAll()
    } catch (err) {
      console.error('Failed to generate icons:', err)
      toast.error('Erreur lors de la génération des icônes')
    } finally {
      isGeneratingIcons.value = false
    }
  }

  // ── Deletion (legacy only) ────────────────────────────────────────────────
  // The modal owns the impact inventory and the confirmation; the page only
  // opens it and cleans up once the deletion went through.
  const categoryPendingDeletion = ref<CategoryDto | null>(null)

  function askDelete(category: CategoryDto): void {
    categoryPendingDeletion.value = category
  }

  function cancelDelete(): void {
    categoryPendingDeletion.value = null
  }

  async function onDeleted(payload: {
    category: CategoryDto
    uncategorizedTransactions: number
  }): Promise<void> {
    const { category, uncategorizedTransactions } = payload
    categoryPendingDeletion.value = null
    categories.value = categories.value.filter(c => c.id !== category.id)
    expanded.value = new Set(
      [...expanded.value].filter(id => id !== category.id)
    )

    await loadSubcategories()

    toast.success(
      uncategorizedTransactions > 0
        ? `« ${category.name} » supprimée — ${count(uncategorizedTransactions, 'transaction', 'transactions')} sans catégorie`
        : `« ${category.name} » supprimée`
    )
  }
</script>

<template>
  <div class="space-y-8">
    <LegacyMigrationBanner v-if="hasLegacy" :count="legacyCategories.length" />

    <SettingsCard
      title="Catégories"
      description="Les catégories sont fixes. Dans chacune, vous pouvez ajouter vos propres sous-catégories."
    >
      <!-- Gone once everything has its icon: nothing is left to ask for. -->
      <template v-if="missingIconCount > 0 || isGeneratingIcons" #action>
        <BaseButton
          variant="tinted"
          class="w-full sm:w-auto"
          :loading="isGeneratingIcons"
          data-testid="generate-icons"
          @click="generateIcons"
        >
          <span aria-hidden="true">✨</span>
          <span>
            {{
              isGeneratingIcons
                ? 'Génération…'
                : `Générer les icônes manquantes (${missingIconCount})`
            }}
          </span>
        </BaseButton>
      </template>

      <div v-if="isLoadingCategories && totalCategoryCount === 0" class="py-8">
        <p class="text-center text-sm text-gray-500 dark:text-gray-400">
          Chargement…
        </p>
      </div>

      <InlineAlert
        v-else-if="categoriesLoadFailed && totalCategoryCount === 0"
        data-testid="categories-load-error"
        retry-label="Réessayer"
        retry-test-id="categories-retry"
        :retrying="isLoadingCategories"
        @retry="reloadAll"
      >
        Les catégories n'ont pas pu être chargées.
      </InlineAlert>

      <div v-else class="space-y-6">
        <!-- Search + quick state filters -->
        <div
          v-if="totalCategoryCount > 0"
          class="flex flex-col gap-3 sm:flex-row sm:items-center"
        >
          <div class="relative flex-1">
            <IconSearch
              class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500 dark:text-gray-400"
            />
            <BaseField
              v-model="categorySearch"
              type="text"
              size="sm"
              placeholder="Catégorie ou sous-catégorie…"
              label="Rechercher une catégorie ou une sous-catégorie"
              label-hidden
              class="pl-9 pr-9"
            />
            <!-- The span is what is placed: the button is `relative` for its
                 touch halo, which would win over an `absolute` of its own. -->
            <span
              v-if="categorySearch"
              class="absolute right-1 top-1/2 flex -translate-y-1/2"
            >
              <BaseIconButton
                size="sm"
                label="Effacer la recherche"
                @click="categorySearch = ''"
              >
                <IconClose />
              </BaseIconButton>
            </span>
          </div>

          <SegmentedControl
            v-if="hasLegacy"
            v-model="categoryStateFilter"
            size="sm"
            full-width
            label="Filtrer les catégories par état"
            :options="categoryStateOptions"
          />
        </div>

        <InlineAlert
          v-if="subcategoriesLoadFailed && totalCategoryCount > 0"
          data-testid="subcategories-load-error"
          retry-label="Réessayer"
          retry-test-id="subcategories-retry"
          :retrying="isLoadingSubcategories"
          @retry="loadSubcategories"
        >
          Les sous-catégories n'ont pas pu être chargées.
        </InlineAlert>

        <!-- No-match state -->
        <div
          v-if="totalCategoryCount > 0 && filteredCategoryCount === 0"
          class="rounded-lg border border-dashed border-gray-200 py-8 text-center text-sm text-gray-500 dark:border-slate-700 dark:text-gray-400"
        >
          Aucune catégorie ne correspond.
          <button
            type="button"
            class="ml-1 font-medium text-primary-700 hover:underline dark:text-primary-400"
            @click="clearCategoryFilters"
          >
            Réinitialiser les filtres
          </button>
        </div>

        <div
          v-for="section in categorySections"
          v-show="section.items.length > 0"
          :key="section.key"
          :data-testid="`category-section-${section.key}`"
        >
          <h3
            class="mb-1 px-3 text-sm font-medium text-gray-700 dark:text-gray-300"
          >
            {{ section.title }}
          </h3>

          <ul
            class="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-100 dark:divide-slate-700/60 dark:border-slate-700/60"
          >
            <li
              v-for="category in section.items"
              :key="category.id"
              data-testid="category-row"
            >
              <!-- The whole row opens the panel, not the chevron alone. -->
              <button
                :id="`category-toggle-${category.id}`"
                type="button"
                class="flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-slate-800/50"
                :aria-expanded="isExpanded(category.id)"
                :aria-controls="`category-panel-${category.id}`"
                data-testid="category-toggle"
                @click="toggleExpanded(category.id)"
              >
                <IconChevronRight
                  class="h-4 w-4 shrink-0 text-gray-500 transition-transform dark:text-gray-400"
                  :class="isExpanded(category.id) ? 'rotate-90' : ''"
                />
                <span class="min-w-0 flex-1">
                  <span class="flex items-center gap-2">
                    <CategoryIcon :icon="category.icon" :name="category.name">
                      <span class="text-sm text-gray-800 dark:text-gray-200">
                        {{ category.name }}
                      </span>
                    </CategoryIcon>
                    <span
                      v-if="isCatalogCategory(category)"
                      class="shrink-0 text-gray-400 dark:text-gray-500"
                      title="Catégorie du catalogue : ni renommée, ni supprimée"
                      data-testid="category-lock"
                    >
                      <span class="sr-only">, catégorie du catalogue</span>
                      <svg
                        class="h-3.5 w-3.5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                        />
                      </svg>
                    </span>
                    <span
                      v-else
                      class="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                      data-testid="category-legacy"
                    >
                      À migrer
                    </span>
                  </span>
                  <span
                    v-if="matchedSubcategories(category).length > 0"
                    class="mt-0.5 block text-xs text-gray-500 dark:text-gray-400"
                    data-testid="matched-subcategories"
                  >
                    Contient
                    {{
                      matchedSubcategories(category)
                        .map(sub => `« ${sub.name} »`)
                        .join(', ')
                    }}
                  </span>
                </span>
                <!-- What the user added is what they come back for: it shows
                     on the closed row, on a phone too. -->
                <span
                  v-if="
                    isCatalogCategory(category) &&
                    ownSubcategoriesFor(category.id).length > 0
                  "
                  class="shrink-0 text-xs font-medium text-gray-700 dark:text-gray-300"
                  data-testid="own-count"
                >
                  {{ ownSubcategoriesFor(category.id).length }} à vous
                </span>
                <span
                  v-if="subcategoriesFor(category.id).length > 0"
                  class="hidden shrink-0 text-xs text-gray-500 sm:inline dark:text-gray-400"
                >
                  {{
                    count(
                      subcategoriesFor(category.id).length,
                      'sous-catégorie',
                      'sous-catégories'
                    )
                  }}
                </span>
              </button>

              <!-- Detail panel -->
              <div
                v-show="isExpanded(category.id)"
                :id="`category-panel-${category.id}`"
                class="space-y-4 border-t border-gray-100 bg-gray-50/60 px-4 py-4 dark:border-slate-700/60 dark:bg-slate-800/40"
              >
                <!-- Legacy: the assistant, and the old powers until then -->
                <template v-if="isLegacyCategory(category)">
                  <div
                    class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-300"
                  >
                    Cette catégorie date d'avant le catalogue. L'assistant
                    replace ses transactions dans le catalogue, ligne par ligne,
                    et la supprime une fois vide.
                    <RouterLink
                      to="/settings/categories/migration"
                      class="ml-1 font-medium underline"
                      :data-testid="`migrate-category-${category.id}`"
                    >
                      Ouvrir l'assistant
                    </RouterLink>
                  </div>

                  <div>
                    <form
                      class="flex flex-col gap-2 sm:flex-row sm:items-end"
                      @submit.prevent="submitRename(category)"
                    >
                      <BaseField
                        label="Nom"
                        size="sm"
                        type="text"
                        maxlength="100"
                        class="flex-1"
                        :model-value="renameDraftFor(category)"
                        :disabled="renameSaving[category.id]"
                        data-testid="rename-input"
                        @update:model-value="
                          onRenameDraftChange(category.id, String($event))
                        "
                      />
                      <div class="flex gap-2">
                        <BaseButton
                          type="submit"
                          size="sm"
                          :disabled="!isRenameDirty(category)"
                          :loading="renameSaving[category.id]"
                        >
                          {{
                            renameSaving[category.id]
                              ? 'Enregistrement…'
                              : 'Renommer'
                          }}
                        </BaseButton>
                        <BaseButton
                          v-if="isRenameDirty(category)"
                          variant="secondary"
                          size="sm"
                          :disabled="renameSaving[category.id]"
                          @click="cancelRename(category.id)"
                        >
                          Annuler
                        </BaseButton>
                      </div>
                    </form>
                    <p
                      v-if="renameErrors[category.id]"
                      class="mt-2 text-sm text-red-600 dark:text-red-400"
                      data-testid="rename-error"
                    >
                      {{ renameErrors[category.id] }}
                    </p>
                  </div>
                </template>

                <!-- The user's own come first, with the form: they are the
                     only thing this panel lets anyone change. -->
                <div
                  v-if="acceptsSubcategories(category)"
                  data-testid="own-subcategories"
                >
                  <SectionLabel as="h4" class="mb-2">
                    Vos sous-catégories
                  </SectionLabel>
                  <ul
                    v-if="ownSubcategoriesFor(category.id).length > 0"
                    class="mb-3 flex flex-wrap gap-1.5"
                  >
                    <li
                      v-for="sub in ownSubcategoriesFor(category.id)"
                      :key="sub.id"
                      class="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs text-gray-700 ring-1 ring-gray-200 dark:bg-slate-900 dark:text-gray-300 dark:ring-slate-700"
                      data-testid="subcategory-chip"
                    >
                      <CategoryIcon :icon="sub.icon" :name="sub.name">
                        {{ sub.name }}
                      </CategoryIcon>
                      <CategoryAttributeBadges
                        v-if="kindOf(category) === 'EXPENSE'"
                        :nature="sub.nature"
                        :rhythm="sub.rhythm"
                      />
                      <button
                        type="button"
                        class="relative -mr-1 rounded-full p-1 text-gray-500 hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 pointer-coarse:before:absolute pointer-coarse:before:-inset-3 pointer-coarse:before:content-[''] dark:text-gray-400 dark:hover:bg-red-900/20 dark:hover:text-red-400"
                        :aria-label="`Supprimer la sous-catégorie ${sub.name}`"
                        :title="`Supprimer ${sub.name}`"
                        :data-testid="`delete-subcategory-${sub.id}`"
                        @click="askDeleteSubcategory(sub)"
                      >
                        <IconClose class="h-3.5 w-3.5" />
                      </button>
                    </li>
                  </ul>

                  <form
                    class="grid grid-cols-2 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_11rem_auto]"
                    @submit.prevent="addSubcategory(category)"
                  >
                    <!-- A field's class lands on its input: the cell is ours. -->
                    <div
                      class="col-span-2"
                      :class="
                        kindOf(category) === 'EXPENSE'
                          ? 'sm:col-span-1'
                          : 'sm:col-span-3'
                      "
                    >
                      <BaseField
                        :model-value="newSubcategoryNames[category.id] ?? ''"
                        size="sm"
                        type="text"
                        label="Nom de la nouvelle sous-catégorie"
                        :error="newSubcategoryErrors[category.id]"
                        data-testid="new-subcategory-name"
                        @update:model-value="
                          onNewSubcategoryName(category.id, String($event))
                        "
                      />
                    </div>
                    <template v-if="kindOf(category) === 'EXPENSE'">
                      <BaseField
                        as="select"
                        size="sm"
                        label="Nature"
                        :hint="natureHintFor(category)"
                        :model-value="natureDraftFor(category)"
                        @update:model-value="
                          newSubcategoryNature[category.id] =
                            $event as CategoryNature
                        "
                      >
                        <option
                          v-for="(label, value) in NATURE_LABELS"
                          :key="value"
                          :value="value"
                        >
                          {{ label }}
                        </option>
                      </BaseField>
                      <BaseField
                        as="select"
                        size="sm"
                        label="Rythme"
                        :hint="rhythmHintFor(category)"
                        :model-value="rhythmDraftFor(category)"
                        @update:model-value="
                          newSubcategoryRhythm[category.id] =
                            $event as CategoryRhythm
                        "
                      >
                        <option
                          v-for="(label, value) in RHYTHM_LABELS"
                          :key="value"
                          :value="value"
                        >
                          {{ label }}
                        </option>
                      </BaseField>
                    </template>
                    <BaseButton
                      type="submit"
                      size="sm"
                      class="col-span-2 sm:col-span-1 sm:mt-5"
                      :disabled="!newSubcategoryNames[category.id]?.trim()"
                      :loading="creatingSubcategory.has(category.id)"
                    >
                      Ajouter
                    </BaseButton>
                  </form>
                  <!-- There is no way to edit one: say it before, not after. -->
                  <p
                    v-if="newSubcategoryNames[category.id]?.trim()"
                    class="mt-2 text-xs text-gray-500 dark:text-gray-400"
                    data-testid="not-editable-note"
                  >
                    {{
                      kindOf(category) === 'EXPENSE'
                        ? 'Le nom, la nature et le rythme ne pourront plus être modifiés ensuite.'
                        : 'Le nom ne pourra plus être modifié ensuite.'
                    }}
                  </p>
                </div>

                <!-- The catalogue's, locked: read only. -->
                <div
                  v-if="isCatalogCategory(category)"
                  data-testid="catalog-note"
                >
                  <template
                    v-if="catalogSubcategoriesFor(category.id).length > 0"
                  >
                    <SectionLabel as="h4" class="mb-2">
                      Sous-catégories du catalogue
                    </SectionLabel>
                    <ul class="flex flex-wrap gap-1.5">
                      <li
                        v-for="sub in catalogSubcategoriesFor(category.id)"
                        :key="sub.id"
                        class="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs text-gray-700 ring-1 ring-gray-200 dark:bg-slate-900 dark:text-gray-300 dark:ring-slate-700"
                        data-testid="subcategory-chip"
                      >
                        <CategoryIcon :icon="sub.icon" :name="sub.name">
                          {{ sub.name }}
                        </CategoryIcon>
                        <CategoryAttributeBadges
                          v-if="kindOf(category) === 'EXPENSE'"
                          :nature="sub.nature"
                          :rhythm="sub.rhythm"
                        />
                      </li>
                    </ul>
                  </template>
                  <div
                    v-if="kindOf(category) === 'EXPENSE'"
                    class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400"
                  >
                    <span
                      >Une transaction sans sous-catégorie compte comme</span
                    >
                    <CategoryAttributeBadges
                      :nature="category.defaultNature"
                      :rhythm="category.defaultRhythm"
                    />
                  </div>
                  <p
                    v-else-if="kindOf(category) === 'TRANSFER'"
                    class="text-xs text-gray-500 dark:text-gray-400"
                    :class="
                      catalogSubcategoriesFor(category.id).length > 0
                        ? 'mt-3'
                        : ''
                    "
                  >
                    Un transfert n'est ni une dépense ni un revenu. Vous ne
                    pouvez pas y ajouter de sous-catégorie.
                  </p>
                </div>

                <div
                  v-if="isLegacyCategory(category)"
                  class="flex flex-wrap gap-2 border-t border-gray-200 pt-3 dark:border-slate-700"
                >
                  <BaseButton
                    variant="danger-outline"
                    size="sm"
                    class="flex-1 sm:flex-none"
                    :data-testid="`delete-category-${category.id}`"
                    @click="askDelete(category)"
                  >
                    Supprimer
                  </BaseButton>
                </div>
              </div>
            </li>
          </ul>
        </div>

        <div
          v-if="totalCategoryCount === 0"
          class="py-8 text-center text-gray-500 dark:text-gray-400"
        >
          Aucune catégorie. Le catalogue est créé à la première connexion.
        </div>
      </div>
    </SettingsCard>

    <DeleteCategoryModal
      :category="categoryPendingDeletion"
      @close="cancelDelete"
      @deleted="onDeleted"
    />

    <ConfirmDialog
      :open="subcategoryPendingDeletion !== null"
      title="Supprimer la sous-catégorie ?"
      :loading="isDeletingSubcategory"
      @confirm="confirmDeleteSubcategory"
      @cancel="subcategoryPendingDeletion = null"
    >
      <template v-if="pendingDeletionCount === 0">
        Aucune transaction n'est classée dans «
        {{ subcategoryPendingDeletion?.name }} ».
      </template>
      <template v-else-if="pendingDeletionCount !== null">
        <strong>{{
          count(pendingDeletionCount, 'transaction', 'transactions')
        }}</strong>
        de « {{ subcategoryPendingDeletion?.name }} »
        {{ pendingDeletionCount > 1 ? 'seront reclassées' : 'sera reclassée' }}
        {{ pendingDeletionFallback }}, sans quitter
        {{ pendingDeletionCategory?.name }}.
        <TransactionsLink
          v-if="subcategoryPendingDeletion"
          :to="
            transactionsLink({
              categoryId: subcategoryPendingDeletion.categoryId,
              subcategoryId: subcategoryPendingDeletion.id,
            })
          "
          :subject="subcategoryPendingDeletion.name"
          size="md"
          data-testid="subcategory-transactions-link"
        >
          {{ pendingDeletionCount > 1 ? 'Les voir' : 'La voir' }}
        </TransactionsLink>
      </template>
      <template v-else>
        Les transactions classées dans «
        {{ subcategoryPendingDeletion?.name }} » seront reclassées
        {{ pendingDeletionFallback }}, sans quitter leur catégorie.
      </template>
    </ConfirmDialog>
  </div>
</template>
