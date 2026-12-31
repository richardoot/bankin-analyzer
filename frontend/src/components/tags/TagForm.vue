<script setup lang="ts">
  /**
   * What a tag is made of, asked the same way whether it is being created
   * or edited: a name, a colour, whether it is an exceptional event, and
   * for an event its dates and its family. One form, so the
   * two screens stop drifting apart in controls and sizes.
   *
   * The family is asked of an exceptional tag only: it groups events, and a
   * theme is not the edition of anything (agent-os/product/tag-families.md).
   *
   * The envelope is set on the family, by year. A tag's own envelope is no
   * longer asked at creation; editing shows it only to a tag that already
   * carries one, so it can still be read, changed or cleared.
   */
  import { computed, useId } from 'vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import BaseCheckbox from '@/components/ui/BaseCheckbox.vue'
  import TagColorPicker from './TagColorPicker.vue'
  import TagFamilyField from './TagFamilyField.vue'
  import type { CreateTagFamilyDto, TagFamilyDto } from '@/lib/api'

  import { tagPeriodError, type TagFormValue } from './tagFormModel'

  withDefaults(
    defineProps<{
      /** A test id prefix, so each form's fields can be addressed. */
      testId: string
      /** The user's families, offered in the Famille field. */
      families?: readonly TagFamilyDto[]
      /**
       * Creates a family from the form. Without it the Famille field is
       * left out.
       */
      createFamily?:
        ((dto: CreateTagFamilyDto) => Promise<TagFamilyDto | null>) | undefined
      /** Shows the tag's own envelope: only for a tag that carries one. */
      showBudget?: boolean
    }>(),
    { families: () => [], createFamily: undefined, showBudget: false }
  )

  const emit = defineEmits<{ submit: [] }>()

  const model = defineModel<TagFormValue>({ required: true })

  const periodError = computed(() => tagPeriodError(model.value))
  const periodErrorId = useId()

  function patch(partial: Partial<TagFormValue>): void {
    model.value = { ...model.value, ...partial }
  }
</script>

<template>
  <form class="space-y-4" @submit.prevent="emit('submit')">
    <BaseField
      :model-value="model.name"
      size="sm"
      type="text"
      label="Nom de l'étiquette"
      placeholder="ex : Vacances Italie"
      :data-testid="`${testId}-name`"
      @update:model-value="patch({ name: String($event) })"
    />

    <div>
      <BaseCheckbox
        :model-value="model.isExceptional"
        label="Événement ou projet exceptionnel"
        description="Voyage, fête, travaux : ses dépenses sont mises à part de votre vie courante, elles ne gonflent pas vos moyennes. Laissez décoché pour un thème suivi toute l'année (cadeaux, travail)."
        :data-testid="`${testId}-exceptional`"
        @update:model-value="patch({ isExceptional: $event })"
      />

      <div v-if="model.isExceptional" class="mt-3 space-y-3 pl-6">
        <!-- The dates come first: they find the operations to attach, and
             they give the surplus. -->
        <fieldset :aria-describedby="periodError ? periodErrorId : undefined">
          <legend class="text-xs font-medium text-gray-600 dark:text-gray-400">
            Dates de l'événement (facultatif)
          </legend>
          <div class="mt-1 flex max-w-sm gap-2">
            <BaseField
              :model-value="model.eventStart"
              type="date"
              size="sm"
              label="Du"
              :max="model.eventEnd || undefined"
              class="min-w-0 flex-1"
              :data-testid="`${testId}-event-start`"
              @update:model-value="patch({ eventStart: String($event) })"
            />
            <BaseField
              :model-value="model.eventEnd"
              type="date"
              size="sm"
              label="Au"
              :min="model.eventStart || undefined"
              class="min-w-0 flex-1"
              :data-testid="`${testId}-event-end`"
              @update:model-value="patch({ eventEnd: String($event) })"
            />
          </div>
          <p
            v-if="periodError"
            :id="periodErrorId"
            role="alert"
            class="mt-1 text-xs text-red-600 dark:text-red-400"
            :data-testid="`${testId}-period-error`"
          >
            {{ periodError }}
          </p>
          <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
            À remplir si vous étiez absent de chez vous : vos dépenses
            habituelles s'arrêtent, et l'analyse compare le coût à une période
            ordinaire. Laissez vide pour une fête à la maison ou des travaux.
          </p>
        </fieldset>

        <TagFamilyField
          v-if="createFamily"
          :model-value="model.familyId"
          :families="families"
          :create-family="createFamily"
          :test-id="testId"
          @update:model-value="patch({ familyId: $event })"
        />

        <div v-if="showBudget" class="flex flex-wrap items-end gap-2">
          <BaseField
            :model-value="model.budget"
            amount
            size="sm"
            label="Enveloppe du projet (facultatif)"
            hint="Un total pour tout l'événement, pas un montant mensuel"
            placeholder="—"
            class="w-40 [&_input]:text-right"
            :data-testid="`${testId}-budget`"
            @update:model-value="
              patch({ budget: typeof $event === 'number' ? $event : null })
            "
          />
        </div>
      </div>
    </div>

    <TagColorPicker
      :model-value="model.color"
      @update:model-value="patch({ color: $event ?? model.color })"
    />

    <slot name="actions" />
  </form>
</template>
