import "server-only"

export type CredentialMethod =
  | "password"
  | "google"
  | "apple"
  | "microsoft"
  | "passkey"
  | "federated"
  | "unknown"

export type CredentialMethodSummaryV1 = Readonly<{
  credentialMethod: CredentialMethod
  canUsePasswordLogin: boolean
  canAddPasswordLogin: boolean
}>

const PASSWORD_CONNECTIONS = new Set([
  "username-password-authentication",
  "jnbk-db",
  "jnbk-email-password",
])

const GOOGLE_CONNECTIONS = new Set(["google-oauth2", "google"])
const APPLE_CONNECTIONS = new Set(["apple", "apple-id"])
const MICROSOFT_CONNECTIONS = new Set(["windowslive", "microsoft", "azure-ad"])
const PASSKEY_CONNECTIONS = new Set(["webauthn-platform", "passkey"])

export function mapConnectionToCredentialMethod(connection: string): CredentialMethod {
  const normalized = connection.trim().toLowerCase()
  if (PASSWORD_CONNECTIONS.has(normalized)) {
    return "password"
  }
  if (GOOGLE_CONNECTIONS.has(normalized)) {
    return "google"
  }
  if (APPLE_CONNECTIONS.has(normalized)) {
    return "apple"
  }
  if (MICROSOFT_CONNECTIONS.has(normalized)) {
    return "microsoft"
  }
  if (PASSKEY_CONNECTIONS.has(normalized)) {
    return "passkey"
  }
  if (normalized.length > 0) {
    return "federated"
  }
  return "unknown"
}

export function buildCredentialMethodSummary(connection: string): CredentialMethodSummaryV1 {
  const credentialMethod = mapConnectionToCredentialMethod(connection)
  if (credentialMethod === "unknown") {
    return Object.freeze({
      credentialMethod: "unknown",
      canUsePasswordLogin: false,
      canAddPasswordLogin: false,
    })
  }

  const canUsePasswordLogin = credentialMethod === "password"
  const canAddPasswordLogin = credentialMethod !== "password"

  return Object.freeze({
    credentialMethod,
    canUsePasswordLogin,
    canAddPasswordLogin,
  })
}

export function buildUnknownCredentialMethodSummary(): CredentialMethodSummaryV1 {
  return Object.freeze({
    credentialMethod: "unknown",
    canUsePasswordLogin: false,
    canAddPasswordLogin: false,
  })
}
