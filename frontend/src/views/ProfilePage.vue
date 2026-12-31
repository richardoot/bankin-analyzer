<script setup lang="ts">
  import { computed, nextTick, ref } from 'vue'
  import PageShell from '@/components/ui/PageShell.vue'
  import PageHeader from '@/components/ui/PageHeader.vue'
  import { useAuthStore, type AccountDeletion } from '@/stores/auth'
  import { useSignOut } from '@/composables/useSignOut'
  import DeleteAccountModal from '@/components/DeleteAccountModal.vue'
  import { formatDate } from '@/lib/formatters'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'

  /**
   * Who is signed in, the way out, and the end of the account. Once the
   * account is gone the page stays and says so: a toast would fade, and
   * the login screen would only ask for an access that no longer exists.
   */
  const authStore = useAuthStore()
  const { isSigningOut, signOut } = useSignOut()

  const user = computed(() => authStore.user)
  const createdAt = computed(() =>
    user.value?.created_at ? formatDate(user.value.created_at, 'long') : null
  )

  const isDeleteModalOpen = ref(false)
  const isDeleting = ref(false)
  /** Kept aside: the store forgets the user along with the account. */
  const deletedEmail = ref('')
  const deletion = ref<AccountDeletion | null>(null)
  const endHeading = ref<HTMLElement | null>(null)

  const isGone = computed(
    () =>
      deletion.value?.status === 'deleted' ||
      deletion.value?.status === 'unconfirmed'
  )

  const FAILURES: Partial<Record<AccountDeletion['status'], string>> = {
    kept: 'La suppression n’a pas abouti\u00a0: votre compte et vos données sont toujours là. Vous pouvez réessayer.',
    expired:
      'Votre session a expiré avant la suppression. Reconnectez-vous, puis recommencez.',
    unknown:
      'Le serveur ne répond pas\u00a0: nous ne savons pas si la suppression a eu lieu. Vérifiez votre connexion internet, puis réessayez.',
  }

  const failure = computed(() => {
    const message = deletion.value && FAILURES[deletion.value.status]
    if (!message) return null
    const reference = deletion.value?.reference
    return reference ? `${message} (réf. ${reference})` : message
  })

  function openDeleteModal(): void {
    deletion.value = null
    isDeleteModalOpen.value = true
  }

  async function handleDeleteAccount(): Promise<void> {
    if (isDeleting.value) return
    deletedEmail.value = user.value?.email ?? deletedEmail.value
    isDeleting.value = true
    try {
      deletion.value = await authStore.deleteAccount()
    } finally {
      isDeleting.value = false
    }
    if (isGone.value) {
      isDeleteModalOpen.value = false
      await nextTick()
      endHeading.value?.focus()
      window.scrollTo({ top: 0 })
    }
  }
</script>

<template>
  <PageShell width="narrow">
    <!-- After the deletion: what is gone, and what may not be. -->
    <BaseCard
      v-if="isGone"
      variant="raised"
      padding="lg"
      data-testid="account-deleted"
    >
      <h1
        ref="endHeading"
        tabindex="-1"
        class="text-2xl font-bold text-gray-900 focus:outline-none dark:text-gray-100"
      >
        {{
          deletion?.status === 'deleted'
            ? 'Votre compte est supprimé'
            : 'Votre accès est supprimé, vos données peut-être pas'
        }}
      </h1>
      <div class="mt-3 space-y-3 text-gray-600 dark:text-gray-400">
        <template v-if="deletion?.status === 'deleted'">
          <p>
            Le compte
            <strong class="wrap-anywhere">{{ deletedEmail }}</strong>
            et ses données sont effacés. Votre session est fermée.
          </p>
          <p>
            Si vous aviez connecté une banque, vous pouvez encore révoquer
            l’autorisation auprès d’elle.
          </p>
        </template>
        <template v-else>
          <p>
            Vous ne pouvez plus vous connecter avec
            <strong class="wrap-anywhere">{{ deletedEmail }}</strong>, mais le
            serveur n’a pas confirmé l’effacement de vos données.
          </p>
          <p>
            Pour qu’il soit vérifié, donnez cette adresse à la personne qui
            administre l’application.
            <template v-if="deletion?.reference">
              Référence de l’erreur&nbsp;:
              <span class="font-mono text-sm wrap-anywhere">{{
                deletion.reference
              }}</span>
            </template>
          </p>
        </template>
      </div>
      <BaseButton variant="secondary" to="/" class="mt-6 w-full sm:w-auto">
        Retour à l’accueil
      </BaseButton>
    </BaseCard>

    <template v-else>
      <PageHeader title="Mon profil">
        <!-- Leaving is not dangerous: it belongs with the page's actions,
             not above the red zone where deleting the account lives. -->
        <template #actions>
          <BaseButton
            variant="secondary"
            class="w-full sm:w-auto"
            :loading="isSigningOut"
            data-testid="sign-out"
            @click="signOut"
          >
            {{ isSigningOut ? 'Déconnexion…' : 'Se déconnecter' }}
          </BaseButton>
        </template>
      </PageHeader>

      <BaseCard variant="raised" padding="lg">
        <div class="flex items-center gap-4">
          <div
            aria-hidden="true"
            class="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary-100 text-xl font-bold text-primary-700 dark:bg-primary-900/30 dark:text-primary-400"
          >
            {{ user?.email?.charAt(0).toUpperCase() || '?' }}
          </div>
          <div class="min-w-0">
            <h2
              class="text-lg font-semibold text-gray-900 wrap-anywhere dark:text-gray-100"
            >
              {{ user?.email || 'Utilisateur' }}
            </h2>
            <p
              v-if="createdAt"
              class="mt-0.5 text-sm text-gray-600 dark:text-gray-400"
            >
              Compte créé le {{ createdAt }}
            </p>
          </div>
        </div>
      </BaseCard>

      <section
        class="mt-8 rounded-2xl border border-red-200 bg-red-50 p-4 sm:p-8 dark:border-red-800 dark:bg-red-900/20"
      >
        <h2 class="text-lg font-semibold text-red-700 dark:text-red-400">
          Supprimer mon compte
        </h2>
        <p class="mt-2 mb-6 text-sm text-gray-700 dark:text-gray-300">
          Efface définitivement votre accès et toutes vos données. Une
          confirmation vous sera demandée.
        </p>
        <BaseButton
          variant="danger-outline"
          class="w-full sm:w-auto"
          data-testid="open-delete-account"
          @click="openDeleteModal"
        >
          Supprimer mon compte…
        </BaseButton>
      </section>
    </template>

    <DeleteAccountModal
      :is-open="isDeleteModalOpen"
      :loading="isDeleting"
      :email="user?.email ?? deletedEmail"
      :error="failure"
      :needs-sign-in="deletion?.status === 'expired'"
      @close="isDeleteModalOpen = false"
      @confirm="handleDeleteAccount"
    />
  </PageShell>
</template>
