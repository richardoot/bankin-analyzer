<script setup lang="ts">
  /**
   * Opening an account here from the one the bank showed: its name, its
   * kind, and it is read.
   *
   * The bank's own name is a starting point, not an answer: it is often the
   * holder's (« M DUPONT OU MME MARTIN »), and the same for two accounts. A
   * second one gets the end of its IBAN, so that both can be created without
   * inventing anything.
   */
  import { computed, ref } from 'vue'
  import type { AccountType, DiscoveredAccountDto } from '@/lib/api'
  import { ACCOUNT_TYPES } from '@/lib/accountTypes'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import SegmentedControl from '@/components/ui/SegmentedControl.vue'

  const props = defineProps<{
    discovered: DiscoveredAccountDto
    /** Names already used here: two accounts cannot share one. */
    takenNames: string[]
    saving: boolean
  }>()

  const emit = defineEmits<{
    create: [input: { name: string; type: AccountType }]
  }>()

  function isTaken(candidate: string): boolean {
    return props.takenNames.includes(candidate)
  }

  function suggestedName(): string {
    const base = props.discovered.accountName
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90)
    const end = props.discovered.iban?.slice(-4)
    return isTaken(base) && end ? `${base} ${end}` : base
  }

  const name = ref(suggestedName())
  const type = ref<AccountType>('STANDARD')
  const submitted = ref(false)

  const error = computed(() => {
    const trimmed = name.value.trim()
    if (isTaken(trimmed)) {
      return `Un compte s'appelle déjà « ${trimmed} ».`
    }
    if (submitted.value && trimmed === '') return 'Donnez un nom au compte.'
    return undefined
  })
  const hint = computed(
    () => ACCOUNT_TYPES.find(t => t.value === type.value)?.hint
  )

  function submit(): void {
    submitted.value = true
    const trimmed = name.value.trim()
    if (props.saving || error.value || trimmed === '') return
    emit('create', { name: trimmed, type: type.value })
  }
</script>

<template>
  <form
    class="space-y-4"
    data-testid="create-account-form"
    novalidate
    @submit.prevent="submit"
  >
    <BaseField
      v-model="name"
      label="Nom du compte"
      size="sm"
      type="text"
      maxlength="100"
      autocomplete="off"
      :error="error"
      :disabled="saving"
      data-testid="create-account-name"
    />
    <div>
      <span
        class="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300"
      >
        Type de compte
      </span>
      <SegmentedControl
        v-model="type"
        size="sm"
        label="Type du nouveau compte"
        :disabled="saving"
        :options="ACCOUNT_TYPES.map(t => ({ value: t.value, label: t.label }))"
      />
      <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">{{ hint }}</p>
    </div>
    <BaseButton
      type="submit"
      size="sm"
      class="w-full sm:w-auto"
      :loading="saving"
      data-testid="create-account-submit"
    >
      Créer et lire ce compte
    </BaseButton>
  </form>
</template>
