import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import SettlementHistorySection from './SettlementHistorySection.vue'
import type { SettlementDto } from '@/lib/api'

function settlement(count: number): SettlementDto {
  return {
    id: 'set-1',
    personId: 'p-1',
    personName: 'Julien',
    amountUsed: 52.5,
    createdAt: '2026-12-30T10:00:00.000Z',
    incomeTransactionDescription: 'Virement Julien',
    incomeTransactionDate: '2026-04-20',
    reimbursements: Array.from({ length: count }, (_, i) => ({
      id: `r-${i}`,
      expenseCategoryName: 'Restaurants et bars',
    })),
  } as unknown as SettlementDto
}

function countsFor(count: number): string {
  return mount(SettlementHistorySection, {
    props: { settlements: [settlement(count)], isLoading: false },
    global: { stubs: { TransactionsLink: true } },
  })
    .text()
    .replace(/\s+/g, ' ')
}

describe('SettlementHistorySection', () => {
  it('counts the debts a settlement closed in plain French, in both layouts', () => {
    // The phone layout wraps the count in parentheses, the desk one does not.
    expect(countsFor(1)).toContain('(1 remboursement)')
    expect(countsFor(1)).not.toContain('remboursements')
    expect(countsFor(2)).toContain('(2 remboursements)')
    expect(countsFor(2)).not.toContain('(s)')
  })
})
