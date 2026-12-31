<script setup lang="ts">
  import { ref, watch } from 'vue'
  import BaseModal from '@/components/ui/BaseModal.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import ConfirmByTyping from '@/components/ui/ConfirmByTyping.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'

  /**
   * The brake before deleting one's own account: which account, what goes
   * with it (every table the backend cascades to, in the user's words),
   * what does not, and a word to type. A failure is said here, next to the
   * button that caused it.
   */
  const props = defineProps<{
    isOpen: boolean
    loading: boolean
    email: string
    /** Why the last attempt did not delete the account. */
    error?: string | null
    /** Trying again needs a new session first. */
    needsSignIn?: boolean
  }>()

  const emit = defineEmits<{
    close: []
    confirm: []
  }>()

  const CONFIRMATION_WORD = 'SUPPRIMER'
  const isConfirmationValid = ref(false)

  // The word typed on a previous opening must not unlock the next one.
  watch(
    () => props.isOpen,
    open => {
      if (!open) isConfirmationValid.value = false
    }
  )

  function handleClose(): void {
    emit('close')
  }

  function handleConfirm(): void {
    if (isConfirmationValid.value && !props.loading && !props.needsSignIn) {
      emit('confirm')
    }
  }
</script>

<template>
  <BaseModal
    :open="isOpen"
    title="Supprimer mon compte"
    :subtitle="email"
    tone="danger"
    max-width="md"
    :closable="!props.loading"
    data-testid="delete-account-modal"
    @close="handleClose"
  >
    <div class="mb-6 space-y-3 text-sm text-gray-600 dark:text-gray-400">
      <p>
        Suppression
        <strong class="text-red-600 dark:text-red-400">définitive</strong>, sans
        retour possible&nbsp;:
      </p>
      <ul class="list-outside list-disc space-y-1 pl-5">
        <li>Vos comptes et toutes leurs opérations</li>
        <li>Vos catégories, budgets, étiquettes et récurrences</li>
        <li>Vos personnes et leurs remboursements</li>
        <li>Vos connexions bancaires, historiques et réglages</li>
        <li>Votre accès à Finance Analyzer</li>
      </ul>
      <p>
        Si vous avez connecté une banque, l’autorisation donnée chez elle n’est
        pas retirée&nbsp;: elle court jusqu’à son terme, sauf si vous l’y
        révoquez.
      </p>
    </div>

    <ConfirmByTyping
      v-if="isOpen"
      v-model:confirmed="isConfirmationValid"
      :expected="CONFIRMATION_WORD"
      :disabled="loading"
      data-testid="delete-account-confirmation"
      @submit="handleConfirm"
    />

    <InlineAlert
      v-if="error && !loading"
      class="mt-4"
      data-testid="delete-account-error"
    >
      {{ error }}
      <template v-if="needsSignIn" #actions>
        <BaseButton
          variant="secondary"
          size="sm"
          to="/login?redirect=/profile"
          data-testid="delete-account-sign-in"
        >
          Se reconnecter
        </BaseButton>
      </template>
    </InlineAlert>

    <template #footer>
      <BaseButton
        variant="secondary"
        class="flex-1"
        :disabled="loading"
        @click="handleClose"
      >
        Annuler
      </BaseButton>
      <BaseButton
        variant="danger"
        class="flex-1"
        :disabled="!isConfirmationValid || needsSignIn"
        :loading="loading"
        data-testid="delete-account-confirm"
        @click="handleConfirm"
      >
        {{ loading ? 'Suppression…' : 'Supprimer définitivement' }}
      </BaseButton>
    </template>
  </BaseModal>
</template>
