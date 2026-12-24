import type { AccountState, OnboardingState } from "@/lib/auth/account-state"
import type { InternalUserId } from "@/lib/db/object-id"

export type TrustedAuth0ClaimsInput = Readonly<{
  iss: unknown
  sub: unknown
  connectionClaim?: unknown
  email?: unknown
  email_verified?: unknown
  roles?: unknown
  permissions?: unknown
  app_metadata?: unknown
  user_metadata?: unknown
}>

export type NormalizedAuth0Identity = Readonly<{
  issuer: string
  subject: string
  connection: string
  email?: string
  emailVerified?: boolean
}>

export type JnbkPrincipal = Readonly<{
  userId: InternalUserId
  accountState: AccountState
  onboardingState: OnboardingState
  locale: string
  identityLinkId: string
  authenticatedAt: Date
}>

export type Auth0ClientStatus = "disabled" | "ready" | "misconfigured"

export type AuthRouteProxyStatus = "deferred" | "inactive" | "active"
