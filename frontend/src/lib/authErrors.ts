/**
 * Supabase answers in English, for a developer. This is where its codes
 * become a sentence the person signing in can act on; a code nobody
 * planned for falls back on the caller's own sentence, never on the raw
 * message.
 */
const SENTENCES: Record<string, string> = {
  invalid_credentials: 'E-mail ou mot de passe incorrect.',
  email_not_confirmed:
    'Votre adresse n’est pas encore confirmée : ouvrez le lien reçu par e-mail.',
  user_already_exists: 'Un compte existe déjà avec cette adresse.',
  email_exists: 'Un compte existe déjà avec cette adresse.',
  email_address_invalid: 'Cette adresse e-mail n’est pas acceptée.',
  weak_password:
    'Ce mot de passe est trop court ou trop simple : choisissez-en un autre.',
  same_password: 'Choisissez un mot de passe différent de l’actuel.',
  over_request_rate_limit:
    'Trop de tentatives. Patientez quelques minutes avant de réessayer.',
  over_email_send_rate_limit:
    'Trop d’e-mails demandés. Patientez quelques minutes avant de réessayer.',
  signup_disabled: 'Les inscriptions sont fermées pour le moment.',
  user_banned: 'Ce compte est bloqué.',
  session_not_found: 'Votre session a expiré : demandez un nouveau lien.',
  session_expired: 'Votre session a expiré : demandez un nouveau lien.',
}

const UNREACHABLE =
  'Le serveur ne répond pas. Vérifiez votre connexion internet, puis réessayez.'

export function authErrorCode(err: unknown): string | null {
  if (typeof err !== 'object' || err === null) return null
  // supabase-js names a request that never got an answer this way.
  if ('name' in err && err.name === 'AuthRetryableFetchError') {
    return 'unreachable'
  }
  return 'code' in err && typeof err.code === 'string' ? err.code : null
}

export function describeAuthError(err: unknown, fallback: string): string {
  const code = authErrorCode(err)
  if (code === 'unreachable') return UNREACHABLE
  return (code && SENTENCES[code]) || fallback
}
