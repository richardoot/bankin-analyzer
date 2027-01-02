<script setup lang="ts">
  import { computed } from 'vue'
  import { useRoute } from 'vue-router'
  import AppWordmark from '@/components/AppWordmark.vue'
  import { NAV_GROUPS, isNavLinkActive } from '@/lib/navigation'
  import {
    isTabBarPath,
    useMobileMenu,
    useMobileMenuDismissal,
    useTabBar,
  } from '@/composables/useMobileNavigation'
  import { useSignOut } from '@/composables/useSignOut'
  import { useAuthStore } from '@/stores/auth'
  import { useThemeStore } from '@/stores/theme'

  /**
   * « Plus » on a phone: the whole screen above the tab bar, with the pages
   * the four tabs do not show, then the reader's own corner. A tap on any
   * tab, Escape or arriving on a page closes it.
   */
  const route = useRoute()
  const authStore = useAuthStore()
  const themeStore = useThemeStore()
  const menu = useMobileMenu()
  const { shown } = useTabBar()
  const { isSigningOut, signOut } = useSignOut()
  useMobileMenuDismissal()

  const groups = NAV_GROUPS.map(group => ({
    title: group.title,
    links: group.links.filter(link => !isTabBarPath(link.to)),
  })).filter(group => group.links.length > 0)

  const email = computed(() => authStore.user?.email ?? '')

  async function handleSignOut(): Promise<void> {
    await signOut()
    menu.close()
  }

  const ROW =
    'flex min-h-[52px] w-full items-center border-b border-gray-200 text-left text-[17px] text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:border-slate-700 dark:text-gray-100'
  const TITLE = 'mt-6 text-[13px] text-gray-500 dark:text-gray-400'
  const isActive = (to: string): boolean => isNavLinkActive(to, route.path)
</script>

<template>
  <div
    v-if="shown && menu.isOpen.value"
    id="mobile-menu"
    data-testid="mobile-menu"
    class="fixed inset-x-0 top-0 bottom-[var(--tab-bar-space)] z-40 overflow-y-auto overscroll-contain bg-white px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-6 lg:hidden dark:bg-slate-900"
  >
    <AppWordmark class="text-xl" />

    <nav aria-label="Autres pages">
      <template v-for="(group, index) in groups" :key="group.title">
        <p :id="`more-group-${index}`" :class="TITLE">{{ group.title }}</p>
        <ul :aria-labelledby="`more-group-${index}`">
          <li v-for="link in group.links" :key="link.to">
            <RouterLink
              :to="link.to"
              :aria-current="isActive(link.to) ? 'page' : undefined"
              :class="[ROW, isActive(link.to) ? 'font-semibold' : '']"
              @click="menu.close()"
            >
              {{ link.label }}
            </RouterLink>
          </li>
        </ul>
      </template>
    </nav>

    <p :class="[TITLE, 'truncate']">{{ email }}</p>
    <RouterLink
      to="/profile"
      :aria-current="isActive('/profile') ? 'page' : undefined"
      :class="[ROW, isActive('/profile') ? 'font-semibold' : '']"
      @click="menu.close()"
    >
      Mon profil
    </RouterLink>
    <button
      type="button"
      data-testid="nav-mobile-theme"
      :class="ROW"
      @click="themeStore.toggle()"
    >
      {{ themeStore.isDark ? 'Thème clair' : 'Thème sombre' }}
    </button>
    <button
      type="button"
      data-testid="nav-mobile-sign-out"
      :disabled="isSigningOut"
      :class="[ROW, 'disabled:opacity-50']"
      @click="handleSignOut"
    >
      {{ isSigningOut ? 'Déconnexion…' : 'Se déconnecter' }}
    </button>
  </div>
</template>
