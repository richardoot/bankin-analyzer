<script setup lang="ts">
  import IconSpinner from '@/components/icons/IconSpinner.vue'

  /**
   * Small accessible on/off switch. Emits `change` with the next value so the
   * parent stays in control of (possibly async) state updates.
   *
   * The track is 20×36px; on a touch screen an invisible halo widens the
   * hit area to the 44px a thumb needs, without moving anything around it.
   *
   * While `loading` it ignores clicks but is not `disabled`: a disabled
   * button drops the focus, and a keyboard user who just flipped it would be
   * sent back to the top of the page.
   */
  withDefaults(
    defineProps<{
      checked: boolean
      disabled?: boolean
      loading?: boolean
      /** Describes the switch for assistive technology. */
      label: string
    }>(),
    {
      disabled: false,
      loading: false,
    }
  )

  const emit = defineEmits<{
    (e: 'change', next: boolean): void
  }>()

  function onClick(currentChecked: boolean, disabled: boolean): void {
    if (disabled) return
    emit('change', !currentChecked)
  }
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="checked"
    :aria-label="label"
    :disabled="disabled"
    :aria-disabled="loading ? true : undefined"
    :aria-busy="loading ? true : undefined"
    :title="label"
    class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors pointer-coarse:before:absolute pointer-coarse:before:-inset-x-1 pointer-coarse:before:-inset-y-3 pointer-coarse:before:content-[''] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
    :class="[
      checked ? 'bg-primary-600' : 'bg-gray-300 dark:bg-slate-600',
      loading ? 'cursor-not-allowed opacity-50' : '',
    ]"
    @click="onClick(checked, disabled === true || loading === true)"
  >
    <span
      class="inline-block h-4 w-4 transform rounded-full transition-transform"
      :class="
        checked ? 'translate-x-4 bg-on-primary' : 'translate-x-0.5 bg-white'
      "
    >
      <IconSpinner v-if="loading" class="h-4 w-4 text-gray-400" />
    </span>
  </button>
</template>
