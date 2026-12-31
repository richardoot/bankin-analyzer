import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import CreateBankAccountForm from './CreateBankAccountForm.vue'
import type { DiscoveredAccountDto } from '@/lib/api'

const discovered: DiscoveredAccountDto = {
  linkId: 'link-1',
  externalAccountId: 'bank-1',
  accountName: 'M  DUPONT OU MME MARTIN',
  product: 'CAV',
  cashAccountType: 'CACC',
  iban: 'FR7630006000011234567890189',
  accountId: null,
  accountLabel: null,
  isIngested: false,
  balance: null,
  suggestion: null,
  warning: null,
}

function form(takenNames: string[] = []) {
  return mount(CreateBankAccountForm, {
    props: { discovered, takenNames, saving: false },
  })
}
const nameOf = (wrapper: ReturnType<typeof form>) =>
  wrapper.get<HTMLInputElement>('input').element.value

describe('CreateBankAccountForm', () => {
  it("starts from the bank's name, told apart by the IBAN when it is taken", () => {
    expect(nameOf(form())).toBe('M DUPONT OU MME MARTIN')
    expect(nameOf(form(['M DUPONT OU MME MARTIN']))).toBe(
      'M DUPONT OU MME MARTIN 0189'
    )
  })

  it('creates a plain account unless told otherwise', async () => {
    const wrapper = form()
    await wrapper.trigger('submit')
    expect(wrapper.emitted('create')).toEqual([
      [{ name: 'M DUPONT OU MME MARTIN', type: 'STANDARD' }],
    ])
  })

  it('refuses an empty name and one already used, and says which', async () => {
    const wrapper = form(['Courant'])
    await wrapper.get('input').setValue('Courant')
    await wrapper.trigger('submit')
    expect(wrapper.text()).toContain("Un compte s'appelle déjà « Courant »")

    await wrapper.get('input').setValue('  ')
    await wrapper.trigger('submit')
    expect(wrapper.text()).toContain('Donnez un nom au compte.')
    expect(wrapper.emitted('create')).toBeUndefined()
  })
})
