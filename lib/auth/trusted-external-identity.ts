import "server-only"

import type { TrustedAuth0ClaimsInput } from "@/lib/auth/auth-types"

export type TrustedExternalIdentity = Readonly<{
  issuer: string
  subject: string
  connection: string
  authenticatedAt: Date
}>

export function trustedExternalIdentityToClaims(
  identity: TrustedExternalIdentity
): TrustedAuth0ClaimsInput {
  return Object.freeze({
    iss: identity.issuer,
    sub: identity.subject,
    connectionClaim: identity.connection,
  })
}
