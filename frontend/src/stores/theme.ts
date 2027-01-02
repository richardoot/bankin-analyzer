import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type ThemeMode = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'bankin-analyzer-theme'

/** The browser's own bar, per theme: the values index.html starts with. */
const BROWSER_BAR = { light: '#ffffff', dark: '#10171e' } as const

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system'
}

export const useThemeStore = defineStore('theme', () => {
  // User preference: 'light', 'dark', or 'system'
  const mode = ref<ThemeMode>('system')

  // Whether this browser kept the last choice. When it refuses (private
  // browsing, storage full or blocked), the theme still applies, and the
  // settings page says that it will not outlive the page.
  const isRemembered = ref(true)

  // Resolved theme (what's actually applied)
  const resolvedTheme = ref<'light' | 'dark'>('light')

  // Computed: is dark mode active
  const isDark = computed(() => resolvedTheme.value === 'dark')

  // Detect system preference
  function getSystemPreference(): 'light' | 'dark' {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
    }
    return 'light'
  }

  // Apply theme to document
  function applyTheme() {
    const theme = mode.value === 'system' ? getSystemPreference() : mode.value

    resolvedTheme.value = theme

    if (typeof document !== 'undefined') {
      if (theme === 'dark') {
        document.documentElement.classList.add('dark')
      } else {
        document.documentElement.classList.remove('dark')
      }
      // index.html ties the bar's colour to the system; a theme picked
      // against it would keep the other theme's bar above the page.
      for (const meta of document.querySelectorAll<HTMLMetaElement>(
        'meta[name="theme-color"]'
      )) {
        meta.content = BROWSER_BAR[theme]
      }
    }
  }

  // Initialize from localStorage
  function initFromStorage() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (isThemeMode(stored)) mode.value = stored
    } catch {
      // Storage blocked: the system's theme.
    }
    applyTheme()
  }

  // Save to localStorage
  function saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, mode.value)
      isRemembered.value = true
    } catch {
      isRemembered.value = false
    }
  }

  // Set theme mode
  function setMode(newMode: ThemeMode) {
    mode.value = newMode
    saveToStorage()
    applyTheme()
  }

  // Toggle between light and dark (ignoring system)
  function toggle() {
    setMode(resolvedTheme.value === 'dark' ? 'light' : 'dark')
  }

  // Watch for system preference changes
  function setupSystemPreferenceListener() {
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
      mediaQuery.addEventListener('change', () => {
        if (mode.value === 'system') {
          applyTheme()
        }
      })
    }
  }

  // A theme picked in one tab reaches the others: the event only fires in
  // the tabs that did not write. No key means the storage was cleared.
  function setupOtherTabsListener() {
    if (typeof window === 'undefined') return
    window.addEventListener('storage', event => {
      if (event.key !== null && event.key !== STORAGE_KEY) return
      mode.value = isThemeMode(event.newValue) ? event.newValue : 'system'
      applyTheme()
    })
  }

  // Initialize
  function initialize() {
    initFromStorage()
    setupSystemPreferenceListener()
    setupOtherTabsListener()
  }

  return {
    mode,
    resolvedTheme,
    isDark,
    isRemembered,
    setMode,
    toggle,
    initialize,
  }
})
