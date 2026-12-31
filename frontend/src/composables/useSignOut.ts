import { ref, type Ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

/**
 * Signing out, the same from the account menu, the phone's menu and the
 * profile: once, then home.
 */
export function useSignOut(): {
  isSigningOut: Ref<boolean>
  signOut: () => Promise<void>
} {
  const router = useRouter()
  const authStore = useAuthStore()
  const isSigningOut = ref(false)

  async function signOut(): Promise<void> {
    if (isSigningOut.value) return
    isSigningOut.value = true
    try {
      await authStore.signOut()
      await router.push('/')
    } finally {
      isSigningOut.value = false
    }
  }

  return { isSigningOut, signOut }
}
