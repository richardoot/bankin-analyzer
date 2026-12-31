<script setup lang="ts">
  import { computed, nextTick, ref } from 'vue'
  import BaseMenu, { type MenuItem } from '@/components/ui/BaseMenu.vue'
  import IconArrowRight from '@/components/icons/IconArrowRight.vue'
  import IconClose from '@/components/icons/IconClose.vue'
  import IconPencil from '@/components/icons/IconPencil.vue'
  import DivisorBadge from '@/components/recurrences/DivisorBadge.vue'
  import RecurrenceNameEditor from '@/components/recurrences/RecurrenceNameEditor.vue'
  import type { RecurrenceDto } from '@/lib/api'

  /**
   * One recurring charge of a list: its name and its figure on the first
   * line, what the list says about it below (the default slot), and its
   * actions, in words, behind « … ». The whole line opens its transactions;
   * the menu sits above it.
   */
  const props = defineProps<{
    row: RecurrenceDto
    editing: boolean
    busy: boolean
  }>()

  const emit = defineEmits<{
    open: []
    edit: []
    rename: [name: string | null]
    'cancel-edit': []
    dismiss: []
  }>()

  const items = computed<MenuItem[]>(() => [
    {
      key: 'open',
      label: 'Voir les transactions',
      icon: IconArrowRight,
      testId: 'open-recurrence',
    },
    {
      key: 'rename',
      label: 'Renommer',
      icon: IconPencil,
      disabled: props.busy,
      testId: 'rename-recurrence',
    },
    {
      key: 'dismiss',
      label: "Ce n'est pas un abonnement",
      icon: IconClose,
      danger: true,
      disabled: props.busy,
      testId: 'dismiss-recurrence',
    },
  ])

  function onSelect(key: string): void {
    if (key === 'open') emit('open')
    else if (key === 'rename') emit('edit')
    else emit('dismiss')
  }

  const menu = ref<InstanceType<typeof BaseMenu> | null>(null)

  /** Hand the keyboard back to the row once its name editor closes. */
  async function focusMenu(): Promise<void> {
    await nextTick()
    ;(menu.value?.$el as HTMLElement | undefined)
      ?.querySelector<HTMLElement>('button')
      ?.focus()
  }

  defineExpose({ focusMenu })
</script>

<template>
  <li v-if="editing" class="px-4 py-3">
    <RecurrenceNameEditor
      :name="row.name"
      :named="row.named"
      :saving="busy"
      @save="name => emit('rename', name)"
      @cancel="emit('cancel-edit')"
    />
  </li>
  <li v-else class="relative flex items-start gap-1 py-3 pr-2 pl-4 sm:gap-3">
    <div class="min-w-0 flex-1">
      <div class="flex items-start justify-between gap-3">
        <div class="flex min-w-0 flex-wrap items-center gap-x-1.5">
          <!-- Its ::after covers the line, so the whole line opens. -->
          <button
            type="button"
            class="max-w-full rounded text-left font-medium break-words text-gray-900 after:absolute after:inset-0 after:content-[''] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-gray-100"
            :aria-label="`Voir les transactions de ${row.name}`"
            data-testid="recurrence-name"
            @click="emit('open')"
          >
            {{ row.name }}
          </button>
          <!-- Above the line for a mouse, which reads its tooltip. -->
          <DivisorBadge :divisor="row.divisor" class="pointer-fine:relative" />
        </div>
        <span
          class="shrink-0 text-right font-medium tabular-nums text-gray-900 dark:text-gray-100"
          ><slot name="amount"
        /></span>
      </div>
      <!-- One fact a line on a phone, one line of facts on a desk. -->
      <div
        class="mt-0.5 text-xs leading-5 text-gray-500 dark:text-gray-400 sm:[&>p]:inline sm:[&>p+p]:before:content-['_·_']"
        data-testid="recurrence-meta"
      >
        <slot />
      </div>
    </div>
    <BaseMenu
      ref="menu"
      :label="`Actions sur ${row.name}`"
      :items="items"
      @select="onSelect"
    />
  </li>
</template>
