import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSignOut } from './useSignOut'

const push = vi.fn()
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
const authSignOut = vi.fn()
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ signOut: authSignOut }),
}))

describe('useSignOut', () => {
  beforeEach(() => {
    push.mockReset()
    authSignOut.mockReset()
  })

  it('goes home once, however many times it is asked', async () => {
    let done = () => {}
    authSignOut.mockReturnValue(new Promise<void>(r => (done = r)))
    const { signOut, isSigningOut } = useSignOut()

    const first = signOut()
    void signOut()
    expect(isSigningOut.value).toBe(true)
    expect(push).not.toHaveBeenCalled()
    done()
    await first

    expect(authSignOut).toHaveBeenCalledOnce()
    expect(push.mock.calls).toEqual([['/']])
    expect(isSigningOut.value).toBe(false)
  })
})
