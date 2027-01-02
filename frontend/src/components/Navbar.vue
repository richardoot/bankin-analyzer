<script setup lang="ts">
  import { computed } from 'vue'
  import { useAuthStore } from '@/stores/auth'
  import { useThemeStore } from '@/stores/theme'
  import AppWordmark from '@/components/AppWordmark.vue'
  import UserDropdown from '@/components/UserDropdown.vue'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseIconButton from '@/components/ui/BaseIconButton.vue'
  import IconSun from '@/components/icons/IconSun.vue'
  import IconMoon from '@/components/icons/IconMoon.vue'
  import IconMenu from '@/components/icons/IconMenu.vue'
  import IconClose from '@/components/icons/IconClose.vue'
  import {
    useMobileMenu,
    useMobileMenuDismissal,
    useTabBar,
  } from '@/composables/useMobileNavigation'

  /**
   * The top bar of the pages outside the product: the pitch, the login, the
   * legal pages, the bank's return, a consent screen. The product's own
   * pages have the side menu (SideNav) or the tab bar, and no top bar —
   * `data-top-bar` is what reserves its height (`--top-bar-space`).
   */
  const authStore = useAuthStore()
  const themeStore = useThemeStore()
  // The button says where it leads, not only that something will change.
  const themeToggleLabel = computed(() =>
    themeStore.isDark ? 'Passer au thème clair' : 'Passer au thème sombre'
  )

  const menu = useMobileMenu()
  const isMobileMenuOpen = menu.isOpen
  const { belongs: hasSideMenu } = useTabBar()
  useMobileMenuDismissal()

  const isAuthenticated = computed(() => authStore.isAuthenticated)
  const toggleMobileMenu = menu.toggle
  const closeMobileMenu = menu.close
</script>

<template>
  <nav
    v-if="!hasSideMenu"
    data-top-bar
    aria-label="Navigation principale"
    class="sticky top-0 z-50 border-b border-gray-200 bg-white transition-colors dark:border-slate-700 dark:bg-slate-900"
  >
    <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div class="flex h-[calc(4rem-1px)] items-center justify-between">
        <!-- The public homepage is for visitors; a signed-in user's home is
             their own. -->
        <RouterLink
          :to="isAuthenticated ? '/dashboard' : '/'"
          data-testid="navbar-logo"
          class="shrink-0 rounded-lg text-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          @click="closeMobileMenu"
        >
          <AppWordmark />
        </RouterLink>

        <div class="flex items-center gap-2 lg:gap-4">
          <BaseIconButton
            :label="themeToggleLabel"
            @click="themeStore.toggle()"
          >
            <IconSun v-if="themeStore.isDark" />
            <IconMoon v-else />
          </BaseIconButton>

          <template v-if="isAuthenticated">
            <BaseButton
              to="/dashboard"
              variant="secondary"
              size="sm"
              data-testid="nav-open-app"
            >
              Ouvrir l'application
            </BaseButton>
            <UserDropdown />
          </template>
          <template v-else>
            <div class="hidden items-center gap-4 lg:flex">
              <RouterLink
                to="/login"
                data-testid="nav-sign-in-link"
                class="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-slate-800 dark:hover:text-gray-100"
              >
                Se connecter
              </RouterLink>
              <BaseButton
                to="/login?signup=true"
                size="sm"
                data-testid="nav-sign-up-link"
              >
                S'inscrire
              </BaseButton>
            </div>
            <BaseIconButton
              class="lg:hidden"
              data-testid="nav-mobile-menu-button"
              :aria-expanded="isMobileMenuOpen"
              aria-controls="mobile-menu"
              :label="isMobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'"
              @click="toggleMobileMenu"
            >
              <IconMenu v-if="!isMobileMenuOpen" class="h-6! w-6!" />
              <IconClose v-else class="h-6! w-6!" />
            </BaseIconButton>
          </template>
        </div>
      </div>
    </div>

    <!-- A visitor's menu on a phone: the two doors in. -->
    <template v-if="isMobileMenuOpen && !isAuthenticated">
      <div
        class="fixed inset-0 top-16 z-[-1] bg-black/30 lg:hidden"
        aria-hidden="true"
        @click="closeMobileMenu"
      />
      <div
        id="mobile-menu"
        data-testid="mobile-menu"
        class="border-t border-gray-200 bg-white px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden dark:border-slate-700 dark:bg-slate-900"
      >
        <BaseButton
          to="/login"
          variant="secondary"
          block
          @click="closeMobileMenu"
        >
          Se connecter
        </BaseButton>
        <BaseButton
          to="/login?signup=true"
          block
          class="mt-2"
          @click="closeMobileMenu"
        >
          S'inscrire
        </BaseButton>
      </div>
    </template>
  </nav>
</template>
