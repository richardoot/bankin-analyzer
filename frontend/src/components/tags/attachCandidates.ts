import type { TransactionDto } from '@/lib/api'

/** A taxi to the airport the day before, a card debited the day after. */
export const WINDOW_MARGIN_DAYS = 2

/** A plain day moved by a number of days, without a time zone's help. */
export function shiftDay(day: string, days: number): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** One operation offered to the event, and what stands in its way. */
export interface AttachCandidate {
  tx: TransactionDto
  /** Dated within the event itself, not in the margin around it. */
  during: boolean
  /** A fixed charge: it goes out whether one is away or not. */
  fixed: boolean
  /** Smoothed over months, hence everyday life: the server refuses it. */
  blocked: boolean
}

export function toCandidates(
  rows: readonly TransactionDto[],
  tag: {
    id: string
    isExceptional: boolean
    eventStartDate: string | null
    eventEndDate: string | null
  },
  fixedIds: ReadonlySet<string>
): AttachCandidate[] {
  const start = tag.eventStartDate?.slice(0, 10)
  const end = tag.eventEndDate?.slice(0, 10)
  return rows
    .filter(
      tx => tx.type !== 'TRANSFER' && !tx.tags?.some(t => t.id === tag.id)
    )
    .map(tx => {
      const day = tx.date.slice(0, 10)
      return {
        tx,
        during: Boolean(start && end && day >= start && day <= end),
        fixed: fixedIds.has(tx.id) || tx.recurrence !== undefined,
        blocked: tag.isExceptional && Boolean(tx.amortizationMonths),
      }
    })
}

/**
 * Ticked before being asked, on an event still empty: what was spent during
 * the event, except fixed charges and what another tag already claims.
 */
export function isObvious(candidate: AttachCandidate): boolean {
  return (
    candidate.during &&
    !candidate.fixed &&
    !candidate.blocked &&
    candidate.tx.type === 'EXPENSE' &&
    (candidate.tx.tags ?? []).length === 0
  )
}
