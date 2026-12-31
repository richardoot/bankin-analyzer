import type { TransactionDto, TransactionQueryParams } from '@/lib/api'
import { NO_CATEGORY } from '@/lib/transactionsLink'

/**
 * The row after an edit was saved.
 *
 * `PATCH /transactions/:id` answers with the transaction alone: its tags, its
 * settlements and its recurrence are not in the answer, which does not mean
 * they are gone. Replacing the row by the answer made a pointed line lose its
 * tags until the next reload. The category's name is the one key the server
 * leaves out on purpose (an unfiled row has none), so it is taken as said.
 */
export function mergeSaved(
  current: TransactionDto,
  saved: TransactionDto
): TransactionDto {
  return { ...current, ...saved, categoryName: saved.categoryName }
}

/** Whether a filed id passes a filter that may ask for « none ». */
function passes(
  id: string | null | undefined,
  wanted: string | undefined
): boolean {
  if (!wanted) return true
  return wanted === NO_CATEGORY ? !id : id === wanted
}

/**
 * Whether an edited row would still be listed under these filters.
 *
 * Only what a row can be edited on from the list is read again: its category
 * (and the type that follows it), its pointing, its tags, its smoothing. The
 * other filters cannot have changed their mind about it. Nature, rhythm and
 * events depend on the catalogue and on the tags' own settings: the server
 * alone answers for them, at the next load.
 */
export function stillMatches(
  tx: TransactionDto,
  filters: TransactionQueryParams
): boolean {
  if (filters.alsoIds?.includes(tx.id)) return true
  if (filters.type && tx.type !== filters.type) return false
  if (!passes(tx.categoryId, filters.categoryId)) return false
  if (!passes(tx.subcategoryId, filters.subcategoryId)) return false
  if (
    filters.categoryIds &&
    !filters.categoryIds.some(id => passes(tx.categoryId, id))
  )
    return false
  if (filters.isPointed !== undefined && tx.isPointed !== filters.isPointed)
    return false
  if (filters.tagId && !(tx.tags ?? []).some(t => t.id === filters.tagId))
    return false
  if (filters.amortized && !tx.amortizationMonths) return false
  return true
}
