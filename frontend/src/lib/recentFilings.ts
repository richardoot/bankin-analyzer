/**
 * The last places operations were filed under, most recent first, so that a
 * run of similar lines costs one tap each. Ids only, kept in this browser: a
 * category or subcategory that no longer exists (or belongs to another
 * account) is simply not found when the list is drawn.
 */
export interface Filing {
  categoryId: string
  subcategoryId: string | null
}

const STORAGE_KEY = 'recent-filings'
const KEPT = 12

export function recentFilings(): Filing[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved.filter(
      (f): f is Filing =>
        typeof (f as Filing | null)?.categoryId === 'string' &&
        ((f as Filing).subcategoryId === null ||
          typeof (f as Filing).subcategoryId === 'string')
    )
  } catch {
    return []
  }
}

export function rememberFiling(filing: Filing): Filing[] {
  const next = [
    filing,
    ...recentFilings().filter(
      f =>
        f.categoryId !== filing.categoryId ||
        f.subcategoryId !== filing.subcategoryId
    ),
  ].slice(0, KEPT)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Storage full or refused: a shortcut lost, nothing else.
  }
  return next
}
