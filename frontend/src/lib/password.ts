/**
 * The shortest password a new account, or a new password, may have. Supabase
 * enforces the same figure (GOTRUE_PASSWORD_MIN_LENGTH in podman-compose.yml,
 * and the hosted project's settings). Never asked at sign-in: an older,
 * shorter password still opens its account.
 */
export const PASSWORD_MIN_LENGTH = 8
