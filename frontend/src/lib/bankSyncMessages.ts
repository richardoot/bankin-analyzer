/**
 * What the bank sync says, in French, with the way out.
 *
 * The server speaks to logs as much as to people: the policy answers
 * « fetched less than 8h ago », Enable Banking's own refusals arrive as
 * « refused this request (403): Application is not active ». Shown as they
 * are, they stop someone who has done nothing wrong. Each known one is
 * said here in the user's words; an unknown one goes through untouched,
 * since a strange sentence is still worth more than a generic one.
 */
import type { BankConnectionDto } from '@/lib/api'

const RECONNECT =
  "L'autorisation donnée à cette banque a expiré : reconnectez-la pour reprendre la synchronisation."

export const INACTIVE_APPLICATION =
  'Votre application Enable Banking est enregistrée, mais pas encore active. Activez-la chez Enable Banking (« Activate by linking accounts »), en y autorisant au moins un compte, puis réessayez.'

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`
}

type Rule = [RegExp, (match: RegExpMatchArray) => string]

const RULES: Rule[] = [
  // ── The policy: why a sync would not run now ──────────────────────────────
  [/^the consent (has lapsed|expired on its own)/, () => RECONNECT],
  [
    /^access was withdrawn/,
    () =>
      "L'accès à cette banque a été retiré : connectez-la de nouveau pour reprendre.",
  ],
  [
    /^the bank asked us to wait (\d+)h more/,
    m => `La banque demande d'attendre encore ${m[1]} h.`,
  ],
  [
    /^(\d+) fetches already made today/,
    m =>
      `Déjà ${plural(Number(m[1]), 'lecture', 'lectures')} aujourd'hui : la prochaine sera possible demain.`,
  ],
  [
    /^fetched less than (\d+)h ago/,
    m => `Lue il y a moins de ${m[1]} h : rien à relancer pour l'instant.`,
  ],

  // ── What the server refuses ───────────────────────────────────────────────
  [
    /^Bank sync is not configured/,
    () =>
      "Enregistrez d'abord votre application Enable Banking dans Réglages › Comptes.",
  ],
  [
    /^No bank named "(.+)" in/,
    m => `Enable Banking ne propose plus « ${m[1]} ».`,
  ],
  [/^This connection has no session/, () => RECONNECT],
  [
    /^No account is enabled on this connection/,
    () =>
      "Aucun compte de cette banque n'est lu : choisissez d'abord lesquels, dans Réglages › Comptes.",
  ],
  [
    /^Say which account this is before reading/,
    () =>
      "Dites d'abord à quel compte il correspond : ses transactions n'auraient nulle part où aller.",
  ],
  [
    /^This account is already "(.+)" from (.+?) —/,
    m =>
      `Ce compte est déjà relié à « ${m[1]} » (${m[2]}). Pour échanger deux comptes, remettez d'abord l'un des deux sur « — aucun — ».`,
  ],
  [
    /^An account named "(.+)" already exists/,
    m => `Un compte s'appelle déjà « ${m[1]} » : choisissez un autre nom.`,
  ],
  [
    /^This bank account already has an account/,
    () => 'Ce compte bancaire est déjà relié : rechargez la page.',
  ],
  [
    /^A card account:/,
    () =>
      'Compte de carte : ses achats figurent déjà sur le compte où elle est débitée. Lire les deux compterait chaque achat deux fois.',
  ],
  [
    /^This private key cannot be used/,
    () =>
      "Cette clé privée est illisible : choisissez le fichier .pem téléchargé à la création de l'application.",
  ],
  [
    /^Enable Banking refused these credentials/,
    () =>
      "Enable Banking ne reconnaît pas cet identifiant avec cette clé. Vérifiez que l'App ID est bien celui de l'application dont vient le fichier .pem.",
  ],
  [
    /^The \.pem private key file is required/,
    () => 'Il manque le fichier .pem.',
  ],
  [
    /^This run has already been undone/,
    () => 'Cette synchronisation a déjà été annulée.',
  ],

  // ── What Enable Banking or the bank refuses ───────────────────────────────
  [/application is not active/i, () => INACTIVE_APPLICATION],
  [
    /redirect.?ur[il]/i,
    () =>
      `Enable Banking ne connaît pas l'adresse de retour. Ajoutez ${window.location.origin}/bank-callback aux URL de redirection de votre application.`,
  ],
  [
    /authorization code|\/sessions → 4\d\d/i,
    () =>
      "Le code envoyé par la banque n'est plus valable : il ne sert qu'une fois, et peu de temps. Relancez la connexion.",
  ],
  [/EXPIRED_SESSION|SESSION_NOT_FOUND|expired session/i, () => RECONNECT],
  [/\/accounts\/\S+ → 40[13]/, () => RECONNECT],
  [
    /RATE_LIMIT|→ 429|\(429\)/,
    () => 'La banque a reçu trop de demandes : réessayez dans quelques heures.',
  ],
  [
    /→ 5\d\d|refused this request \(5\d\d\)/,
    () => 'La banque ne répond pas pour le moment. Réessayez plus tard.',
  ],
]

export function bankSyncMessage(raw: string): string {
  const text = raw.trim()
  for (const [pattern, say] of RULES) {
    const match = text.match(pattern)
    if (match) return say(match)
  }
  return raw
}

/** The message of whatever was thrown, in French when it is a known one. */
export function bankSyncError(err: unknown, fallback: string): string {
  return err instanceof Error ? bankSyncMessage(err.message) : fallback
}

/** Enable Banking refuses every bank call until the application is activated. */
export function isInactiveApplication(message: string): boolean {
  return /application is not active/i.test(message)
}

/** Waiting only because it was read a moment ago: good news, not a warning. */
export function isFreshlyRead(
  connection: Pick<BankConnectionDto, 'action' | 'reason'>
): boolean {
  return (
    connection.action === 'skip' && /^fetched less than/.test(connection.reason)
  )
}

/** At least one account of this bank is mapped and read. */
export function readsSomething(
  connection: Pick<BankConnectionDto, 'accounts'>
): boolean {
  return connection.accounts.some(account => account.isIngested)
}

const ACCOUNT_TYPES: Record<string, string> = {
  CACC: 'Compte courant',
  CARD: 'Carte',
  SVGS: 'Épargne',
  LOAN: 'Crédit',
}

/** ISO 20022's `CACC` is a code; the few we meet have a name. */
export function accountTypeLabel(code: string): string {
  return ACCOUNT_TYPES[code] ?? code
}

/** What a sync did, in one line. */
export function syncOutcomeLabel(outcome: {
  inserted: number
  claimed: number
  skippedAmbiguous?: number
  skippedTooOld?: number
}): string {
  const parts = [
    outcome.inserted > 0
      ? plural(
          outcome.inserted,
          'nouvelle transaction',
          'nouvelles transactions'
        )
      : 'Aucune nouvelle transaction',
  ]
  if (outcome.claimed > 0) {
    parts.push(plural(outcome.claimed, 'déjà connue', 'déjà connues'))
  }
  if (outcome.skippedAmbiguous) {
    parts.push(
      `${plural(outcome.skippedAmbiguous, 'laissée', 'laissées')} de côté (correspondance incertaine)`
    )
  }
  if (outcome.skippedTooOld) {
    parts.push(
      `${plural(outcome.skippedTooOld, 'antérieure', 'antérieures')} à votre historique, non ajoutée${outcome.skippedTooOld > 1 ? 's' : ''}`
    )
  }
  return parts.join(', ')
}
