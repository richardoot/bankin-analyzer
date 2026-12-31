import { describe, it, expect } from 'vitest'
import {
  bankSyncError,
  bankSyncMessage,
  isFreshlyRead,
  isInactiveApplication,
  syncOutcomeLabel,
} from './bankSyncMessages'

describe('bankSyncMessage', () => {
  it.each([
    ['the consent has lapsed', 'reconnectez-la'],
    ['access was withdrawn — reconnect', "L'accès à cette banque a été retiré"],
    ['the bank asked us to wait 5h more', "d'attendre encore 5 h"],
    ['1 fetches already made today', 'Déjà 1 lecture aujourd'],
    ['fetched less than 8h ago', 'il y a moins de 8 h'],
    ['GET /accounts/x/transactions → 401 Unauthorized', 'reconnectez-la'],
    ['GET /accounts/x/transactions → 429', 'trop de demandes'],
    ['GET /aspsps → 503 Service Unavailable', 'ne répond pas'],
    ['This private key cannot be used to sign.', 'fichier .pem'],
  ])('says « %s » in French', (raw, french) => {
    expect(bankSyncMessage(raw)).toContain(french)
  })

  it('lets an unknown message through untouched', () => {
    expect(bankSyncMessage('Something new')).toBe('Something new')
    expect(bankSyncError(new Error('Something new'), 'Raté')).toBe(
      'Something new'
    )
    expect(bankSyncError('not an error', 'Raté')).toBe('Raté')
  })

  it('recognises an application saved but not activated', () => {
    const raw =
      'Enable Banking refused this request (403): Application is not active. Activate it…'
    expect(isInactiveApplication(raw)).toBe(true)
    expect(bankSyncMessage(raw)).toContain('pas encore active')
  })
})

describe('isFreshlyRead', () => {
  it('tells a fresh read from a quota', () => {
    expect(
      isFreshlyRead({ action: 'skip', reason: 'fetched less than 8h ago' })
    ).toBe(true)
    expect(
      isFreshlyRead({ action: 'skip', reason: '3 fetches already made today' })
    ).toBe(false)
  })
})

describe('syncOutcomeLabel', () => {
  it('agrees in number, and only names what happened', () => {
    expect(syncOutcomeLabel({ inserted: 0, claimed: 0 })).toBe(
      'Aucune nouvelle transaction'
    )
    expect(syncOutcomeLabel({ inserted: 1, claimed: 2 })).toBe(
      '1 nouvelle transaction, 2 déjà connues'
    )
    expect(
      syncOutcomeLabel({ inserted: 2, claimed: 0, skippedAmbiguous: 1 })
    ).toContain('1 laissée de côté')
  })
})
