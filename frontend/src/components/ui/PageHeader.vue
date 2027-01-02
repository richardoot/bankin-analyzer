<script setup lang="ts">
  /**
   * The one way a page introduces itself. Before it existed, page titles
   * drifted between text-2xl and text-3xl depending on the screen; the
   * scale now lives here and nowhere else.
   *
   * #meta renders under the subtitle (badges, plan dates); #actions sits to
   * the right and wraps under the title on narrow screens.
   */
  defineProps<{
    title: string
    subtitle?: string | undefined
  }>()
</script>

<template>
  <div
    class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"
  >
    <div class="min-w-0">
      <h1
        class="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-gray-900 sm:text-[30px] dark:text-gray-100"
      >
        {{ title }}
      </h1>
      <p
        v-if="subtitle"
        class="mt-1 text-sm text-gray-500 sm:text-[15px] dark:text-gray-400"
      >
        {{ subtitle }}
      </p>
      <slot name="meta" />
    </div>
    <div
      v-if="$slots.actions"
      class="flex shrink-0 flex-wrap items-center gap-2"
    >
      <slot name="actions" />
    </div>
  </div>
</template>
