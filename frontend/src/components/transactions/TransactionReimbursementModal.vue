<script setup lang="ts">
  /**
   * Assigning a debt to a person on an expense.
   *
   * There used to be an income-category field here. It existed because the old
   * model routed a refund back to an expense through a category pairing, so the
   * category had to be chosen up front. The deduction now attaches to the
   * expense transaction itself, which already knows its category — the field
   * decided nothing and only asked the user to guess.
   *
   * The person list comes from the store, so a missing person can be created
   * in place (« + Nouvelle personne ») without leaving the modal; the amount
   * and note already typed stay as they are.
   *
   * A shared bill is assigned in one go: « Confirmer et continuer » keeps the
   * modal open for the next person, with the share just used.
   *
   * With `reimbursement`, the same form corrects an existing debt: a wrong
   * person or a wrong amount no longer has to be deleted and typed again.
   */
  import { computed, ref, watch } from 'vue'
  import BaseModal from '@/components/ui/BaseModal.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import SectionLabel from '@/components/ui/SectionLabel.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import IconPlus from '@/components/icons/IconPlus.vue'
  import IconTrash from '@/components/icons/IconTrash.vue'
  import { api } from '@/lib/api'
  import type { ReimbursementDto } from '@/lib/api'
  import { formatCurrency, formatDate } from '@/lib/formatters'
  import { useToast } from '@/composables/useToast'
  import { usePersonsStore } from '@/stores/persons'

  /** The expense, as much of it as the form shows. */
  interface AssignedExpense {
    id: string
    date: string
    description: string
    amount: number
  }

  const props = withDefaults(
    defineProps<{
      isOpen: boolean
      transaction: AssignedExpense | null
      /** What is left to assign — the edited debt's own amount included. */
      remainingAmount: number
      /** The debt to correct; none to assign a new one. */
      reimbursement?: ReimbursementDto | null | undefined
      /** The debts already on this expense, named while assigning another. */
      assigned?: ReimbursementDto[] | undefined
    }>(),
    { reimbursement: null, assigned: () => [] }
  )

  const emit = defineEmits<{
    close: []
    /** `another`: the modal stays open for the next person. */
    created: [reimbursement: ReimbursementDto, another: boolean]
    updated: [reimbursement: ReimbursementDto]
    delete: [reimbursement: ReimbursementDto]
  }>()

  const toast = useToast()
  const personsStore = usePersonsStore()

  const form = ref<{ personId: string; amount: number | null; note: string }>({
    personId: '',
    amount: 0,
    note: '',
  })
  const isCreating = ref(false)
  const customDivisor = ref<number | null>(2)

  // « + Nouvelle personne »: a folded block under the person select.
  const isAddingPerson = ref(false)
  const newPerson = ref<{ name: string; email: string }>({
    name: '',
    email: '',
  })
  const isCreatingPerson = ref(false)
  /** The store's refusal, kept inside the block rather than only a toast. */
  const newPersonError = ref<string | null>(null)

  function closeNewPerson(): void {
    isAddingPerson.value = false
    newPerson.value = { name: '', email: '' }
    newPersonError.value = null
  }

  async function createPerson(): Promise<void> {
    const name = newPerson.value.name.trim()
    if (!name || isCreatingPerson.value) return
    isCreatingPerson.value = true
    newPersonError.value = null
    try {
      const created = await personsStore.addPerson(
        name,
        newPerson.value.email.trim() || undefined
      )
      if (created) {
        form.value.personId = created.id
        closeNewPerson()
      } else {
        newPersonError.value =
          personsStore.error ?? 'Impossible de créer la personne'
      }
    } finally {
      isCreatingPerson.value = false
    }
  }

  const received = computed(() => props.reimbursement?.amountReceived ?? 0)
  /** The settlement names its person: the debt under it cannot change hands. */
  const personLocked = computed(() => received.value > 0)

  function initialForm() {
    const debt = props.reimbursement
    return debt
      ? { personId: debt.personId, amount: debt.amount, note: debt.note ?? '' }
      : { personId: '', amount: props.remainingAmount, note: '' }
  }

  function resetForm(): void {
    form.value = initialForm()
    savedNote.value = ''
    customDivisor.value = 2
    closeNewPerson()
  }

  function setAmountFromDivisor(divisor: number): void {
    if (!props.transaction || divisor <= 0) return
    const baseAmount = Math.abs(props.transaction.amount)
    const calculated = Math.round((baseAmount / divisor) * 100) / 100
    form.value.amount = Math.min(calculated, props.remainingAmount)
  }

  function applyCustomDivisor(): void {
    const divisor = customDivisor.value ?? 0
    if (divisor > 0) setAmountFromDivisor(divisor)
  }

  const amount = computed(() => form.value.amount ?? 0)

  /** Why the amount cannot be taken, said next to the field rather than by a grey button. */
  const amountError = computed<string | undefined>(() => {
    if (form.value.amount === null || amount.value <= 0) return undefined
    if (amount.value > props.remainingAmount) {
      return `Le montant dépasse le restant à assigner (${formatCurrency(props.remainingAmount)}).`
    }
    if (amount.value < received.value) {
      return `${formatCurrency(received.value)} ont déjà été réglés : le montant ne peut pas être inférieur.`
    }
    return undefined
  })

  const isChanged = computed(() => {
    const debt = props.reimbursement
    return (
      !debt ||
      form.value.personId !== debt.personId ||
      amount.value !== debt.amount ||
      form.value.note !== (debt.note ?? '')
    )
  })

  /** The note kept for the next person: already saved with the last one. */
  const savedNote = ref('')

  /** A person chosen or a note typed: closing by accident asks first. */
  const isDirty = computed(() =>
    props.reimbursement
      ? isChanged.value
      : form.value.personId !== '' || form.value.note !== savedNote.value
  )

  /** Something would be left for another person once this share is taken. */
  const canContinue = computed(
    () => !props.reimbursement && props.remainingAmount - amount.value > 0.005
  )

  const canSubmit = computed(
    () =>
      isChanged.value &&
      form.value.personId !== '' &&
      amount.value > 0 &&
      amountError.value === undefined &&
      !isCreating.value &&
      !isCreatingPerson.value
  )

  async function handleSubmit(another = false): Promise<void> {
    if (!props.transaction || !canSubmit.value) return

    const debt = props.reimbursement
    try {
      isCreating.value = true
      if (debt) {
        const updated = await api.updateReimbursement(debt.id, {
          ...(form.value.personId !== debt.personId && {
            personId: form.value.personId,
          }),
          ...(amount.value !== debt.amount && { amount: amount.value }),
          // An emptied note is sent as such: left out, it would stay.
          ...(form.value.note !== (debt.note ?? '') && {
            note: form.value.note,
          }),
        })
        emit('updated', updated)
        return
      }
      // The optional fields are omitted rather than sent as `undefined`:
      // under `exactOptionalPropertyTypes` those are different things, and the
      // payload should say "no category" by saying nothing.
      const newReimbursement = await api.createReimbursement({
        transactionId: props.transaction.id,
        personId: form.value.personId,
        amount: amount.value,
        ...(form.value.note && { note: form.value.note }),
      })
      const left = props.remainingAmount - amount.value
      emit('created', newReimbursement, another)
      if (another) {
        // The next share is most often the same one.
        form.value.personId = ''
        savedNote.value = form.value.note
        form.value.amount = Math.round(Math.min(amount.value, left) * 100) / 100
      }
    } catch (err) {
      console.error('Failed to save reimbursement:', err)
      // The modal stays open with the form as typed, so the user can retry.
      toast.error(
        err instanceof Error
          ? err.message
          : debt
            ? 'Impossible de modifier le remboursement'
            : 'Impossible de créer le remboursement'
      )
    } finally {
      isCreating.value = false
    }
  }

  // Reset the form whenever the modal transitions from closed to open.
  // This runs after Vue has propagated the latest `transaction` and
  // `remainingAmount` props, so the defaults use the freshly-selected
  // transaction.
  watch(
    () => props.isOpen,
    isOpen => {
      if (!isOpen) return
      resetForm()
      // The page loads the list on mount; this covers a modal opened first.
      if (personsStore.persons.length === 0) void personsStore.fetchPersons()
    }
  )

  defineExpose({ resetForm })
</script>

<template>
  <BaseModal
    :open="isOpen && transaction !== null"
    :title="
      reimbursement ? 'Modifier le remboursement' : 'Assigner un remboursement'
    "
    max-width="lg"
    :closable="!isCreating"
    :dirty="isDirty"
    @close="emit('close')"
  >
    <template v-if="transaction">
      <!-- Transaction info -->
      <div class="mb-4 rounded-lg bg-gray-50 p-4 dark:bg-slate-800">
        <p class="mb-2 text-sm text-gray-600 dark:text-gray-400">
          {{ formatDate(transaction.date) }} · {{ transaction.description }}
        </p>
        <div class="grid grid-cols-2 gap-3">
          <div
            class="rounded-lg border border-gray-200 bg-white p-2 dark:border-slate-600 dark:bg-slate-700"
          >
            <SectionLabel>Montant total</SectionLabel>
            <p class="text-lg font-semibold text-red-600 dark:text-red-400">
              {{ formatCurrency(transaction.amount) }}
            </p>
          </div>
          <div
            class="rounded-lg border border-gray-200 bg-white p-2 dark:border-slate-600 dark:bg-slate-700"
          >
            <SectionLabel>{{
              reimbursement ? 'Maximum possible' : 'Restant à assigner'
            }}</SectionLabel>
            <p
              class="text-lg font-semibold"
              :class="
                remainingAmount > 0
                  ? 'text-gray-900 dark:text-gray-100'
                  : 'text-green-700 dark:text-green-400'
              "
            >
              {{ formatCurrency(remainingAmount) }}
            </p>
          </div>
        </div>
        <p
          v-if="!reimbursement && assigned.length > 0"
          class="mt-2 text-sm text-gray-600 dark:text-gray-400"
          role="status"
          data-testid="reimbursement-assigned"
        >
          Déjà assigné :
          {{
            assigned
              .map(r => `${r.personName} ${formatCurrency(r.amount)}`)
              .join(', ')
          }}
        </p>
      </div>

      <!-- Form -->
      <div class="space-y-4">
        <div>
          <BaseField
            v-model="form.personId"
            as="select"
            label="Personne *"
            :disabled="personLocked"
            data-testid="reimbursement-person"
          >
            <option value="">Sélectionnez une personne</option>
            <option
              v-for="person in personsStore.persons"
              :key="person.id"
              :value="person.id"
            >
              {{ person.name }}
            </option>
          </BaseField>

          <button
            v-if="!isAddingPerson && !personLocked"
            type="button"
            data-testid="reimbursement-new-person"
            class="mt-1 inline-flex min-h-[40px] items-center text-sm text-primary-700 hover:underline sm:min-h-0 dark:text-primary-400"
            @click="isAddingPerson = true"
          >
            + Nouvelle personne
          </button>

          <p
            v-if="personLocked"
            class="mt-1.5 text-xs text-gray-500 dark:text-gray-400"
            data-testid="reimbursement-person-locked"
          >
            Un règlement est déjà enregistré : annulez-le pour changer de
            personne.
          </p>

          <div
            v-if="isAddingPerson"
            data-testid="reimbursement-new-person-block"
            class="mt-2 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-slate-600 dark:bg-slate-800"
          >
            <p class="text-sm font-semibold text-gray-900 dark:text-gray-100">
              Nouvelle personne
            </p>
            <InlineAlert v-if="newPersonError">{{
              newPersonError
            }}</InlineAlert>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <BaseField
                v-model="newPerson.name"
                type="text"
                size="sm"
                label="Nom *"
                placeholder="Nom"
                data-testid="reimbursement-new-person-name"
                @keyup.enter="createPerson"
              />
              <BaseField
                v-model="newPerson.email"
                type="email"
                size="sm"
                label="Email (optionnel)"
                placeholder="Email (optionnel)"
                data-testid="reimbursement-new-person-email"
                @keyup.enter="createPerson"
              />
            </div>
            <div class="flex justify-end gap-2">
              <BaseButton
                variant="secondary"
                size="sm"
                :disabled="isCreatingPerson"
                @click="closeNewPerson"
              >
                Annuler
              </BaseButton>
              <BaseButton
                variant="tinted"
                size="sm"
                :disabled="!newPerson.name.trim()"
                :loading="isCreatingPerson"
                data-testid="reimbursement-new-person-create"
                @click="createPerson"
              >
                <IconPlus class="h-3.5 w-3.5" />
                Créer et choisir
              </BaseButton>
            </div>
          </div>
        </div>

        <div>
          <BaseField
            v-model="form.amount"
            amount
            label="Montant *"
            :error="amountError"
            data-testid="reimbursement-amount"
          />

          <div class="mt-2">
            <p class="mb-1.5 text-xs text-gray-500 dark:text-gray-400">
              Raccourcis (base :
              {{ formatCurrency(Math.abs(transaction.amount)) }})
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <BaseButton
                v-for="d in [1, 2, 3, 4]"
                :key="d"
                variant="secondary"
                size="sm"
                @click="setAmountFromDivisor(d)"
              >
                {{ d === 1 ? '100 %' : `/ ${d}` }}
              </BaseButton>
              <div class="flex items-center gap-1">
                <span class="text-xs text-gray-500 dark:text-gray-400">/</span>
                <div class="w-20">
                  <BaseField
                    v-model="customDivisor"
                    type="number"
                    size="sm"
                    label="Diviseur personnalisé"
                    label-hidden
                    min="1"
                    max="100"
                    @keyup.enter="applyCustomDivisor"
                  />
                </div>
                <BaseButton
                  variant="tinted"
                  size="sm"
                  @click="applyCustomDivisor"
                >
                  Appliquer
                </BaseButton>
              </div>
            </div>
          </div>
        </div>

        <BaseField
          v-model="form.note"
          type="text"
          label="Note (optionnel)"
          placeholder="Ajouter une note…"
          data-testid="reimbursement-note"
        />
      </div>
    </template>

    <template v-if="reimbursement" #footer-start>
      <BaseButton
        variant="danger-outline"
        :disabled="isCreating"
        data-testid="reimbursement-delete"
        @click="emit('delete', reimbursement)"
      >
        <IconTrash class="h-4 w-4" />
        Supprimer
      </BaseButton>
    </template>

    <template #footer>
      <!-- On a phone the header's cross already closes. -->
      <BaseButton
        variant="secondary"
        class="flex-1"
        :class="canContinue ? 'max-sm:hidden' : ''"
        :disabled="isCreating"
        @click="emit('close')"
      >
        Annuler
      </BaseButton>
      <BaseButton
        v-if="canContinue"
        variant="secondary"
        class="flex-1 whitespace-nowrap"
        :disabled="!canSubmit"
        title="Enregistrer cette part, puis assigner celle d'une autre personne"
        data-testid="reimbursement-create-another"
        @click="handleSubmit(true)"
      >
        Confirmer et continuer
      </BaseButton>
      <BaseButton
        class="flex-1"
        :disabled="!canSubmit"
        :loading="isCreating"
        data-testid="reimbursement-submit"
        @click="handleSubmit()"
      >
        {{ reimbursement ? 'Enregistrer' : 'Confirmer' }}
      </BaseButton>
    </template>
  </BaseModal>
</template>
