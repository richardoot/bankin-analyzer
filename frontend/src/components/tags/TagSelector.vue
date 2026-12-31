<script setup lang="ts">
  import { computed, onBeforeUnmount, nextTick, ref, watch } from 'vue'
  import type { TagDto } from '@/lib/api'
  import IconCheck from '@/components/icons/IconCheck.vue'
  import IconPlus from '@/components/icons/IconPlus.vue'
  import IconTag from '@/components/icons/IconTag.vue'

  /**
   * Popover to attach/detach tags to an entity (typically a transaction) and to
   * create a new tag inline. Fully controlled: the parent owns persistence and
   * passes the current selection + the full tag list back in.
   */
  const props = withDefaults(
    defineProps<{
      selectedTagIds: string[]
      tags: TagDto[]
      /** Disable interactions while a mutation is in flight. */
      busy?: boolean
      /**
       * The trigger as a 32px icon button (a tag glyph) instead of the
       * dashed « Étiquette » pill — the fit of a table row's actions cell.
       */
      iconOnly?: boolean | undefined
      /**
       * Extra classes for the trigger button, when the caller decides when
       * it shows — a table row reveals it on hover.
       */
      triggerClass?: string | undefined
      /**
       * No trigger at all: the panel is opened through `open()` — a phone
       * row does it from its « … » menu — and still hangs under this root.
       */
      hideTrigger?: boolean | undefined
    }>(),
    {
      busy: false,
      iconOnly: false,
      triggerClass: undefined,
      hideTrigger: false,
    }
  )

  const emit = defineEmits<{
    (e: 'attach', tagId: string): void
    (e: 'detach', tagId: string): void
    (e: 'create', name: string): void
  }>()

  const TRIGGER_BASE =
    "relative inline-flex items-center text-gray-500 transition-colors pointer-coarse:before:absolute pointer-coarse:before:content-[''] hover:text-primary-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-gray-400"
  const TRIGGER_PILL =
    'min-h-[28px] gap-1 rounded-full border border-dashed border-gray-300 px-2 text-xs font-medium pointer-coarse:before:inset-x-0 pointer-coarse:before:-inset-y-2 hover:border-primary-400 dark:border-slate-600 dark:hover:border-primary-500'
  const TRIGGER_ICON =
    'h-8 w-8 justify-center rounded-lg pointer-coarse:before:-inset-1.5 hover:bg-gray-100 dark:hover:bg-slate-700'

  const open = ref(false)
  // The panel is 14rem wide; opened near the right edge of a phone it
  // would run off-screen, so it hangs from whichever side has the room.
  const alignRight = ref(false)
  /** Same reason, the other way: the last rows of a screen have no room below. */
  const openUp = ref(false)
  const PANEL_HEIGHT = 320
  /** The tab bar of a phone covers the bottom of the window. */
  const BOTTOM_BAR = 72
  const search = ref('')
  const root = ref<HTMLElement | null>(null)
  const searchInput = ref<HTMLInputElement | null>(null)
  const trigger = ref<HTMLButtonElement | null>(null)
  /** Where the keyboard goes back to on Escape: the trigger, or whoever opened the panel. */
  let opener: HTMLElement | null = null

  const selectedSet = computed(() => new Set(props.selectedTagIds))

  function normalize(s: string): string {
    return s
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .trim()
  }

  const filteredTags = computed(() => {
    const q = normalize(search.value)
    if (!q) return props.tags
    return props.tags.filter(t => normalize(t.name).includes(q))
  })

  /** Whether the typed name would be a brand-new tag (no exact match). */
  const canCreate = computed(() => {
    const q = normalize(search.value)
    if (!q) return false
    return !props.tags.some(t => normalize(t.name) === q)
  })

  /**
   * What Enter does: attach what is already there before creating. « cour »
   * then Enter used to create a second tag beside « Courses ».
   */
  const enterTag = computed(() => {
    const q = normalize(search.value)
    if (!q) return null
    return (
      filteredTags.value.find(t => normalize(t.name) === q) ??
      filteredTags.value[0] ??
      null
    )
  })

  function onEnter(): void {
    const tag = enterTag.value
    if (!tag) {
      if (canCreate.value) create()
      return
    }
    if (props.busy) return
    if (!selectedSet.value.has(tag.id)) emit('attach', tag.id)
    search.value = ''
  }

  function toggle(tag: TagDto): void {
    if (props.busy) return
    if (selectedSet.value.has(tag.id)) emit('detach', tag.id)
    else emit('attach', tag.id)
  }

  function create(): void {
    const name = search.value.trim()
    if (!name || props.busy) return
    emit('create', name)
    search.value = ''
  }

  function onDocMouseDown(e: MouseEvent): void {
    if (root.value && !root.value.contains(e.target as Node)) {
      open.value = false
    }
  }

  /** Escape closes and hands the keyboard back to whoever opened the panel. */
  function closeFromKeyboard(): void {
    open.value = false
    ;(opener ?? trigger.value)?.focus()
    opener = null
  }

  /**
   * Tabbing out of the panel closes it — it used to stay open behind the
   * focus. A null target is a click on the panel's own padding (or outside,
   * which the mousedown handler already covers), so it is left alone.
   */
  function onFocusOut(e: FocusEvent): void {
    const next = e.relatedTarget as Node | null
    if (next && root.value && !root.value.contains(next)) open.value = false
  }

  function toggleOpen(): void {
    if (open.value) {
      open.value = false
      return
    }
    openPanel(null)
  }

  /**
   * Opens the panel on request — from the row's « … » menu, whose button
   * the keyboard returns to on Escape. The panel hangs under this
   * component's root, so it still appears where the tags of the row are.
   */
  function openPanel(from: HTMLElement | null): void {
    if (root.value) {
      const { left, top, bottom } = root.value.getBoundingClientRect()
      alignRight.value = left + 256 > window.innerWidth
      const below = window.innerHeight - bottom - BOTTOM_BAR
      openUp.value = below < PANEL_HEIGHT && top > below
    }
    opener = from
    open.value = true
  }

  defineExpose({ open: openPanel })

  watch(open, isOpen => {
    if (isOpen) {
      document.addEventListener('mousedown', onDocMouseDown)
      void nextTick(() => searchInput.value?.focus())
    } else {
      document.removeEventListener('mousedown', onDocMouseDown)
      search.value = ''
    }
  })

  onBeforeUnmount(() => {
    document.removeEventListener('mousedown', onDocMouseDown)
  })
</script>

<template>
  <div
    ref="root"
    class="relative inline-block"
    @focusout="onFocusOut"
    @keydown.esc.stop="open && closeFromKeyboard()"
  >
    <button
      v-if="!hideTrigger"
      ref="trigger"
      type="button"
      :aria-expanded="open"
      aria-haspopup="true"
      :class="[
        TRIGGER_BASE,
        iconOnly ? TRIGGER_ICON : TRIGGER_PILL,
        triggerClass,
      ]"
      aria-label="Ajouter une étiquette"
      :title="iconOnly ? 'Ajouter une étiquette' : undefined"
      @click="toggleOpen"
    >
      <IconTag v-if="iconOnly" class="h-4 w-4" />
      <template v-else>
        <IconPlus class="h-3 w-3" :stroke-width="2.5" />
        Étiquette
      </template>
    </button>

    <div
      v-if="open"
      class="absolute z-30 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-gray-200 bg-white p-2 shadow-lg sm:w-56 dark:border-slate-700 dark:bg-slate-800"
      :class="[
        alignRight ? 'right-0' : 'left-0',
        openUp ? 'bottom-full mb-1' : 'top-full mt-1',
      ]"
    >
      <input
        ref="searchInput"
        v-model="search"
        type="text"
        placeholder="Rechercher ou créer…"
        aria-label="Rechercher ou créer une étiquette"
        class="mb-2 w-full rounded-md border border-gray-200 bg-gray-50 px-2 py-2 text-base text-gray-700 sm:py-1 sm:text-xs focus:border-primary-400 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-gray-200"
        @keydown.enter.prevent="onEnter"
      />

      <ul class="max-h-52 space-y-0.5 overflow-y-auto">
        <li v-for="tag in filteredTags" :key="tag.id">
          <button
            type="button"
            class="flex min-h-[40px] w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-gray-100 sm:min-h-0 disabled:opacity-50 dark:hover:bg-slate-700"
            :class="
              enterTag?.id === tag.id ? 'bg-gray-100 dark:bg-slate-700' : ''
            "
            :disabled="busy"
            :aria-pressed="selectedSet.has(tag.id)"
            @click="toggle(tag)"
          >
            <span
              class="inline-block h-2 w-2 shrink-0 rounded-full"
              :style="{ backgroundColor: tag.color ?? '#9ca3af' }"
            ></span>
            <span class="flex-1 truncate text-gray-700 dark:text-gray-200">{{
              tag.name
            }}</span>
            <IconCheck
              v-if="selectedSet.has(tag.id)"
              class="h-3.5 w-3.5 text-primary-500"
              :stroke-width="2.5"
            />
          </button>
        </li>

        <li v-if="filteredTags.length === 0 && !canCreate">
          <p class="px-2 py-1 text-xs text-gray-400">Aucune étiquette</p>
        </li>
      </ul>

      <button
        v-if="canCreate"
        type="button"
        class="mt-1 flex min-h-[40px] w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs font-medium text-primary-700 sm:min-h-0 hover:bg-primary-50 disabled:opacity-50 dark:text-primary-400 dark:hover:bg-slate-700"
        :disabled="busy"
        @click="create"
      >
        <IconPlus class="h-3.5 w-3.5" />
        Créer « {{ search.trim() }} »
      </button>
    </div>
  </div>
</template>
