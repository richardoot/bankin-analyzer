import type { LocationQuery, RouteLocationNormalized } from 'vue-router'

/** The page asked for before signing in; only ever one of the app's own. */
export function requestedPath(query: LocationQuery): string | undefined {
  const path = query.redirect
  return typeof path === 'string' && /^\/(?![/\\])/.test(path)
    ? path
    : undefined
}

/**
 * The address typed on the previous sign-in screen. It travels in the
 * history entry rather than in the URL, where it would be logged.
 */
export function carriedEmail(): string {
  const email: unknown = window.history.state?.email
  return typeof email === 'string' ? email : ''
}

export type LinkError = 'expired' | 'failed'

/**
 * Supabase reports a dead e-mail link or an abandoned Google sign-in in
 * the fragment of the page it returns to.
 */
export function linkErrorOf(
  to: Pick<RouteLocationNormalized, 'hash'>
): LinkError | null {
  const params = new URLSearchParams(to.hash.replace(/^#/, ''))
  if (!params.has('error') || !params.has('error_description')) return null
  return params.get('error_code') === 'otp_expired' ? 'expired' : 'failed'
}
