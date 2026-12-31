<script setup lang="ts">
  /**
   * A tag created or edited, in one dialog: the tags page opens it for
   * both, the analysis page to correct the event it is showing. The dialog
   * writes the tag itself and hands it back; what comes next — opening the
   * new event, re-reading the figures — is the caller's.
   *
   * `tag` makes it an edition. Without it, `draft` fills the creation (the
   * next edition of a past event).
   */
  import { computed, ref, watch } from 'vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseModal from '@/components/ui/BaseModal.vue'
  import TagForm from '@/components/tags/TagForm.vue'
  import { useToast } from '@/composables/useToast'
  import type { CreateTagFamilyDto, TagDto, TagFamilyDto } from '@/lib/api'
  import { useTagsStore } from '@/stores/tags'
  import {
    createTagDto,
    emptyTagForm,
    tagFormOf,
    tagPeriodError,
    updateTagDto,
    type EditableTag,
    type TagFormValue,
  } from './tagFormModel'

  const props = withDefaults(
    defineProps<{
      open: boolean
      tag?: EditableTag | null
      draft?: TagFormValue | null
    }>(),
    { tag: null, draft: null }
  )

  const emit = defineEmits<{
    close: []
    created: [tag: TagDto]
    updated: []
  }>()

  const store = useTagsStore()
  const toast = useToast()

  const form = ref<TagFormValue>(emptyTagForm())
  const initial = ref('')
  const saving = ref(false)

  const mode = computed(() => (props.tag ? 'edit-tag' : 'new-tag'))
  const dirty = computed(() => JSON.stringify(form.value) !== initial.value)
  const canSave = computed(
    () => form.value.name.trim() !== '' && tagPeriodError(form.value) === null
  )

  watch(
    [() => props.open, () => props.tag?.id],
    ([open]) => {
      if (!open) return
      form.value = props.tag
        ? tagFormOf(props.tag)
        : { ...(props.draft ?? emptyTagForm()) }
      initial.value = JSON.stringify(form.value)
      if (store.families.length === 0) void store.fetchFamilies()
    },
    { immediate: true }
  )

  /**
   * An edited event has an envelope of its own when no family carries one for
   * it. One already set stays in sight, family or not: it can be cleared.
   */
  const showBudget = computed(
    () =>
      props.tag !== null &&
      (form.value.familyId === null ||
        form.value.budget !== null ||
        props.tag.budgetAmount !== null)
  )

  function createFamily(dto: CreateTagFamilyDto): Promise<TagFamilyDto | null> {
    return store.addFamily(dto)
  }

  async function save(): Promise<void> {
    if (!canSave.value || saving.value) return
    saving.value = true
    if (props.tag) {
      const dto = updateTagDto(form.value)
      const ok = await store.updateTag(props.tag.id, dto)
      if (ok) {
        toast.success(`Étiquette « ${dto.name} » modifiée`)
        emit('updated')
      }
    } else {
      const created = await store.addTag(createTagDto(form.value))
      if (created) {
        // No toast: the new tag's page says it, and on a phone a toast
        // would sit on the button of the next step.
        emit('created', created)
      }
    }
    saving.value = false
  }
</script>

<template>
  <BaseModal
    :open="open"
    :title="tag ? `Modifier «\u00a0${tag.name}\u00a0»` : 'Nouvelle étiquette'"
    :closable="!saving"
    :dirty="dirty"
    :data-testid="`${mode}-modal`"
    @close="emit('close')"
  >
    <TagForm
      v-model="form"
      :test-id="mode"
      :families="store.families"
      :create-family="createFamily"
      :show-budget="showBudget"
      @submit="save"
    />
    <template #footer>
      <BaseButton variant="secondary" :disabled="saving" @click="emit('close')">
        Annuler
      </BaseButton>
      <BaseButton
        :disabled="!canSave"
        :loading="saving"
        :data-testid="tag ? 'save-tag' : 'create-tag'"
        @click="save"
      >
        {{ tag ? 'Enregistrer' : 'Créer' }}
      </BaseButton>
    </template>
  </BaseModal>
</template>
