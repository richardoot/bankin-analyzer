<script setup lang="ts">
  /**
   * The migration assistant: replacing the categories from before the
   * catalogue, one at a time, in three steps.
   *
   *  1. Pick a legacy category. Each is listed with its rows and how many of
   *     its lines already have a suggestion.
   *  2. Decide every line — each legacy subcategory, plus the rows filed at
   *     the category alone. The table opens pre-filled with the dictionary's
   *     guesses, each labelled with what it rests on, and the user corrects.
   *     The choices are kept (`lib/legacyDrafts`): looking at a line's
   *     transactions, or at another category, does not cost them.
   *  3. Read what it will do — rows moved, sent back to filing, kept; type
   *     changes; envelopes — then confirm. There is no undo, and it says so.
   *
   * The category and the preview are in the URL, so the browser's Back
   * walks the steps instead of leaving the assistant.
   *
   * The decisions travel as the server expects them; whether an arrangement
   * is possible is the server's call. The refusals the form can foresee are
   * said on the line, in French, before asking.
   */
  import { computed, nextTick, onMounted, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { api } from '@/lib/api'
  import type {
    CategoryDto,
    LegacyCategoryDto,
    LegacyDecisionDto,
    LegacyLineDto,
    LegacyMigrationPreviewDto,
    LegacyMigrationResultDto,
    SubcategoryDto,
    TagDto,
  } from '@/lib/api'
  import {
    isCatalogCategory,
    kindOf,
    normalizeForSearch,
  } from '@/lib/categories'
  import { formatCurrency, plural } from '@/lib/formatters'
  import { lineKey, readSavedDrafts, saveDraft } from '@/lib/legacyDrafts'
  import type { SavedLine } from '@/lib/legacyDrafts'
  import { useReturnPlace } from '@/composables/useReturnPlace'
  import { useToast } from '@/composables/useToast'
  import CategoryIcon from '@/components/CategoryIcon.vue'
  import SettingsCard from '@/components/settings/SettingsCard.vue'
  import BackLink from '@/components/ui/BackLink.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import StepIndicator from '@/components/ui/StepIndicator.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import IconChevronRight from '@/components/icons/IconChevronRight.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'
  import { NO_CATEGORY, transactionsLink } from '@/lib/transactionsLink'

  const route = useRoute()
  const router = useRouter()
  const toast = useToast()

  const STEPS = ['Catégorie', 'Décisions', 'Aperçu']
  const place = useReturnPlace(() => null)

  // ── Data ──────────────────────────────────────────────────────────────────
  const legacy = ref<LegacyCategoryDto[]>([])
  const categories = ref<CategoryDto[]>([])
  const subcategories = ref<SubcategoryDto[]>([])
  const tags = ref<TagDto[]>([])
  const isLoading = ref(false)
  const loadError = ref<string | null>(null)

  async function load(): Promise<void> {
    isLoading.value = true
    loadError.value = null
    try {
      const [overview, cats, subs, tagList] = await Promise.all([
        api.getLegacyCategories(),
        api.getCategories(),
        api.getSubcategories(),
        api.getTags(),
      ])
      categories.value = cats
      subcategories.value = subs
      tags.value = tagList
      // Last: the open category's choices are rebuilt from the three above.
      legacy.value = overview.categories
    } catch (err) {
      loadError.value =
        err instanceof Error
          ? err.message
          : 'Impossible de charger les catégories'
    } finally {
      isLoading.value = false
    }
  }

  // Steps change on a page already drawn; the first drawing is not one.
  const isDrawn = ref(false)
  onMounted(async () => {
    await load()
    await place.restore()
    await nextTick()
    isDrawn.value = true
  })

  // ── Step 1: the legacy category ───────────────────────────────────────────
  const selected = computed(
    () => legacy.value.find(c => c.id === route.query.category) ?? null
  )
  const step = computed<1 | 2 | 3>(() => {
    if (!selected.value) return 1
    // A preview is never read back from the URL alone: a reload, or a choice
    // changed since, falls back to the decisions.
    return route.query.step === 'apercu' && preview.value ? 3 : 2
  })

  /**
   * Two different jobs: the categories from before the catalogue have to go;
   * a subcategory of the user's own inside a catalogue category may well be
   * there on purpose, and nothing presses.
   */
  const groups = computed(() =>
    [
      {
        key: 'legacy',
        title: 'Catégories à migrer',
        hint: null,
        items: legacy.value.filter(c => !c.isCatalog),
      },
      {
        key: 'tidy',
        title: 'Sous-catégories hors catalogue',
        hint: 'Facultatif : gardez celles que vous avez créées pour vous, rangez les autres.',
        items: legacy.value.filter(c => c.isCatalog),
      },
    ].filter(group => group.items.length > 0)
  )

  /**
   * No suggestion worth the name. Inside a catalogue category that includes
   * « the category itself »: a subcategory the dictionary does not know is
   * the user's own, and pouring it into its category would undo a choice.
   */
  function isUnrecognised(
    line: LegacyLineDto,
    category: LegacyCategoryDto
  ): boolean {
    return (
      line.suggestion === null ||
      (category.isCatalog && line.suggestion.basis === 'category')
    )
  }

  function suggestedCount(category: LegacyCategoryDto): number {
    return category.lines.filter(l => !isUnrecognised(l, category)).length
  }

  // Read again each time the list comes back on screen.
  const savedIds = computed(
    () => new Set(step.value === 1 ? Object.keys(readSavedDrafts()) : [])
  )

  function choose(category: LegacyCategoryDto): void {
    outcome.value = null
    void router.push({ query: { category: category.id } })
  }

  // ── Step 2: one decision per line ─────────────────────────────────────────
  /**
   * The dropdown value encodes the whole filing:
   *   CATALOG:<categoryKey>            → the category alone
   *   CATALOG:<categoryKey>:<subKey>   → one of its catalogue subcategories
   *   CUSTOM:<categoryKey>             → a subcategory of the user's own, named beside
   *   UNFILE | KEEP
   */
  interface LineDraft {
    line: LegacyLineDto
    choice: string
    customName: string
    tagId: string | null
  }
  const drafts = ref<LineDraft[]>([])

  const targets = computed(() =>
    categories.value.filter(
      c =>
        isCatalogCategory(c) &&
        (kindOf(c) === 'TRANSFER' ||
          (selected.value && c.type === selected.value.type))
    )
  )

  function subcategoriesOf(category: CategoryDto): SubcategoryDto[] {
    return subcategories.value
      .filter(s => s.categoryId === category.id && s.catalogKey)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }

  function suggestedDraft(
    line: LegacyLineDto,
    category: LegacyCategoryDto
  ): LineDraft {
    const s = isUnrecognised(line, category) ? null : line.suggestion
    let choice = 'KEEP'
    if (s?.action === 'UNFILE') choice = 'UNFILE'
    else if (s?.action === 'CATALOG' && s.categoryKey) {
      choice = s.subcategoryKey
        ? `CATALOG:${s.categoryKey}:${s.subcategoryKey}`
        : `CATALOG:${s.categoryKey}`
    }
    const tag = s?.tagName
      ? (tags.value.find(
          t =>
            normalizeForSearch(t.name) ===
            normalizeForSearch(s.tagName as string)
        ) ?? null)
      : null
    return { line, choice, customName: '', tagId: tag?.id ?? null }
  }

  /** A saved choice whose target or tag is gone falls back to the suggestion. */
  function isStillPossible(saved: SavedLine): boolean {
    if (saved.tagId && !tags.value.some(t => t.id === saved.tagId)) return false
    if (saved.choice === 'UNFILE' || saved.choice === 'KEEP') return true
    const [, categoryKey, subcategoryKey] = saved.choice.split(':')
    const target = targets.value.find(t => t.catalogKey === categoryKey)
    if (!target) return false
    return (
      !subcategoryKey ||
      subcategoriesOf(target).some(s => s.catalogKey === subcategoryKey)
    )
  }

  function openDecisions(category: LegacyCategoryDto): void {
    const saved = readSavedDrafts()[category.id]
    drafts.value = category.lines.map(line => {
      const draft = suggestedDraft(line, category)
      const kept = saved?.[lineKey(line.sourceSubcategoryId)]
      return kept && isStillPossible(kept) ? { ...draft, ...kept } : draft
    })
  }

  function resetDecisions(): void {
    const category = selected.value
    if (!category) return
    drafts.value = category.lines.map(line => suggestedDraft(line, category))
  }

  const isEdited = computed(() => {
    const category = selected.value
    if (!category) return false
    return drafts.value.some(draft => {
      const suggested = suggestedDraft(draft.line, category)
      return (
        draft.choice !== suggested.choice ||
        draft.customName !== suggested.customName ||
        draft.tagId !== suggested.tagId
      )
    })
  })

  watch(
    selected,
    category => {
      preview.value = null
      previewError.value = null
      if (category) openDecisions(category)
      else drafts.value = []
    },
    { flush: 'sync' }
  )

  watch(
    drafts,
    lines => {
      // What was previewed is no longer what is on the page.
      preview.value = null
      if (!selected.value) return
      saveDraft(
        selected.value.id,
        isEdited.value
          ? Object.fromEntries(
              lines.map(({ line, choice, customName, tagId }) => [
                lineKey(line.sourceSubcategoryId),
                { choice, customName, tagId },
              ])
            )
          : null
      )
    },
    { deep: true, flush: 'sync' }
  )

  function lineLabel(line: LegacyLineDto): string {
    return line.name ?? 'Transactions sans sous-catégorie'
  }

  const BASIS_LABELS: Record<string, string> = {
    pair: 'd’après le couple catégorie / sous-catégorie',
    subcategory: 'd’après le nom de la sous-catégorie',
    'catalog-label': 'libellé identique dans le catalogue',
    category: 'd’après le nom de la catégorie',
  }

  /** What the line's destination rests on, while it is the suggested one. */
  function originOf(draft: LineDraft): string | null {
    const category = selected.value
    if (!category) return null
    if (isUnrecognised(draft.line, category)) {
      return category.isCatalog
        ? 'Nom inconnu du catalogue : gardez-la si elle est à vous.'
        : 'Aucune suggestion : à vous de décider.'
    }
    if (draft.choice !== suggestedDraft(draft.line, category).choice) {
      return null
    }
    const { basis = '', tagName: tag } = draft.line.suggestion ?? {}
    return `Suggestion ${BASIS_LABELS[basis] ?? basis}${tag ? ` · étiquette «\u00a0${tag}\u00a0»` : ''}`
  }

  function decisionOf(draft: LineDraft): LegacyDecisionDto {
    const base: LegacyDecisionDto = {
      sourceSubcategoryId: draft.line.sourceSubcategoryId,
      action: 'KEEP',
      tagId: draft.tagId,
    }
    if (draft.choice === 'UNFILE') return { ...base, action: 'UNFILE' }
    if (draft.choice === 'KEEP') return base
    const [action, categoryKey, subcategoryKey] = draft.choice.split(':')
    if (action === 'CUSTOM') {
      return {
        ...base,
        action: 'CUSTOM',
        categoryKey: categoryKey ?? null,
        subcategoryName: draft.customName.trim(),
      }
    }
    return {
      ...base,
      action: 'CATALOG',
      categoryKey: categoryKey ?? null,
      subcategoryKey: subcategoryKey ?? null,
    }
  }

  const decisions = computed(() => drafts.value.map(decisionOf))

  /** Why the server would refuse this line's name, said before asking it. */
  function customNameError(draft: LineDraft): string | undefined {
    const name = normalizeForSearch(draft.customName)
    if (!draft.choice.startsWith('CUSTOM:') || !name) return undefined
    const target = targets.value.find(
      t => draft.choice === `CUSTOM:${t.catalogKey}`
    )
    if (selected.value?.isCatalog && target?.id === selected.value.id) {
      const twin = drafts.value.find(
        d => normalizeForSearch(d.line.name ?? '') === name
      )
      if (twin === draft) {
        return 'Elle porte déjà ce nom ici : gardez la ligne, ou changez de nom.'
      }
      if (twin && twin.choice !== 'KEEP') {
        return `« ${twin.line.name} » quitte cette catégorie : choisissez un autre nom.`
      }
    }
    const exists = subcategories.value.some(
      s => s.categoryId === target?.id && normalizeForSearch(s.name) === name
    )
    const first = drafts.value.find(
      d =>
        d.choice === draft.choice && normalizeForSearch(d.customName) === name
    )
    return !exists && first !== draft
      ? `« ${draft.customName.trim()} » est déjà créée par une autre ligne. Gardez celle-ci pour l'instant : après cette migration, vous pourrez l'y verser.`
      : undefined
  }

  /** What stands between the choices and the preview, if anything. */
  const blocker = computed(() => {
    if (
      drafts.value.some(
        d => d.choice.startsWith('CUSTOM:') && d.customName.trim() === ''
      )
    ) {
      return 'Donnez un nom à la sous-catégorie personnelle.'
    }
    if (drafts.value.some(d => customNameError(d))) {
      return 'Corrigez le nom signalé plus haut.'
    }
    if (
      drafts.value.length > 0 &&
      drafts.value.every(d => d.choice === 'KEEP')
    ) {
      return 'Tout est gardé tel quel : choisissez une destination pour au moins une ligne.'
    }
    return null
  })

  // A suggested tag that the user does not have yet is one click away.
  const missingTagNames = computed(() => {
    if (!selected.value) return []
    const names = new Set<string>()
    for (const line of selected.value.lines) {
      const name = line.suggestion?.tagName
      if (!name) continue
      const exists = tags.value.some(
        t => normalizeForSearch(t.name) === normalizeForSearch(name)
      )
      if (!exists) names.add(name)
    }
    return [...names]
  })
  const creatingTag = ref<string | null>(null)

  async function createSuggestedTag(name: string): Promise<void> {
    creatingTag.value = name
    try {
      const tag = await api.createTag({ name })
      tags.value = [...tags.value, tag]
      // Every line that suggested this tag now carries it.
      for (const draft of drafts.value) {
        if (
          draft.tagId === null &&
          draft.line.suggestion?.tagName &&
          normalizeForSearch(draft.line.suggestion.tagName) ===
            normalizeForSearch(name)
        ) {
          draft.tagId = tag.id
        }
      }
      toast.success(`Étiquette « ${tag.name} » créée`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Impossible de créer l'étiquette"
      )
    } finally {
      creatingTag.value = null
    }
  }

  // ── Step 3: preview, then apply ───────────────────────────────────────────
  const preview = ref<LegacyMigrationPreviewDto | null>(null)
  /** Exactly what the preview describes: that, and nothing else, is applied. */
  const previewed = ref<LegacyDecisionDto[]>([])
  const isPreviewing = ref(false)
  const previewError = ref<string | null>(null)
  /** The category moved on elsewhere: only reading it again helps. */
  const isStale = ref(false)
  const isApplying = ref(false)

  const outcome = ref<{
    name: string
    isCatalog: boolean
    result: LegacyMigrationResultDto
  } | null>(null)

  function report(err: unknown, fallback: string): void {
    const message = err instanceof Error ? err.message : fallback
    isStale.value = /not found|No decision given|is not in "/.test(message)
    previewError.value = isStale.value
      ? 'Cette catégorie a changé depuis son ouverture. Actualisez-la pour continuer ; vos choix sont gardés.'
      : message
  }

  async function refresh(): Promise<void> {
    previewError.value = null
    await load()
  }

  async function loadPreview(): Promise<void> {
    if (!selected.value || blocker.value) return
    const id = selected.value.id
    const sent = decisions.value
    isPreviewing.value = true
    previewError.value = null
    try {
      const answer = await api.previewLegacyMigration(id, sent)
      // Left meanwhile: the answer must not pull the user back.
      if (selected.value?.id !== id) return
      previewed.value = sent
      preview.value = answer
      await router.push({ query: { category: id, step: 'apercu' } })
    } catch (err) {
      if (selected.value?.id === id) {
        report(err, 'Impossible de préparer la migration')
      }
    } finally {
      isPreviewing.value = false
    }
  }

  async function apply(): Promise<void> {
    if (!selected.value || isApplying.value) return
    const { id, name, isCatalog } = selected.value
    isApplying.value = true
    previewError.value = null
    try {
      const result = await api.migrateLegacyCategory(id, previewed.value)
      saveDraft(id, null)
      outcome.value = { name, isCatalog, result }
      // Left meanwhile: the migration is done, the user is elsewhere.
      if (selected.value?.id !== id) return
      // Read the list again first, so that it never shows the old one.
      await load()
      await router.replace({ query: {} })
    } catch (err) {
      report(err, 'La migration a échoué')
    } finally {
      isApplying.value = false
    }
  }

  function tagName(id: string | null): string | null {
    return tags.value.find(t => t.id === id)?.name ?? null
  }

  const keptLines = computed(() =>
    drafts.value.filter(d => d.choice === 'KEEP').map(d => lineLabel(d.line))
  )

  const droppedEnvelopes = computed(
    () => preview.value?.budgetEntries.filter(e => !e.targetCategoryName) ?? []
  )
  const keptEnvelopes = computed(
    () => preview.value?.budgetEntries.filter(e => e.targetCategoryName) ?? []
  )

  /** The figures worth reading: a zero says nothing here. */
  const previewFigures = computed(() => {
    const p = preview.value
    if (!p) return []
    return [
      { label: 'Reclassées', count: p.movedTransactions },
      { label: 'À classer', count: p.unfiledTransactions },
      { label: 'Restent en place', count: p.keptTransactions },
      { label: 'Deviennent des transferts', count: p.typeChangedTransactions },
    ].filter(figure => figure.count > 0)
  })

  /** What was done, in sentences, from the server's own counts. */
  const outcomeSentences = computed(() => {
    if (!outcome.value) return []
    const { result: r, isCatalog } = outcome.value
    const count = (n: number) => `${n} ${plural(n, 'transaction')}`
    const lines: string[] = []
    if (r.movedTransactions > 0) {
      lines.push(
        `${count(r.movedTransactions)} ${r.movedTransactions > 1 ? 'reclassées' : 'reclassée'}.`
      )
    }
    if (r.unfiledTransactions > 0) {
      lines.push(
        `${count(r.unfiledTransactions)} ${r.unfiledTransactions > 1 ? 'sont' : 'est'} à classer.`
      )
    }
    if (r.keptTransactions > 0) {
      lines.push(
        `${count(r.keptTransactions)} ${r.keptTransactions > 1 ? 'restent' : 'reste'} en place.`
      )
    }
    const followed = r.budgetEntriesMoved + r.budgetEntriesMerged
    if (followed > 0) {
      lines.push(
        `${followed} ${plural(followed, 'enveloppe')} de budget ${followed > 1 ? 'ont' : 'a'} suivi.`
      )
    }
    if (r.budgetEntriesDropped > 0) {
      const n = r.budgetEntriesDropped
      lines.push(
        `${n} ${plural(n, 'enveloppe')} de budget ${n > 1 ? 'supprimées' : 'supprimée'}.`
      )
    }
    if (r.sourceDeleted) lines.push("L'ancienne catégorie est supprimée.")
    else if (!isCatalog) {
      lines.push("L'ancienne catégorie attend vos dernières décisions.")
    }
    return lines
  })

  // ── Between steps ─────────────────────────────────────────────────────────
  function backToList(): void {
    void router.push({ query: {} })
  }

  // A step replaces what was on screen: show its start, and hand it the focus
  // the button that opened it took away with it.
  const stepsTop = ref<HTMLElement | null>(null)
  watch(step, async () => {
    previewError.value = null
    if (!isDrawn.value) return
    await nextTick()
    stepsTop.value?.focus({ preventScroll: true })
    stepsTop.value?.scrollIntoView?.({ block: 'start' })
  })
</script>

<template>
  <div class="space-y-3">
    <BackLink to="/settings/categories">Catégories</BackLink>
    <SettingsCard
      title="Migration vers le catalogue"
      description="Replacez vos anciennes catégories dans le catalogue, une par une. Rien ne change avant l'aperçu et votre accord."
    >
      <div
        ref="stepsTop"
        tabindex="-1"
        role="group"
        :aria-label="`Étape ${step} sur ${STEPS.length} : ${STEPS[step - 1]}`"
        class="mb-6 scroll-mt-24 focus:outline-none"
        data-testid="steps"
      >
        <StepIndicator
          v-if="legacy.length > 0"
          :steps="STEPS"
          :current="step"
        />
      </div>

      <InlineAlert
        v-if="step === 1 && outcome"
        variant="success"
        class="mb-6"
        :title="
          outcome.result.sourceDeleted
            ? `« ${outcome.name} » est migrée`
            : outcome.isCatalog
              ? `« ${outcome.name} » : sous-catégories rangées`
              : `« ${outcome.name} » est migrée en partie`
        "
        data-testid="migration-outcome"
      >
        {{ outcomeSentences.join(' ') }}
        <template v-if="outcome.result.unfiledTransactions > 0" #actions>
          <TransactionsLink
            :to="transactionsLink({ categoryId: NO_CATEGORY })"
            subject="à classer"
            size="md"
            data-testid="outcome-unfiled-link"
          >
            Les classer
          </TransactionsLink>
        </template>
      </InlineAlert>

      <div v-if="isLoading && legacy.length === 0" class="py-8">
        <p class="text-center text-sm text-gray-500 dark:text-gray-400">
          Chargement…
        </p>
      </div>

      <InlineAlert
        v-else-if="loadError"
        data-testid="legacy-load-error"
        retry-label="Réessayer"
        retry-test-id="legacy-retry"
        :retrying="isLoading"
        @retry="load"
      >
        {{ loadError }}
      </InlineAlert>

      <!-- ── Step 1 ─────────────────────────────────────────────────────── -->
      <template v-else-if="step === 1">
        <EmptyState
          v-if="legacy.length === 0"
          title="Tout est dans le catalogue"
          description="Il ne reste aucune ancienne catégorie à migrer."
        >
          <template #action>
            <BaseButton to="/settings/categories" variant="secondary">
              Voir mes catégories
            </BaseButton>
          </template>
        </EmptyState>

        <template v-else>
          <section
            v-for="group in groups"
            :key="group.key"
            class="mt-6 first:mt-0"
            :data-testid="`group-${group.key}`"
          >
            <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {{ group.title }}
              <span class="font-normal text-gray-500 dark:text-gray-400">
                ({{ group.items.length }})
              </span>
            </h3>
            <p
              v-if="group.hint"
              class="mt-0.5 text-sm text-gray-600 dark:text-gray-400"
            >
              {{ group.hint }}
            </p>
            <ul
              class="mt-2 divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-100 dark:divide-slate-700/60 dark:border-slate-700/60"
            >
              <!-- The row is a button; its link to the rows it counts sits
                 beside it, never inside. -->
              <li
                v-for="category in group.items"
                :key="category.id"
                class="flex items-center pr-2"
              >
                <button
                  type="button"
                  class="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-slate-800/50"
                  :data-testid="`legacy-category-${category.id}`"
                  @click="choose(category)"
                >
                  <span class="min-w-0 flex-1">
                    <CategoryIcon :icon="category.icon" :name="category.name">
                      <span class="text-sm text-gray-800 dark:text-gray-200">
                        {{ category.name }}
                      </span>
                    </CategoryIcon>
                    <span
                      class="ml-2 text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400"
                    >
                      {{ category.type === 'EXPENSE' ? 'Dépense' : 'Revenu' }}
                    </span>
                    <span
                      v-if="savedIds.has(category.id)"
                      class="ml-2 inline-block whitespace-nowrap rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-700 dark:bg-slate-700 dark:text-gray-200"
                      data-testid="saved-badge"
                    >
                      Choix commencés
                    </span>
                    <span
                      class="mt-0.5 block text-xs text-gray-500 dark:text-gray-400"
                    >
                      <template v-if="category.lines.length === 0">
                        Vide : il ne reste qu'à la supprimer
                      </template>
                      <template v-else>
                        {{ category.transactionCount }} transaction{{
                          category.transactionCount > 1 ? 's' : ''
                        }}
                        · {{ category.lines.length }} ligne{{
                          category.lines.length > 1 ? 's' : ''
                        }}
                        · {{ suggestedCount(category) }} suggérée{{
                          suggestedCount(category) > 1 ? 's' : ''
                        }}
                      </template>
                      <template v-if="category.budgetPlanEntryCount > 0">
                        · {{ category.budgetPlanEntryCount }} enveloppe{{
                          category.budgetPlanEntryCount > 1 ? 's' : ''
                        }}
                      </template>
                    </span>
                  </span>
                  <IconChevronRight class="h-4 w-4 shrink-0 text-gray-400" />
                </button>
                <TransactionsLink
                  v-if="category.transactionCount > 0"
                  :to="
                    transactionsLink({
                      categoryId: category.id,
                      label: category.name,
                    })
                  "
                  :subject="category.name"
                  icon-only
                  :data-testid="`legacy-category-link-${category.id}`"
                />
                <span v-else class="w-8" />
              </li>
            </ul>
          </section>
        </template>
      </template>

      <!-- ── Step 2 ─────────────────────────────────────────────────────── -->
      <template v-else-if="step === 2 && selected">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-base font-semibold text-gray-900 dark:text-gray-100">
            <CategoryIcon :icon="selected.icon" :name="selected.name">
              {{ selected.name }}
            </CategoryIcon>
            <span class="ml-2 text-sm font-normal text-gray-500">
              <TransactionsLink
                :to="
                  transactionsLink({
                    categoryId: selected.id,
                    label: selected.name,
                  })
                "
                :subject="selected.name"
                size="md"
                data-testid="legacy-selected-link"
              >
                {{ selected.transactionCount }} transaction{{
                  selected.transactionCount > 1 ? 's' : ''
                }}
              </TransactionsLink>
            </span>
          </h3>
          <BaseButton variant="ghost" size="sm" @click="backToList">
            ← Autre catégorie
          </BaseButton>
        </div>

        <div
          v-if="missingTagNames.length > 0"
          class="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900/50 dark:bg-blue-900/20 dark:text-blue-300"
        >
          <span
            >Ce nom dit une occasion plus qu'une dépense. Pour ne pas la perdre,
            créez l'étiquette :</span
          >
          <BaseButton
            v-for="name in missingTagNames"
            :key="name"
            variant="tinted"
            size="sm"
            :loading="creatingTag === name"
            :data-testid="`create-tag-${name}`"
            @click="createSuggestedTag(name)"
          >
            {{ creatingTag === name ? 'Création…' : `« ${name} »` }}
          </BaseButton>
        </div>

        <p
          v-if="drafts.length === 0"
          class="text-sm text-gray-600 dark:text-gray-400"
          data-testid="empty-category"
        >
          Cette catégorie est vide : la migration ne fera que la supprimer.
        </p>

        <fieldset :disabled="isPreviewing" class="min-w-0">
          <legend class="sr-only">Destination de chaque ligne</legend>
          <ul class="space-y-3">
            <li
              v-for="draft in drafts"
              :key="draft.line.sourceSubcategoryId ?? 'none'"
              :data-place="lineKey(draft.line.sourceSubcategoryId)"
              class="rounded-lg border border-gray-100 p-3 dark:border-slate-700/60"
              data-testid="legacy-line"
            >
              <div
                class="mb-2 flex flex-wrap items-baseline justify-between gap-2"
              >
                <span
                  class="text-sm font-medium text-gray-800 dark:text-gray-200"
                >
                  {{ lineLabel(draft.line) }}
                </span>
                <span class="text-xs text-gray-500 dark:text-gray-400">
                  <!-- A line without a subcategory is the category's own
                     rows: « sans sous-catégorie », a word, not an id. -->
                  <TransactionsLink
                    :to="
                      transactionsLink({
                        categoryId: selected.id,
                        subcategoryId:
                          draft.line.sourceSubcategoryId ?? NO_CATEGORY,
                        label: `${selected.name} · ${lineLabel(draft.line)}`,
                      })
                    "
                    :subject="`${selected.name} · ${lineLabel(draft.line)}`"
                    :data-testid="`legacy-line-link-${draft.line.sourceSubcategoryId ?? 'none'}`"
                  >
                    {{ draft.line.transactionCount }} transaction{{
                      draft.line.transactionCount > 1 ? 's' : ''
                    }}
                  </TransactionsLink>
                </span>
              </div>

              <div class="grid gap-2 sm:grid-cols-[1fr_minmax(10rem,14rem)]">
                <BaseField
                  v-model="draft.choice"
                  as="select"
                  size="sm"
                  :label="`Destination de ${lineLabel(draft.line)}`"
                  label-hidden
                  data-testid="line-choice"
                >
                  <option value="UNFILE">À classer, une par une</option>
                  <option value="KEEP">Garder pour l'instant</option>
                  <optgroup
                    v-for="target in targets"
                    :key="target.id"
                    :label="`${target.icon ? target.icon + ' ' : ''}${target.name}`"
                  >
                    <option :value="`CATALOG:${target.catalogKey}`">
                      {{ target.name }}
                      {{
                        kindOf(target) === 'TRANSFER'
                          ? '(transfert)'
                          : '(sans sous-catégorie)'
                      }}
                    </option>
                    <option
                      v-for="sub in subcategoriesOf(target)"
                      :key="sub.id"
                      :value="`CATALOG:${target.catalogKey}:${sub.catalogKey}`"
                    >
                      <!-- The subcategory first: on a phone the closed field
                         cuts the end, and the end must be the category. -->
                      {{ sub.name }} ({{ target.name }})
                    </option>
                    <option
                      v-if="kindOf(target) !== 'TRANSFER'"
                      :value="`CUSTOM:${target.catalogKey}`"
                    >
                      Sous-catégorie personnelle ({{ target.name }})
                    </option>
                  </optgroup>
                </BaseField>

                <BaseField
                  v-model="draft.tagId"
                  as="select"
                  size="sm"
                  :label="`Étiquette pour ${lineLabel(draft.line)}`"
                  label-hidden
                  :disabled="draft.choice === 'KEEP'"
                  data-testid="line-tag"
                >
                  <option :value="null">Sans étiquette</option>
                  <option v-for="tag in tags" :key="tag.id" :value="tag.id">
                    {{ tag.icon ? tag.icon + ' ' : '' }}{{ tag.name }}
                  </option>
                </BaseField>
              </div>

              <BaseField
                v-if="draft.choice.startsWith('CUSTOM:')"
                v-model="draft.customName"
                size="sm"
                type="text"
                placeholder="Nom de la sous-catégorie personnelle"
                :label="`Nom de la sous-catégorie pour ${lineLabel(draft.line)}`"
                label-hidden
                :error="customNameError(draft)"
                class="mt-2"
                data-testid="line-custom-name"
              />

              <p
                v-if="originOf(draft)"
                class="mt-1.5 text-xs text-gray-500 dark:text-gray-400"
              >
                {{ originOf(draft) }}
              </p>
            </li>
          </ul>
        </fieldset>

        <InlineAlert
          v-if="previewError"
          class="mt-4"
          data-testid="preview-error"
          :retry-label="isStale ? 'Actualiser' : undefined"
          retry-test-id="refresh-stale"
          :retrying="isLoading"
          @retry="refresh"
        >
          {{ previewError }}
        </InlineAlert>

        <p
          v-if="blocker"
          id="preview-blocker"
          class="mt-6 text-sm text-gray-600 sm:text-right dark:text-gray-400"
          data-testid="preview-blocker"
        >
          {{ blocker }}
        </p>
        <div
          class="flex flex-wrap justify-end gap-3"
          :class="blocker ? 'mt-3' : 'mt-6'"
        >
          <BaseButton
            v-if="isEdited"
            variant="secondary"
            data-testid="reset-decisions"
            @click="resetDecisions"
          >
            Revenir aux suggestions
          </BaseButton>
          <BaseButton
            :disabled="blocker !== null"
            :aria-describedby="blocker ? 'preview-blocker' : undefined"
            :loading="isPreviewing"
            data-testid="to-preview"
            @click="loadPreview"
          >
            Voir l'aperçu
          </BaseButton>
        </div>
      </template>

      <!-- ── Step 3 ─────────────────────────────────────────────────────── -->
      <template v-else-if="step === 3 && preview">
        <h3
          class="mb-4 text-base font-semibold text-gray-900 dark:text-gray-100"
        >
          Ce que la migration de «&nbsp;{{ preview.sourceCategoryName }}&nbsp;»
          va faire
        </h3>

        <dl
          v-if="previewFigures.length > 0"
          class="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4"
          data-testid="preview-summary"
        >
          <div
            v-for="figure in previewFigures"
            :key="figure.label"
            class="rounded-lg bg-gray-50 p-3 dark:bg-slate-800/60"
          >
            <dt class="text-xs text-gray-600 dark:text-gray-400">
              {{ figure.label }}
            </dt>
            <dd class="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {{ figure.count }}
            </dd>
          </div>
        </dl>

        <ul class="mb-4 space-y-1.5 text-sm" data-testid="preview-lines">
          <li
            v-for="move in preview.moves"
            :key="move.sourceSubcategoryId ?? 'none'"
            class="flex flex-wrap items-baseline gap-x-2 text-gray-700 dark:text-gray-300"
          >
            <span class="font-medium">
              {{ move.sourceSubcategoryName ?? 'Sans sous-catégorie' }}
            </span>
            <span class="text-gray-500 dark:text-gray-400"
              >({{ move.transactionCount }})</span
            >
            <span>→</span>
            <span>
              {{ move.categoryName
              }}<template v-if="move.subcategoryName">
                › {{ move.subcategoryName }}</template
              >
            </span>
            <span
              v-if="move.createsSubcategory"
              class="rounded-full bg-primary-50 px-1.5 text-[10px] text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
              >nouvelle</span
            >
            <span
              v-if="move.reparentsSubcategory"
              class="rounded-full bg-gray-100 px-1.5 text-[10px] text-gray-600 dark:bg-slate-700 dark:text-gray-300"
              >déplacée telle quelle</span
            >
            <span
              v-if="move.changesType"
              class="rounded-full bg-amber-100 px-1.5 text-[10px] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
              >devient un transfert</span
            >
            <span
              v-if="move.tagId"
              class="text-xs text-gray-600 dark:text-gray-400"
            >
              + étiquette «&nbsp;{{ tagName(move.tagId) }}&nbsp;»
            </span>
          </li>
          <li
            v-for="unfile in preview.unfiles"
            :key="`unfile-${unfile.sourceSubcategoryId ?? 'none'}`"
            class="flex flex-wrap items-baseline gap-x-2 text-gray-700 dark:text-gray-300"
          >
            <span class="font-medium">
              {{ unfile.sourceSubcategoryName ?? 'Sans sous-catégorie' }}
            </span>
            <span class="text-gray-500 dark:text-gray-400"
              >({{ unfile.transactionCount }})</span
            >
            <span>→ à classer</span>
            <span
              v-if="unfile.tagId"
              class="text-xs text-gray-600 dark:text-gray-400"
            >
              + étiquette «&nbsp;{{ tagName(unfile.tagId) }}&nbsp;»
            </span>
          </li>
        </ul>

        <ul
          class="mb-4 space-y-1 text-sm text-gray-600 dark:text-gray-400"
          data-testid="preview-effects"
        >
          <li v-if="keptLines.length > 0">
            Gardé tel quel : {{ keptLines.join(', ') }}.
          </li>
          <li v-if="preview.typeChangedTransactions > 0">
            Un transfert ne compte plus dans vos
            {{ selected?.type === 'INCOME' ? 'revenus' : 'dépenses' }} : les
            totaux des mois concernés vont changer.
          </li>
          <li v-for="(entry, index) in keptEnvelopes" :key="index">
            L'enveloppe de {{ formatCurrency(entry.amount) }} («&nbsp;{{
              entry.planName
            }}&nbsp;»)
            <template v-if="!preview.deletesSourceCategory">
              reste sur «&nbsp;{{ entry.targetCategoryName }}&nbsp;».
            </template>
            <template v-else-if="entry.mergesIntoExisting">
              s'ajoute à celle de «&nbsp;{{ entry.targetCategoryName }}&nbsp;».
            </template>
            <template v-else>
              passe à «&nbsp;{{ entry.targetCategoryName }}&nbsp;».
            </template>
          </li>
          <li v-if="!preview.deletesSourceCategory">
            <template v-if="selected?.isCatalog">
              «&nbsp;{{ preview.sourceCategoryName }}&nbsp;» fait partie du
              catalogue et reste en place.
            </template>
            <template v-else>
              «&nbsp;{{ preview.sourceCategoryName }}&nbsp;» est conservée tant
              qu'il lui reste des lignes.
            </template>
          </li>
        </ul>

        <InlineAlert
          variant="warning"
          title="Cette migration ne s'annule pas"
          class="mb-6"
          data-testid="no-undo"
        >
          <template v-if="preview.deletesSourceCategory">
            La catégorie «&nbsp;{{ preview.sourceCategoryName }}&nbsp;» sera
            supprimée.
          </template>
          <template v-for="(entry, index) in droppedEnvelopes" :key="index">
            L'enveloppe de {{ formatCurrency(entry.amount) }} («&nbsp;{{
              entry.planName
            }}&nbsp;») aussi : aucune catégorie budgétée ne reçoit ces
            transactions.
          </template>
          Vos transactions, elles, restent toutes, et chacune peut être
          reclassée ensuite.
        </InlineAlert>

        <InlineAlert
          v-if="previewError"
          class="mb-4"
          data-testid="apply-error"
          :retry-label="isStale ? 'Actualiser' : undefined"
          :retrying="isLoading"
          @retry="refresh"
        >
          {{ previewError }}
        </InlineAlert>

        <div class="flex justify-end gap-3">
          <BaseButton
            variant="secondary"
            :disabled="isApplying"
            @click="router.back()"
          >
            ← Corriger
          </BaseButton>
          <BaseButton
            :loading="isApplying"
            data-testid="apply-migration"
            @click="apply"
          >
            Migrer
          </BaseButton>
        </div>
      </template>
    </SettingsCard>
  </div>
</template>
