<script setup lang="ts">
  /**
   * The two attributes every calculation reads, as two small words: whether
   * the spending is constrained or chosen, and whether it keeps running on
   * its own. Rendered nowhere else, so the vocabulary stays in one place.
   */
  import type { CategoryNature, CategoryRhythm } from '@/lib/api'
  import {
    NATURE_DEFINITIONS,
    NATURE_LABELS,
    RHYTHM_DEFINITIONS,
    RHYTHM_LABELS,
  } from '@/lib/categories'

  defineProps<{
    nature?: CategoryNature | null | undefined
    rhythm?: CategoryRhythm | null | undefined
  }>()
</script>

<template>
  <span v-if="nature || rhythm" class="inline-flex items-center gap-1">
    <!-- Neutral, like the rhythm: the word carries the meaning, and an
         amber « Plaisir » sat next to the amber « À migrer » marker. -->
    <span
      v-if="nature"
      class="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 dark:bg-slate-700 dark:text-gray-300"
      :title="NATURE_DEFINITIONS[nature]"
    >
      {{ NATURE_LABELS[nature] }}
    </span>
    <span
      v-if="rhythm"
      class="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 dark:bg-slate-700 dark:text-gray-300"
      :title="RHYTHM_DEFINITIONS[rhythm]"
    >
      {{ RHYTHM_LABELS[rhythm] }}
    </span>
  </span>
</template>
