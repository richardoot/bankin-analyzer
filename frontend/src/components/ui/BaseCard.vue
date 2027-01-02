<script setup lang="ts">
  import { computed } from 'vue'

  /**
   * The surface a screen groups its content on: a ruled box, no shadow. A
   * page that only lists things does not need one; this is for what stands
   * apart from the page — a form, a figure, a chart with its controls.
   */
  const props = withDefaults(
    defineProps<{
      as?: 'div' | 'section' | 'article' | undefined
      padding?: 'none' | 'sm' | 'md' | 'lg' | undefined
    }>(),
    { as: 'div', padding: 'md' }
  )

  const PADDINGS: Record<NonNullable<typeof props.padding>, string> = {
    none: '',
    sm: 'p-4',
    md: 'p-4 sm:p-6',
    lg: 'p-4 sm:p-8',
  }

  const classes = computed(() => [
    'rounded-lg border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-900',
    PADDINGS[props.padding],
  ])
</script>

<template>
  <component :is="as" :class="classes">
    <slot />
  </component>
</template>
