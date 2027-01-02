/**
 * The colours of the figures and the charts (DESIGN.md), in one place.
 *
 * The figures are in ink, whatever their nature: what goes out, what comes
 * in and what stays are told apart by their title. Colour carries a state
 * alone, in three tints: green under the habit or for a drop, rust over it
 * or for a rise, grey within ±5 % or when there is nothing to compare. Rust
 * also marks a shortfall on the figure itself.
 */

import { DASHBOARD_THRESHOLDS } from './dashboardThresholds'

/** The three states a badge can say, and nothing else. */
export type StateTone = 'under' | 'over' | 'neutral'

/** A state's badge: a pale ground and a dark ink of the same tint. */
export const STATE_BADGE_CLASSES: Readonly<Record<StateTone, string>> = {
  under: 'bg-teal-50 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300',
  over: 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  neutral: 'bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-gray-300',
}

/**
 * The hues of a chart, as the variables of style.css: a legend, a bar or an
 * SVG drawn with them follows the theme by itself. ApexCharts computes on
 * its colors and wants hex: `chartHex` resolves them for it.
 */

/** A state's mark in a chart: a sparkline's last point, an overrun. */
export const STATE_COLORS: Readonly<Record<StateTone, string>> = {
  under: 'var(--color-under)',
  over: 'var(--color-over)',
  neutral: 'var(--color-steady)',
}

/** The one data hue: ink on paper, paper on ink. */
export const DATA_HUE = 'var(--color-data)'

/** A month not finished yet: the data, half said. */
export const RUNNING_HUE = 'var(--color-data-running)'

/** The past a chart is set against. */
export const PAST_HUE = 'var(--color-data-soft)'

/** The income line: what comes in is the one green. */
export const INCOME_LINE_COLOR = STATE_COLORS.under

/** style.css's values, light then dark (stateTints.spec.ts compares them). */
export const CHART_HEX: Readonly<Record<string, readonly [string, string]>> = {
  [DATA_HUE]: ['#15202b', '#eef2f4'],
  [RUNNING_HUE]: ['#7a8792', '#8d9ba7'],
  [PAST_HUE]: ['#bcc6ce', '#4a5965'],
  [STATE_COLORS.over]: ['#ae3a0c', '#ff9f73'],
  [STATE_COLORS.under]: ['#17663f', '#7ad6a6'],
  [STATE_COLORS.neutral]: ['#7a8792', '#8d9ba7'],
}

/** A chart color as hex for the theme on screen; a hex passes through. */
export function chartHex(color: string, isDark: boolean): string {
  return CHART_HEX[color]?.[isDark ? 1 : 0] ?? color
}

/**
 * A gap to a reference, as a share of it: `under` below it, `over` above
 * it, `neutral` within ±5 % (`DASHBOARD_THRESHOLDS.neutralGap`) or when
 * there is no reference to compare with. Shared by « Ce mois-ci » on the
 * dashboard (spending against the habit) and on the budget (spending
 * against the envelope to date).
 */
export function gapOf(
  value: number,
  reference: number
): { tone: StateTone; ratio: number } {
  if (reference <= 0) return { tone: 'neutral', ratio: 0 }
  const ratio = (value - reference) / reference
  if (Math.abs(ratio) <= DASHBOARD_THRESHOLDS.neutralGap) {
    return { tone: 'neutral', ratio }
  }
  return { tone: ratio < 0 ? 'under' : 'over', ratio }
}

/**
 * The tone of a change of a total, said by the edit mode's band and bar
 * alike (budget-refonte.md, lot 4): teal for a drop, amber for a rise,
 * grey when it rounds to nothing.
 */
export function deltaTone(delta: number): StateTone {
  if (Math.round(delta) === 0) return 'neutral'
  return delta < 0 ? 'under' : 'over'
}

/**
 * Flips teal and amber, for a figure where more is better — a saving, a
 * margin: above its reference it is the good side (teal), below it the
 * shortfall (amber). Neutral stays neutral.
 */
export function invertTone(tone: StateTone): StateTone {
  if (tone === 'under') return 'over'
  if (tone === 'over') return 'under'
  return 'neutral'
}
