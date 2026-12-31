/**
 * The choices made in the migration assistant and not applied yet.
 *
 * Deciding where a line goes often means opening its transactions first:
 * the page is left, and the choices must be there on the way back. They
 * live in the tab's session storage, one entry per legacy category, and go
 * once the category is migrated or its choices are back to the suggestions.
 */
export interface SavedLine {
  choice: string
  customName: string
  tagId: string | null
}

/** By line: the legacy subcategory's id, `none` for the category's own rows. */
export type SavedLines = Record<string, SavedLine>

const KEY = 'bankin-analyzer-legacy-migration-drafts'

export function lineKey(sourceSubcategoryId: string | null): string {
  return sourceSubcategoryId ?? 'none'
}

export function readSavedDrafts(): Record<string, SavedLines> {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, SavedLines>)
      : {}
  } catch {
    return {}
  }
}

/** Every choice at once: the account they were made for is gone. */
export function forgetDrafts(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // storage refused: nothing was kept
  }
}

/** `null` forgets the category. A storage that refuses costs only the memory. */
export function saveDraft(categoryId: string, lines: SavedLines | null): void {
  const all = readSavedDrafts()
  if (lines) all[categoryId] = lines
  else delete all[categoryId]
  try {
    sessionStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // private mode, quota: the choices still live on the page
  }
}
