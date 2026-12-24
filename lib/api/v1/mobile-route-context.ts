import "server-only"

import { randomUUID } from "node:crypto"

import type { Db } from "mongodb"

import { parseMobileAuthorizationHeader } from "@/lib/auth/mobile-authorization-header"
import {
  MobileAccessTokenError,
  validateMobileAccessToken,
  type ValidatedMobileAccessToken,
} from "@/lib/auth/mobile-access-token"
import { parseMobileDeviceSessionHeader } from "@/lib/auth/mobile-device-session-header"
import { MobileJwksProvider } from "@/lib/auth/mobile-jwks"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { resolvePrincipal } from "@/lib/auth/principal-resolution"
import {
  createAccountRepositories,
  type AccountApiRepositories,
} from "@/lib/api/v1/account-api-repositories"
import { loadConfig } from "@/lib/config"
import type { AppConfig } from "@/lib/config/schema"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import type { ApiErrorCode } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import type { MobileDeviceSessionProjection } from "@/lib/db/repositories/mobile-device-session-document"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"
import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"

type MobileContextFailureCode =
  | typeof API_ERROR_CODES.AUTHENTICATION_REQUIRED
  | typeof API_ERROR_CODES.AUTHENTICATION_INVALID
  | typeof API_ERROR_CODES.AUTHORIZATION_DENIED
  | typeof API_ERROR_CODES.SESSION_REVOKED
  | typeof API_ERROR_CODES.ACCOUNT_STATE_DENIED
  | typeof API_ERROR_CODES.FEATURE_UNAVAILABLE
  | typeof API_ERROR_CODES.DEPENDENCY_UNAVAILABLE

export type MobileRouteContextFailure = Readonly<{
  ok: false
  requestId: string
  code: MobileContextFailureCode
  message: string
  status: 401 | 403 | 503
}>

export type MobileBearerPrincipalContext = Readonly<{
  ok: true
  requestId: string
  config: AppConfig
  repositories: AccountApiRepositories
  repositoryContext: RepositoryContext
  principal: JnbkPrincipal
  securityVersion: number
  token: ValidatedMobileAccessToken
}>

export type MobileProtectedRouteContext = MobileBearerPrincipalContext &
  Readonly<{ deviceSession: MobileDeviceSessionProjection }>

export type MobileRouteContextDependencies = Readonly<{
  loadConfig: () => AppConfig
  getDatabase: (config: AppConfig) => Promise<Db>
  createRepositories: (db: Db) => AccountApiRepositories
  validateAccessToken: (
    token: string,
    config: EnabledAuth0Config,
    now: Date
  ) => Promise<ValidatedMobileAccessToken>
  resolvePrincipal: typeof resolvePrincipal
  now: () => Date
}>

const jwksProviders = new Map<string, MobileJwksProvider>()

function productionJwks(config: EnabledAuth0Config): MobileJwksProvider {
  const tokenIssuer = `${config.issuerBaseUrl}/`
  let provider = jwksProviders.get(tokenIssuer)
  if (!provider) {
    provider = new MobileJwksProvider({ tokenIssuer })
    jwksProviders.set(tokenIssuer, provider)
  }
  return provider
}

const defaultDependencies: MobileRouteContextDependencies = {
  loadConfig,
  getDatabase: async (config) => {
    const client = await connectMongo()
    return client.db(config.mongodb.dbName)
  },
  createRepositories: createAccountRepositories,
  validateAccessToken: (token, config, now) =>
    validateMobileAccessToken(token, config, {
      jwks: productionJwks(config),
      now,
    }),
  resolvePrincipal,
  now: () => new Date(),
}

function failure(
  requestId: string,
  code: MobileContextFailureCode,
  message: string,
  status: 401 | 403 | 503
): MobileRouteContextFailure {
  return Object.freeze({ ok: false, requestId, code, message, status })
}

function dependencyFailure(requestId: string): MobileRouteContextFailure {
  return failure(
    requestId,
    API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
    "A required service is temporarily unavailable.",
    503
  )
}

function invalidAuthentication(requestId: string): MobileRouteContextFailure {
  return failure(
    requestId,
    API_ERROR_CODES.AUTHENTICATION_INVALID,
    "Authentication could not be verified.",
    401
  )
}

function classifyPrincipalFailure(
  requestId: string,
  reasonCode: string
): MobileRouteContextFailure {
  if (reasonCode === "MAPPING_LOOKUP_FAILED" || reasonCode === "USER_LOOKUP_FAILED") {
    return dependencyFailure(requestId)
  }
  if (reasonCode === "ACCOUNT_STATE_DENIED") {
    return failure(
      requestId,
      API_ERROR_CODES.ACCOUNT_STATE_DENIED,
      "Account access is not available.",
      403
    )
  }
  return invalidAuthentication(requestId)
}

export async function getMobileBearerPrincipalContext(
  request: Request,
  requestId: string = randomUUID(),
  dependencies: MobileRouteContextDependencies = defaultDependencies
): Promise<MobileBearerPrincipalContext | MobileRouteContextFailure> {
  let config: AppConfig
  try {
    config = dependencies.loadConfig()
  } catch {
    return dependencyFailure(requestId)
  }
  if (!config.auth0.enabled || !config.auth0.mobileApiEnabled) {
    return failure(
      requestId,
      API_ERROR_CODES.FEATURE_UNAVAILABLE,
      "This feature is not available.",
      503
    )
  }

  const authorization = parseMobileAuthorizationHeader(request.headers)
  if (!authorization.ok) return invalidAuthentication(requestId)
  if (!authorization.present) {
    return failure(
      requestId,
      API_ERROR_CODES.AUTHENTICATION_REQUIRED,
      "Authentication is required.",
      401
    )
  }

  const now = dependencies.now()
  let token: ValidatedMobileAccessToken
  try {
    token = await dependencies.validateAccessToken(
      authorization.token,
      config.auth0,
      now
    )
  } catch (error) {
    if (error instanceof MobileAccessTokenError) {
      if (error.kind === "authorization_denied") {
        return failure(
          requestId,
          API_ERROR_CODES.AUTHORIZATION_DENIED,
          "The requested operation is not permitted.",
          403
        )
      }
      if (error.kind === "dependency_unavailable") {
        return dependencyFailure(requestId)
      }
    }
    return invalidAuthentication(requestId)
  }

  let repositories: AccountApiRepositories
  try {
    repositories = dependencies.createRepositories(
      await dependencies.getDatabase(config)
    )
  } catch {
    return dependencyFailure(requestId)
  }
  const initialContext: RepositoryContext = Object.freeze({
    requestId,
    correlationId: randomUUID(),
    actorUserId: parseInternalUserId("00000000-0000-4000-8000-000000000000"),
    securityVersion: 1,
  })

  let resolved
  try {
    resolved = await dependencies.resolvePrincipal(
      initialContext,
      {
        identityLinks: repositories.identityLinks,
        users: repositories.users,
        expectedIssuer: config.auth0.issuerBaseUrl,
        connectionClaimNamespace: config.auth0.connectionClaimNamespace,
        allowedConnections: config.auth0.allowedConnections,
      },
      { identity: token.identity }
    )
  } catch {
    return dependencyFailure(requestId)
  }
  if (!resolved.ok) return classifyPrincipalFailure(requestId, resolved.reasonCode)

  const repositoryContext: RepositoryContext = Object.freeze({
    ...initialContext,
    actorUserId: resolved.principal.userId,
    securityVersion: resolved.securityVersion,
  })
  return Object.freeze({
    ok: true,
    requestId,
    config,
    repositories,
    repositoryContext,
    principal: resolved.principal,
    securityVersion: resolved.securityVersion,
    token,
  })
}

export async function getMobileProtectedRouteContext(
  request: Request,
  requestId: string = randomUUID(),
  dependencies: MobileRouteContextDependencies = defaultDependencies,
  options: Readonly<{
    allowCurrentLogoutReplay?: boolean
    logoutAllReplay?: Readonly<{
      rawIdempotencyKey: string
      requestDigest: string
    }>
  }> = {}
): Promise<MobileProtectedRouteContext | MobileRouteContextFailure> {
  const principal = await getMobileBearerPrincipalContext(
    request,
    requestId,
    dependencies
  )
  if (!principal.ok) return principal

  const header = parseMobileDeviceSessionHeader(request.headers)
  if (!header.ok) {
    return failure(
      requestId,
      header.reason === "missing"
        ? API_ERROR_CODES.AUTHENTICATION_REQUIRED
        : API_ERROR_CODES.AUTHENTICATION_INVALID,
      header.reason === "missing"
        ? "Authentication is required."
        : "Authentication could not be verified.",
      401
    )
  }

  let found
  try {
    found = await principal.repositories.mobileDeviceSessions.findByIdForUser(
      principal.repositoryContext,
      header.deviceSessionId,
      principal.principal.userId
    )
  } catch {
    return dependencyFailure(requestId)
  }
  if (!found.ok) return dependencyFailure(requestId)
  const session = found.value
  const now = dependencies.now()
  if (
    session?.status === "revoked" &&
    session.revocationReason === "current_logout" &&
    session.securityVersion === principal.securityVersion &&
    options.allowCurrentLogoutReplay
  ) {
    return Object.freeze({ ...principal, deviceSession: session })
  }
  if (
    session?.status === "revoked" &&
    session.revocationReason === "logout_all" &&
    options.logoutAllReplay
  ) {
    try {
      const fingerprint = fingerprintIdempotencyKey(
        options.logoutAllReplay.rawIdempotencyKey,
        principal.config
      )
      const replay = await principal.repositories.unsafeCommandIdempotency.findByScope(
        principal.repositoryContext,
        principal.principal.userId,
        "mobile.session.logout-all",
        fingerprint
      )
      if (
        replay.ok &&
        replay.value?.state === "COMPLETED" &&
        replay.value.requestDigest === options.logoutAllReplay.requestDigest &&
        replay.value.resourceId === principal.principal.userId
      ) {
        return Object.freeze({ ...principal, deviceSession: session })
      }
    } catch {
      return dependencyFailure(requestId)
    }
  }
  if (
    !session ||
    session.status !== "active" ||
    session.securityVersion !== principal.securityVersion ||
    session.idleExpiresAt.getTime() <= now.getTime() ||
    session.absoluteExpiresAt.getTime() <= now.getTime()
  ) {
    if (session?.status === "active") {
      await principal.repositories.mobileDeviceSessions
        .expireIfNeeded(principal.repositoryContext, session, now)
        .catch(() => undefined)
    }
    return failure(
      requestId,
      API_ERROR_CODES.SESSION_REVOKED,
      "The session is no longer valid.",
      401
    )
  }

  return Object.freeze({ ...principal, deviceSession: session })
}

export function mobileRouteContextFailureResponse(
  result: MobileRouteContextFailure
): Response {
  return apiV1Error(
    result.requestId,
    result.code as ApiErrorCode,
    result.message,
    result.status
  )
}
