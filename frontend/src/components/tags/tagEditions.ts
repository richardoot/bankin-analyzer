import type { TagFamilyAnalysisTagDto } from '@/lib/api'

/** « Trail des Crêtes 2026 » → « trail des crêtes »: the event, any year. */
function eventName(name: string): string {
  return name
    .trim()
    .replace(/(^|\D)\d{4}$/, '$1')
    .trim()
    .toLowerCase()
}

/**
 * The event's last edition before this one, among its family's: the same
 * name but for its year. A family holds different events too (two trips are
 * not two editions of one), so the name decides, as « Nouvelle édition »
 * writes it.
 */
export function previousEdition(
  tag: { id: string; name: string; eventStartDate: string | null },
  family: readonly TagFamilyAnalysisTagDto[]
): TagFamilyAnalysisTagDto | null {
  const start = tag.eventStartDate?.slice(0, 10)
  const name = eventName(tag.name)
  if (!start || !name) return null
  const before = family.filter(
    other =>
      other.id !== tag.id &&
      other.eventStartDate !== null &&
      other.eventStartDate.slice(0, 10) < start &&
      eventName(other.name) === name
  )
  return before.reduce<TagFamilyAnalysisTagDto | null>(
    (latest, other) =>
      latest === null ||
      (other.eventStartDate ?? '') > (latest.eventStartDate ?? '')
        ? other
        : latest,
    null
  )
}
