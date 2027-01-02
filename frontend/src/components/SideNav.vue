<script setup lang="ts">
  import { computed } from 'vue'
  import { useRoute } from 'vue-router'
  import AppWordmark from '@/components/AppWordmark.vue'
  import { NAV_GROUPS, isNavLinkActive } from '@/lib/navigation'
  import { useTabBar } from '@/composables/useMobileNavigation'
  import { useSignOut } from '@/composables/useSignOut'
  import { useAuthStore } from '@/stores/auth'
  import { useThemeStore } from '@/stores/theme'

  /**
   * The product's menu on a desk (from lg): every page one click away, in
   * the order of its use, then the reader's own corner at the bottom. The
   * pages that have it are the ones that have the tab bar on a phone.
   */
  const route = useRoute()
  const authStore = useAuthStore()
  const themeStore = useThemeStore()
  const { belongs } = useTabBar()
  const { isSigningOut, signOut } = useSignOut()

  const email = computed(() => authStore.user?.email ?? '')
  const isActive = (to: string): boolean => isNavLinkActive(to, route.path)

  const ITEM =
    'flex min-h-10 w-full items-center rounded-lg px-3 text-left text-[15px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-50 dark:focus-visible:ring-offset-slate-800'
  const QUIET =
    'text-gray-900 hover:bg-gray-200 dark:text-gray-100 dark:hover:bg-slate-700'
  const CURRENT = 'bg-primary-600 font-medium text-on-primary'
</script>

<template>
  <div
    v-if="belongs"
    data-testid="side-nav"
    class="hidden w-56 shrink-0 bg-gray-50 lg:block dark:bg-slate-800"
  >
    <div
      class="sticky top-0 flex h-screen flex-col gap-6 overflow-y-auto px-4 py-7"
    >
      <RouterLink
        to="/dashboard"
        data-testid="side-nav-logo"
        class="rounded-lg px-3 text-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      >
        <AppWordmark />
      </RouterLink>

      <nav aria-label="Navigation principale" class="flex flex-col gap-5">
        <div v-for="(group, index) in NAV_GROUPS" :key="group.title">
          <p
            :id="`side-nav-group-${index}`"
            class="mb-1 px-3 text-[13px] text-gray-500 dark:text-gray-400"
          >
            {{ group.title }}
          </p>
          <ul :aria-labelledby="`side-nav-group-${index}`">
            <li v-for="link in group.links" :key="link.to">
              <RouterLink
                :to="link.to"
                :data-testid="link.testId"
                :aria-current="isActive(link.to) ? 'page' : undefined"
                :class="[ITEM, isActive(link.to) ? CURRENT : QUIET]"
              >
                {{ link.label }}
              </RouterLink>
            </li>
          </ul>
        </div>
      </nav>

      <div
        class="mt-auto border-t border-gray-200 pt-4 dark:border-slate-700"
        data-testid="side-nav-account"
      >
        <p
          class="truncate px-3 pb-1 text-[13px] text-gray-500 dark:text-gray-400"
          :title="email"
        >
          {{ email }}
        </p>
        <RouterLink
          to="/profile"
          data-testid="nav-profile-link"
          :aria-current="isActive('/profile') ? 'page' : undefined"
          :class="[ITEM, isActive('/profile') ? CURRENT : QUIET]"
        >
          Mon profil
        </RouterLink>
        <button
          type="button"
          data-testid="side-nav-theme"
          :class="[ITEM, QUIET]"
          @click="themeStore.toggle()"
        >
          {{ themeStore.isDark ? 'Thème clair' : 'Thème sombre' }}
        </button>
        <button
          type="button"
          data-testid="side-nav-sign-out"
          :disabled="isSigningOut"
          :class="[ITEM, QUIET, 'disabled:opacity-50']"
          @click="signOut"
        >
          {{ isSigningOut ? 'Déconnexion…' : 'Se déconnecter' }}
        </button>
      </div>
    </div>
  </div>
</template>
