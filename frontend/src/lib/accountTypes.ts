import type { AccountType } from '@/lib/api'

/** The three kinds of account, as they are offered wherever one is chosen. */
export const ACCOUNT_TYPES: {
  value: AccountType
  label: string
  hint: string
}[] = [
  { value: 'STANDARD', label: 'Courant', hint: 'Montants pris tels quels' },
  {
    value: 'JOINT',
    label: 'Joint',
    hint: 'Montants divisés (÷2 par défaut)',
  },
  {
    value: 'INVESTMENT',
    label: 'Investissement',
    hint: 'Exclu du budget par défaut',
  },
]
