import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import TagAttachModal from './TagAttachModal.vue'
import { api } from '@/lib/api'
import type { TransactionDto, TransactionQueryParams } from '@/lib/api'

const norm = (text: string) => text.replace(/\s+/g, ' ')

const TAG = {
  id: 'tag-1',
  name: 'Rome 2026',
  isExceptional: true,
  eventStartDate: '2026-12-05',
  eventEndDate: '2026-12-09',
}

function tx(
  id: string,
  day: string,
  extra: Partial<TransactionDto> = {}
): TransactionDto {
  return {
    id,
    date: `${day}T00:00:00.000Z`,
    description: id,
    amount: -10,
    type: 'EXPENSE',
    accountId: 'a',
    account: 'Courant',
    isPointed: false,
    createdAt: `${day}T00:00:00.000Z`,
    ...extra,
  }
}

const carried = (id: string, name: string) => ({
  tags: [{ id, name, color: null, icon: null }],
})

const WINDOW_ROWS = [
  tx('pizzeria', '2026-12-06', { amount: -30 }),
  tx('musee', '2026-12-09', { amount: -12.5 }),
  tx('loyer', '2026-12-05', { amount: -800 }),
  tx('canape', '2026-12-07', { amortizationMonths: 48 }),
  tx('cadeau', '2026-12-07', carried('tag-2', 'Noël')),
  tx('deja', '2026-12-07', carried('tag-1', 'Rome 2026')),
  tx('taxi', '2026-12-04', { amount: -40 }),
]

function page(data: TransactionDto[]) {
  return {
    data,
    meta: {
      total: data.length,
      page: 1,
      limit: 100,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  }
}

async function mountModal(props: Partial<{ preselect: boolean }> = {}) {
  const wrapper = mount(TagAttachModal, {
    props: { open: true, tag: TAG, preselect: true, ...props },
    global: { stubs: { Teleport: true } },
  })
  await flushPromises()
  return wrapper
}
type Modal = Awaited<ReturnType<typeof mountModal>>

const ticked = (wrapper: Modal): string[] =>
  wrapper
    .findAll<HTMLInputElement>('input[type="checkbox"]')
    .filter(box => box.element.checked)
    .map(box => box.attributes('data-testid')?.replace('tag-attach-row-', ''))
    .map(String)

const summary = (wrapper: Modal) =>
  norm(wrapper.get('[data-testid="tag-attach-summary"]').text())

describe('TagAttachModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api, 'getTransactions').mockImplementation(
      (params?: TransactionQueryParams) => {
        const rows = params?.search
          ? [tx('train', '2026-10-01', { amount: -100 })]
          : WINDOW_ROWS
        return Promise.resolve(
          page(
            params?.rhythm === 'COMMITTED'
              ? rows.filter(row => row.id === 'loyer')
              : rows
          )
        )
      }
    )
  })

  it('proposes what was spent during the event, two days around it listed', async () => {
    const wrapper = await mountModal()

    expect(api.getTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: '2026-12-03',
        endDate: '2026-12-11',
        type: 'EXPENSE',
      })
    )
    // Not the rent, not the smoothed sofa, not another tag's, not the taxi
    // of the day before.
    expect(ticked(wrapper)).toEqual(['pizzeria', 'musee'])
    expect(summary(wrapper)).toBe('2 opérations · 42,50 €')
    expect(
      wrapper.get('[data-testid="tag-attach-group-around"]').text()
    ).toContain('taxi')
    // Already attached: not offered again.
    expect(wrapper.find('[data-testid="tag-attach-row-deja"]').exists()).toBe(
      false
    )
    expect(
      wrapper
        .get('[data-testid="tag-attach-row-canape"]')
        .attributes('disabled')
    ).toBeDefined()
    expect(wrapper.text()).toContain('charge fixe')
  })

  it('ticks nothing once the event holds operations', async () => {
    const wrapper = await mountModal({ preselect: false })
    expect(ticked(wrapper)).toEqual([])
    expect(
      wrapper.get('[data-testid="tag-attach-confirm"]').attributes('disabled')
    ).toBeDefined()
  })

  it('ticks a whole group but what cannot be attached', async () => {
    const wrapper = await mountModal({ preselect: false })
    await wrapper.get('[data-testid="tag-attach-all-during"]').trigger('click')
    expect(ticked(wrapper)).toEqual(['pizzeria', 'musee', 'loyer', 'cadeau'])
  })

  it('keeps the ticks through a search and attaches everything at once', async () => {
    const attach = vi
      .spyOn(api, 'attachTagToTransactions')
      .mockResolvedValue({ attached: 3 })
    const wrapper = await mountModal()

    await wrapper.get('[data-testid="tag-attach-search"]').setValue('train')
    await vi.waitFor(() => wrapper.get('[data-testid="tag-attach-row-train"]'))
    await wrapper.get('[data-testid="tag-attach-row-train"]').trigger('change')
    expect(summary(wrapper)).toBe('3 opérations · 142,50 €')

    await wrapper.get('[data-testid="tag-attach-confirm"]').trigger('click')
    await flushPromises()
    expect(attach).toHaveBeenCalledWith('tag-1', ['pizzeria', 'musee', 'train'])
    expect(wrapper.emitted('attached')).toEqual([[3]])
  })

  it('keeps the ticks when the server refuses, and says why', async () => {
    vi.spyOn(api, 'attachTagToTransactions').mockRejectedValue(
      new Error('Refusé')
    )
    const wrapper = await mountModal()
    await wrapper.get('[data-testid="tag-attach-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="tag-attach-error"]').text()).toBe(
      'Refusé'
    )
    expect(ticked(wrapper)).toEqual(['pizzeria', 'musee'])
    expect(wrapper.emitted('attached')).toBeUndefined()
  })

  it('still makes its proposal after a failed load is retried', async () => {
    vi.mocked(api.getTransactions).mockRejectedValueOnce(
      new Error('Hors ligne')
    )
    const wrapper = await mountModal()
    expect(wrapper.text()).toContain('Hors ligne')

    await wrapper.get('[data-testid="tag-attach-retry"]').trigger('click')
    await flushPromises()
    expect(ticked(wrapper)).toEqual(['pizzeria', 'musee'])
  })
})
