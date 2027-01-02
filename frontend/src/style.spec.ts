import { describe, expect, it } from 'vitest'
import styles from './style.css?raw'

/** The tokens of a theme, the dark ones laid over the light ones. */
function tokens(dark: boolean): Map<string, string> {
  const block = (start: string) =>
    styles.slice(styles.indexOf(start)).split('\n}')[0] ?? ''
  const css = block('@theme {') + (dark ? block('\n.dark {') : '')
  return new Map(
    [...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/g)].map(m => [
      m[1] ?? '',
      m[2] ?? '',
    ])
  )
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Text on ground, as the classes of the app pair them. */
const LIGHT: [string, string][] = [
  ['gray-900', 'slate-50'],
  ['gray-500', 'gray-50'],
  ['gray-500', 'gray-100'],
  ['gray-700', 'gray-100'],
  ['gray-900', 'gray-200'],
  ['on-primary', 'primary-600'],
  ['on-primary', 'primary-700'],
  ['primary-700', 'primary-100'],
  ['on-mark', 'mark'],
  ['debt-700', 'debt-100'],
  ['red-600', 'on-primary'],
  ['red-700', 'red-50'],
  ['amber-700', 'amber-100'],
  ['amber-800', 'amber-50'],
  ['green-700', 'green-100'],
  ['teal-800', 'teal-50'],
  ['blue-700', 'blue-100'],
]
const DARK: [string, string][] = [
  ['gray-100', 'slate-900'],
  ['gray-400', 'slate-900'],
  ['gray-400', 'slate-800'],
  ['gray-500', 'slate-900'],
  ['gray-300', 'slate-700'],
  ['on-primary', 'primary-600'],
  ['on-primary', 'primary-700'],
  ['primary-400', 'slate-900'],
  ['on-mark', 'mark'],
  ['debt-400', 'slate-900'],
  ['red-400', 'slate-800'],
  ['amber-400', 'slate-800'],
  ['green-400', 'slate-800'],
  ['teal-300', 'slate-800'],
  ['blue-300', 'slate-800'],
]

describe('the theme', () => {
  it.each(LIGHT)('reads %s on %s in light', (text, ground) => {
    const t = tokens(false)
    expect(
      contrast(t.get(text) ?? '', t.get(ground) ?? '')
    ).toBeGreaterThanOrEqual(4.5)
  })

  it.each(DARK)('reads %s on %s in dark', (text, ground) => {
    const t = tokens(true)
    expect(
      contrast(t.get(text) ?? '', t.get(ground) ?? '')
    ).toBeGreaterThanOrEqual(4.5)
  })

  it('serves its font from the app itself', () => {
    expect(styles).toContain("@import '@fontsource-variable/archivo/wdth.css'")
    expect(styles).not.toMatch(/https?:\/\//)
  })
})
