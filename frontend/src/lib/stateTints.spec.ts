import { describe, it, expect } from 'vitest'
import {
  CHART_HEX,
  DATA_HUE,
  STATE_BADGE_CLASSES,
  STATE_COLORS,
  chartHex,
  deltaTone,
  gapOf,
  invertTone,
} from './stateTints'
import styles from '../style.css?raw'

/**
 * The dashboard's and the budget's sources, read as text: the rule of the
 * state tints (DESIGN.md) holds in the code, not
 * only in the components a spec happens to mount. Every budget component,
 * the creation wizard's steps included, and the page; the page's error
 * goes through InlineAlert, the one place red is written.
 */
const dashboardSources = import.meta.glob<string>(
  [
    '../components/dashboard/*.vue',
    '../views/DashboardPage.vue',
    '../components/charts/IncomeExpensesChart.vue',
    '../components/charts/YearColumnsChart.vue',
    '../components/budget/**/*.vue',
    '../views/BudgetPage.vue',
  ],
  { query: '?raw', import: 'default', eager: true }
)

describe('the state tints', () => {
  it('say three states, green, rust and grey', () => {
    expect(STATE_BADGE_CLASSES.under).toContain('bg-teal-50')
    expect(STATE_BADGE_CLASSES.over).toContain('bg-amber-50')
    expect(STATE_BADGE_CLASSES.neutral).toContain('bg-gray-100')
  })

  it('resolves a chart color to the very value style.css gives it', () => {
    const block = (start: string) =>
      styles.slice(styles.indexOf(start)).split('\n}')[0] ?? ''
    const themes = [block('@theme {'), block('\n.dark {')]
    for (const [variable, hexes] of Object.entries(CHART_HEX)) {
      const name = variable.slice('var('.length, -1)
      themes.forEach((css, i) =>
        expect(css, `${name} ${i}`).toContain(`${name}: ${hexes[i]};`)
      )
    }
    expect(chartHex(DATA_HUE, true)).toBe('#eef2f4')
    expect(chartHex(STATE_COLORS.over, false)).toBe('#ae3a0c')
    // A tag's own color is already a hex.
    expect(chartHex('#123456', true)).toBe('#123456')
  })

  it('reads a gap to a reference in three tones, ±5 % neutral', () => {
    expect(gapOf(80, 100)).toEqual({ tone: 'under', ratio: -0.2 })
    expect(gapOf(120, 100)).toEqual({ tone: 'over', ratio: 0.2 })
    expect(gapOf(104, 100).tone).toBe('neutral')
    expect(gapOf(96, 100).tone).toBe('neutral')
    expect(gapOf(105, 100).tone).toBe('neutral')
    // Nothing to compare with: neutral, no ratio.
    expect(gapOf(50, 0)).toEqual({ tone: 'neutral', ratio: 0 })
  })

  it('tones a change of a total: a drop teal, a rise amber, none grey', () => {
    expect(deltaTone(-30)).toBe('under')
    expect(deltaTone(30)).toBe('over')
    expect(deltaTone(0)).toBe('neutral')
    // Under half a euro, nothing a whole-euro figure would show.
    expect(deltaTone(0.4)).toBe('neutral')
  })

  it('flips teal and amber for a figure where more is better', () => {
    expect(invertTone('under')).toBe('over')
    expect(invertTone('over')).toBe('under')
    expect(invertTone('neutral')).toBe('neutral')
  })

  it('reads the dashboard sources it guards', () => {
    expect(Object.keys(dashboardSources)).toEqual(
      expect.arrayContaining([
        '../views/DashboardPage.vue',
        '../components/dashboard/MonthBand.vue',
        '../components/budget/BudgetMonthBand.vue',
        '../components/budget/BudgetReviewBand.vue',
        '../components/budget/BudgetPlanningBand.vue',
        '../components/budget/BudgetEditBar.vue',
        '../components/budget/BudgetCategoryRow.vue',
        '../components/budget/MonthsVsBudgetChart.vue',
        '../components/budget/BudgetProjectsLine.vue',
        '../components/budget/BudgetAmortizedLine.vue',
        '../components/budget/BudgetTableControls.vue',
        '../components/budget/MonthlyExpensesChart.vue',
        '../components/budget/BudgetMonthlyMatrix.vue',
        '../components/budget/BudgetPlanHeader.vue',
        '../components/budget/BudgetPlansHistoryModal.vue',
        '../components/budget/SparklineChart.vue',
        '../components/budget/wizard/PlanStepEnvelopes.vue',
        '../views/BudgetPage.vue',
      ])
    )
  })

  it.each(Object.entries(dashboardSources))(
    'keeps red, green and the old KPI borders off the figures in %s',
    (_path, source) => {
      expect(source).not.toMatch(
        /\b(?:text|bg|border|fill|stroke)-(?:red|green|emerald)-\d/
      )
      expect(source).not.toMatch(/\bborder-l-4\b/)
      // red-500, green-500, emerald-500: no hex way around the rule.
      expect(source.toLowerCase()).not.toMatch(/#(?:ef4444|22c55e|10b981)\b/)
    }
  )
})
