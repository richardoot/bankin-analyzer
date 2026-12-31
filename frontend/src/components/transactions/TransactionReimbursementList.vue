<script setup lang="ts">
  import type { ReimbursementDto } from '@/lib/api'
  import { formatCurrency } from '@/lib/formatters'
  import IconPencil from '@/components/icons/IconPencil.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseIconButton from '@/components/ui/BaseIconButton.vue'
  import IconClose from '@/components/icons/IconClose.vue'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'
  import { transactionsLink } from '@/lib/transactionsLink'

  /**
   * The reimbursements attached to one expense, declared once for both
   * layouts. An open debt shows what is still owed. `dense` is the mobile
   * fit: no cross beside « Régler », a debt is deleted from its own form (the
   * pencil); the regular fit adds what is left to assign.
   */
  const props = withDefaults(
    defineProps<{
      reimbursements: ReimbursementDto[]
      dense?: boolean | undefined
      /** Shown when positive and not dense. */
      remainingAmount?: number | undefined
    }>(),
    { dense: false, remainingAmount: 0 }
  )

  const emit = defineEmits<{
    delete: [id: string]
    /** « Régler » on one open debt: the page opens the single settlement. */
    settle: [reimbursement: ReimbursementDto]
    /** The pencil: another person, another amount, or no debt at all. */
    edit: [reimbursement: ReimbursementDto]
  }>()

  const remaining = () => props.remainingAmount ?? 0
</script>

<template>
  <div
    class="pl-3 border-l-2 border-debt-200 dark:border-debt-700"
    :class="dense ? 'space-y-1' : 'md:pl-4'"
  >
    <div
      v-for="reimb in reimbursements"
      :key="reimb.id"
      class="flex items-center justify-between"
      :class="dense ? 'py-0.5' : 'py-1 text-sm'"
    >
      <div
        class="flex min-w-0 items-center"
        :class="dense ? 'flex-wrap gap-x-1.5' : 'gap-2'"
      >
        <!-- On a phone a long name keeps its line, the amount goes under. -->
        <span class="flex max-w-full min-w-0 items-center gap-1.5">
          <span
            class="inline-flex shrink-0 items-center justify-center rounded-full font-medium"
            :class="[
              dense ? 'h-5 w-5 text-[10px]' : 'h-6 w-6 text-xs',
              reimb.status === 'COMPLETED'
                ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
                : 'bg-debt-100 dark:bg-debt-900/30 text-debt-700 dark:text-debt-300',
            ]"
          >
            {{ reimb.personName.charAt(0).toUpperCase() }}
          </span>
          <span
            class="truncate text-gray-700 dark:text-gray-300"
            :class="dense ? 'text-xs' : ''"
          >
            {{ reimb.personName }}
          </span>
        </span>
        <span v-if="!dense" class="text-gray-500 dark:text-gray-400">:</span>
        <span
          class="shrink-0 font-medium"
          :class="[
            dense ? 'text-xs' : '',
            reimb.status === 'COMPLETED'
              ? 'text-green-700 dark:text-green-400'
              : 'text-debt-700 dark:text-debt-400',
          ]"
        >
          {{
            formatCurrency(
              reimb.status === 'COMPLETED'
                ? reimb.amount
                : reimb.amountRemaining
            )
          }}
        </span>
        <span
          v-if="reimb.status === 'PARTIAL'"
          class="shrink-0 text-xs text-gray-500 dark:text-gray-400"
          :class="dense ? 'max-sm:hidden' : ''"
        >
          restants sur {{ formatCurrency(reimb.amount) }}
        </span>
        <!-- The income that repaid it, when cash came in. -->
        <TransactionsLink
          v-if="reimb.incomeTransactionIds.length > 0"
          :to="
            transactionsLink({
              ids: reimb.incomeTransactionIds,
              label: `Revenu ayant remboursé ${reimb.personName}`,
            })
          "
          :subject="`ce que ${reimb.personName} a remboursé`"
          icon-only
          class="h-6 w-6"
          :data-testid="`reimbursement-income-link-${reimb.id}`"
        />
      </div>
      <!-- An open debt can be settled or removed; « Régler » comes first. -->
      <div
        v-if="reimb.status !== 'COMPLETED'"
        class="flex shrink-0 items-center gap-1.5"
      >
        <BaseButton
          variant="tinted"
          size="sm"
          class="shrink-0"
          :class="
            dense ? 'pointer-coarse:min-h-[44px] pointer-coarse:px-4' : '-my-1'
          "
          :title="`Régler uniquement ${reimb.transaction?.description || 'cette transaction'}`"
          :data-testid="`reimbursement-settle-${reimb.id}`"
          @click.stop="emit('settle', reimb)"
        >
          Régler
        </BaseButton>
        <BaseIconButton
          size="sm"
          class="-my-1"
          :label="`Modifier le remboursement de ${reimb.personName}`"
          :data-testid="`reimbursement-edit-${reimb.id}`"
          @click.stop="emit('edit', reimb)"
        >
          <IconPencil />
        </BaseIconButton>
        <BaseIconButton
          v-if="!dense"
          size="sm"
          variant="danger"
          class="-my-1"
          :label="`Supprimer le remboursement de ${reimb.personName}`"
          @click.stop="emit('delete', reimb.id)"
        >
          <IconClose />
        </BaseIconButton>
      </div>
    </div>
    <div
      v-if="!dense && remaining() > 0"
      class="text-xs text-gray-500 dark:text-gray-400 mt-1"
    >
      Reste à assigner : {{ formatCurrency(remaining()) }}
    </div>
  </div>
</template>
