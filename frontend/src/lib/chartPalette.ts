/**
 * The ramp a categorical chart draws from, shared with the list that sits
 * next to it: a slice and its row carry the same tone, so the donut can be
 * read against « Détail par catégorie » without a legend hunt.
 *
 * One ink, from the largest slice to the smallest: the order is the
 * information, and no hue claims a meaning it does not have (style.css).
 */
export const CATEGORY_RAMP = {
  light: ['#15202b', '#3a4855', '#5c6a76', '#7f8c97', '#a0abb4', '#bcc6ce'],
  dark: ['#eef2f4', '#c9d1d7', '#a3b0bb', '#83919d', '#687783', '#4f5e6a'],
} as const

export const OTHERS_COLOR_LIGHT = '#dce2e6' // gray-200
export const OTHERS_COLOR_DARK = '#2c3944' // slate-700

export function othersColor(isDark: boolean): string {
  return isDark ? OTHERS_COLOR_DARK : OTHERS_COLOR_LIGHT
}

/**
 * Colors by label, the way the donut draws them: the `topN` largest values
 * take the ramp in descending order, everything past that is the muted
 * « Autres » tone. The donut and the list both go through here, which is
 * what keeps them in step — the same sort, the same cap, the same tones.
 * `topN` of 0 means no cap.
 */
export function assignCategoryColors(
  labels: readonly string[],
  values: readonly number[],
  topN: number,
  isDark: boolean
): Map<string, string> {
  const pairs = labels.map((label, index) => ({
    label,
    value: values[index] ?? 0,
    index,
  }))
  // A stable sort: equal values keep their incoming order.
  pairs.sort((a, b) => b.value - a.value || a.index - b.index)
  const cap = topN > 0 ? topN : pairs.length
  const ramp = CATEGORY_RAMP[isDark ? 'dark' : 'light']
  const colors = new Map<string, string>()
  pairs.forEach((pair, rank) => {
    colors.set(
      pair.label,
      rank < cap
        ? (ramp[Math.min(rank, ramp.length - 1)] ?? othersColor(isDark))
        : othersColor(isDark)
    )
  })
  return colors
}
