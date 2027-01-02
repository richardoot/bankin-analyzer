import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useThemeStore } from './theme'

const KEY = 'bankin-analyzer-theme'
const isDarkPage = () => document.documentElement.classList.contains('dark')

let systemIsDark = false

beforeEach(() => {
  vi.clearAllMocks()
  systemIsDark = false
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: systemIsDark, addEventListener: vi.fn() }))
  )
  vi.mocked(localStorage.getItem).mockReturnValue(null)
  document.head.innerHTML =
    '<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">' +
    '<meta name="theme-color" content="#10171e" media="(prefers-color-scheme: dark)">'
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
  document.head.innerHTML = ''
})

describe('theme store', () => {
  it('opens on the stored theme, on the system otherwise', () => {
    vi.mocked(localStorage.getItem).mockReturnValue('dark')
    const store = useThemeStore()
    store.initialize()
    expect(store.mode).toBe('dark')
    expect(isDarkPage()).toBe(true)
  })

  it('applies and stores a choice', () => {
    const store = useThemeStore()
    store.setMode('dark')
    expect(isDarkPage()).toBe(true)
    expect(localStorage.setItem).toHaveBeenCalledWith(KEY, 'dark')
    expect(store.isRemembered).toBe(true)
  })

  it('still applies a choice the browser refuses to store, and says so', () => {
    vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const store = useThemeStore()
    store.setMode('dark')
    // The control used to say « Sombre » over a page left light.
    expect(isDarkPage()).toBe(true)
    expect(store.isRemembered).toBe(false)

    store.setMode('light')
    expect(store.isRemembered).toBe(true)
  })

  it('starts on the system theme when the storage cannot be read', () => {
    systemIsDark = true
    vi.mocked(localStorage.getItem).mockImplementationOnce(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    const store = useThemeStore()
    expect(() => store.initialize()).not.toThrow()
    expect(isDarkPage()).toBe(true)
  })

  it('follows a theme picked in another tab', () => {
    const store = useThemeStore()
    store.initialize()
    window.dispatchEvent(
      new StorageEvent('storage', { key: KEY, newValue: 'dark' })
    )
    expect(store.mode).toBe('dark')
    expect(isDarkPage()).toBe(true)

    window.dispatchEvent(
      new StorageEvent('storage', { key: 'something-else', newValue: 'light' })
    )
    expect(store.mode).toBe('dark')
  })

  it("gives the browser's bar the colour of the chosen theme", () => {
    const colors = () =>
      [...document.querySelectorAll('meta[name="theme-color"]')].map(meta =>
        meta.getAttribute('content')
      )
    const store = useThemeStore()
    store.setMode('dark')
    expect(colors()).toEqual(['#10171e', '#10171e'])
    store.setMode('light')
    expect(colors()).toEqual(['#ffffff', '#ffffff'])
  })
})
