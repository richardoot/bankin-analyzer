import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { User, Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { api } from '@/lib/api'
import type { DbUser } from '@/lib/api'
import { authErrorCode, describeAuthError } from '@/lib/authErrors'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const session = ref<Session | null>(null)
  const dbUser = ref<DbUser | null>(null)
  const loading = ref(true)
  const error = ref<string | null>(null)
  /** What Supabase called the error, for a screen that offers a way out. */
  const errorCode = ref<string | null>(null)
  /**
   * The session was opened by a password-recovery link: the only thing to
   * do with it is choose a new password. Raised by Supabase's
   * PASSWORD_RECOVERY event, cleared once the password is changed.
   */
  const passwordRecovery = ref(false)

  const isAuthenticated = computed(() => !!user.value)

  async function syncWithBackend(): Promise<void> {
    if (!session.value?.access_token) {
      dbUser.value = null
      return
    }

    try {
      // Import dynamique pour éviter la dépendance circulaire
      const { useFiltersStore } = await import('./filters')
      const filtersStore = useFiltersStore()
      // Two independent answers, asked for at once. The preferences load
      // never throws; a failed profile is the only thing that lands below.
      const [me] = await Promise.all([
        api.getMe(),
        filtersStore.loadFromBackend(),
      ])
      dbUser.value = me
    } catch (err) {
      console.error('Failed to sync with backend:', err)
      dbUser.value = null
    }
  }

  async function initialize(): Promise<void> {
    try {
      loading.value = true
      const { data } = await supabase.auth.getSession()
      session.value = data.session
      user.value = data.session?.user ?? null
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Impossible d'initialiser la session"
    } finally {
      // The session alone decides what the router may show. The app's own
      // user row and the filter preferences follow in the background: no
      // screen reads them synchronously, and holding the first paint for
      // two more round-trips is what they used to cost.
      loading.value = false
    }

    if (session.value) {
      void syncWithBackend()
    }

    supabase.auth.onAuthStateChange(async (event, newSession) => {
      session.value = newSession
      user.value = newSession?.user ?? null
      if (event === 'PASSWORD_RECOVERY') passwordRecovery.value = true

      if (newSession) {
        await syncWithBackend()
      } else {
        dbUser.value = null
      }
    })

    // Refresh session when tab becomes visible again after inactivity
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible' && session.value) {
        try {
          const { data, error: refreshError } =
            await supabase.auth.refreshSession()
          if (!refreshError && data.session) {
            session.value = data.session
            user.value = data.session.user
            // Re-sync with backend to ensure data is fresh
            await syncWithBackend()
          } else if (refreshError) {
            // Session is truly expired, clear local state
            console.warn('Session expired, please log in again')
            session.value = null
            user.value = null
            dbUser.value = null
          }
        } catch (err) {
          // Silently handle - session might just need a page refresh
          console.debug('Session refresh on visibility change:', err)
        }
      }
    })
  }

  function fail(err: unknown, fallback: string): void {
    errorCode.value = authErrorCode(err)
    error.value = describeAuthError(err, fallback)
  }

  async function signIn(email: string, password: string): Promise<void> {
    try {
      loading.value = true
      error.value = null
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      })
      if (signInError) {
        throw signInError
      }
    } catch (err) {
      fail(err, 'Connexion impossible')
      throw err
    } finally {
      loading.value = false
    }
  }

  async function signUp(email: string, password: string): Promise<void> {
    try {
      loading.value = true
      error.value = null
      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password,
      })
      if (signUpError) {
        throw signUpError
      }
    } catch (err) {
      fail(err, 'Inscription impossible')
      throw err
    } finally {
      loading.value = false
    }
  }

  /**
   * Closes the session on every device; when the server cannot be told, on
   * this one at least. Signing out must work offline: a session believed
   * closed on a shared computer is the worst outcome. Never throws.
   */
  async function signOut(): Promise<void> {
    try {
      loading.value = true
      error.value = null
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) await supabase.auth.signOut({ scope: 'local' })
    } catch {
      // Whatever the network said, the session is dropped below.
    } finally {
      session.value = null
      user.value = null
      dbUser.value = null
      loading.value = false
    }
  }

  async function signInWithGoogle(redirectPath?: string): Promise<void> {
    try {
      loading.value = true
      error.value = null
      const target = redirectPath?.startsWith('/') ? redirectPath : '/dashboard'
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}${target}`,
        },
      })
      if (oauthError) {
        throw oauthError
      }
    } catch (err) {
      fail(err, 'Connexion avec Google impossible')
      throw err
    } finally {
      loading.value = false
    }
  }

  function clearError(): void {
    error.value = null
    errorCode.value = null
  }

  /** Where a recovery link lands: the page that asks for the new password. */
  function passwordResetRedirectUrl(): string {
    return `${window.location.origin}/reset-password`
  }

  /**
   * Ask Supabase to e-mail a reset link. Never says whether the address is
   * known: the caller shows the same sentence either way.
   */
  async function requestPasswordReset(email: string): Promise<void> {
    try {
      loading.value = true
      error.value = null
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email,
        { redirectTo: passwordResetRedirectUrl() }
      )
      if (resetError) throw resetError
    } catch (err) {
      fail(err, "La demande de réinitialisation n'a pas pu être envoyée")
      throw err
    } finally {
      loading.value = false
    }
  }

  /** Set the new password on the session the recovery link opened. */
  async function updatePassword(password: string): Promise<void> {
    try {
      loading.value = true
      error.value = null
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      })
      if (updateError) throw updateError
      passwordRecovery.value = false
    } catch (err) {
      fail(err, "Le mot de passe n'a pas pu être modifié")
      throw err
    } finally {
      loading.value = false
    }
  }

  /** Send the sign-up confirmation e-mail again. */
  async function resendConfirmation(email: string): Promise<void> {
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email,
    })
    if (resendError) throw resendError
  }

  async function deleteAccount(): Promise<void> {
    try {
      loading.value = true
      error.value = null

      await api.deleteAccount()
      await supabase.auth.signOut()

      dbUser.value = null
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : 'Impossible de supprimer le compte'
      throw err
    } finally {
      loading.value = false
    }
  }

  return {
    user,
    session,
    dbUser,
    loading,
    error,
    errorCode,
    isAuthenticated,
    passwordRecovery,
    initialize,
    signIn,
    signUp,
    signOut,
    signInWithGoogle,
    clearError,
    requestPasswordReset,
    updatePassword,
    resendConfirmation,
    syncWithBackend,
    deleteAccount,
  }
})
