<script setup lang="ts">
  import { computed, onMounted, ref } from 'vue'
  import { RouterLink, useRouter } from 'vue-router'
  import PageShell from '@/components/ui/PageShell.vue'
  import PageHeader from '@/components/ui/PageHeader.vue'
  import { useTagsStore } from '@/stores/tags'
  import { useFiltersStore } from '@/stores/filters'
  import {
    api,
    type TagDto,
    type TagFamilyDto,
    type TagFamilyOfYearDto,
  } from '@/lib/api'
  import { useToast } from '@/composables/useToast'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseModal from '@/components/ui/BaseModal.vue'
  import IconPlus from '@/components/icons/IconPlus.vue'
  import IconPencil from '@/components/icons/IconPencil.vue'
  import IconTrash from '@/components/icons/IconTrash.vue'
  import BaseIconButton from '@/components/ui/BaseIconButton.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import TagColorPicker from '@/components/tags/TagColorPicker.vue'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'
  import { transactionsLink } from '@/lib/transactionsLink'
  import { formatCompactCurrency } from '@/lib/formatters'
  import BaseCard from '@/components/ui/BaseCard.vue'
  import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
  import TagFormModal from '@/components/tags/TagFormModal.vue'
  import EmptyState from '@/components/ui/EmptyState.vue'
  import IconTag from '@/components/icons/IconTag.vue'
  import SectionLabel from '@/components/ui/SectionLabel.vue'
  import SegmentedControl, {
    type SegmentedOption,
  } from '@/components/ui/SegmentedControl.vue'
  import TagCard from '@/components/tags/TagCard.vue'
  import TagFamiliesOfYearCard from '@/components/dashboard/TagFamiliesOfYearCard.vue'
  import {
    eventYear,
    eventYears,
    groupEventsByFamily,
    splitTagSections,
  } from '@/components/tags/tagSections'
  import {
    newEditionForm,
    type TagFormValue,
  } from '@/components/tags/tagFormModel'

  const router = useRouter()
  const tagsStore = useTagsStore()
  const toast = useToast()

  // One dialog creates and edits. A creation may start from a past event;
  // it opens over the list, whose place is kept.
  const formOpen = ref(false)
  const editingTag = ref<TagDto | null>(null)
  const draft = ref<TagFormValue | null>(null)

  function startCreate(from: TagFormValue | null = null): void {
    editingTag.value = null
    draft.value = from
    formOpen.value = true
  }

  function startEdit(tag: TagDto): void {
    editingTag.value = tag
    formOpen.value = true
  }

  /**
   * A new tag is worth nothing empty: its own page is where its operations
   * are attached, so that is where its creation leads.
   */
  function openCreated(tag: TagDto): void {
    formOpen.value = false
    void router.push({ name: 'tag-analysis', params: { id: tag.id } })
  }

  // Three natures of tag, three sections: dated events, undated episodes,
  // long-running themes.
  const sections = computed(() => splitTagSections(tagsStore.tags))

  // Events filter by the year their window starts in; null is every year.
  const selectedYear = ref<number | null>(null)
  const years = computed(() => eventYears(sections.value.events))
  // A year that no longer has an event (its last one deleted or re-dated)
  // falls back to every year rather than showing an empty section.
  const activeYear = computed(() =>
    selectedYear.value !== null && years.value.includes(selectedYear.value)
      ? selectedYear.value
      : null
  )
  const yearOptions = computed<SegmentedOption<number | null>[]>(() => [
    { value: null, label: 'Toutes', testId: 'events-year-all' },
    ...years.value.map(year => ({
      value: year,
      label: String(year),
      testId: `events-year-${year}`,
    })),
  ])
  const yearModel = computed<number | null>({
    get: () => activeYear.value,
    set: value => {
      selectedYear.value = value
    },
  })
  const visibleEvents = computed(() =>
    activeYear.value === null
      ? sections.value.events
      : sections.value.events.filter(tag => eventYear(tag) === activeYear.value)
  )

  // Events grouped by family, those without one last.
  const eventGroups = computed(() => groupEventsByFamily(visibleEvents.value))
  const hasFamilies = computed(() => tagsStore.families.length > 0)

  /** How many tags a family holds, read off the tags as they stand now. */
  function tagCountOf(familyId: string): number {
    return tagsStore.tags.filter(t => t.familyId === familyId).length
  }

  // A family is renamed or recoloured in a dialog, from its group's heading
  // or from the list of families.
  const editingFamily = ref<TagFamilyDto | null>(null)
  const familyName = ref('')
  const familyColor = ref<string | null>(null)
  const familyBudget = ref<number | null>(null)
  const savingFamily = ref(false)

  function startEditFamily(id: string): void {
    const family = tagsStore.families.find(f => f.id === id)
    if (!family) return
    editingFamily.value = family
    familyName.value = family.name
    familyColor.value = family.color
    familyBudget.value = family.annualBudget
  }

  async function saveFamily(): Promise<void> {
    const family = editingFamily.value
    const name = familyName.value.trim()
    if (!family || !name || savingFamily.value) return
    savingFamily.value = true
    // Emptied, the envelope is cleared; never below zero. Sent only when it
    // changed, like a field the dialog did not touch.
    const annualBudget =
      familyBudget.value !== null && familyBudget.value >= 0
        ? familyBudget.value
        : null
    const ok = await tagsStore.updateFamily(family.id, {
      name,
      color: familyColor.value,
      ...(annualBudget !== family.annualBudget ? { annualBudget } : {}),
    })
    savingFamily.value = false
    if (ok) {
      editingFamily.value = null
      toast.success(`Famille « ${name} » modifiée`)
    }
  }

  // Deleting a family keeps its tags, without a family: the dialog says so.
  const familyToDelete = ref<TagFamilyDto | null>(null)
  const deletingFamily = ref(false)

  async function confirmDeleteFamily(): Promise<void> {
    const family = familyToDelete.value
    if (!family || deletingFamily.value) return
    deletingFamily.value = true
    const ok = await tagsStore.removeFamily(family.id)
    deletingFamily.value = false
    familyToDelete.value = null
    if (ok) toast.success(`Famille « ${family.name} » supprimée`)
  }

  // Delete confirmation: a real dialog (named, Escape closes it), not an
  // overlay painted over the card.
  const tagToDelete = ref<TagDto | null>(null)
  const deleting = ref(false)

  /** Deleting cannot be undone: say how many operations lose the tag. */
  const deleteConsequence = computed(() => {
    const count = tagToDelete.value?.transactionCount ?? 0
    if (count === 0) return 'Aucune opération ne la porte.'
    return count === 1
      ? 'Son opération est conservée, sans cette étiquette. Pour la retrouver, il faudra la rattacher de nouveau.'
      : `Ses ${count} opérations sont conservées, sans cette étiquette. Pour les retrouver, il faudra les rattacher de nouveau.`
  })

  async function confirmDelete(): Promise<void> {
    const tag = tagToDelete.value
    if (!tag || deleting.value) return
    deleting.value = true
    const ok = await tagsStore.removeTag(tag.id)
    deleting.value = false
    tagToDelete.value = null
    if (ok) toast.success(`Étiquette « ${tag.name} » supprimée`)
  }

  // Only the initial fetch decides this: a failed creation is a toast, not
  // a page that "could not load".
  const loadFailed = ref(false)
  async function loadTags(): Promise<void> {
    await tagsStore.fetchTags()
    loadFailed.value = tagsStore.error !== null
  }

  /**
   * « Épisodes de l'année », moved here from the dashboard
   * (agent-os/product/dashboard-refonte.md, lot 4): what each family cost
   * over the current calendar year. The summary carries it whatever the
   * period; asked over the year so far, without the category breakdown,
   * with the dashboard's reimbursement reading. A supplement: a failure
   * leaves the card out, the page stands.
   */
  const filtersStore = useFiltersStore()
  const familiesOfYear = ref<{
    families: TagFamilyOfYearDto[]
    realExpenses: number | null
    exceptionalExpenses: number | null
  } | null>(null)

  async function loadFamiliesOfYear(): Promise<void> {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    try {
      const summary = await api.getDashboardSummary({
        startDate: `${now.getFullYear()}-01-01`,
        endDate: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
        deductReimbursements: true,
        deductPendingReimbursements: filtersStore.deductPendingReimbursements,
        includeCategoryBreakdown: false,
      })
      familiesOfYear.value = {
        families: summary.tagFamiliesOfYear ?? [],
        realExpenses: summary.realExpensesOfYear ?? null,
        exceptionalExpenses: summary.exceptionalExpensesOfYear ?? null,
      }
    } catch {
      familiesOfYear.value = null
    }
  }

  onMounted(() => {
    void loadTags()
    void tagsStore.fetchFamilies()
    void loadFamiliesOfYear()
  })
</script>

<template>
  <PageShell>
    <PageHeader
      title="Étiquettes"
      subtitle="Ce qu'un voyage, une fête ou des travaux vous ont vraiment coûté."
    >
      <template #actions>
        <BaseButton data-testid="new-tag" @click="startCreate()">
          <IconPlus class="h-4 w-4" />
          Nouvelle étiquette
        </BaseButton>
      </template>
    </PageHeader>

    <!-- The families over the year, first: what the episodes cost. -->
    <TagFamiliesOfYearCard
      v-if="familiesOfYear && familiesOfYear.families.length > 0"
      class="mb-6"
      :families="familiesOfYear.families"
      :real-expenses="familiesOfYear.realExpenses"
      :exceptional-expenses="familiesOfYear.exceptionalExpenses"
    />

    <!-- Loading -->
    <div
      v-if="tagsStore.isLoading && tagsStore.tags.length === 0"
      class="py-12 text-center text-gray-500 dark:text-gray-400"
    >
      Chargement…
    </div>

    <!-- Failed load: not the same as having no tag -->
    <InlineAlert
      v-else-if="loadFailed && tagsStore.tags.length === 0"
      data-testid="tags-load-error"
      retry-label="Réessayer"
      retry-test-id="tags-retry"
      :retrying="tagsStore.isLoading"
      @retry="loadTags"
    >
      Les étiquettes n'ont pas pu être chargées.
    </InlineAlert>

    <!-- Empty -->
    <BaseCard v-else-if="tagsStore.tags.length === 0" padding="none">
      <EmptyState
        title="Aucune étiquette pour l'instant"
        description="Créez-en une pour un voyage, une fête ou des travaux, rattachez-lui ses opérations : vous lirez ce que l'événement a coûté, à part de votre vie courante."
        data-testid="tags-empty"
      >
        <template #icon><IconTag class="h-8 w-8" /></template>
        <template #action>
          <BaseButton data-testid="new-tag-empty" @click="startCreate()">
            Créer une étiquette
          </BaseButton>
        </template>
      </EmptyState>
    </BaseCard>

    <!-- Three sections, one per nature of tag. A section with no tag is
         left out rather than shown empty. -->
    <div v-else class="flex flex-col gap-8">
      <section
        v-if="sections.events.length > 0"
        aria-labelledby="tags-events-heading"
        data-testid="tags-section-events"
      >
        <div
          class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
        >
          <SectionLabel id="tags-events-heading" as="h2">
            Événements
          </SectionLabel>
          <SegmentedControl
            v-if="years.length > 1"
            v-model="yearModel"
            :options="yearOptions"
            label="Année des événements"
            size="sm"
            :scrollable="years.length > 4"
            data-testid="events-year-filter"
          />
        </div>
        <!-- Without any family the grid stays as it was: one « Sans
             famille » heading over every event would say nothing. -->
        <div
          v-if="!hasFamilies"
          class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          <TagCard
            v-for="tag in visibleEvents"
            :key="tag.id"
            :tag="tag"
            @edit="startEdit(tag)"
            @delete="tagToDelete = tag"
            @new-edition="startCreate(newEditionForm(tag))"
          />
        </div>
        <div v-else class="flex flex-col gap-5">
          <div
            v-for="group in eventGroups"
            :key="group.family?.id ?? 'none'"
            :data-testid="`tags-family-group-${group.family?.id ?? 'none'}`"
          >
            <div class="mb-2 flex items-center gap-2">
              <span
                v-if="group.family"
                class="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                :style="{ backgroundColor: group.family.color ?? '#9ca3af' }"
                aria-hidden="true"
              ></span>
              <h3
                class="text-sm font-semibold text-gray-700 dark:text-gray-300"
              >
                <RouterLink
                  v-if="group.family"
                  :to="{ name: 'tag-family', params: { id: group.family.id } }"
                  class="hover:text-primary-700 underline underline-offset-[3px] dark:hover:text-primary-400"
                  :data-testid="`family-group-link-${group.family.id}`"
                >
                  {{ group.family.name }}
                </RouterLink>
                <template v-else>Sans famille</template>
              </h3>
              <BaseIconButton
                v-if="group.family"
                size="sm"
                :label="`Modifier la famille ${group.family.name}`"
                :data-testid="`edit-family-${group.family.id}`"
                @click="startEditFamily(group.family.id)"
              >
                <IconPencil />
              </BaseIconButton>
            </div>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <TagCard
                v-for="tag in group.tags"
                :key="tag.id"
                :tag="tag"
                @edit="startEdit(tag)"
                @delete="tagToDelete = tag"
                @new-edition="startCreate(newEditionForm(tag))"
              />
            </div>
          </div>
        </div>
      </section>

      <section
        v-if="sections.episodes.length > 0"
        aria-labelledby="tags-episodes-heading"
        data-testid="tags-section-episodes"
      >
        <SectionLabel id="tags-episodes-heading" as="h2" class="mb-3">
          Épisodes sans date
        </SectionLabel>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <TagCard
            v-for="tag in sections.episodes"
            :key="tag.id"
            :tag="tag"
            @edit="startEdit(tag)"
            @delete="tagToDelete = tag"
          />
        </div>
      </section>

      <section
        v-if="sections.themes.length > 0"
        aria-labelledby="tags-themes-heading"
        data-testid="tags-section-themes"
      >
        <SectionLabel id="tags-themes-heading" as="h2" class="mb-3">
          Thèmes
        </SectionLabel>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <TagCard
            v-for="tag in sections.themes"
            :key="tag.id"
            :tag="tag"
            @edit="startEdit(tag)"
            @delete="tagToDelete = tag"
          />
        </div>
      </section>

      <section
        v-if="hasFamilies"
        aria-labelledby="tags-families-heading"
        data-testid="tags-section-families"
      >
        <SectionLabel id="tags-families-heading" as="h2" class="mb-3">
          Familles
        </SectionLabel>
        <BaseCard padding="none">
          <ul class="divide-y divide-gray-100 dark:divide-slate-700">
            <li
              v-for="family in tagsStore.families"
              :key="family.id"
              class="flex items-center gap-2 px-4 py-2"
              :data-testid="`family-row-${family.id}`"
            >
              <span
                class="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                :style="{ backgroundColor: family.color ?? '#9ca3af' }"
                aria-hidden="true"
              ></span>
              <!-- The name keeps the room: on a phone the figures drop
                   under it rather than squeezing it to a letter. -->
              <div
                class="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-2"
              >
                <RouterLink
                  :to="{ name: 'tag-family', params: { id: family.id } }"
                  class="min-w-0 truncate text-sm text-gray-900 hover:text-primary-700 underline underline-offset-[3px] dark:text-gray-100 dark:hover:text-primary-400"
                  :data-testid="`family-row-link-${family.id}`"
                >
                  {{ family.name }}
                </RouterLink>
                <span
                  class="flex flex-wrap gap-x-2 text-xs tabular-nums text-gray-500 dark:text-gray-400"
                >
                  <span>{{ tagCountOf(family.id) }} étiquette(s)</span>
                  <span
                    v-if="family.annualBudget !== null"
                    :data-testid="`family-row-budget-${family.id}`"
                  >
                    {{ formatCompactCurrency(family.annualBudget) }} par an
                  </span>
                </span>
              </div>
              <TransactionsLink
                v-if="tagCountOf(family.id) > 0"
                :to="transactionsLink({ tagFamilyId: family.id })"
                :subject="`la famille ${family.name}`"
                icon-only
                :data-testid="`family-transactions-link-${family.id}`"
              />
              <BaseIconButton
                size="sm"
                :label="`Modifier la famille ${family.name}`"
                @click="startEditFamily(family.id)"
              >
                <IconPencil />
              </BaseIconButton>
              <BaseIconButton
                size="sm"
                variant="danger"
                :label="`Supprimer la famille ${family.name}`"
                :data-testid="`delete-family-${family.id}`"
                @click="familyToDelete = family"
              >
                <IconTrash />
              </BaseIconButton>
            </li>
          </ul>
        </BaseCard>
      </section>
    </div>

    <TagFormModal
      :open="formOpen"
      :tag="editingTag"
      :draft="draft"
      @close="formOpen = false"
      @updated="formOpen = false"
      @created="openCreated"
    />

    <ConfirmDialog
      :open="tagToDelete !== null"
      :title="`Supprimer « ${tagToDelete?.name ?? ''} » ?`"
      :loading="deleting"
      @confirm="confirmDelete"
      @cancel="tagToDelete = null"
    >
      {{ deleteConsequence }}
    </ConfirmDialog>

    <BaseModal
      :open="editingFamily !== null"
      :title="
        editingFamily ? `Modifier la famille « ${editingFamily.name} »` : ''
      "
      :closable="!savingFamily"
      data-testid="edit-family-modal"
      @close="editingFamily = null"
    >
      <form class="space-y-4" @submit.prevent="saveFamily">
        <BaseField
          v-model="familyName"
          size="sm"
          type="text"
          label="Nom de la famille"
          data-testid="edit-family-name"
        />
        <TagColorPicker v-model="familyColor" />
        <BaseField
          v-model="familyBudget"
          amount
          size="sm"
          label="Enveloppe annuelle (facultatif)"
          hint="Par année civile, pour toute la famille ; vide pour aucune"
          placeholder="—"
          class="w-48 [&_input]:text-right"
          data-testid="edit-family-budget"
        />
      </form>
      <template #footer>
        <BaseButton
          variant="secondary"
          :disabled="savingFamily"
          @click="editingFamily = null"
        >
          Annuler
        </BaseButton>
        <BaseButton
          :disabled="!familyName.trim()"
          :loading="savingFamily"
          data-testid="save-family"
          @click="saveFamily"
        >
          Enregistrer
        </BaseButton>
      </template>
    </BaseModal>

    <ConfirmDialog
      :open="familyToDelete !== null"
      :title="`Supprimer la famille « ${familyToDelete?.name ?? ''} » ?`"
      :loading="deletingFamily"
      data-testid="delete-family-dialog"
      @confirm="confirmDeleteFamily"
      @cancel="familyToDelete = null"
    >
      {{
        familyToDelete && tagCountOf(familyToDelete.id) > 0
          ? `Ses ${tagCountOf(familyToDelete.id)} étiquette(s) sont conservées, sans famille.`
          : 'Elle ne contient aucune étiquette.'
      }}
    </ConfirmDialog>
  </PageShell>
</template>
