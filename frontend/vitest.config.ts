import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    setupFiles: ['./src/test/setup.ts'],
    // A stubbed global (window.confirm in the budget specs) must not outlive
    // its test, even when an assertion fails before the manual cleanup.
    unstubGlobals: true,
    // The specs of the theme read the tokens themselves (style.css?raw).
    css: { include: [/style\.css/] },
  },
})
