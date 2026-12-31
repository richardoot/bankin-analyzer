import { parseDecimal } from '@/lib/formatters'

/** What an amount field says when it cannot read what was typed. */
export const AMOUNT_ERROR = 'Montant illisible'

/** The look of a field holding something that is not an amount. */
export const AMOUNT_ERROR_FIELD =
  'border-red-500 bg-white dark:border-red-500 dark:bg-slate-900'

/** The text that says it: an input error, red as errors are — not a figure. */
export const AMOUNT_ERROR_TEXT = 'text-red-600 dark:text-red-400'

export type TypedAmount =
  { valid: true; amount: number | null } | { valid: false }

/** « 1 200 », « 12,5 € » → the amount; empty → null; below zero, invalid. */
export function readAmountInput(raw: string): TypedAmount {
  const cleaned = raw.replace('€', '').trim()
  if (cleaned === '') return { valid: true, amount: null }
  const value = parseDecimal(cleaned)
  if (!Number.isFinite(value) || value < 0) return { valid: false }
  return { valid: true, amount: Math.round(value * 100) / 100 }
}

/** The amount as it is typed: « 12,5 ». Empty when there is none. */
export function formatAmountInput(amount: number | null): string {
  return amount === null ? '' : String(amount).replace('.', ',')
}
