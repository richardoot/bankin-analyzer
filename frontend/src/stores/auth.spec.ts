import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session, User } from '@supabase/supabase-js'
import { useAuthStore } from './auth'
import { AccountDeletionError, AuthError, NetworkError } from '@/lib/api'

const { getUser, signOut, deleteAccount } = vi.hoisted(() => ({
  getUser: vi.fn(),
  signOut: vi.fn(),
  deleteAccount: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getUser, signOut } },
}))
vi.mock('@/lib/api', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { deleteAccount },
}))

function signedIn() {
  const store = useAuthStore()
  store.user = { id: 'u1', email: 'moi@exemple.fr' } as User
  store.session = { access_token: 'token' } as Session
  return store
}

const GONE = { data: { user: null }, error: { code: 'user_not_found' } }
const ALIVE = { data: { user: { id: 'u1' } }, error: null }
const SILENT = {
  data: { user: null },
  error: { name: 'AuthRetryableFetchError' },
}

describe('auth store — deleting the account', () => {
  beforeEach(() => {
    getUser.mockReset()
    signOut.mockReset().mockResolvedValue({ error: null })
    deleteAccount.mockReset()
  })

  it('signs this browser out once the server confirms', async () => {
    deleteAccount.mockResolvedValue(undefined)
    const store = signedIn()

    expect(await store.deleteAccount()).toEqual({
      status: 'deleted',
      reference: null,
    })
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(getUser).not.toHaveBeenCalled()
    expect(store.isAuthenticated).toBe(false)
    expect(store.loading).toBe(false)
  })

  it('erases what the browser kept, except the theme', async () => {
    const keys = [
      'bankin-analyzer-theme',
      'transactions-filters',
      'recent-filings',
    ]
    const removeItem = vi.fn()
    vi.stubGlobal('localStorage', {
      length: keys.length,
      key: (i: number) => keys[i] ?? null,
      getItem: () => null,
      setItem: vi.fn(),
      removeItem,
    })
    deleteAccount.mockResolvedValue(undefined)

    await signedIn().deleteAccount()

    expect(removeItem.mock.calls.flat()).toEqual([
      'transactions-filters',
      'recent-filings',
    ])
    vi.unstubAllGlobals()
  })

  it('erases the migration choices kept in the tab', async () => {
    const removeItem = vi.fn()
    vi.stubGlobal('sessionStorage', { removeItem })
    deleteAccount.mockResolvedValue(undefined)

    await signedIn().deleteAccount()

    expect(removeItem).toHaveBeenCalledWith(
      'bankin-analyzer-legacy-migration-drafts'
    )
    vi.unstubAllGlobals()
  })

  it('is over even when the sign-out call fails', async () => {
    deleteAccount.mockResolvedValue(undefined)
    signOut.mockRejectedValue(new Error('offline'))
    const store = signedIn()

    expect((await store.deleteAccount()).status).toBe('deleted')
    expect(store.isAuthenticated).toBe(false)
  })

  it.each([
    ['kept', new AccountDeletionError('r1'), ALIVE, 'r1', true],
    ['unconfirmed', new AccountDeletionError('r1'), GONE, 'r1', false],
    ['unconfirmed', new NetworkError(), GONE, null, false],
    ['unknown', new NetworkError(), SILENT, null, true],
    ['expired', new AuthError('expirée'), SILENT, null, true],
    // A retry after a first attempt that did remove the sign-in.
    ['unconfirmed', new AuthError('expirée'), GONE, null, false],
  ])(
    'says « %s » after %s',
    async (status, failure, probe, reference, stillSignedIn) => {
      deleteAccount.mockRejectedValue(failure)
      getUser.mockResolvedValue(probe)
      const store = signedIn()

      expect(await store.deleteAccount()).toEqual({ status, reference })
      expect(getUser).toHaveBeenCalledWith('token')
      expect(store.isAuthenticated).toBe(stillSignedIn)
      expect(store.loading).toBe(false)
    }
  )
})

describe('auth store — signing out', () => {
  beforeEach(() => {
    signOut.mockReset()
  })

  it('closes the session everywhere', async () => {
    signOut.mockResolvedValue({ error: null })
    const store = signedIn()

    await store.signOut()

    expect(signOut.mock.calls).toEqual([[]])
    expect(store.isAuthenticated).toBe(false)
  })

  it('closes it on this device when the server cannot be reached', async () => {
    signOut
      .mockResolvedValueOnce({ error: new Error('Failed to fetch') })
      .mockResolvedValueOnce({ error: new Error('Failed to fetch') })
    const store = signedIn()

    await store.signOut()

    expect(signOut).toHaveBeenLastCalledWith({ scope: 'local' })
    expect(store.isAuthenticated).toBe(false)
    expect(store.error).toBeNull()
  })
})
