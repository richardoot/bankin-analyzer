<script setup lang="ts">
  import { computed } from 'vue'
  import type { ReimbursementDto } from '@/lib/api'
  import { formatCurrency } from '@/lib/formatters'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseModal from '@/components/ui/BaseModal.vue'
  import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'

  /**
   * Dropping a debt, from the expense's row or from the Remboursements page.
   *
   * A debt already repaid in part is not dropped: the server would delete it
   * and leave its settlement behind, holding cash of the income for no debt
   * at all. The way out is the settlement, so the dialog leads there.
   */
  const props = defineProps<{
    /** The debt being dropped. Null while the dialog is closed. */
    reimbursement: ReimbursementDto | null
    loading?: boolean | undefined
  }>()

  const emit = defineEmits<{
    confirm: []
    cancel: []
    'view-settlement': [settlementId: string]
  }>()

  const settlementId = computed(
    () => props.reimbursement?.settlementIds.at(-1) ?? null
  )

  function viewSettlement(): void {
    if (settlementId.value) emit('view-settlement', settlementId.value)
  }
</script>

<template>
  <BaseModal
    :open="settlementId !== null"
    title="Un règlement est déjà enregistré"
    max-width="md"
    data-testid="reimbursement-delete-blocked"
    @close="emit('cancel')"
  >
    <p v-if="reimbursement" class="text-gray-600 dark:text-gray-400">
      {{ reimbursement.personName }} a déjà réglé
      {{ formatCurrency(reimbursement.amountReceived) }} sur ce remboursement.
      Annulez d'abord ce règlement&nbsp;: l'argent reçu redeviendra disponible,
      puis vous pourrez supprimer le remboursement.
    </p>
    <template #footer>
      <BaseButton variant="secondary" @click="emit('cancel')">
        Fermer
      </BaseButton>
      <BaseButton
        data-testid="reimbursement-view-settlement"
        @click="viewSettlement"
      >
        Voir le règlement
      </BaseButton>
    </template>
  </BaseModal>

  <ConfirmDialog
    :open="reimbursement !== null && settlementId === null"
    title="Supprimer ce remboursement ?"
    :loading="loading ?? false"
    @confirm="emit('confirm')"
    @cancel="emit('cancel')"
  >
    Le remboursement attendu de
    <span class="font-medium text-gray-900 dark:text-gray-100">{{
      reimbursement?.personName
    }}</span>
    ({{ formatCurrency(reimbursement?.amount ?? 0) }}) ne sera plus suivi.
  </ConfirmDialog>
</template>
