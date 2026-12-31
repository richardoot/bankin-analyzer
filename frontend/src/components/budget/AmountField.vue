<script setup lang="ts">
  import { ref, watch } from 'vue'
  import { formatAmountInput, readAmountInput } from './amountInput'

  /**
   * An amount in euros typed the French way: « 12,5 », « 1 200 ». A text
   * field, not `type="number"`: there a comma is dropped as it is typed and
   * « 12,5 » lands as 125, in silence.
   *
   * What cannot be read as an amount changes nothing and stays on screen,
   * `invalid` raised: the page says it and holds the save. An empty field
   * is null. The root is the input itself, so classes, ids and test ids
   * fall through to it.
   */
  const props = defineProps<{ modelValue: number | null }>()
  const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()
  const invalid = defineModel<boolean>('invalid', { default: false })

  const text = ref(formatAmountInput(props.modelValue))

  /** The figure moved from outside (« Reprendre », ±5 %): show it. */
  watch(
    () => props.modelValue,
    value => {
      const typed = readAmountInput(text.value)
      if (typed.valid && (typed.amount ?? 0) === (value ?? 0)) return
      text.value = formatAmountInput(value)
      invalid.value = false
    }
  )

  function onInput(event: Event): void {
    text.value = (event.target as HTMLInputElement).value
    const typed = readAmountInput(text.value)
    invalid.value = !typed.valid
    if (typed.valid) emit('update:modelValue', typed.amount)
  }

  function onBlur(): void {
    if (!invalid.value) text.value = formatAmountInput(props.modelValue)
  }
</script>

<template>
  <input
    type="text"
    inputmode="decimal"
    autocomplete="off"
    placeholder="—"
    :value="text"
    :aria-invalid="invalid ? 'true' : undefined"
    @input="onInput"
    @blur="onBlur"
  />
</template>
