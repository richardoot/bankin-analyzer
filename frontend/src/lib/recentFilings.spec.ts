import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recentFilings, rememberFiling } from './recentFilings'

describe('recentFilings', () => {
  let stored: string | null
  beforeEach(() => {
    stored = null
    vi.mocked(localStorage.getItem).mockImplementation(() => stored)
    vi.mocked(localStorage.setItem).mockImplementation((_key, value) => {
      stored = value
    })
  })

  it('puts the last filing first, once', () => {
    rememberFiling({ categoryId: 'a', subcategoryId: null })
    rememberFiling({ categoryId: 'b', subcategoryId: 'b1' })
    rememberFiling({ categoryId: 'a', subcategoryId: null })
    expect(recentFilings()).toEqual([
      { categoryId: 'a', subcategoryId: null },
      { categoryId: 'b', subcategoryId: 'b1' },
    ])
  })

  it('answers nothing for a broken or foreign value', () => {
    stored = '{oops'
    expect(recentFilings()).toEqual([])
    stored = '[1, null, {"categoryId": 3}]'
    expect(recentFilings()).toEqual([])
  })
})
