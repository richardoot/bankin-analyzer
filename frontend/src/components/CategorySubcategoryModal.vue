<script setup lang="ts">
  /**
   * Filing one transaction, named at the top: on a phone the dialog covers
   * the list, and nobody files a line they cannot read.
   *
   * The catalogue is a tree searched across both levels — typing "loyer"
   * surfaces Logement › Loyer. Choosing is filing: a category unfolds its
   * subcategories right under itself, and a subcategory (or « Catégorie
   * seule ») files at once. There is no confirm step; the page offers to
   * take the filing back instead. From the keyboard, Enter in the search
   * takes the highlighted match.
   *
   * An operation not filed yet opens on the category already given to the same
   * merchant, one tap to file. Its place is held from the start: every choice
   * files at once, so nothing may move under a finger when the answer comes.
   *
   * With `run`, the dialog stays open from one transaction to the next: the
   * page changes `operation` after each choice, and the footer carries
   * « Précédente » and « Passer ».
   *
   * No category is created here: the vocabulary is the catalogue's. A
   * subcategory of the user's own can still be added on the spot, inside
   * the chosen category, and takes that category's default attributes. A
   * category from before the catalogue is shown greyed with the reason: new
   * filings go to the catalogue, the assistant deals with the old ones.
   */
  import { ref, watch, computed, nextTick } from 'vue'
  import BaseModal from '@/components/ui/BaseModal.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import SectionLabel from '@/components/ui/SectionLabel.vue'
  import IconSpinner from '@/components/icons/IconSpinner.vue'
  import IconXCircle from '@/components/icons/IconXCircle.vue'
  import {
    api,
    type CategoryDto,
    type FilingSuggestionDto,
    type SubcategoryDto,
    type TransactionDto,
  } from '@/lib/api'
  import {
    isCatalogCategory,
    isLegacyCategory,
    kindOf,
    normalizeForSearch,
  } from '@/lib/categories'
  import { formatCurrency, formatDate } from '@/lib/formatters'
  import {
    recentFilings,
    rememberFiling,
    type Filing,
  } from '@/lib/recentFilings'
  import { useMediaQuery } from '@/composables/useMediaQuery'
  import CategoryAttributeBadges from '@/components/settings/CategoryAttributeBadges.vue'

  const props = withDefaults(
    defineProps<{
      isOpen: boolean
      transactionType: 'EXPENSE' | 'INCOME'
      currentCategoryId: string | null
      currentSubcategoryId: string | null
      /** The transaction being filed. */
      operation?: TransactionDto | null | undefined
      /** Filing one after the other: where we are (from 1), out of how many. */
      run?: { position: number; total: number } | null | undefined
    }>(),
    { operation: null, run: null }
  )

  const emit = defineEmits<{
    close: []
    select: [categoryId: string | null, subcategoryId: string | null]
    /** In a run: leave this one as it is, or come back to the one before. */
    skip: []
    previous: []
  }>()

  const categories = ref<CategoryDto[]>([])
  const subcategories = ref<SubcategoryDto[]>([])
  /** The category whose subcategories are unfolded. */
  const openCategoryId = ref<string | null>(null)
  const isLoading = ref(false)
  const isCreatingSubcategory = ref(false)
  const error = ref<string | null>(null)
  const newSubcategoryName = ref('')
  const searchQuery = ref('')
  const recents = ref<Filing[]>([])
  const content = ref<HTMLElement | null>(null)
  const searchField = ref<HTMLElement | null>(null)

  // Where there is a mouse there is a keyboard: the search takes the focus.
  // On a phone it would raise the virtual keyboard over the choices.
  const hasKeyboard = useMediaQuery('(pointer: fine)')

  const subcategoriesByCategory = computed(() => {
    const map = new Map<string, SubcategoryDto[]>()
    for (const sub of subcategories.value) {
      const list = map.get(sub.categoryId)
      if (list) list.push(sub)
      else map.set(sub.categoryId, [sub])
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        const aOther = a.catalogKey?.endsWith('.other') ? 1 : 0
        const bOther = b.catalogKey?.endsWith('.other') ? 1 : 0
        if (aOther !== bOther) return aOther - bOther
        return a.name.localeCompare(b.name, 'fr')
      })
    }
    return map
  })

  function subcategoriesOf(categoryId: string): SubcategoryDto[] {
    return subcategoriesByCategory.value.get(categoryId) ?? []
  }

  const term = computed(() => normalizeForSearch(searchQuery.value))

  /** The subcategories of a category whose name matches the search. */
  function matchingSubcategories(category: CategoryDto): SubcategoryDto[] {
    if (!term.value) return []
    return subcategoriesOf(category.id).filter(sub =>
      normalizeForSearch(sub.name).includes(term.value)
    )
  }

  function matches(category: CategoryDto): boolean {
    if (!term.value) return true
    return (
      normalizeForSearch(category.name).includes(term.value) ||
      matchingSubcategories(category).length > 0
    )
  }

  function listed(keep: (category: CategoryDto) => boolean): CategoryDto[] {
    return categories.value
      .filter(c => keep(c) && matches(c))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }

  interface Section {
    key: 'catalog' | 'transfer' | 'legacy'
    label: string
    items: CategoryDto[]
  }

  /**
   * The catalogue, the only place a new filing goes; the transfers, which
   * accept a row from either side (filing under one turns a purchase-looking
   * row into money moved, and the type follows); then the categories from
   * before the catalogue, greyed, so a current filing among them stays
   * legible without taking a new one.
   */
  const sections = computed<Section[]>(() =>
    (
      [
        {
          key: 'catalog',
          label: 'Catégorie',
          items: listed(
            c => c.type === props.transactionType && isCatalogCategory(c)
          ),
        },
        {
          key: 'transfer',
          label: 'Transferts',
          items: listed(c => isCatalogCategory(c) && kindOf(c) === 'TRANSFER'),
        },
        {
          key: 'legacy',
          label: 'Avant le catalogue',
          items: listed(
            c => c.type === props.transactionType && isLegacyCategory(c)
          ),
        },
      ] satisfies Section[]
    ).filter(section => section.items.length > 0)
  )

  const nothingMatches = computed(
    () => searchQuery.value !== '' && sections.value.length === 0
  )

  /** 0 for a name that starts with the search, 1 for one of its words, 2 inside a word. */
  function matchRank(name: string): number | null {
    const at = normalizeForSearch(name)
    if (at.startsWith(term.value)) return 0
    if (at.split(/[\s'’-]+/).some(word => word.startsWith(term.value))) return 1
    return at.includes(term.value) ? 2 : null
  }

  /** What Enter takes from the search: the closest name, categories first. */
  const bestMatch = computed<{
    categoryId: string
    subcategoryId: string | null
  } | null>(() => {
    if (!term.value) return null
    const names = sections.value
      .filter(section => section.key !== 'legacy')
      .flatMap(section => section.items)
      .flatMap(category => [
        { categoryId: category.id, subcategoryId: null, name: category.name },
        ...matchingSubcategories(category).map(sub => ({
          categoryId: category.id,
          subcategoryId: sub.id,
          name: sub.name,
        })),
      ])
    for (const rank of [0, 1, 2]) {
      const found = names
        .filter(n => matchRank(n.name) === rank)
        .sort(
          (a, b) =>
            Number(a.subcategoryId !== null) - Number(b.subcategoryId !== null)
        )[0]
      if (found) return found
    }
    return null
  })

  function isBest(categoryId: string, subcategoryId: string | null): boolean {
    return (
      bestMatch.value?.categoryId === categoryId &&
      bestMatch.value.subcategoryId === subcategoryId
    )
  }

  const MAX_RECENTS = 4
  /** The last filings that fit this side, named in full for whoever hovers. */
  const recentChoices = computed(() =>
    recents.value
      .flatMap(filing => {
        const category = categories.value.find(c => c.id === filing.categoryId)
        if (!category || !isCatalogCategory(category)) return []
        if (
          category.type !== props.transactionType &&
          kindOf(category) !== 'TRANSFER'
        )
          return []
        const sub = filing.subcategoryId
          ? subcategories.value.find(s => s.id === filing.subcategoryId)
          : null
        if (sub === undefined) return []
        const path = sub ? `${category.name} › ${sub.name}` : category.name
        return [
          {
            ...filing,
            icon: category.icon,
            path,
            // « Autre » alone says nothing: every category has one.
            label: sub && !sub.catalogKey?.endsWith('.other') ? sub.name : path,
          },
        ]
      })
      .slice(0, MAX_RECENTS)
  )

  /** What the merchant was filed under before; undefined while it is read. */
  const suggestion = ref<FilingSuggestionDto | null | undefined>(null)

  const asksSuggestion = computed(
    () => !!props.operation && props.currentCategoryId === null
  )

  async function loadSuggestion(): Promise<void> {
    const id = props.operation?.id
    if (!id || !asksSuggestion.value) {
      suggestion.value = null
      return
    }
    suggestion.value = undefined
    let found: FilingSuggestionDto | null = null
    try {
      found = await api.getFilingSuggestion(id)
    } catch {
      // A help, not a step: the catalogue below is enough to file.
    }
    if (props.operation?.id === id) suggestion.value = found
  }

  const suggestedChoice = computed(() => {
    const filing = suggestion.value
    if (!filing) return null
    const category = categories.value.find(c => c.id === filing.categoryId)
    if (!category) return null
    const sub = subcategories.value.find(s => s.id === filing.subcategoryId)
    return {
      categoryId: category.id,
      subcategoryId: sub?.id ?? null,
      icon: category.icon,
      path: sub ? `${category.name} › ${sub.name}` : category.name,
    }
  })

  function canAddSubcategory(category: CategoryDto): boolean {
    return isCatalogCategory(category) && kindOf(category) !== 'TRANSFER'
  }

  function isCurrent(categoryId: string, subcategoryId: string | null) {
    return (
      props.currentCategoryId === categoryId &&
      props.currentSubcategoryId === subcategoryId
    )
  }

  /**
   * The second tap of a double tap lands on the next transaction of a run,
   * under the very same button: too soon to be meant for it.
   */
  const DOUBLE_TAP_MS = 300
  let steppedAt = 0

  /** Start on a transaction: its own category unfolded, nothing searched. */
  function reset(): void {
    openCategoryId.value = props.currentCategoryId
    newSubcategoryName.value = ''
    searchQuery.value = ''
    error.value = null
    recents.value = recentFilings()
  }

  watch(
    () => props.isOpen,
    async isOpen => {
      if (!isOpen) return
      reset()
      void loadSuggestion()
      await load()
      revealPanel()
    },
    { immediate: true }
  )

  // The next transaction of a run, in the same dialog.
  watch(
    () => props.operation?.id,
    async (id, previous) => {
      if (!props.isOpen || !id || !previous) return
      steppedAt = Date.now()
      reset()
      void loadSuggestion()
      await nextTick()
      content.value?.scrollIntoView?.({ block: 'start' })
      revealPanel()
      if (hasKeyboard.value) searchField.value?.querySelector('input')?.focus()
    }
  )

  async function load() {
    // The lists of the last opening serve while they are read again: ten
    // transactions in a row must not wait for the same answer ten times.
    isLoading.value = categories.value.length === 0
    try {
      const [cats, subs] = await Promise.all([
        api.getCategories(),
        api.getSubcategories(),
      ])
      categories.value = cats
      subcategories.value = subs
    } catch (e) {
      error.value = 'Erreur lors du chargement des catégories'
      console.error(e)
    } finally {
      isLoading.value = false
    }
  }

  function panel(): HTMLElement | null {
    return (
      content.value?.querySelector('[data-testid="subcategory-panel"]') ?? null
    )
  }

  function revealPanel(): void {
    void nextTick(() => panel()?.scrollIntoView?.({ block: 'nearest' }))
  }

  async function createSubcategory(category: CategoryDto) {
    const name = newSubcategoryName.value.trim()
    if (!name || isCreatingSubcategory.value) return

    isCreatingSubcategory.value = true
    error.value = null
    try {
      const created = await api.createSubcategory({
        categoryId: category.id,
        name,
      })
      if (!subcategories.value.some(s => s.id === created.id)) {
        subcategories.value = [...subcategories.value, created]
      }
      newSubcategoryName.value = ''
      file(category.id, created.id)
    } catch (e) {
      error.value = 'Erreur lors de la création de la sous-catégorie'
      console.error(e)
    } finally {
      isCreatingSubcategory.value = false
    }
  }

  /** Unfold a category — or file at once when there is nothing under it. */
  function pickCategory(category: CategoryDto): void {
    if (
      subcategoriesOf(category.id).length === 0 &&
      !canAddSubcategory(category)
    ) {
      file(category.id, null)
      return
    }
    if (openCategoryId.value !== category.id) newSubcategoryName.value = ''
    openCategoryId.value = category.id
    revealPanel()
  }

  function pickBestMatch(): void {
    const best = bestMatch.value
    if (!best) return
    if (best.subcategoryId) {
      file(best.categoryId, best.subcategoryId)
      return
    }
    const category = categories.value.find(c => c.id === best.categoryId)
    if (!category) return
    pickCategory(category)
    // The keyboard goes on with the second level.
    void nextTick(() => panel()?.querySelector('button')?.focus())
  }

  function file(categoryId: string | null, subcategoryId: string | null): void {
    if (Date.now() - steppedAt < DOUBLE_TAP_MS) return
    if (categoryId) rememberFiling({ categoryId, subcategoryId })
    emit('select', categoryId, subcategoryId)
  }

  const CARD_BASE =
    'flex min-h-[52px] w-full items-center gap-2 rounded-xl p-2.5 text-left transition-colors'
  const CARD_IDLE =
    'bg-gray-50 hover:bg-gray-100 dark:bg-slate-800 dark:hover:bg-slate-700'
  const CARD_SELECTED =
    'bg-primary-50 ring-2 ring-primary-500 dark:bg-primary-500/10 dark:ring-primary-400'
  const BADGE =
    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-semibold'
  const BADGE_IDLE =
    'bg-gray-200 text-gray-500 dark:bg-slate-700 dark:text-gray-400'
  const CHIP_BASE =
    'inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 sm:min-h-0'
  const CHIP_IDLE =
    'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-800 dark:text-gray-300 dark:hover:bg-slate-700'
  const CHIP_ON_PANEL =
    'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-100 dark:bg-slate-800 dark:text-gray-300 dark:ring-slate-700 dark:hover:bg-slate-700'
  const CHIP_SELECTED =
    'bg-primary-100 text-primary-700 ring-2 ring-primary-500 dark:bg-primary-500/20 dark:text-primary-300 dark:ring-primary-400'

  const title = computed(() => {
    if (props.run) return 'Classer à la suite'
    return props.currentCategoryId
      ? 'Modifier la catégorie'
      : 'Choisir une catégorie'
  })
</script>

<template>
  <BaseModal
    :open="isOpen"
    :title="title"
    :subtitle="run ? `Opération ${run.position} sur ${run.total}` : undefined"
    max-width="lg"
    tall
    @close="emit('close')"
  >
    <template #subheader>
      <div
        v-if="operation"
        class="mb-3 rounded-lg bg-gray-50 px-3 py-2 dark:bg-slate-800"
        aria-live="polite"
        data-testid="filing-operation"
      >
        <div class="flex items-baseline justify-between gap-3">
          <p
            class="line-clamp-2 min-w-0 text-sm font-medium break-words text-gray-900 dark:text-gray-100"
          >
            {{ operation.description }}
          </p>
          <p
            class="shrink-0 text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100"
          >
            {{ formatCurrency(operation.amount) }}
          </p>
        </div>
        <p class="truncate text-xs text-gray-600 dark:text-gray-400">
          {{ formatDate(operation.date) }} · {{ operation.account }}
          <template v-if="operation.note"> · {{ operation.note }}</template>
        </p>
      </div>
      <div ref="searchField">
        <BaseField
          v-model="searchQuery"
          type="search"
          size="sm"
          label="Rechercher une catégorie ou une sous-catégorie"
          label-hidden
          placeholder="Rechercher une catégorie…"
          autocomplete="off"
          enterkeyhint="done"
          data-testid="category-search"
          :data-autofocus="hasKeyboard ? '' : undefined"
          @keydown.enter.prevent="pickBestMatch"
        />
      </div>
    </template>

    <div ref="content">
      <InlineAlert v-if="error" class="mb-4">{{ error }}</InlineAlert>

      <div
        v-if="isLoading"
        class="flex flex-col items-center justify-center py-12 text-sm text-gray-500 dark:text-gray-400"
      >
        <IconSpinner class="h-8 w-8 text-primary-500" />
        <p class="mt-3">Chargement…</p>
      </div>

      <template v-else>
        <!-- What this merchant was filed under before. The row keeps its
             height whatever the answer. -->
        <div
          v-if="!term && asksSuggestion"
          class="mb-4"
          data-testid="filing-suggestion"
        >
          <SectionLabel class="mb-2">Déjà choisi pour ce marchand</SectionLabel>
          <div class="flex h-10 items-center">
            <button
              v-if="suggestedChoice"
              type="button"
              :class="[CHIP_BASE, CHIP_IDLE]"
              :title="suggestedChoice.path"
              data-testid="pick-suggestion"
              @click="
                file(suggestedChoice.categoryId, suggestedChoice.subcategoryId)
              "
            >
              <span v-if="suggestedChoice.icon" aria-hidden="true">{{
                suggestedChoice.icon
              }}</span>
              <span class="min-w-0 truncate">{{ suggestedChoice.path }}</span>
            </button>
            <p v-else class="text-sm text-gray-600 dark:text-gray-400">
              {{
                suggestion === undefined ? 'Recherche…' : 'Rien pour le moment'
              }}
            </p>
          </div>
        </div>

        <!-- The last filings, one tap each -->
        <div v-if="!term && recentChoices.length > 0" class="mb-4">
          <SectionLabel class="mb-2">Derniers choix</SectionLabel>
          <div
            class="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap"
            data-testid="recent-filings"
          >
            <button
              v-for="recent in recentChoices"
              :key="`${recent.categoryId}-${recent.subcategoryId}`"
              type="button"
              :class="[CHIP_BASE, CHIP_IDLE]"
              :title="recent.path"
              :aria-label="recent.path"
              @click="file(recent.categoryId, recent.subcategoryId)"
            >
              <span v-if="recent.icon" aria-hidden="true">{{
                recent.icon
              }}</span>
              <span
                class="line-clamp-2 min-w-0 leading-tight sm:line-clamp-1"
                >{{ recent.label }}</span
              >
            </button>
          </div>
        </div>

        <section v-for="section in sections" :key="section.key" class="mb-4">
          <SectionLabel class="mb-2">{{ section.label }}</SectionLabel>

          <!-- Dense: the panel takes the whole row under its category, and
               the next category fills the hole it would leave beside it. -->
          <div
            class="grid grid-flow-dense gap-2 sm:grid-cols-2"
            :class="term ? 'grid-cols-1' : 'grid-cols-2'"
          >
            <template v-for="cat in section.items" :key="cat.id">
              <!-- From before the catalogue: legible, not a pick -->
              <div
                v-if="section.key === 'legacy'"
                class="flex items-center gap-2 rounded-xl border border-dashed border-amber-200 p-2.5 text-left opacity-70 dark:border-amber-900/50"
                :class="
                  openCategoryId === cat.id
                    ? 'bg-amber-50 dark:bg-amber-900/20'
                    : 'bg-gray-50 dark:bg-slate-800'
                "
                title="Catégorie d'avant le catalogue : à migrer depuis les réglages"
                data-testid="legacy-category"
              >
                <span :class="[BADGE, BADGE_IDLE, 'text-sm']">
                  {{ cat.icon || cat.name.charAt(0).toUpperCase() }}
                </span>
                <span class="min-w-0">
                  <span
                    class="block truncate text-sm font-medium text-gray-600 dark:text-gray-400"
                  >
                    {{ cat.name }}
                  </span>
                  <span
                    class="block text-[10px] text-amber-700 dark:text-amber-400"
                  >
                    À migrer
                  </span>
                </span>
              </div>

              <!-- The card is a button; the search hits are their own
                   buttons under it. -->
              <div
                v-else
                class="flex flex-col rounded-xl"
                :class="
                  openCategoryId === cat.id || isBest(cat.id, null)
                    ? CARD_SELECTED
                    : CARD_IDLE
                "
              >
                <button
                  type="button"
                  :class="CARD_BASE"
                  :aria-expanded="openCategoryId === cat.id"
                  :data-testid="`pick-category-${cat.id}`"
                  @click="pickCategory(cat)"
                >
                  <span
                    :class="[
                      BADGE,
                      cat.icon ? 'text-lg' : 'text-sm',
                      openCategoryId === cat.id
                        ? 'bg-primary-100 text-primary-700 dark:bg-primary-500/20 dark:text-primary-400'
                        : BADGE_IDLE,
                    ]"
                  >
                    {{ cat.icon || cat.name.charAt(0).toUpperCase() }}
                  </span>
                  <span
                    class="line-clamp-2 min-w-0 text-sm leading-tight font-medium text-gray-700 dark:text-gray-300"
                    :title="cat.name"
                  >
                    {{ cat.name }}
                  </span>
                  <span
                    v-if="isBest(cat.id, null)"
                    class="ml-auto shrink-0 text-xs text-primary-700 pointer-coarse:hidden dark:text-primary-400"
                    >Entrée ↵</span
                  >
                </button>
                <!-- The subcategories the search found, one click each -->
                <div
                  v-if="matchingSubcategories(cat).length > 0"
                  class="flex flex-wrap gap-1.5 px-2.5 pb-2.5"
                  data-testid="search-hits"
                >
                  <button
                    v-for="sub in matchingSubcategories(cat)"
                    :key="sub.id"
                    type="button"
                    :class="[
                      CHIP_BASE,
                      isBest(cat.id, sub.id) ? CHIP_SELECTED : CHIP_ON_PANEL,
                    ]"
                    @click="file(cat.id, sub.id)"
                  >
                    › {{ sub.name }}
                    <span
                      v-if="isBest(cat.id, sub.id)"
                      class="shrink-0 text-xs font-normal pointer-coarse:hidden"
                      >Entrée ↵</span
                    >
                  </button>
                </div>
              </div>

              <!-- The second level, right under its category -->
              <div
                v-if="openCategoryId === cat.id"
                class="col-span-full rounded-xl border border-primary-200 bg-primary-50/50 p-3 dark:border-primary-500/30 dark:bg-primary-500/5"
                data-testid="subcategory-panel"
              >
                <SectionLabel class="mb-2">
                  Choisissez une sous-catégorie
                </SectionLabel>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    :class="[
                      CHIP_BASE,
                      isCurrent(cat.id, null) ? CHIP_SELECTED : CHIP_ON_PANEL,
                    ]"
                    :aria-pressed="isCurrent(cat.id, null)"
                    data-testid="pick-category-alone"
                    @click="file(cat.id, null)"
                  >
                    Catégorie seule
                  </button>
                  <button
                    v-for="sub in subcategoriesOf(cat.id)"
                    :key="sub.id"
                    type="button"
                    :class="[
                      CHIP_BASE,
                      isCurrent(cat.id, sub.id) ? CHIP_SELECTED : CHIP_ON_PANEL,
                    ]"
                    :aria-pressed="isCurrent(cat.id, sub.id)"
                    :data-testid="`pick-subcategory-${sub.id}`"
                    @click="file(cat.id, sub.id)"
                  >
                    <span v-if="sub.icon">{{ sub.icon }}</span>
                    {{ sub.name }}
                    <!-- On a phone each badge pushed its chip onto a line of
                         its own: the names alone fit two or three a line. -->
                    <CategoryAttributeBadges
                      v-if="transactionType === 'EXPENSE'"
                      class="max-sm:hidden"
                      :nature="sub.nature"
                      :rhythm="sub.rhythm"
                    />
                  </button>
                </div>

                <div
                  v-if="canAddSubcategory(cat)"
                  class="mt-3 flex items-start gap-2"
                >
                  <div class="min-w-0 flex-1">
                    <BaseField
                      v-model="newSubcategoryName"
                      type="text"
                      size="sm"
                      label="Nouvelle sous-catégorie"
                      label-hidden
                      placeholder="Nouvelle sous-catégorie…"
                      data-testid="new-subcategory-name"
                      @keyup.enter="createSubcategory(cat)"
                    />
                  </div>
                  <BaseButton
                    size="sm"
                    variant="secondary"
                    class="min-h-[38px]"
                    :disabled="!newSubcategoryName.trim()"
                    :loading="isCreatingSubcategory"
                    data-testid="create-subcategory"
                    @click="createSubcategory(cat)"
                  >
                    Créer et classer
                  </BaseButton>
                </div>
                <p
                  v-else-if="isLegacyCategory(cat)"
                  class="mt-3 text-xs text-amber-700 dark:text-amber-400"
                >
                  Catégorie d'avant le catalogue : choisissez une catégorie du
                  catalogue, ou migrez celle-ci depuis les réglages.
                </p>
              </div>
            </template>
          </div>
        </section>

        <p
          v-if="nothingMatches"
          class="py-6 text-center text-sm text-gray-500 dark:text-gray-400"
        >
          Rien ne correspond à « {{ searchQuery }} »
        </p>

        <!-- Taking the filing off, when there is one -->
        <button
          v-if="currentCategoryId !== null && !term"
          type="button"
          :class="[CARD_BASE, CARD_IDLE]"
          data-testid="unfile"
          @click="file(null, null)"
        >
          <span :class="[BADGE, BADGE_IDLE]">
            <IconXCircle class="h-4 w-4" />
          </span>
          <span class="text-sm font-medium text-gray-600 dark:text-gray-400">
            À classer
          </span>
        </button>
      </template>
    </div>

    <template v-if="run" #footer>
      <div class="flex w-full gap-2">
        <BaseButton
          variant="secondary"
          class="flex-1"
          :disabled="run.position === 1"
          data-testid="filing-previous"
          @click="emit('previous')"
        >
          Précédente
        </BaseButton>
        <BaseButton
          variant="secondary"
          class="flex-1"
          data-testid="filing-skip"
          @click="emit('skip')"
        >
          {{ currentCategoryId === null ? 'Passer' : 'Suivante' }}
        </BaseButton>
      </div>
    </template>
  </BaseModal>
</template>
