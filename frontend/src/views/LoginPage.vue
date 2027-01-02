<script setup lang="ts">
  /**
   * Signing in and signing up, one form. Which of the two is the URL's to
   * say (`?signup=true`): the navbar's two links lead here too, and must
   * work from here. What was typed survives the switch.
   */
  import { PASSWORD_MIN_LENGTH } from '@/lib/password'
  import PageShell from '@/components/ui/PageShell.vue'
  import { ref, computed, watch } from 'vue'
  import { useRouter, useRoute } from 'vue-router'
  import { useAuthStore } from '@/stores/auth'
  import { carriedEmail, requestedPath } from '@/lib/authNavigation'
  import BaseField from '@/components/ui/BaseField.vue'
  import BaseCheckbox from '@/components/ui/BaseCheckbox.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'

  const LINK_ERRORS: Record<string, string> = {
    expired:
      'Ce lien n’est plus valide : il a déjà servi ou a expiré. Connectez-vous ; si votre adresse reste à confirmer, vous pourrez demander un nouvel e-mail.',
    failed: 'La connexion n’a pas abouti. Vous pouvez réessayer.',
  }

  const router = useRouter()
  const route = useRoute()
  const authStore = useAuthStore()

  const isSignUp = computed(() => route.query.signup === 'true')
  const email = ref(carriedEmail())
  const password = ref('')
  const confirmPassword = ref('')
  const showPassword = ref(false)
  const localError = ref<string | null>(null)
  const passwordError = ref<string | undefined>()
  const confirmError = ref<string | undefined>()

  const error = computed(() => localError.value || authStore.error)
  const linkError = computed(() => LINK_ERRORS[String(route.query.link)])
  const loading = computed(() => authStore.loading)
  // Sent here in the middle of another application's request: say so, or the
  // form reads as a detour.
  const subtitle = computed(() => {
    if (requestedPath(route.query)?.startsWith('/oauth/consent')) {
      return 'Une application demande l’accès à votre compte. Identifiez-vous d’abord : vous déciderez ensuite.'
    }
    return isSignUp.value
      ? 'Rejoignez Finance Analyzer gratuitement'
      : 'Accédez à votre tableau de bord'
  })
  const passwordType = computed(() =>
    showPassword.value ? 'text' : 'password'
  )

  function clearErrors(): void {
    localError.value = null
    passwordError.value = undefined
    confirmError.value = undefined
    authStore.clearError()
  }

  // An error belongs to the screen, and the mode, that caused it.
  clearErrors()
  watch(isSignUp, clearErrors)

  const toggleMode = async (): Promise<void> => {
    const { signup: _signup, link: _link, ...query } = route.query
    await router.replace({
      query: isSignUp.value ? query : { ...query, signup: 'true' },
    })
  }

  const handleGoogleLogin = async (): Promise<void> => {
    clearErrors()
    try {
      await authStore.signInWithGoogle(requestedPath(route.query))
    } catch {
      // Error is handled by the store
    }
  }

  const handleSubmit = async (): Promise<void> => {
    clearErrors()

    if (!email.value || !password.value) {
      localError.value = 'Veuillez remplir tous les champs'
      return
    }

    // Only a new password has rules to meet; an existing one is the
    // server's to judge.
    if (isSignUp.value && password.value.length < PASSWORD_MIN_LENGTH) {
      passwordError.value = `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères`
      return
    }

    if (isSignUp.value && password.value !== confirmPassword.value) {
      confirmError.value = 'Les mots de passe ne correspondent pas'
      return
    }

    const target = requestedPath(route.query)
    try {
      if (isSignUp.value) {
        await authStore.signUp(email.value, password.value)
        // No session yet: the address has to be confirmed first.
        if (!authStore.isAuthenticated) {
          await router.push({
            name: 'email-confirmation',
            query: {
              email: email.value,
              ...(target ? { redirect: target } : {}),
            },
          })
          return
        }
      } else {
        await authStore.signIn(email.value, password.value)
      }
      await router.push(target ?? '/dashboard')
    } catch {
      // Error is handled by the store
    }
  }
</script>

<template>
  <PageShell width="narrow" center>
    <div class="mx-auto w-full max-w-md">
      <BaseCard padding="lg">
        <!-- Header -->
        <div class="mb-6 text-center">
          <h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {{ isSignUp ? 'Créer un compte' : 'Se connecter' }}
          </h1>
          <p
            class="mt-2 text-gray-600 dark:text-gray-400"
            data-testid="login-subtitle"
          >
            {{ subtitle }}
          </p>
        </div>

        <!-- Error message, with the way out when there is one -->
        <InlineAlert v-if="error" class="mb-6" data-testid="login-error">
          {{ error }}
          <button
            v-if="isSignUp && authStore.errorCode === 'user_already_exists'"
            type="button"
            class="inline-flex min-h-[44px] items-center font-medium underline underline-offset-2 sm:min-h-0"
            data-testid="login-error-sign-in"
            @click="toggleMode"
          >
            Se connecter
          </button>
          <RouterLink
            v-else-if="authStore.errorCode === 'email_not_confirmed'"
            :to="{ path: '/email-confirmation', query: { email } }"
            class="inline-flex min-h-[44px] items-center font-medium underline underline-offset-2 sm:min-h-0"
            data-testid="login-error-confirm"
          >
            Recevoir un nouvel e-mail
          </RouterLink>
        </InlineAlert>
        <InlineAlert
          v-else-if="linkError"
          variant="warning"
          class="mb-6"
          data-testid="login-link-error"
        >
          {{ linkError }}
        </InlineAlert>

        <!-- Form -->
        <form class="space-y-4" @submit.prevent="handleSubmit">
          <BaseField
            v-model="email"
            label="E-mail"
            type="email"
            required
            data-testid="login-email-input"
            placeholder="vous@exemple.com"
            autocomplete="email"
          />

          <BaseField
            v-model="password"
            label="Mot de passe"
            :type="passwordType"
            required
            data-testid="login-password-input"
            placeholder="••••••••"
            :autocomplete="isSignUp ? 'new-password' : 'current-password'"
            :hint="
              isSignUp
                ? `Au moins ${PASSWORD_MIN_LENGTH} caractères`
                : undefined
            "
            :error="passwordError"
          />

          <BaseField
            v-if="isSignUp"
            v-model="confirmPassword"
            label="Confirmer le mot de passe"
            :type="passwordType"
            required
            placeholder="••••••••"
            autocomplete="new-password"
            :error="confirmError"
            data-testid="login-confirm-input"
          />

          <div class="flex flex-wrap items-center justify-between gap-x-4">
            <BaseCheckbox
              v-model="showPassword"
              :label="isSignUp ? 'Afficher les mots de passe' : 'Afficher'"
              :aria-label="isSignUp ? undefined : 'Afficher le mot de passe'"
              data-testid="login-show-password"
            />
            <RouterLink
              v-if="!isSignUp"
              :to="{ path: '/forgot-password', state: { email } }"
              data-testid="login-forgot-password"
              class="inline-flex min-h-[44px] items-center text-sm text-primary-700 underline underline-offset-[3px] hover:text-primary-800 sm:min-h-0 dark:text-primary-400 dark:hover:text-primary-300"
            >
              Mot de passe oublié ?
            </RouterLink>
          </div>

          <BaseButton
            type="submit"
            block
            class="py-3"
            :loading="loading"
            data-testid="login-submit-button"
          >
            <span v-if="loading">Chargement…</span>
            <span v-else>{{
              isSignUp ? 'Créer mon compte' : 'Se connecter'
            }}</span>
          </BaseButton>
        </form>

        <!-- Separator -->
        <div class="relative mt-6">
          <div class="absolute inset-0 flex items-center">
            <div
              class="w-full border-t border-gray-300 dark:border-slate-600"
            ></div>
          </div>
          <div class="relative flex justify-center text-sm">
            <span
              class="bg-white dark:bg-slate-900 px-4 text-gray-500 dark:text-gray-400"
              >ou</span
            >
          </div>
        </div>

        <!-- Google Login -->
        <BaseButton
          variant="secondary"
          block
          class="mt-6 gap-3 py-3"
          :disabled="loading"
          data-testid="login-google-button"
          @click="handleGoogleLogin"
        >
          <svg class="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          Continuer avec Google
        </BaseButton>

        <!-- Toggle mode -->
        <div class="mt-6 text-center">
          <button
            type="button"
            data-testid="login-toggle-mode-button"
            class="inline-flex min-h-[44px] items-center text-sm text-primary-700 underline underline-offset-[3px] dark:text-primary-400 hover:text-primary-800 dark:hover:text-primary-300"
            @click="toggleMode"
          >
            {{
              isSignUp
                ? 'Déjà un compte ? Se connecter'
                : "Pas de compte ? S'inscrire"
            }}
          </button>
        </div>
      </BaseCard>

      <!-- Back to home -->
      <div class="mt-6 text-center">
        <RouterLink
          to="/"
          class="inline-flex min-h-[44px] items-center text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200"
        >
          &larr; Retour à l'accueil
        </RouterLink>
      </div>
    </div>
  </PageShell>
</template>
