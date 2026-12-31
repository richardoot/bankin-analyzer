import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import SettlementDetailModal from './SettlementDetailModal.vue'
import type { SettlementDto } from '@/lib/api'

const settlement = (amountUsed: number): SettlementDto =>
  ({
    id: 's-1',
    personId: 'p-1',
    personName: 'Sophie',
    incomeTransactionId: 'inc',
    incomeTransactionDescription: 'VIR SOPHIE',
    incomeTransactionDate: '2026-12-23',
    incomeTransactionAmount: 200,
    amountUsed,
    note: null,
    createdAt: '2026-12-31T00:00:00.000Z',
    reimbursements: [
      {
        reimbursementId: 'r-1',
        transactionId: 'tx-1',
        transactionDescription: 'Gîte',
        transactionDate: '2026-12-10',
        expenseCategoryId: null,
        expenseCategoryName: null,
        originalAmount: 210,
        amountSettled: 210,
      },
    ],
  }) as SettlementDto

const mountDetail = (amountUsed: number) =>
  mount(SettlementDetailModal, {
    props: { isOpen: true, settlement: settlement(amountUsed) },
    global: { stubs: { Teleport: true, TransactionsLink: true } },
  })

describe('SettlementDetailModal', () => {
  it('explains a total above the money received: a shortfall was let go', () => {
    expect(
      mountDetail(200).get('[data-testid="settlement-forgiven"]').text()
    ).toMatch(/dont 10,00\s€ d'écart soldé sans versement/)
    expect(
      mountDetail(210).find('[data-testid="settlement-forgiven"]').exists()
    ).toBe(false)
  })

  it('offers to cancel the settlement', async () => {
    const wrapper = mountDetail(210)
    await wrapper
      .findAll('button')
      .find(b => b.text() === 'Annuler ce règlement')
      ?.trigger('click')
    expect(wrapper.emitted('delete')).toHaveLength(1)
  })
})
