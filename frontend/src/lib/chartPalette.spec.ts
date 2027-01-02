import { describe, it, expect } from 'vitest'
import {
  assignCategoryColors,
  CATEGORY_RAMP,
  OTHERS_COLOR_DARK,
  OTHERS_COLOR_LIGHT,
} from './chartPalette'

describe('assignCategoryColors', () => {
  it('hands the ramp out by descending value, the rest muted', () => {
    const colors = assignCategoryColors(
      ['Petit', 'Grand', 'Moyen', 'Minuscule'],
      [10, 100, 50, 1],
      2,
      false
    )
    expect(colors.get('Grand')).toBe(CATEGORY_RAMP.light[0])
    expect(colors.get('Moyen')).toBe(CATEGORY_RAMP.light[1])
    expect(colors.get('Petit')).toBe(OTHERS_COLOR_LIGHT)
    expect(colors.get('Minuscule')).toBe(OTHERS_COLOR_LIGHT)
  })

  it('caps nothing with topN 0 and keeps ties in their incoming order', () => {
    const colors = assignCategoryColors(['A', 'B', 'C'], [5, 5, 5], 0, true)
    expect([colors.get('A'), colors.get('B'), colors.get('C')]).toEqual([
      CATEGORY_RAMP.dark[0],
      CATEGORY_RAMP.dark[1],
      CATEGORY_RAMP.dark[2],
    ])
  })

  it('mutes « Autres » in the dark tone on a dark theme', () => {
    const colors = assignCategoryColors(['A', 'B'], [2, 1], 1, true)
    expect(colors.get('B')).toBe(OTHERS_COLOR_DARK)
  })

  it('stays on the last tone past the end of the ramp', () => {
    const labels = Array.from({ length: 9 }, (_, i) => `L${i}`)
    const colors = assignCategoryColors(
      labels,
      labels.map((_, i) => 100 - i),
      0,
      false
    )
    expect(colors.get('L8')).toBe(CATEGORY_RAMP.light.at(-1))
  })
})
