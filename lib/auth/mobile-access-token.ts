import "server-only"

import { decodeProtectedHeader, errors as joseErrors, jwtVerify } from "jose"

import { AUTH0_MOBILE_API_AUDIENCE, type EnabledAuth0Config } from "@/lib/config/auth0-schema"
import { parseAuth0Subject } from "@/lib/db/object-id"
import { MobileJwksError, MobileJwksProvider } from "@/lib/auth/mobile-jwks"
import type { TrustedExternalIdentity } from "@/lib/auth/trusted-external-identity"

export type MobileAccessTokenFailureKind =
  | "authentication_invalid"
  | "authorization_denied"
  | "dependency_unavailable"

export class MobileAccessTokenError extends Error {
  constructor(readonly kind: MobileAccessTokenFailureKind) {
    super("Mobile access token validation failed")
    this.name = "MobileAccessTokenError"
  }
}

export type ValidatedMobileAccessToken = Readonly<{
  identity: TrustedExternalIdentity
  scopes: ReadonlySet<string>
}>

export type MobileAccessTokenDependencies = Readonly<{
  jwks?: MobileJwksProvider
  now?: Date
}>

function invalid(): never {
  throw new MobileAccessTokenError("authentication_invalid")
}

function assertEnabledMobileConfig(config: EnabledAuth0Config): asserts config is EnabledAuth0Config & {
  mobileClientId: string
  mobileMaxTokenSeconds: number
} {
  if (
    !config.mobileApiEnabled ||
    !config.mobileClientId ||
    !Number.isSafeInteger(config.mobileMaxTokenSeconds) ||
    (config.mobileMaxTokenSeconds ?? 0) <= 0
  ) {
    throw new MobileAccessTokenError("dependency_unavailable")
  }
}

export async function validateMobileAccessToken(
  token: string,
  config: EnabledAuth0Config,
  dependencies: MobileAccessTokenDependencies = {}
): Promise<ValidatedMobileAccessToken> {
  assertEnabledMobileConfig(config)
  if (token.split(".").length !== 3) invalid()

  let header
  try {
    header = decodeProtectedHeader(token)
  } catch {
    invalid()
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") invalid()

  const tokenIssuer = `${config.issuerBaseUrl}/`
  const jwks = dependencies.jwks ?? new MobileJwksProvider({ tokenIssuer })
  const now = dependencies.now ?? new Date()
  let payload
  try {
    const verified = await jwtVerify(
      token,
      async (protectedHeader) => jwks.getKey(protectedHeader.kid),
      {
        algorithms: ["RS256"],
        issuer: tokenIssuer,
        clockTolerance: config.tokenClockToleranceSeconds,
        currentDate: now,
        requiredClaims: ["exp", "iat", "iss", "sub", "aud"],
      }
    )
    payload = verified.payload
  } catch (error) {
    if (error instanceof MobileJwksError) {
      throw new MobileAccessTokenError(error.kind)
    }
    if (error instanceof joseErrors.JOSEError) invalid()
    invalid()
  }

  const audiences = typeof payload.aud === "string" ? [payload.aud] : payload.aud
  if (
    !Array.isArray(audiences) ||
    !audiences.includes(AUTH0_MOBILE_API_AUDIENCE) ||
    audiences.some(
      (audience) =>
        audience !== AUTH0_MOBILE_API_AUDIENCE && audience !== "/userinfo"
    )
  ) {
    invalid()
  }

  if (
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    !Number.isSafeInteger(payload.iat) ||
    !Number.isSafeInteger(payload.exp) ||
    payload.exp <= payload.iat ||
    payload.exp - payload.iat > config.mobileMaxTokenSeconds ||
    payload.iat > Math.floor(now.getTime() / 1000) + config.tokenClockToleranceSeconds
  ) {
    invalid()
  }

  if (typeof payload.azp !== "string" || payload.azp !== config.mobileClientId) {
    invalid()
  }
  if ("client_id" in payload && payload.azp === undefined) invalid()

  if (payload.scope === undefined) {
    throw new MobileAccessTokenError("authorization_denied")
  }
  if (
    typeof payload.scope !== "string" ||
    !/^[\x21\x23-\x5B\x5D-\x7E]+(?: [\x21\x23-\x5B\x5D-\x7E]+)*$/.test(
      payload.scope
    )
  ) invalid()
  const scopes = new Set(payload.scope.split(" ").filter(Boolean))
  if (!scopes.has("read:self")) {
    throw new MobileAccessTokenError("authorization_denied")
  }

  let subject: string
  try {
    subject = parseAuth0Subject(payload.sub)
  } catch {
    invalid()
  }
  const connection = payload[config.connectionClaimNamespace]
  if (
    typeof connection !== "string" ||
    connection.length < 1 ||
    connection.length > 128 ||
    !config.allowedConnections.includes(connection)
  ) {
    invalid()
  }

  return Object.freeze({
    identity: Object.freeze({
      issuer: config.issuerBaseUrl,
      subject,
      connection,
      authenticatedAt: new Date(payload.iat * 1000),
    }),
    scopes,
  })
}
