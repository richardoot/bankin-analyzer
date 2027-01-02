<script setup lang="ts">
  const currentYear = new Date().getFullYear()
</script>

<template>
  <footer
    class="border-t border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 transition-colors"
  >
    <div class="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
      <div class="flex flex-col items-center justify-between gap-4 sm:flex-row">
        <span class="text-[13px] text-gray-500 dark:text-gray-400">
          &copy; {{ currentYear }} Finance Analyzer. Tous droits réservés.
        </span>

        <!-- The legal pages exist and are public: reachable from every page,
             not only from the Enable Banking tutorial that quotes them. -->
        <nav
          aria-label="Informations légales"
          class="flex items-center gap-6 text-[13px]"
        >
          <RouterLink
            to="/privacy"
            data-testid="footer-privacy-link"
            class="inline-flex min-h-[44px] items-center text-gray-600 hover:text-gray-900 hover:underline sm:min-h-0 dark:text-gray-400 dark:hover:text-gray-100"
          >
            Confidentialité
          </RouterLink>
          <RouterLink
            to="/terms"
            data-testid="footer-terms-link"
            class="inline-flex min-h-[44px] items-center text-gray-600 hover:text-gray-900 hover:underline sm:min-h-0 dark:text-gray-400 dark:hover:text-gray-100"
          >
            Conditions d'utilisation
          </RouterLink>
        </nav>
      </div>
    </div>
  </footer>
</template>
