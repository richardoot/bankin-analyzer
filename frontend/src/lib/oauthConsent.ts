/**
 * What an outside application says about itself, made safe to show. Any
 * program may register with the authorization server under any name: the
 * only fact the server checks is the address the person is sent back to.
 */

const NAME_MAX_LENGTH = 60

/**
 * The declared name on one line: no line break to forge a second sentence,
 * no invisible or direction-reversing character, no flood.
 */
export function declaredName(name: string | null | undefined): string {
  const clean = (name ?? '').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim()
  if (!clean) return 'Application sans nom'
  const letters = Array.from(clean)
  return letters.length > NAME_MAX_LENGTH
    ? `${letters.slice(0, NAME_MAX_LENGTH).join('')}…`
    : clean
}

export interface Destination {
  /** The part of the address that says who receives the answer. */
  address: string
  /** What kind of place it is, when the address alone does not say. */
  note: string | null
}

const LOOPBACK = /^(localhost|127(\.\d+){3}|\[::1\])$/

export function describeDestination(redirectUri: string): Destination {
  let url: URL
  try {
    url = new URL(redirectUri)
  } catch {
    return { address: redirectUri, note: 'Adresse non reconnue.' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return {
      address: `${url.protocol}//${url.host}`,
      note: 'Une application installée sur cet appareil.',
    }
  }
  // `host`, never the whole address: « https://claude.ai@ailleurs.com » is
  // a page of ailleurs.com, and look-alike letters come out as « xn-- ».
  return {
    address: url.host,
    note: LOOPBACK.test(url.hostname)
      ? 'Un programme qui tourne sur cet appareil.'
      : null,
  }
}

/** Schemes that would run or open something here instead of leaving. */
const UNSAFE_PROTOCOLS = new Set([
  'javascript:',
  'data:',
  'vbscript:',
  'blob:',
  'file:',
])

/**
 * The authorization server has already checked this address against the
 * ones the application registered. This is a second lock, not the first.
 */
export function isSafeToFollow(redirectUrl: string): boolean {
  try {
    return !UNSAFE_PROTOCOLS.has(new URL(redirectUrl).protocol)
  } catch {
    return false
  }
}

export type RequestFailure = 'invalid' | 'answered' | 'signedOut' | 'failed'

/** What a refusal of the authorization server means for the person. */
export function requestFailureOf(err: unknown): RequestFailure {
  if (typeof err !== 'object' || err === null) return 'failed'
  const code = 'code' in err ? err.code : undefined
  const status = 'status' in err ? err.status : undefined
  const name = 'name' in err ? err.name : undefined
  if (
    name === 'AuthSessionMissingError' ||
    code === 'session_not_found' ||
    status === 401
  ) {
    return 'signedOut'
  }
  if (code === 'validation_failed') return 'answered'
  if (status === 404) return 'invalid'
  return 'failed'
}
