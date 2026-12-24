import "server-only"

import { randomUUID } from "node:crypto"

import type { Db } from "mongodb"
import type { SessionData } from "@auth0/nextjs-auth0/types"

import { createAuth0Client } from "@/lib/auth/auth0-client"
import { requireTrustedAuthIdentity } from "@/lib/auth/auth-session"
import type { TrustedAuthIdentity } from "@/lib/auth/auth-session.types"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import {
  readUpstreamRegistrationProfileHints,
  type UpstreamRegistrationProfileHints,
} from "@/lib/auth/upstream-registration-profile-hints"
import { resolvePrincipal } from "@/lib/auth/principal-resolution"
import {
  validateWebSessionAuthority,
  type WebSessionAuthorityResult,
} from "@/lib/auth/web-session-authority"
import { loadConfig } from "@/lib/config"
import type { AppConfig } from "@/lib/config/schema"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import type { ApiErrorCode } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import {
  createAccountRepositories,
  type AccountApiRepositories,
} from "@/lib/api/v1/account-api-repositories"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import type { WebSessionProjection } from "@/lib/db/repositories/web-session-document"
import { parseInternalUserId } from "@/lib/db/object-id"

export { createAccountRepositories }
export type { AccountApiRepositories }

export function createApiRepositoryContext(
  requestId?: string
): RepositoryContext {
  return Object.freeze({
    requestId: requestId ?? randomUUID(),
    correlationId: randomUUID(),
    actorUserId: parseInternalUserId("00000000-0000-4000-8000-000000000000"),
    securityVersion: 1,
  })
}

type AccountApiFailureCode =
  | typeof API_ERROR_CODES.AUTHENTICATION_REQUIRED
  | typeof API_ERROR_CODES.AUTHENTICATION_INVALID
  | typeof API_ERROR_CODES.SESSION_REVOKED
  | typeof API_ERROR_CODES.ACCOUNT_STATE_DENIED
  | typeof API_ERROR_CODES.DEPENDENCY_UNAVAILABLE

export type AccountApiContextFailure = Readonly<{
  ok: false
  requestId: string
  code: AccountApiFailureCode
  message: string
  status: 401 | 403 | 503
}>

export type AuthenticatedAccountApiContext = Readonly<{
  ok: true
  config: AppConfig
  repositories: AccountApiRepositories
  repositoryContext: RepositoryContext
  principal: JnbkPrincipal
  securityVersion: number
  webSessionRef: string
  webSession: WebSessionProjection
}>

export type AccountApiContextResult =
  AccountApiContextFailure | AuthenticatedAccountApiContext

export type AuthenticatedAccountApiContextWithRegistrationHints =
  AuthenticatedAccountApiContext &
    Readonly<{
      registrationProfileHints: UpstreamRegistrationProfileHints
    }>

export type AccountApiContextWithRegistrationHintsFailure =
  AccountApiContextFailure &
    Readonly<{
      loginEnabled: boolean
    }>

export type AccountApiContextWithRegistrationHintsResult =
  | AccountApiContextWithRegistrationHintsFailure
  | AuthenticatedAccountApiContextWithRegistrationHints

export type AccountApiContextDependencies = Readonly<{
  loadConfig: () => AppConfig
  getSession: (config: EnabledAuth0Config) => Promise<SessionData | null>
  getDatabase: (config: AppConfig) => Promise<Db>
  createRepositories: (db: Db) => AccountApiRepositories
  getTrustedIdentity: (
    config: EnabledAuth0Config,
    session: SessionData
  ) => Promise<TrustedAuthIdentity>
  resolvePrincipal: typeof resolvePrincipal
  hasSessionCookie?: () => Promise<boolean>
  validateWebSession?: typeof validateWebSessionAuthority
}>

const defaultAuthenticatedContextDependencies: AccountApiContextDependencies = {
  loadConfig,
  getSession: async (config) => createAuth0Client(config).getSession(),
  getDatabase: async (config) => {
    const client = await connectMongo()
    return client.db(config.mongodb.dbName)
  },
  createRepositories: createAccountRepositories,
  getTrustedIdentity: (config, session) =>
    requireTrustedAuthIdentity({
      auth0: config,
      getSession: async () => session,
    }),
  resolvePrincipal,
  hasSessionCookie: async () => {
    const cookieStore = await (await import("next/headers")).cookies()
    return cookieStore
      .getAll()
      .some(
        ({ name }) =>
          name === "__session" ||
          name.startsWith("__session.") ||
          name === "appSession"
      )
  },
  validateWebSession: validateWebSessionAuthority,
}

function contextFailure(
  requestId: string,
  code: AccountApiFailureCode,
  message: string,
  status: 401 | 403 | 503
): AccountApiContextFailure {
  return Object.freeze({ ok: false, requestId, code, message, status })
}

function dependencyFailure(requestId: string): AccountApiContextFailure {
  return contextFailure(
    requestId,
    API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
    "A required service is temporarily unavailable.",
    503
  )
}

function classifyPrincipalDenial(
  requestId: string,
  reasonCode: string
): AccountApiContextFailure {
  if (
    reasonCode === "MAPPING_LOOKUP_FAILED" ||
    reasonCode === "USER_LOOKUP_FAILED"
  ) {
    return dependencyFailure(requestId)
  }

  if (reasonCode === "ACCOUNT_STATE_DENIED") {
    return contextFailure(
      requestId,
      API_ERROR_CODES.ACCOUNT_STATE_DENIED,
      "Account access is not available.",
      403
    )
  }

  const invalidIdentityReasons = new Set([
    "CLAIM_INVALID",
    "ISSUER_MISMATCH",
    "SUBJECT_MISSING",
    "CONNECTION_MISSING",
    "CONNECTION_UNKNOWN",
  ])
  if (invalidIdentityReasons.has(reasonCode)) {
    return contextFailure(
      requestId,
      API_ERROR_CODES.AUTHENTICATION_INVALID,
      "Authentication could not be verified.",
      401
    )
  }

  return contextFailure(
    requestId,
    API_ERROR_CODES.AUTHENTICATION_REQUIRED,
    "Authentication is required.",
    401
  )
}

export async function getAuthenticatedAccountApiContext(
  requestId?: string,
  dependencies: AccountApiContextDependencies = defaultAuthenticatedContextDependencies
): Promise<AccountApiContextResult> {
  const repositoryContext = createApiRepositoryContext(requestId)

  let config: AppConfig
  try {
    config = dependencies.loadConfig()
  } catch {
    return dependencyFailure(repositoryContext.requestId)
  }

  if (!config.auth0.enabled) {
    return dependencyFailure(repositoryContext.requestId)
  }

  let session: SessionData | null
  try {
    session = await dependencies.getSession(config.auth0)
  } catch {
    return dependencyFailure(repositoryContext.requestId)
  }

  if (!session) {
    let hadCookie = false
    try {
      hadCookie = dependencies.hasSessionCookie
        ? await dependencies.hasSessionCookie()
        : false
    } catch {
      return dependencyFailure(repositoryContext.requestId)
    }
    return contextFailure(
      repositoryContext.requestId,
      hadCookie
        ? API_ERROR_CODES.AUTHENTICATION_INVALID
        : API_ERROR_CODES.AUTHENTICATION_REQUIRED,
      hadCookie
        ? "Authentication could not be verified."
        : "Authentication is required.",
      401
    )
  }

  let identity: TrustedAuthIdentity
  try {
    identity = await dependencies.getTrustedIdentity(config.auth0, session)
  } catch {
    return contextFailure(
      repositoryContext.requestId,
      API_ERROR_CODES.AUTHENTICATION_INVALID,
      "Authentication could not be verified.",
      401
    )
  }

  let repositories: AccountApiRepositories
  try {
    const db = await dependencies.getDatabase(config)
    repositories = dependencies.createRepositories(db)
  } catch {
    return dependencyFailure(repositoryContext.requestId)
  }

  let principalResult
  try {
    principalResult = await dependencies.resolvePrincipal(
      repositoryContext,
      {
        identityLinks: repositories.identityLinks,
        users: repositories.users,
        expectedIssuer: config.auth0.issuerBaseUrl,
        connectionClaimNamespace: config.auth0.connectionClaimNamespace,
        allowedConnections: config.auth0.allowedConnections,
      },
      { identity }
    )
  } catch {
    return dependencyFailure(repositoryContext.requestId)
  }

  if (!principalResult.ok) {
    return classifyPrincipalDenial(
      repositoryContext.requestId,
      principalResult.reasonCode
    )
  }

  const authenticatedRepositoryContext: RepositoryContext = Object.freeze({
    ...repositoryContext,
    actorUserId: principalResult.principal.userId,
    securityVersion: principalResult.securityVersion,
  })

  let webAuthority: WebSessionAuthorityResult
  try {
    webAuthority = await (
      dependencies.validateWebSession ?? validateWebSessionAuthority
    )({
      sdkSession: session,
      principal: principalResult.principal,
      currentSecurityVersion: principalResult.securityVersion,
      repositoryContext: authenticatedRepositoryContext,
      webSessions: repositories.webSessions,
      sessionConfig: config.session,
    })
  } catch {
    return dependencyFailure(repositoryContext.requestId)
  }

  if (!webAuthority.ok) {
    if (webAuthority.code === "DEPENDENCY_UNAVAILABLE") {
      return dependencyFailure(repositoryContext.requestId)
    }
    return contextFailure(
      repositoryContext.requestId,
      webAuthority.code === "AUTHENTICATION_INVALID"
        ? API_ERROR_CODES.AUTHENTICATION_INVALID
        : API_ERROR_CODES.SESSION_REVOKED,
      webAuthority.code === "AUTHENTICATION_INVALID"
        ? "Authentication could not be verified."
        : "The session is no longer active.",
      401
    )
  }

  return Object.freeze({
    ok: true,
    config,
    repositories,
    repositoryContext: authenticatedRepositoryContext,
    principal: principalResult.principal,
    securityVersion: principalResult.securityVersion,
    webSessionRef: webAuthority.webSessionRef,
    webSession: webAuthority.session,
  })
}

/**
 * Server-page context that derives the strictly minimized registration hint
 * from the same SDK session used for authentication. The hint remains outside
 * the principal and every authorization/capability input.
 */
export async function getAuthenticatedAccountApiContextWithRegistrationHints(
  requestId?: string,
  dependencies: AccountApiContextDependencies = defaultAuthenticatedContextDependencies
): Promise<AccountApiContextWithRegistrationHintsResult> {
  let capturedConfig: AppConfig | undefined
  let sessionPromise: Promise<SessionData | null> | undefined
  const loadConfigOnce = () => {
    capturedConfig ??= dependencies.loadConfig()
    return capturedConfig
  }
  const getSessionOnce: AccountApiContextDependencies["getSession"] = (
    config
  ) => {
    sessionPromise ??= dependencies.getSession(config)
    return sessionPromise
  }
  const result = await getAuthenticatedAccountApiContext(requestId, {
    ...dependencies,
    loadConfig: loadConfigOnce,
    getSession: getSessionOnce,
  })
  if (!result.ok) {
    return Object.freeze({
      ...result,
      loginEnabled:
        capturedConfig?.auth0.enabled === true &&
        capturedConfig.auth0.loginEnabled,
    })
  }

  const session = await sessionPromise
  return Object.freeze({
    ...result,
    registrationProfileHints: readUpstreamRegistrationProfileHints(session),
  })
}

export async function getAuthenticatedAccountApiContextForSession(
  session: SessionData,
  requestId?: string
): Promise<AccountApiContextResult> {
  return getAuthenticatedAccountApiContext(requestId, {
    ...defaultAuthenticatedContextDependencies,
    getSession: async () => session,
  })
}

export function accountApiContextFailureResponse(
  failure: AccountApiContextFailure
): Response {
  return apiV1Error(
    failure.requestId,
    failure.code as ApiErrorCode,
    failure.message,
    failure.status
  )
}

export function accountApiDependencyUnavailableResponse(
  requestId: string
): Response {
  return apiV1Error(
    requestId,
    API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
    "A required service is temporarily unavailable.",
    503
  )
}

export function accountApiInternalErrorResponse(requestId: string): Response {
  return apiV1Error(
    requestId,
    API_ERROR_CODES.INTERNAL_ERROR,
    "The request could not be completed.",
    500
  )
}

export async function getAccountApiContext(requestId?: string) {
  const repositoryContext = createApiRepositoryContext(requestId)
  const config = loadConfig()
  const client = await connectMongo()
  const db = client.db(config.mongodb.dbName)
  const repositories = createAccountRepositories(db)
  return { config, repositories, repositoryContext }
}
