<script setup lang="ts">
  import type { SettlementDto } from '@/lib/api'
  import { formatCurrency } from '@/lib/formatters'
  import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'

  /**
   * « Annuler ce règlement ? », asked the same way from the Remboursements
   * page and from the income's own row on Transactions.
   */
  defineProps<{
    /** The settlement being cancelled. Null while the dialog is closed. */
    settlement: SettlementDto | null
    loading?: boolean | undefined
  }>()

  const emit = defineEmits<{ confirm: []; cancel: [] }>()
</script>

<template>
  <ConfirmDialog
    :open="settlement !== null"
    title="Annuler ce règlement ?"
    confirm-label="Oui, annuler"
    cancel-label="Non, conserver"
    :loading="loading ?? false"
    @confirm="emit('confirm')"
    @cancel="emit('cancel')"
  >
    <template v-if="settlement">
      Ce que
      <span class="font-medium text-gray-900 dark:text-gray-100">{{
        settlement.personName
      }}</span>
      a réglé repasse en attente, et les
      {{ formatCurrency(settlement.amountUsed) }} de «
      {{ settlement.incomeTransactionDescription }} » redeviennent disponibles
      pour un autre règlement.
    </template>
  </ConfirmDialog>
</template>
