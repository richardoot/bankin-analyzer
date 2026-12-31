<script setup lang="ts">
  /**
   * An outside application asks for access to the account. The person must
   * be able to tell who asks, what they would give and where they are sent
   * next, and to refuse as easily as accept.
   *
   * Two things this page must not get wrong. The name comes from the
   * application, unchecked: it is never part of a sentence of ours. And the
   * API takes the token it hands out as it takes the person's own session,
   * whatever the scopes: listing the scopes would describe limits that do
   * not exist.
   */
  import { computed, nextTick, onMounted, ref } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { supabase } from '@/lib/supabase'
  import {
    declaredName,
    describeDestination,
    isSafeToFollow,
    requestFailureOf,
  } from '@/lib/oauthConsent'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import PageShell from '@/components/ui/PageShell.vue'
  import SectionLabel from '@/components/ui/SectionLabel.vue'

  type State =
    | 'loading'
    | 'asking'
    | 'approved'
    | 'denied'
    | 'alreadyApproved'
    | 'missing'
    | 'invalid'
    | 'answered'
    | 'failed'

  /** A request lives a few minutes: waiting in silence would use them up. */
  const LOAD_TIMEOUT_MS = 10_000

  const TITLES: Record<State, string> = {
    loading: 'Lecture de la demande…',
    asking: 'Autoriser une application extérieure ?',
    approved: 'Accès autorisé',
    denied: 'Accès refusé',
    alreadyApproved: 'Application déjà autorisée',
    missing: 'Aucune demande à examiner',
    invalid: 'Cette demande n’est plus valable',
    answered: 'Cette demande a déjà reçu une réponse',
    failed: 'La demande n’a pas pu être lue',
  }

  const route = useRoute()
  const router = useRouter()

  const state = ref<State>('loading')
  const heading = ref<HTMLElement | null>(null)
  const name = ref('')
  const email = ref('')
  const redirectUri = ref('')
  const returnUrl = ref('')
  const answering = ref<'approve' | 'deny' | null>(null)
  const answerFailed = ref(false)

  const destination = computed(() =>
    describeDestination(returnUrl.value || redirectUri.value)
  )
  const isLeaving = computed(() =>
    ['approved', 'denied', 'alreadyApproved'].includes(state.value)
  )

  async function show(next: State): Promise<void> {
    state.value = next
    await nextTick()
    // The button that was pressed is gone: say where the page is now.
    heading.value?.focus()
  }

  /** The session ended elsewhere: sign in, then come back to this request. */
  async function signInAgain(): Promise<void> {
    await supabase.auth.signOut({ scope: 'local' })
    await router.replace({
      name: 'login',
      query: { redirect: route.fullPath },
    })
  }

  function leave(): void {
    window.location.assign(returnUrl.value)
  }

  async function returnToApplication(
    url: string,
    outcome: 'approved' | 'denied' | 'alreadyApproved'
  ): Promise<void> {
    if (!isSafeToFollow(url)) {
      await show('failed')
      return
    }
    returnUrl.value = url
    // An installed application opens beside the browser, which stays here:
    // the page has to say how it ended, not only leave.
    await show(outcome)
    leave()
  }

  function withTimeout<T>(request: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), LOAD_TIMEOUT_MS)
    })
    return Promise.race([request, timeout]).finally(() => clearTimeout(timer))
  }

  async function load(): Promise<void> {
    const id = route.query.authorization_id
    if (typeof id !== 'string' || !id) {
      state.value = 'missing'
      return
    }

    state.value = 'loading'
    try {
      const { data, error } = await withTimeout(
        supabase.auth.oauth.getAuthorizationDetails(id)
      )
      if (error) throw error
      if ('redirect_url' in data) {
        await returnToApplication(data.redirect_url, 'alreadyApproved')
        return
      }
      name.value = declaredName(data.client.name)
      email.value = data.user.email
      redirectUri.value = data.redirect_uri
      state.value = 'asking'
    } catch (err) {
      const failure = requestFailureOf(err)
      if (failure === 'signedOut') await signInAgain()
      else state.value = failure
    }
  }

  async function answer(decision: 'approve' | 'deny'): Promise<void> {
    if (answering.value) return
    answering.value = decision
    answerFailed.value = false
    const id = String(route.query.authorization_id)
    // The page leaves by itself, once it has said how the request ended.
    const options = { skipBrowserRedirect: true }
    try {
      const { data, error } =
        decision === 'approve'
          ? await supabase.auth.oauth.approveAuthorization(id, options)
          : await supabase.auth.oauth.denyAuthorization(id, options)
      if (error) throw error
      await returnToApplication(
        data.redirect_url,
        decision === 'approve' ? 'approved' : 'denied'
      )
    } catch (err) {
      const failure = requestFailureOf(err)
      if (failure === 'signedOut') await signInAgain()
      else if (failure === 'failed') answerFailed.value = true
      else await show(failure)
    } finally {
      answering.value = null
    }
  }

  onMounted(load)
</script>

<template>
  <PageShell width="narrow" center>
    <BaseCard variant="raised" padding="lg" class="mx-auto w-full max-w-lg">
      <h1
        ref="heading"
        tabindex="-1"
        class="text-xl font-semibold text-gray-900 focus:outline-none dark:text-gray-100"
        data-testid="consent-title"
      >
        {{ TITLES[state] }}
      </h1>

      <p
        v-if="state === 'loading'"
        role="status"
        class="mt-2 text-gray-600 dark:text-gray-400"
      >
        Chargement…
      </p>

      <template v-else-if="state === 'asking'">
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-400">
          Elle ne fait pas partie de Finance Analyzer. N’acceptez que si vous
          venez de lancer cette connexion vous-même.
        </p>

        <dl
          class="mt-4 space-y-3 rounded-lg bg-gray-50 p-4 text-sm dark:bg-slate-800"
        >
          <div>
            <SectionLabel as="dt">Nom annoncé, non vérifié</SectionLabel>
            <dd
              class="mt-0.5 break-words text-gray-900 dark:text-gray-100"
              data-testid="consent-name"
            >
              « <bdi>{{ name }}</bdi> »
            </dd>
          </div>
          <div>
            <SectionLabel as="dt">Vous serez renvoyé vers</SectionLabel>
            <dd data-testid="consent-destination">
              <span
                class="mt-0.5 block font-semibold break-words text-gray-900 dark:text-gray-100"
                >{{ destination.address }}</span
              >
              <span
                v-if="destination.note"
                class="text-gray-600 dark:text-gray-400"
                >{{ destination.note }}</span
              >
            </dd>
          </div>
          <div>
            <SectionLabel as="dt">Compte concerné</SectionLabel>
            <dd
              class="mt-0.5 break-words text-gray-900 dark:text-gray-100"
              data-testid="consent-account"
            >
              {{ email }}
            </dd>
          </div>
        </dl>

        <h2 class="mt-5 text-sm font-semibold text-gray-900 dark:text-gray-100">
          Si vous autorisez, elle pourra&nbsp;:
        </h2>
        <ul
          class="mt-2 list-disc space-y-1.5 pl-5 text-sm text-gray-700 dark:text-gray-300"
          data-testid="consent-powers"
        >
          <li>
            <strong class="font-semibold">lire</strong> vos opérations, budgets,
            récurrences, étiquettes et remboursements, ainsi que votre profil et
            votre adresse e-mail&nbsp;;
          </li>
          <li>
            <strong class="font-semibold">modifier</strong> le classement, les
            étiquettes et le lissage de vos opérations, créer et régler des
            remboursements.
          </li>
        </ul>
        <p class="mt-2 text-sm text-gray-700 dark:text-gray-300">
          Aucun virement n’est possible&nbsp;: Finance Analyzer ne fait que lire
          vos banques.
        </p>

        <InlineAlert
          variant="warning"
          title="L’accès porte sur tout votre compte"
          class="mt-4"
          data-testid="consent-warning"
        >
          Rien ne le limite à cette liste&nbsp;: elle pourrait aussi supprimer
          des données ou changer votre mot de passe. Votre accord est conservé,
          et aucun écran ne permet encore de le retirer.
        </InlineAlert>

        <InlineAlert
          v-if="answerFailed"
          class="mt-4"
          data-testid="consent-error"
        >
          Votre réponse n’a pas pu être envoyée. Vérifiez votre connexion, puis
          réessayez.
        </InlineAlert>

        <div class="mt-5 flex gap-3">
          <BaseButton
            variant="secondary"
            class="flex-1"
            :loading="answering === 'deny'"
            :disabled="answering !== null"
            data-testid="consent-deny"
            @click="answer('deny')"
          >
            Refuser
          </BaseButton>
          <BaseButton
            class="flex-1"
            :loading="answering === 'approve'"
            :disabled="answering !== null"
            data-testid="consent-approve"
            @click="answer('approve')"
          >
            Autoriser
          </BaseButton>
        </div>
        <p class="mt-3 text-center text-xs text-gray-600 dark:text-gray-400">
          Refuser vous renvoie aussi vers l’application, sans lui donner accès à
          rien.
        </p>
      </template>

      <template v-else-if="isLeaving">
        <p class="mt-2 text-gray-600 dark:text-gray-400">
          <template v-if="state === 'denied'">
            L’application n’a reçu aucun accès à votre compte.
          </template>
          <template v-else-if="state === 'alreadyApproved'">
            Vous aviez donné votre accord à cette application&nbsp;: elle
            retrouve son accès sans nouvelle question.
          </template>
          <template v-else>L’application a accès à votre compte.</template>
          Retour vers
          <span class="font-medium break-words" data-testid="consent-return">{{
            destination.address
          }}</span>. Si rien ne s’ouvre, revenez-y vous-même&nbsp;: cette page
          peut être fermée.
        </p>
        <div class="mt-6 flex flex-wrap gap-3">
          <BaseButton data-testid="consent-leave" @click="leave">
            Revenir à l’application
          </BaseButton>
          <BaseButton variant="secondary" to="/dashboard">
            Aller au tableau de bord
          </BaseButton>
        </div>
      </template>

      <template v-else>
        <p
          class="mt-2 text-gray-600 dark:text-gray-400"
          data-testid="consent-explanation"
        >
          <template v-if="state === 'missing'">
            Cette page s’ouvre depuis l’application qui demande l’accès.
            Relancez la connexion depuis celle-ci.
          </template>
          <template v-else-if="state === 'invalid'">
            Une demande expire au bout de quelques minutes et ne sert que pour
            le compte qui l’a ouverte. Relancez la connexion depuis
            l’application.
          </template>
          <template v-else-if="state === 'answered'">
            Une réponse ne se donne qu’une fois. Pour recommencer, relancez la
            connexion depuis l’application.
          </template>
          <template v-else>
            Le serveur n’a pas répondu comme prévu. Réessayez sans
            attendre&nbsp;: une demande expire au bout de quelques minutes.
          </template>
        </p>
        <div class="mt-6 flex flex-wrap gap-3">
          <BaseButton
            v-if="state === 'failed'"
            data-testid="consent-retry"
            @click="load"
          >
            Réessayer
          </BaseButton>
          <BaseButton variant="secondary" to="/dashboard">
            Aller au tableau de bord
          </BaseButton>
        </div>
      </template>
    </BaseCard>
  </PageShell>
</template>
