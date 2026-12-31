<script setup lang="ts">
  import PageShell from '@/components/ui/PageShell.vue'
  /**
   * Where the bank sends the browser back, and where the authorization ends.
   *
   * The code it carries is single-use and short-lived, so the exchange happens
   * on arrival rather than behind a button — a page that waited for a click
   * would routinely be clicked too late.
   *
   * The page is public. The redirect arrives from the bank in whatever session
   * state the browser was left in, and bouncing it to the login screen would
   * drop the code from the URL, which is the one thing the redirect carries.
   * The request that follows still needs a session; failing on that is a
   * different message from losing the code before anyone could use it.
   */
  import { onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { api, AuthError } from '@/lib/api'
  import { bankSyncError, readsSomething } from '@/lib/bankSyncMessages'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'

  const route = useRoute()
  const router = useRouter()

  const state = ref<
    | 'working'
    | 'done'
    | 'renewed'
    | 'failed'
    | 'signedOut'
    | 'cancelled'
    | 'nothing'
  >('working')
  const bank = ref<string | null>(null)
  const message = ref<string | null>(null)

  onMounted(async () => {
    const code = route.query.code as string | undefined
    const bankError = route.query.error as string | undefined
    // The same value `startBankAuthorization` returned, echoed back by the
    // bank alongside `code` — lets the backend recognise a connection already
    // made even if the bank names itself differently between the two calls.
    const oauthState = route.query.state as string | undefined

    if (!code) {
      state.value = bankError === 'access_denied' ? 'cancelled' : 'nothing'
      message.value = bankError ?? null
      return
    }

    try {
      const connection = await api.completeBankAuthorization(code, oauthState)
      bank.value = connection.aspspName
      // Renewed, the accounts chosen before are still read: there is nothing
      // to set up again, only a sync to catch up with.
      const renewed = readsSomething(connection)
      state.value = renewed ? 'renewed' : 'done'
      // Long enough to read what happened, short enough not to be a wait.
      setTimeout(
        () => void router.push(renewed ? '/accounts' : '/settings/accounts'),
        2500
      )
    } catch (err) {
      // Without a session the code was never sent: signing in and coming back
      // to this very address still completes the connection.
      if (err instanceof AuthError) {
        state.value = 'signedOut'
        return
      }
      state.value = 'failed'
      message.value = bankSyncError(err, 'Autorisation impossible')
    }
  })
</script>

<template>
  <PageShell width="narrow" center>
    <div class="mx-auto w-full max-w-md text-center">
      <BaseCard variant="raised" padding="lg">
        <div
          v-if="state === 'working'"
          role="status"
          aria-live="polite"
          data-testid="callback-working"
        >
          <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">
            Connexion en cours…
          </h1>
          <p class="mt-2 text-gray-600 dark:text-gray-400">
            Nous terminons l'autorisation auprès de votre banque.
          </p>
        </div>

        <template v-else-if="state === 'done'">
          <h1
            class="text-xl font-semibold text-gray-900 dark:text-gray-100"
            data-testid="callback-done"
          >
            {{ bank }} est connectée
          </h1>
          <p class="mt-2 text-gray-600 dark:text-gray-400">
            Dernière étape : choisir les comptes à lire. Aucun compte n'est lu
            d'ici là.
          </p>
          <BaseButton to="/settings/accounts" class="mt-6">
            Choisir les comptes à lire
          </BaseButton>
        </template>

        <template v-else-if="state === 'renewed'">
          <h1
            class="text-xl font-semibold text-gray-900 dark:text-gray-100"
            data-testid="callback-renewed"
          >
            {{ bank }} est reconnectée
          </h1>
          <p class="mt-2 text-gray-600 dark:text-gray-400">
            Vos comptes sont toujours reliés. Synchronisez pour rattraper ce qui
            manque.
          </p>
          <BaseButton to="/accounts" class="mt-6">Voir mes comptes</BaseButton>
        </template>

        <template v-else-if="state === 'signedOut'">
          <h1
            class="text-xl font-semibold text-gray-900 dark:text-gray-100"
            data-testid="callback-signed-out"
          >
            Reconnectez-vous pour terminer
          </h1>
          <p class="mt-2 text-gray-600 dark:text-gray-400">
            Votre banque a donné son accord, mais votre session ici a expiré.
            Connectez-vous sans attendre : l'accord de la banque n'est valable
            que peu de temps.
          </p>
          <BaseButton
            :to="{ path: '/login', query: { redirect: route.fullPath } }"
            class="mt-6"
            data-testid="callback-sign-in"
          >
            Se connecter
          </BaseButton>
        </template>

        <template v-else-if="state === 'cancelled'">
          <h1
            class="text-xl font-semibold text-gray-900 dark:text-gray-100"
            data-testid="callback-cancelled"
          >
            Connexion annulée
          </h1>
          <p class="mt-2 text-gray-600 dark:text-gray-400">
            Vous n'avez pas donné votre accord à la banque. Rien n'a changé ici,
            et vous pouvez recommencer quand vous voulez.
          </p>
          <BaseButton to="/settings/accounts" class="mt-6">
            Revenir aux réglages des comptes
          </BaseButton>
        </template>

        <template v-else-if="state === 'failed'">
          <h1
            class="text-xl font-semibold text-gray-900 dark:text-gray-100"
            data-testid="callback-failed"
          >
            L'autorisation n'a pas abouti
          </h1>
          <!-- The server's words: a code already used, a session that expired,
               a redirect URL the bank does not recognise. Each needs something
               different, and none of them is guessable from here. -->
          <p
            class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300"
          >
            {{ message }}
          </p>
          <BaseButton to="/settings/accounts" class="mt-6">
            Revenir aux réglages des comptes
          </BaseButton>
        </template>

        <template v-else>
          <h1
            class="text-xl font-semibold text-gray-900 dark:text-gray-100"
            data-testid="callback-nothing"
          >
            La connexion n'a pas abouti
          </h1>
          <p class="mt-2 text-gray-600 dark:text-gray-400">
            La banque n'a pas transmis son accord. Relancez la connexion depuis
            les réglages.
          </p>
          <p
            v-if="message"
            class="mt-3 rounded-lg bg-red-50 p-3 font-mono text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300"
          >
            {{ message }}
          </p>
          <BaseButton to="/settings/accounts" class="mt-6">
            Revenir aux réglages des comptes
          </BaseButton>
        </template>
      </BaseCard>
    </div>
  </PageShell>
</template>
