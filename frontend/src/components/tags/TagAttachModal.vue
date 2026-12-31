<script setup lang="ts">
  /**
   * Operations attached to a tag in one go, from the tag: the ones paid
   * around the event's dates, then any other through the search (the train
   * bought two months before). What is ticked stays ticked from one search
   * to the next.
   *
   * The ticks of an event still empty are a proposal, made of what was
   * spent during it; nothing is written until the button is pressed. Once
   * the event holds operations nothing is ticked any more: what was left
   * out the first time was left out on purpose.
   */
  import { computed, onBeforeUnmount, ref, watch } from 'vue'
  import { api } from '@/lib/api'
  import type { TransactionDto, TransactionQueryParams } from '@/lib/api'
  import { formatCurrency, formatDate, plural } from '@/lib/formatters'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import BaseModal from '@/components/ui/BaseModal.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import SkeletonBlock from '@/components/ui/SkeletonBlock.vue'
  import {
    isObvious,
    shiftDay,
    toCandidates,
    WINDOW_MARGIN_DAYS,
    type AttachCandidate,
  } from './attachCandidates'

  const props = defineProps<{
    open: boolean
    tag: {
      id: string
      name: string
      isExceptional: boolean
      eventStartDate: string | null
      eventEndDate: string | null
    }
    /** The tag holds no operation yet: the obvious ones come ticked. */
    preselect: boolean
  }>()

  const emit = defineEmits<{ close: []; attached: [count: number] }>()

  const SEARCH_DELAY_MS = 300

  const search = ref('')
  const candidates = ref<AttachCandidate[]>([])
  const total = ref(0)
  const fetched = ref(0)
  const loading = ref(false)
  const loadError = ref<string | null>(null)
  const saving = ref(false)
  const saveError = ref<string | null>(null)
  /** Ticked rows, kept whole: a later search no longer lists them. */
  const picked = ref(new Map<string, TransactionDto>())
  const touched = ref(false)
  /** What the list on screen answers: the dates, or a search. */
  const shownQuery = ref('')

  const hasWindow = computed(
    () => props.tag.eventStartDate !== null && props.tag.eventEndDate !== null
  )

  function listParams(query: string): TransactionQueryParams {
    const recent = { limit: 100, sortBy: 'date', sortOrder: 'desc' } as const
    if (query) return { ...recent, search: query }
    const { eventStartDate: start, eventEndDate: end } = props.tag
    if (start && end) {
      return {
        ...recent,
        type: 'EXPENSE',
        startDate: shiftDay(start, -WINDOW_MARGIN_DAYS),
        endDate: shiftDay(end, WINDOW_MARGIN_DAYS),
      }
    }
    return { ...recent, type: 'EXPENSE', limit: 50 }
  }

  let latest = 0
  /** The ticks are proposed once, on the first list by dates that arrives. */
  let owed = false
  async function load(): Promise<void> {
    const run = ++latest
    const query = search.value.trim()
    loading.value = true
    loadError.value = null
    try {
      const params = listParams(query)
      const [rows, fixed] = await Promise.all([
        api.getTransactions(params),
        api.getTransactions({ ...params, rhythm: 'COMMITTED' }),
      ])
      if (run !== latest) return
      candidates.value = toCandidates(
        rows.data,
        props.tag,
        new Set(fixed.data.map(tx => tx.id))
      )
      total.value = rows.meta.total
      fetched.value = rows.data.length
      shownQuery.value = query
      if (owed && !query) {
        owed = false
        picked.value = new Map(
          candidates.value.filter(isObvious).map(c => [c.tx.id, c.tx])
        )
      }
    } catch (err) {
      if (run !== latest) return
      loadError.value =
        err instanceof Error
          ? err.message
          : 'Impossible de charger les opérations'
    } finally {
      if (run === latest) loading.value = false
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  watch(
    () => props.open,
    open => {
      clearTimeout(timer)
      latest += 1
      if (!open) return
      search.value = ''
      shownQuery.value = ''
      candidates.value = []
      picked.value = new Map()
      touched.value = false
      saveError.value = null
      owed = props.preselect
      void load()
    },
    { immediate: true }
  )

  function onSearch(value: string | number | null): void {
    search.value = String(value ?? '')
    clearTimeout(timer)
    timer = setTimeout(() => void load(), SEARCH_DELAY_MS)
  }
  onBeforeUnmount(() => clearTimeout(timer))

  const groups = computed(() => {
    if (shownQuery.value) {
      return [
        {
          key: 'search',
          title: 'Résultats, toutes dates',
          rows: candidates.value,
        },
      ]
    }
    if (!hasWindow.value) {
      return [
        {
          key: 'recent',
          title: 'Vos dernières dépenses',
          rows: candidates.value,
        },
      ]
    }
    return [
      {
        key: 'during',
        title: "Pendant l'événement",
        rows: candidates.value.filter(c => c.during),
      },
      {
        key: 'around',
        title: 'Juste avant ou juste après',
        rows: candidates.value.filter(c => !c.during),
      },
    ].filter(group => group.rows.length > 0)
  })

  function setPicked(rows: AttachCandidate[], on: boolean): void {
    const next = new Map(picked.value)
    for (const { tx, blocked } of rows) {
      if (on && !blocked) next.set(tx.id, tx)
      else next.delete(tx.id)
    }
    picked.value = next
    touched.value = true
  }

  function allPicked(rows: AttachCandidate[]): boolean {
    const open = rows.filter(c => !c.blocked)
    return open.length > 0 && open.every(c => picked.value.has(c.tx.id))
  }

  const count = computed(() => picked.value.size)
  /** The full amounts, as the rows show them; refunds come back off. */
  const amount = computed(() =>
    [...picked.value.values()].reduce((sum, tx) => sum - tx.amount, 0)
  )

  function notes({ tx, fixed, blocked }: AttachCandidate): string[] {
    return [
      formatDate(tx.date),
      tx.categoryName || 'Sans catégorie',
      ...(fixed ? ['charge fixe'] : []),
      ...(tx.tags ?? []).map(t => `déjà dans «\u00a0${t.name}\u00a0»`),
      ...(blocked
        ? ['achat étalé sur plusieurs mois : ne peut pas être rattaché']
        : []),
    ]
  }

  async function attach(): Promise<void> {
    if (count.value === 0 || saving.value) return
    saving.value = true
    saveError.value = null
    try {
      const { attached } = await api.attachTagToTransactions(props.tag.id, [
        ...picked.value.keys(),
      ])
      emit('attached', attached)
    } catch (err) {
      saveError.value =
        err instanceof Error ? err.message : "Impossible d'ajouter l'étiquette"
    } finally {
      saving.value = false
    }
  }
</script>

<template>
  <BaseModal
    :open="open"
    :title="`Rattacher à «\u00a0${tag.name}\u00a0»`"
    max-width="xl"
    tall
    :closable="!saving"
    :dirty="touched && count > 0"
    dirty-message="Les opérations cochées ne sont pas encore rattachées."
    data-testid="tag-attach-modal"
    @close="emit('close')"
  >
    <template #subheader>
      <BaseField
        :model-value="search"
        type="search"
        size="sm"
        label="Chercher une opération à une autre date"
        placeholder="ex : train, hôtel, billets"
        data-testid="tag-attach-search"
        @update:model-value="onSearch"
      />
    </template>

    <InlineAlert
      v-if="loadError"
      retry-label="Réessayer"
      retry-test-id="tag-attach-retry"
      :retrying="loading"
      @retry="load"
    >
      {{ loadError }}
    </InlineAlert>
    <SkeletonBlock v-else-if="loading && candidates.length === 0" :lines="6" />
    <p
      v-else-if="candidates.length === 0"
      class="py-8 text-center text-sm text-gray-500 dark:text-gray-400"
      data-testid="tag-attach-empty"
    >
      <template v-if="shownQuery">
        Aucune opération à rattacher ne contient « {{ shownQuery }} ».
      </template>
      <template v-else-if="hasWindow">
        Aucune dépense à rattacher autour de ces dates. Cherchez par marchand,
        catégorie ou note ce qui a été payé plus tôt ou plus tard.
      </template>
      <template v-else>Aucune dépense à rattacher.</template>
    </p>

    <div
      v-else
      class="space-y-5 transition-opacity"
      :class="{ 'opacity-60': loading }"
      :aria-busy="loading"
    >
      <section
        v-for="group in groups"
        :key="group.key"
        :aria-label="group.title"
        :data-testid="`tag-attach-group-${group.key}`"
      >
        <div class="flex items-center justify-between gap-3">
          <h3 class="text-sm font-semibold text-gray-700 dark:text-gray-300">
            {{ group.title }}
          </h3>
          <BaseButton
            v-if="group.rows.some(c => !c.blocked)"
            variant="ghost"
            size="sm"
            :aria-label="`${allPicked(group.rows) ? 'Tout décocher' : 'Tout cocher'} : ${group.title}`"
            :data-testid="`tag-attach-all-${group.key}`"
            @click="setPicked(group.rows, !allPicked(group.rows))"
          >
            {{ allPicked(group.rows) ? 'Tout décocher' : 'Tout cocher' }}
          </BaseButton>
        </div>
        <ul class="divide-y divide-gray-100 dark:divide-slate-700">
          <li v-for="candidate in group.rows" :key="candidate.tx.id">
            <label
              class="flex min-h-[44px] items-center gap-3 py-2"
              :class="
                candidate.blocked
                  ? 'cursor-not-allowed'
                  : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800'
              "
            >
              <input
                type="checkbox"
                class="ml-1 h-4 w-4 shrink-0 rounded border-gray-300 text-primary-600 focus:ring-2 focus:ring-primary-500 focus:ring-offset-0 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800"
                :checked="picked.has(candidate.tx.id)"
                :disabled="candidate.blocked || saving"
                :data-testid="`tag-attach-row-${candidate.tx.id}`"
                @change="setPicked([candidate], !picked.has(candidate.tx.id))"
              />
              <span class="min-w-0 flex-1">
                <span
                  class="block truncate text-sm font-medium text-gray-900 dark:text-gray-100"
                  >{{ candidate.tx.description }}</span
                >
                <span class="block text-xs text-gray-500 dark:text-gray-400">
                  {{ notes(candidate).join(' · ') }}
                </span>
              </span>
              <span
                class="shrink-0 text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100"
                >{{ formatCurrency(candidate.tx.amount) }}</span
              >
            </label>
          </li>
        </ul>
      </section>
      <p
        v-if="total > fetched"
        class="text-xs text-gray-500 dark:text-gray-400"
      >
        Les {{ fetched }} plus récentes sur {{ total }} : précisez la recherche
        pour voir les autres.
      </p>
    </div>

    <template #footer-start>
      <p
        v-if="saveError"
        role="alert"
        class="text-red-600 dark:text-red-400"
        data-testid="tag-attach-error"
      >
        {{ saveError }}
      </p>
      <p
        v-else
        aria-live="polite"
        class="text-gray-600 dark:text-gray-400"
        data-testid="tag-attach-summary"
      >
        <template v-if="count > 0">
          {{ count }} {{ plural(count, 'opération') }} ·
          <span class="tabular-nums">{{ formatCurrency(amount) }}</span>
        </template>
        <template v-else>Rien de coché</template>
      </p>
    </template>
    <template #footer>
      <BaseButton variant="secondary" :disabled="saving" @click="emit('close')">
        Annuler
      </BaseButton>
      <BaseButton
        :disabled="count === 0"
        :loading="saving"
        data-testid="tag-attach-confirm"
        @click="attach"
      >
        Rattacher
      </BaseButton>
    </template>
  </BaseModal>
</template>
