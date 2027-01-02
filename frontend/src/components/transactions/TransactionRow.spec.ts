import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { nextTick } from 'vue'
import TransactionRow from './TransactionRow.vue'
import type { ReimbursementDto, TransactionDto } from '@/lib/api'
import { nth } from '@/test/nth'

// The links to the Transactions page need a router behind RouterLink.
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: { template: '<div />' } },
    { path: '/transactions', component: { template: '<div />' } },
  ],
})

const tx = (overrides: Partial<TransactionDto> = {}): TransactionDto =>
  ({
    id: 'tx-1',
    date: '2026-09-01T00:00:00.000Z',
    description: 'Carrefour',
    amount: -42.5,
    type: 'EXPENSE',
    accountId: 'acc-1',
    account: 'Compte courant',
    subcategory: null,
    note: null,
    isPointed: false,
    categoryId: 'cat-1',
    categoryName: 'Alimentation',
    categoryIcon: null,
    subcategoryId: null,
    subcategoryName: null,
    createdAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  }) as TransactionDto

const reimb = (overrides: Partial<ReimbursementDto>): ReimbursementDto =>
  ({
    id: 'r-1',
    transactionId: 'tx-1',
    personId: 'p-1',
    personName: 'Marie',
    amount: 10,
    amountReceived: 0,
    status: 'PENDING',
    settlementIds: [],
    incomeTransactionIds: [],
    ...overrides,
  }) as ReimbursementDto

function mountRow(
  props: Record<string, unknown> = {},
  options: { attachTo?: Element } = {}
) {
  return mount(TransactionRow, {
    global: { plugins: [router] },
    props: {
      transaction: tx(),
      reimbursements: [],
      remainingAmount: 42.5,
      allTags: [],
      ...props,
    },
    ...options,
  })
}

describe('TransactionRow', () => {
  describe('a line of a subscription', () => {
    const recurrence = {
      status: 'ACTIVE' as const,
      period: 'MONTHLY' as const,
      merchantKey: 'com netflix',
      amountBucket: 15,
      label: 'CB Netflix.com',
      name: 'Netflix',
      linked: false,
    }

    it('reads apart: an edge, a badge naming its rhythm, no offer to mark it again', async () => {
      const wrapper = mountRow({ transaction: tx({ recurrence }) })

      expect(wrapper.attributes('data-recurring')).toBe('true')
      expect(wrapper.classes()).toContain('border-l-gray-900')
      const badge = wrapper.find('[data-testid="recurrence-badge"]')
      expect(badge.text()).toBe('Netflix · mensuel')
      expect(wrapper.find('[data-testid="unlink-recurrence"]').exists()).toBe(
        false
      )
      expect(wrapper.find('[data-testid="mark-recurring"]').exists()).toBe(
        false
      )
      // Its slot stays reserved, so « Assigner » lines up with the other rows.
      expect(
        wrapper.find('[data-testid="mark-recurring-placeholder"]').exists()
      ).toBe(true)

      await badge.trigger('click')
      expect(wrapper.emitted('show-recurrence')).toHaveLength(1)
    })

    it('says when the subscription has ended', () => {
      const wrapper = mountRow({
        transaction: tx({
          recurrence: { ...recurrence, status: 'STOPPED', period: 'YEARLY' },
        }),
      })

      expect(wrapper.classes()).toContain('border-l-gray-300')
      expect(wrapper.find('[data-testid="recurrence-badge"]').text()).toMatch(
        /^Netflix · annuel\s+· terminé$/
      )
    })

    it('offers to detach a line the user attached by hand', async () => {
      const wrapper = mountRow({
        transaction: tx({ recurrence: { ...recurrence, linked: true } }),
      })

      const detach = wrapper.find('[data-testid="unlink-recurrence"]')
      expect(detach.attributes('aria-label')).toBe('Détacher de Netflix')
      await detach.trigger('click')
      expect(wrapper.emitted('unlink-recurrence')).toHaveLength(1)
    })

    it('leaves an ordinary line as it was', () => {
      const wrapper = mountRow()

      expect(wrapper.attributes('data-recurring')).toBeUndefined()
      expect(wrapper.classes()).toContain('border-l-transparent')
      expect(wrapper.find('[data-testid="recurrence-badge"]').exists()).toBe(
        false
      )
    })
  })

  it('greys a transfer amount in both layouts, apart from spending and earning', () => {
    const amounts = (wrapper: ReturnType<typeof mountRow>) =>
      wrapper.findAll('span').filter(s => /^-42,50\s€$/.test(s.text()))

    const transfer = amounts(
      mountRow({ transaction: tx({ type: 'TRANSFER' }) })
    )
    expect(transfer).toHaveLength(2)
    for (const s of transfer) {
      expect(s.classes()).toContain('text-gray-500')
      expect(s.classes()).not.toContain('text-gray-900')
    }

    for (const s of amounts(mountRow())) {
      expect(s.classes()).toContain('text-gray-900')
    }
  })

  it('paints a transfer category grey in both layouts, never red or green', () => {
    const wrapper = mountRow({ transaction: tx({ type: 'TRANSFER' }) })
    const category = wrapper
      .findAll('button')
      .filter(b => b.text().includes('Alimentation'))
      .filter(b => b.classes().some(c => c.startsWith('bg-')))
    const icon = wrapper.find('button.rounded-xl')

    for (const el of [...category, icon]) {
      expect(el.classes()).toContain('bg-gray-100')
      // Grey like its amount, yet not the faded grey of « Sans catégorie ».
      expect(el.classes()).not.toContain('text-gray-500')
      expect(el.classes().some(c => /^(bg|text)-(red|green)-/.test(c))).toBe(
        false
      )
    }
    expect(category).toHaveLength(1)
  })

  it('offers to follow an expense as a subscription', async () => {
    const wrapper = mountRow()

    await wrapper.find('[data-testid="mark-recurring"]').trigger('click')

    expect(wrapper.emitted('mark-recurring')).toHaveLength(1)
  })

  it('does not offer it on an income, nor while selecting', () => {
    expect(
      mountRow({ transaction: tx({ type: 'INCOME', amount: 100 }) })
        .find('[data-testid="mark-recurring"]')
        .exists()
    ).toBe(false)
    expect(
      mountRow({ selectionMode: true })
        .find('[data-testid="mark-recurring"]')
        .exists()
    ).toBe(false)
  })

  it('renders each datum once per layout, from a single source', () => {
    const wrapper = mountRow()
    // Description and amount appear in both arrangements of the same row.
    expect(wrapper.text()).toContain('Carrefour')
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(0)
  })

  it('initializes the note draft from the stored note when editing opens', async () => {
    const wrapper = mountRow({
      transaction: tx({ note: 'déjà là' }),
    })
    await wrapper.setProps({ isEditingNote: true })

    const input = wrapper.find<HTMLInputElement>('input[type="text"]')
    expect(input.element.value).toBe('déjà là')
  })

  it('emits save-note with the edited draft, not the stored note', async () => {
    const wrapper = mountRow({ transaction: tx({ note: 'avant' }) })
    await wrapper.setProps({ isEditingNote: true })

    await wrapper.find('input[type="text"]').setValue('après')
    await wrapper.find('button[title="Sauvegarder"]').trigger('click')

    expect(wrapper.emitted('save-note')).toEqual([['après']])
  })

  it('gives the reimbursement pill its own line on a phone, the category stays', () => {
    const metaClasses = (reimbursements: ReimbursementDto[]) =>
      mountRow({ reimbursements }).get('[data-testid="row-meta"]').classes()

    expect(metaClasses([reimb({ id: 'r-1', amount: 10 })])).toEqual(
      expect.arrayContaining(['flex-wrap', 'sm:flex-nowrap'])
    )
    expect(metaClasses([])).not.toContain('flex-wrap')
  })

  it('summarizes reimbursements: pending total, or « Remboursé » when all completed', async () => {
    const wrapper = mountRow({
      reimbursements: [
        reimb({ id: 'r-1', amount: 10 }),
        reimb({ id: 'r-2', amount: 5 }),
      ],
    })
    expect(wrapper.text()).toContain('en attente')

    await wrapper.setProps({
      reimbursements: [
        reimb({ id: 'r-1', amount: 10, status: 'COMPLETED' }),
        reimb({ id: 'r-2', amount: 5, status: 'COMPLETED' }),
      ],
    })
    expect(wrapper.text()).toContain('Remboursé')
  })

  it('counts only what is still owed as « en attente »', () => {
    const wrapper = mountRow({
      reimbursements: [
        reimb({
          id: 'r-1',
          amount: 30,
          amountRemaining: 0,
          status: 'COMPLETED',
        }),
        reimb({ id: 'r-2', amount: 30, amountRemaining: 12 }),
      ],
    })
    expect(wrapper.get('[data-testid="row-meta"]').text()).toMatch(
      /12[.,]00\s€\s*en attente/
    )
  })

  it('relays « Régler » from the table list and the expanded card list', async () => {
    const debt = reimb({ id: 'r-open', amountRemaining: 10 })
    const wrapper = mountRow({ reimbursements: [debt] })

    // The table list (lg and up) is always rendered.
    const table = wrapper.findAll('[data-testid="reimbursement-settle-r-open"]')
    expect(table).toHaveLength(1)
    await nth(table, 0).trigger('click')
    expect(wrapper.emitted('settle')).toEqual([[debt]])

    // The card (< lg) shows its list once expanded.
    await wrapper.setProps({ reimbursementsExpanded: true })
    const both = wrapper.findAll('[data-testid="reimbursement-settle-r-open"]')
    expect(both).toHaveLength(2)
    await nth(both, 0).trigger('click')
    expect(wrapper.emitted('settle')).toEqual([[debt], [debt]])
  })

  it('shows the selection checkbox instead of the category icon in selection mode', async () => {
    const wrapper = mountRow({ selectionMode: true, selected: true })
    const boxes = wrapper.findAll('input[type="checkbox"]')
    // One per layout arrangement, both driven by the same `selected` prop.
    expect(boxes.length).toBe(2)
    for (const box of boxes) {
      expect((box.element as HTMLInputElement).checked).toBe(true)
    }
  })

  it('routes actions as events, never calling anything itself', async () => {
    const wrapper = mountRow()
    await wrapper.find('button[title="Pointer"]').trigger('click')
    expect(wrapper.emitted('toggle-pointed')).toHaveLength(1)
  })

  it.each(['row-card', 'row-grid'])(
    'draws an empty circle to tick, then a check, in %s',
    layout => {
      const toggle = (isPointed: boolean) =>
        mountRow({ transaction: { ...tx(), isPointed } })
          .get(`[data-testid="${layout}"]`)
          .get(`button[title="${isPointed ? 'Dépointer' : 'Pointer'}"]`)
      const mark = '[data-testid="row-unpointed-mark"]'

      expect(toggle(false).find(mark).exists()).toBe(true)
      // The circle fills the button, as the disc of a pointed line does.
      expect(toggle(false).get(mark).classes()).toEqual(
        expect.arrayContaining(['h-full', 'w-full', 'rounded-full'])
      )
      expect(toggle(true).classes()).toContain('rounded-full')
      expect(toggle(false).find('svg').exists()).toBe(false)
      expect(toggle(true).find(mark).exists()).toBe(false)
      expect(toggle(true).find('svg').exists()).toBe(true)
    }
  )

  describe('the tappable card (below lg)', () => {
    it('opens the filing dialog from a tap on its quiet area, not from a tap on a control', async () => {
      const wrapper = mountRow()
      const card = wrapper.get('[data-testid="row-card"]')

      await card.trigger('click')
      expect(wrapper.emitted('open-category')).toHaveLength(1)

      await card.get('button[title="Pointer"]').trigger('click')
      expect(wrapper.emitted('toggle-pointed')).toHaveLength(1)
      expect(wrapper.emitted('open-category')).toHaveLength(1)
    })

    it('ticks the line instead while selecting, with no « … » menu', async () => {
      const wrapper = mountRow({ selectionMode: true })
      expect(wrapper.find('[data-testid="row-menu"]').exists()).toBe(false)

      await wrapper.get('[data-testid="row-card"]').trigger('click')
      expect(wrapper.emitted('toggle-select')).toHaveLength(1)
      expect(wrapper.emitted('open-category')).toBeUndefined()

      await wrapper.get('[data-testid="row-grid"]').trigger('click')
      expect(wrapper.emitted('toggle-select')).toHaveLength(2)
    })

    it('does not open anything from a tap while the note is being edited', async () => {
      const wrapper = mountRow({ isEditingNote: true })
      await wrapper.get('[data-testid="row-card"]').trigger('click')
      expect(wrapper.emitted('open-category')).toBeUndefined()
    })

    it('names the truncated texts in full through title', () => {
      const wrapper = mountRow({
        transaction: tx({
          description: 'Carrefour Market Paris 15',
          note: 'une note assez longue',
        }),
      })
      expect(
        wrapper.findAll('[title="Carrefour Market Paris 15"]')
      ).toHaveLength(2)
      expect(wrapper.find('[title="une note assez longue"]').exists()).toBe(
        true
      )
    })
  })

  describe('the « … » menu', () => {
    const openMenu = async (wrapper: ReturnType<typeof mountRow>) => {
      await wrapper
        .get('[data-testid="row-menu"] button[aria-haspopup="menu"]')
        .trigger('click')
      await nextTick()
      return wrapper.findAll('[role="menuitem"]').map(i => i.text())
    }

    it('lists what an expense can do, and routes each item', async () => {
      const wrapper = mountRow({}, { attachTo: document.body })
      expect(await openMenu(wrapper)).toEqual([
        'Modifier la catégorie',
        'Ajouter une note',
        'Ajouter un remboursement',
        'Ajouter une étiquette',
        'Étaler sur plusieurs mois…',
        'Suivre comme abonnement',
      ])

      await wrapper.get('[data-testid="row-menu-note"]').trigger('click')
      expect(wrapper.emitted('start-note')).toHaveLength(1)
      await openMenu(wrapper)
      await wrapper
        .get('[data-testid="row-menu-reimbursement"]')
        .trigger('click')
      expect(wrapper.emitted('open-reimbursement')).toHaveLength(1)
      await openMenu(wrapper)
      await wrapper.get('[data-testid="row-menu-recurring"]').trigger('click')
      expect(wrapper.emitted('mark-recurring')).toHaveLength(1)
      await openMenu(wrapper)
      await wrapper.get('[data-testid="row-menu-category"]').trigger('click')
      expect(wrapper.emitted('open-category')).toHaveLength(1)
      wrapper.unmount()
    })

    it('opens the tag picker where the tags are, and Escape returns to the menu', async () => {
      const wrapper = mountRow({}, { attachTo: document.body })
      await openMenu(wrapper)
      await wrapper.get('[data-testid="row-menu-tag"]').trigger('click')
      await nextTick()

      const search = wrapper.find(
        'input[aria-label="Rechercher ou créer une étiquette"]'
      )
      expect(search.exists()).toBe(true)
      expect(
        wrapper.get('[data-testid="row-tags"]').find('input').exists()
      ).toBe(true)

      await search.trigger('keydown', { key: 'Escape' })
      expect(
        wrapper
          .find('input[aria-label="Rechercher ou créer une étiquette"]')
          .exists()
      ).toBe(false)
      expect(document.activeElement?.getAttribute('aria-label')).toBe(
        'Autres actions'
      )
      wrapper.unmount()
    })

    it('says « Modifier la note » once there is one, and offers nothing a line cannot do', async () => {
      const income = mountRow({
        transaction: tx({ type: 'INCOME', amount: 100, note: 'déjà là' }),
      })
      expect(await openMenu(income)).toEqual([
        'Modifier la catégorie',
        'Modifier la note',
        'Ajouter une étiquette',
      ])
      income.unmount()

      const linked = mountRow({
        transaction: tx({
          recurrence: {
            status: 'ACTIVE',
            period: 'MONTHLY',
            merchantKey: 'com netflix',
            amountBucket: 15,
            label: 'CB Netflix.com',
            name: 'Netflix',
            linked: true,
          },
        }),
      })
      const items = await openMenu(linked)
      expect(items).toContain("Détacher de l'abonnement")
      expect(items).not.toContain('Suivre comme abonnement')
      await linked.get('[data-testid="row-menu-unlink"]').trigger('click')
      expect(linked.emitted('unlink-recurrence')).toHaveLength(1)
      linked.unmount()
    })
  })

  describe('the table row (lg and up)', () => {
    it('keeps its secondary affordances for hover and focus alike, never hover alone', () => {
      const wrapper = mountRow()
      const follow = wrapper.get('[data-testid="mark-recurring"]')
      const tagTrigger = wrapper.get(
        '[data-testid="row-grid"] button[aria-label="Ajouter une étiquette"]'
      )
      const notePlaceholder = wrapper
        .get('[data-testid="row-grid"] button[title="Ajouter une note"]')
        .get('span')

      for (const el of [follow, tagTrigger, notePlaceholder]) {
        expect(el.classes()).toContain('opacity-0')
        expect(el.classes()).toContain('group-hover:opacity-100')
        expect(el.classes()).toContain('group-focus-within:opacity-100')
      }
      expect(wrapper.classes()).toContain('group')
      // The placeholder reads at a usable contrast, not gray-300.
      expect(notePlaceholder.classes()).not.toContain('text-gray-300')
    })

    it('only takes a tags line when there is something on it', async () => {
      const wrapper = mountRow()
      expect(wrapper.get('[data-testid="row-tags"]').classes()).not.toContain(
        'mt-1.5'
      )
      await wrapper.setProps({
        transaction: tx({
          tags: [{ id: 't-1', name: 'Vacances', color: '#f00', icon: null }],
        }),
      })
      const line = wrapper.get('[data-testid="row-tags"]')
      expect(line.classes()).toContain('mt-1.5')
      expect(line.text()).toContain('Vacances')
      // 12px, not the 10px of before.
      expect(line.find('span.rounded-full').classes()).toContain('text-xs')
    })
  })

  describe('an income with settlements', () => {
    it('gives its links the empty slots, so they stay within the column', () => {
      const wrapper = mountRow({
        transaction: tx({
          type: 'INCOME',
          amount: 49.69,
          settlements: [
            {
              id: 's-1',
              personId: 'p-1',
              personName: 'BoursoBank',
              amountUsed: 49.69,
            },
          ],
        }),
      })

      expect(wrapper.text()).toContain('BoursoBank')
      expect(
        wrapper.find('[data-testid="mark-recurring-placeholder"]').exists()
      ).toBe(false)
      expect(
        wrapper.find('[data-testid="amortization-placeholder"]').exists()
      ).toBe(false)
    })

    it('keeps the slots on an income without one', () => {
      const wrapper = mountRow({
        transaction: tx({ type: 'INCOME', amount: 100 }),
      })

      expect(
        wrapper.find('[data-testid="mark-recurring-placeholder"]').exists()
      ).toBe(true)
      expect(
        wrapper.find('[data-testid="amortization-placeholder"]').exists()
      ).toBe(true)
    })
  })

  describe('settling from an income', () => {
    const match = {
      personId: 'p-thomas',
      personName: 'Thomas',
      amount: 52.5,
      description: 'Restaurant anniversaire',
    }
    const income = (overrides: Partial<TransactionDto> = {}) =>
      tx({
        type: 'INCOME',
        amount: 52.5,
        description: 'Virement Thomas resto',
        ...overrides,
      })
    const openMenu = async (wrapper: ReturnType<typeof mountRow>) => {
      await wrapper
        .get('[data-testid="row-menu"] button[aria-haspopup="menu"]')
        .trigger('click')
      await nextTick()
      return wrapper.findAll('[role="menuitem"]').map(i => i.text())
    }

    it('puts « Régler {personne} » in the main slot of the table, saying why', async () => {
      const wrapper = mountRow({
        transaction: income(),
        settleMatch: match,
        settleAny: true,
      })

      const button = wrapper
        .get('[data-testid="row-grid"]')
        .get('[data-testid="row-settle-match"]')
      expect(button.text()).toBe('Régler Thomas')
      expect(button.attributes('title')).toMatch(
        /^Ce revenu correspond au remboursement de Thomas \(Restaurant anniversaire, 52,50\s€\)$/
      )
      // The button takes the empty slots; the generic icon would open the
      // same modal and steal its room.
      expect(wrapper.find('[data-testid="row-settle-any"]').exists()).toBe(
        false
      )
      expect(
        wrapper.find('[data-testid="mark-recurring-placeholder"]').exists()
      ).toBe(false)
      expect(
        wrapper.find('[data-testid="amortization-placeholder"]').exists()
      ).toBe(false)
      await button.trigger('click')
      expect(wrapper.emitted('settle-match')).toHaveLength(1)
    })

    it("puts an amber pill in the card's metadata line", async () => {
      const wrapper = mountRow({
        transaction: income(),
        settleMatch: match,
        settleAny: true,
      })

      const pill = wrapper
        .get('[data-testid="row-card"]')
        .get('[data-testid="row-settle-match"]')
      expect(pill.text()).toMatch(/^Régler Thomas\s?· 52,50\s€$/)
      // The pill takes the category's room, as on the mock-up; the
      // category stays on the icon.
      expect(wrapper.get('[data-testid="row-card"]').text()).not.toContain(
        'Alimentation'
      )
      expect(pill.classes()).toContain('bg-debt-100')
      expect(pill.classes()).toContain('text-debt-700')
      // The 44px halo of the other pills.
      expect(pill.classes()).toContain('pointer-coarse:before:-inset-y-2.5')
      await pill.trigger('click')
      expect(wrapper.emitted('settle-match')).toHaveLength(1)
      // The pill is a control: the card does not open the filing dialog.
      expect(wrapper.emitted('open-category')).toBeUndefined()
    })

    it('reveals « Régler une dette avec ce revenu » beside the tag icon on hover', async () => {
      const wrapper = mountRow({ transaction: income(), settleAny: true })

      expect(wrapper.find('[data-testid="row-settle-match"]').exists()).toBe(
        false
      )
      const icon = wrapper.get('[data-testid="row-settle-any"]')
      expect(icon.attributes('aria-label')).toBe(
        'Régler une dette avec ce revenu'
      )
      expect(icon.classes()).toContain('group-hover:opacity-100')
      expect(icon.classes()).toContain('group-focus-within:opacity-100')
      await icon.trigger('click')
      expect(wrapper.emitted('settle-any')).toHaveLength(1)
    })

    it('offers it in the « … » menu instead of « Ajouter un remboursement »', async () => {
      const wrapper = mountRow(
        { transaction: income(), settleAny: true },
        { attachTo: document.body }
      )

      expect(await openMenu(wrapper)).toEqual([
        'Modifier la catégorie',
        'Ajouter une note',
        'Régler une dette avec ce revenu…',
        'Ajouter une étiquette',
      ])
      await wrapper.get('[data-testid="row-menu-settle"]').trigger('click')
      expect(wrapper.emitted('settle-any')).toHaveLength(1)
      wrapper.unmount()
    })

    it('keeps the settlement links alongside, while cash remains', () => {
      const wrapper = mountRow({
        transaction: income({
          amount: 100,
          settlements: [
            {
              id: 's-1',
              personId: 'p-j',
              personName: 'Julien',
              amountUsed: 40,
            },
          ],
        }),
        settleAny: true,
      })

      expect(wrapper.text()).toContain('Julien')
      expect(wrapper.find('[data-testid="row-settle-any"]').exists()).toBe(true)
    })

    it('offers nothing on an income with no cash left', async () => {
      const wrapper = mountRow({
        transaction: income({
          settlements: [
            {
              id: 's-1',
              personId: 'p-j',
              personName: 'Julien',
              amountUsed: 52.5,
            },
          ],
        }),
        settleMatch: match,
        settleAny: true,
      })

      expect(wrapper.find('[data-testid="row-settle-match"]').exists()).toBe(
        false
      )
      expect(wrapper.find('[data-testid="row-settle-any"]').exists()).toBe(
        false
      )
      expect(await openMenu(wrapper)).not.toContain(
        'Régler une dette avec ce revenu…'
      )
    })

    it('offers nothing on an expense', async () => {
      const wrapper = mountRow({ settleMatch: match, settleAny: true })

      expect(wrapper.find('[data-testid="row-settle-match"]').exists()).toBe(
        false
      )
      expect(wrapper.find('[data-testid="row-settle-any"]').exists()).toBe(
        false
      )
      expect(await openMenu(wrapper)).not.toContain(
        'Régler une dette avec ce revenu…'
      )
    })

    it('offers nothing when the page has no pending debt to offer', () => {
      const wrapper = mountRow({ transaction: income() })

      expect(wrapper.find('[data-testid="row-settle-match"]').exists()).toBe(
        false
      )
      expect(wrapper.find('[data-testid="row-settle-any"]').exists()).toBe(
        false
      )
    })
  })

  describe('a smoothed purchase', () => {
    it('says it in a badge that opens the smoothing dialog', async () => {
      const wrapper = mountRow({
        transaction: tx({ amount: -1300, amortizationMonths: 24 }),
      })

      const badge = wrapper.get('[data-testid="amortization-badge"]')
      expect(badge.text()).toContain('Lissé · 24 mois')
      await badge.trigger('click')

      expect(wrapper.emitted('open-amortization')).toHaveLength(1)
      // The line takes its tags line for the badge alone.
      expect(wrapper.get('[data-testid="row-tags"]').classes()).toContain(
        'mt-1.5'
      )
    })

    it('reads like a subscription, in teal, while it runs', () => {
      const wrapper = mountRow({
        transaction: tx({
          amount: -1300,
          date: new Date().toISOString(),
          amortizationMonths: 24,
        }),
      })

      expect(wrapper.classes()).toContain('border-l-teal-400')
      expect(wrapper.classes()).not.toContain('border-l-gray-900')
      const badge = wrapper.get('[data-testid="amortization-badge"]')
      expect(badge.classes()).toContain('bg-teal-50')
      expect(badge.text()).not.toContain('terminé')
    })

    it('turns grey and « terminé » once its last slice has fallen', () => {
      const wrapper = mountRow({
        transaction: tx({
          amount: -1300,
          date: '2020-01-15T00:00:00.000Z',
          amortizationMonths: 12,
        }),
      })

      expect(wrapper.classes()).toContain('border-l-gray-300')
      const badge = wrapper.get('[data-testid="amortization-badge"]')
      expect(badge.classes()).toContain('bg-gray-100')
      expect(badge.text()).toMatch(/^Lissé · 12 mois\s+· terminé/)
    })

    it('offers « Étaler » on an expense, on hover and focus alike', async () => {
      const wrapper = mountRow()

      const button = wrapper.get('[data-testid="open-amortization"]')
      expect(button.classes()).toContain('group-focus-within:opacity-100')
      await button.trigger('click')

      expect(wrapper.emitted('open-amortization')).toHaveLength(1)
      expect(wrapper.find('[data-testid="amortization-badge"]').exists()).toBe(
        false
      )
    })

    it('does not offer it on an income or a transfer', () => {
      for (const transaction of [
        tx({ type: 'INCOME', amount: 100 }),
        tx({ type: 'TRANSFER', amount: -100 }),
      ]) {
        expect(
          mountRow({ transaction })
            .find('[data-testid="open-amortization"]')
            .exists()
        ).toBe(false)
      }
    })

    it('names the current smoothing in the « … » menu', async () => {
      const wrapper = mountRow(
        { transaction: tx({ amortizationMonths: 36 }) },
        { attachTo: document.body }
      )
      await wrapper
        .get('[data-testid="row-menu"] button[aria-haspopup="menu"]')
        .trigger('click')
      await nextTick()

      await wrapper
        .get('[data-testid="row-menu-amortization"]')
        .trigger('click')

      expect(wrapper.emitted('open-amortization')).toHaveLength(1)
      wrapper.unmount()
    })
  })

  describe('a tag on the row', () => {
    it('leads to the tag’s transactions without opening the row', async () => {
      const wrapper = mountRow({
        transaction: tx({
          tags: [{ id: 'tag-1', name: 'Vacances', color: null, icon: null }],
        }),
      })

      const link = wrapper.get('[data-testid="tag-chip-link"]')
      expect(link.attributes('href')).toBe(
        '/transactions?tag=tag-1&label=Vacances'
      )
      expect(link.attributes('aria-label')).toBe(
        "Voir les transactions de l'étiquette Vacances"
      )

      await link.trigger('click')
      expect(wrapper.emitted('open-category')).toBeUndefined()
      // The cross beside it still removes.
      await wrapper
        .get('[aria-label="Retirer l\'étiquette Vacances"]')
        .trigger('click')
      expect(wrapper.emitted('detach-tag')).toEqual([['tag-1']])
    })
  })
})
