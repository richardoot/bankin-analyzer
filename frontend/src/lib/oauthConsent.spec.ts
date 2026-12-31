import { describe, it, expect } from 'vitest'
import {
  declaredName,
  describeDestination,
  isSafeToFollow,
  requestFailureOf,
} from './oauthConsent'

describe('declaredName', () => {
  it('keeps an ordinary name as it is', () => {
    expect(declaredName('Éditeur de budget')).toBe('Éditeur de budget')
  })

  it('cannot forge a second line, nor hide or reverse characters', () => {
    expect(declaredName('Claude\n\nVérifiée')).toBe('Claude Vérifiée')
    expect(declaredName('Finance\u202eAnalyzer\u200b')).toBe('Finance Analyzer')
  })

  it('cannot flood the screen', () => {
    expect(declaredName('A'.repeat(1000))).toBe(`${'A'.repeat(60)}…`)
  })

  it('says when there is no name', () => {
    expect(declaredName(undefined)).toBe('Application sans nom')
    expect(declaredName(' \u200b ')).toBe('Application sans nom')
  })
})

describe('describeDestination', () => {
  it('names the host that really receives the answer', () => {
    expect(describeDestination('https://claude.ai/api/callback')).toEqual({
      address: 'claude.ai',
      note: null,
    })
    expect(
      describeDestination('https://claude.ai@evil.example/cb').address
    ).toBe('evil.example')
  })

  it('shows look-alike letters for what they are', () => {
    expect(describeDestination('https://сlaude.ai/cb').address).toMatch(/^xn--/)
  })

  it.each([
    'http://localhost:5299/cb',
    'http://127.0.0.1:8000/cb',
    'http://[::1]:8000/cb',
  ])('says %s is a program on this device', uri => {
    expect(describeDestination(uri).note).toContain('programme')
  })

  it('does not take a host that only starts like localhost for this device', () => {
    expect(
      describeDestination('https://localhost.evil.example').note
    ).toBeNull()
  })

  it('recognises an installed application', () => {
    expect(describeDestination('cursor://anysphere/cb')).toEqual({
      address: 'cursor://anysphere',
      note: 'Une application installée sur cet appareil.',
    })
  })
})

describe('isSafeToFollow', () => {
  it.each(['https://claude.ai/cb?code=1', 'cursor://anysphere/cb?code=1'])(
    'follows %s',
    url => expect(isSafeToFollow(url)).toBe(true)
  )

  it.each([
    'javascript://x.fr/%0aalert(1)',
    'data:text/html,x',
    'file:///etc/hosts',
    '/dashboard',
  ])('never follows %s', url => expect(isSafeToFollow(url)).toBe(false))
})

describe('requestFailureOf', () => {
  it.each([
    [{ status: 404, code: 'oauth_authorization_not_found' }, 'invalid'],
    [{ status: 400, code: 'validation_failed' }, 'answered'],
    [{ status: 403, code: 'session_not_found' }, 'signedOut'],
    [{ name: 'AuthSessionMissingError', status: 400 }, 'signedOut'],
    [{ status: 500 }, 'failed'],
    [new Error('timeout'), 'failed'],
    [null, 'failed'],
  ])('reads %o as %s', (err, expected) => {
    expect(requestFailureOf(err)).toBe(expected)
  })
})
