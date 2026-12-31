<script setup lang="ts">
  /**
   * One titled part of a legal page. The two pages are read, not used: the
   * text keeps the page's reading colour, and lists and links look the same
   * in both.
   */
  defineProps<{ title: string }>()
</script>

<template>
  <section class="mt-8 first-of-type:mt-0">
    <h2 class="text-xl font-semibold text-gray-900 dark:text-gray-100">
      {{ title }}
    </h2>
    <div
      class="mt-3 space-y-3 text-gray-600 dark:text-gray-300 [&_a]:rounded-sm [&_a]:text-primary-700 [&_a]:underline [&_a]:focus-visible:ring-2 [&_a]:focus-visible:ring-primary-500 [&_a]:focus-visible:outline-none dark:[&_a]:text-primary-400 [&_dt]:font-semibold [&_dt]:text-gray-900 dark:[&_dt]:text-gray-100 [&_strong]:font-semibold [&_strong]:text-gray-900 dark:[&_strong]:text-gray-100 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5"
    >
      <slot />
    </div>
  </section>
</template>
