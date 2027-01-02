<script setup lang="ts">
  import { useRoute } from 'vue-router'
  import PageShell from '@/components/ui/PageShell.vue'
  import PageHeader from '@/components/ui/PageHeader.vue'
  /**
   * Shell for the settings hub. Owns the page chrome — title, tab bar, page
   * width — so each tab only renders its own content and they all line up.
   */
  const route = useRoute()

  const tabs = [
    {
      to: '/settings/accounts',
      label: 'Comptes',
      testId: 'settings-tab-accounts',
    },
    {
      to: '/settings/categories',
      label: 'Catégories',
      testId: 'settings-tab-categories',
    },
    {
      to: '/settings/general',
      label: 'Général',
      testId: 'settings-tab-general',
    },
  ]

  /**
   * A tab is lit on its own page and on the ones under it: the migration
   * assistant lives below Catégories without being its child route, which
   * the router's own active class would miss.
   */
  const isActive = (to: string): boolean =>
    route.path === to || route.path.startsWith(`${to}/`)
</script>

<template>
  <PageShell>
    <PageHeader
      title="Réglages"
      subtitle="Vos comptes, vos catégories et vos préférences d'affichage"
      class="mb-6"
    />

    <!-- Tab bar. Scrolls horizontally on narrow screens rather than wrapping,
           so the tabs keep reading as a single row. -->
    <nav
      class="mb-5 -mx-4 overflow-x-auto px-4 sm:mx-0 sm:mb-8 sm:px-0"
      aria-label="Sections des réglages"
    >
      <ul
        class="inline-flex rounded-lg border border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-900"
      >
        <li v-for="tab in tabs" :key="tab.to">
          <RouterLink
            :to="tab.to"
            :data-testid="tab.testId"
            class="-m-px flex min-h-[44px] items-center whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors sm:min-h-0"
            :aria-current="
              isActive(tab.to)
                ? route.path === tab.to
                  ? 'page'
                  : 'true'
                : undefined
            "
            :class="
              isActive(tab.to)
                ? 'bg-primary-600 text-on-primary'
                : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-slate-800'
            "
          >
            {{ tab.label }}
          </RouterLink>
        </li>
      </ul>
    </nav>

    <RouterView />
  </PageShell>
</template>
