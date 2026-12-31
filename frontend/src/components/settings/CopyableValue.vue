<script setup lang="ts">
  /**
   * A value to paste into someone else's form: shown whole, copied in one
   * press. The label names it for a screen reader, several being listed
   * one after the other.
   */
  import { onBeforeUnmount, ref } from 'vue'
  import BaseButton from '@/components/ui/BaseButton.vue'

  const props = defineProps<{ value: string; label: string }>()

  const state = ref<'idle' | 'copied' | 'failed'>('idle')
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copy(): Promise<void> {
    clearTimeout(timer)
    try {
      await navigator.clipboard.writeText(props.value)
      state.value = 'copied'
    } catch {
      // No clipboard (an http page, a refusal): the value is selectable.
      state.value = 'failed'
    }
    timer = setTimeout(() => (state.value = 'idle'), 2500)
  }

  onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <span class="mt-1 flex items-center gap-2">
    <code
      class="min-w-0 flex-1 rounded bg-gray-100 px-2 py-1 font-mono text-xs break-all select-all dark:bg-slate-900"
      >{{ value }}</code
    >
    <BaseButton
      variant="secondary"
      size="sm"
      class="shrink-0"
      :aria-label="`Copier ${label}`"
      @click="copy"
    >
      <span aria-live="polite">{{
        state === 'copied'
          ? 'Copié'
          : state === 'failed'
            ? 'À copier à la main'
            : 'Copier'
      }}</span>
    </BaseButton>
  </span>
</template>
