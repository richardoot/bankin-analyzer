import { describe, it, expect } from 'vitest'
import { authErrorCode, describeAuthError } from './authErrors'

const supabaseError = (code: string) =>
  Object.assign(new Error('Invalid login credentials'), { code })

describe('describeAuthError', () => {
  it('says a known code in French', () => {
    expect(describeAuthError(supabaseError('invalid_credentials'), 'x')).toBe(
      'E-mail ou mot de passe incorrect.'
    )
  })

  it('never shows the raw English message of an unknown one', () => {
    expect(
      describeAuthError(supabaseError('hook_timeout'), 'Connexion impossible')
    ).toBe('Connexion impossible')
    expect(describeAuthError(new Error('Boom'), 'Connexion impossible')).toBe(
      'Connexion impossible'
    )
  })

  it('tells a server that never answered from a refusal', () => {
    const err = Object.assign(new Error('Failed to fetch'), {
      name: 'AuthRetryableFetchError',
    })
    expect(authErrorCode(err)).toBe('unreachable')
    expect(describeAuthError(err, 'x')).toContain('connexion internet')
  })
})
