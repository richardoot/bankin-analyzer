import type { CategorizedHistoryRow } from './category-rules'
import { isFilingKind } from './transaction-categorizer'

/** How far back a user's own filings are read. */
export const FILING_HISTORY_LIMIT = 3000

interface FiledRow {
  description: string
  type: string
  categoryId: string | null
  subcategoryId: string | null
}

interface NamedRow {
  id: string
  name: string
  catalogKey: string | null
}

/**
 * Turn filed transactions into evidence for filing the next one: named, with
 * their catalogue keys. A transfer is not evidence for filing a purchase, and
 * a filing under a category not listed says nothing.
 */
export function filingHistoryOf(
  rows: readonly FiledRow[],
  categories: readonly NamedRow[],
  subcategories: readonly NamedRow[]
): CategorizedHistoryRow[] {
  const categoryById = new Map(categories.map(c => [c.id, c]))
  const subcategoryById = new Map(subcategories.map(s => [s.id, s]))
  const history: CategorizedHistoryRow[] = []
  for (const row of rows) {
    const category = row.categoryId
      ? categoryById.get(row.categoryId)
      : undefined
    if (!category || !isFilingKind(row.type)) continue
    const subcategory = row.subcategoryId
      ? subcategoryById.get(row.subcategoryId)
      : undefined
    history.push({
      description: row.description,
      type: row.type,
      categoryId: category.id,
      categoryName: category.name,
      categoryKey: category.catalogKey,
      subcategoryId: row.subcategoryId,
      subcategoryName: subcategory?.name ?? null,
      subcategoryKey: subcategory?.catalogKey ?? null,
    })
  }
  return history
}
