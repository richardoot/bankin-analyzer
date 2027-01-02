<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useAuthStore } from '@/stores/auth'
  import { useSignOut } from '@/composables/useSignOut'

  /**
   * The account's corner of the navbar: two links and the way out. A
   * disclosure, not an ARIA menu: its links are real links, reached with
   * Tab. Escape closes it and hands the keyboard back; so does leaving it.
   */
  const authStore = useAuthStore()
  const { isSigningOut, signOut } = useSignOut()

  const isOpen = ref(false)
  const dropdownRef = ref<HTMLElement | null>(null)
  const triggerRef = ref<HTMLButtonElement | null>(null)

  const userEmail = computed(() => authStore.user?.email ?? '')
  const userInitial = computed(() => userEmail.value.charAt(0).toUpperCase())

  // Les historiques ont rejoint la page Données, à côté de leurs sources —
  // ils n'ont rien à faire entre le profil et la déconnexion.
  const menuItems = [
    { to: '/profile', label: 'Mon profil', icon: 'user' },
    { to: '/settings', label: 'Réglages', icon: 'settings' },
  ]

  function toggle(): void {
    isOpen.value = !isOpen.value
  }

  function close(): void {
    isOpen.value = false
  }

  function closeToTrigger(): void {
    if (!isOpen.value) return
    close()
    triggerRef.value?.focus()
  }

  function handleClickOutside(event: MouseEvent): void {
    if (!dropdownRef.value?.contains(event.target as Node)) close()
  }

  function handleFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null
    if (next && !dropdownRef.value?.contains(next)) close()
  }

  async function handleSignOut(): Promise<void> {
    await signOut()
    close()
  }

  onMounted(() => document.addEventListener('click', handleClickOutside))
  onBeforeUnmount(() =>
    document.removeEventListener('click', handleClickOutside)
  )

  const itemClass =
    'flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 pointer-coarse:min-h-[44px] dark:text-gray-300 dark:hover:bg-slate-700/50'
</script>

<template>
  <div
    ref="dropdownRef"
    class="relative"
    @focusout="handleFocusOut"
    @keydown.esc="closeToTrigger"
  >
    <!-- Trigger button -->
    <button
      ref="triggerRef"
      type="button"
      aria-label="Menu utilisateur"
      aria-controls="user-menu"
      :aria-expanded="isOpen"
      class="flex items-center gap-2 rounded-full p-1 transition-colors hover:bg-gray-100 dark:hover:bg-slate-800"
      @click="toggle"
    >
      <!-- Avatar with initial -->
      <div
        class="flex h-8 w-8 items-center justify-center rounded-full bg-primary-600 text-sm font-medium text-on-primary"
      >
        {{ userInitial }}
      </div>
      <!-- Chevron -->
      <svg
        class="h-4 w-4 text-gray-500 dark:text-gray-400 transition-transform duration-200"
        :class="{ 'rotate-180': isOpen }"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M19 9l-7 7-7-7"
        />
      </svg>
    </button>

    <!-- Dropdown menu -->
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 -translate-y-2"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 -translate-y-2"
    >
      <div
        v-if="isOpen"
        id="user-menu"
        data-testid="user-menu"
        class="absolute right-0 mt-2 w-64 origin-top-right rounded-lg bg-white dark:bg-slate-800 shadow-lg ring-1 ring-black/5 dark:ring-white/10"
      >
        <!-- User email header -->
        <div class="border-b border-gray-100 dark:border-slate-700 px-4 py-3">
          <p class="text-sm font-medium text-gray-900 dark:text-gray-100">
            Connecté en tant que
          </p>
          <p class="truncate text-sm text-gray-500 dark:text-gray-400">
            {{ userEmail }}
          </p>
        </div>

        <!-- Menu items -->
        <div class="py-1">
          <RouterLink
            v-for="item in menuItems"
            :key="item.to"
            :to="item.to"
            :class="itemClass"
            @click="close"
          >
            <!-- User icon -->
            <svg
              v-if="item.icon === 'user'"
              class="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
              />
            </svg>
            <!-- Settings icon -->
            <svg
              v-else
              class="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
            <span class="min-w-0 flex-1">{{ item.label }}</span>
          </RouterLink>
        </div>

        <!-- Sign out: not a destruction, so not red. -->
        <div class="border-t border-gray-100 dark:border-slate-700 py-1">
          <button
            type="button"
            :disabled="isSigningOut"
            :class="itemClass"
            data-testid="user-menu-sign-out"
            @click="handleSignOut"
          >
            <svg
              class="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
              />
            </svg>
            {{ isSigningOut ? 'Déconnexion…' : 'Se déconnecter' }}
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>
