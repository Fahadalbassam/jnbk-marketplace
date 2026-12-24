import "server-only"

import type { SessionData } from "@auth0/nextjs-auth0/types"

import { extractConnectionClaim } from "@/lib/auth/auth0-claims"
import { createAuth0Client } from "@/lib/auth/auth0-client"
import { createAuthSessionError } from "@/lib/auth/auth-session-errors"
import type {
  AuthSessionDeps,
  JnbkPrincipalSessionDeps,
  TrustedAuthIdentity,
} from "@/lib/auth/auth-session.types"
import type {
  JnbkPrincipal,
  TrustedAuth0ClaimsInput,
} from "@/lib/auth/auth-types"
import { normalizeTrustedAuth0Claims } from "@/lib/auth/auth0-claims"
import {
  assertResolvablePrincipal,
  resolvePrincipal,
} from "@/lib/auth/principal-resolution"
import { validateWebSessionAuthority } from "@/lib/auth/web-session-authority"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import { loadConfig } from "@/lib/config"

function sessionAuthenticatedAt(session: SessionData): Date {
  const createdAt = session.internal?.createdAt
  if (typeof createdAt === "number" && Number.isFinite(createdAt)) {
    return new Date(createdAt * 1000)
  }
  return new Date()
}

function sessionToTrustedClaims(
  session: SessionData,
  config: EnabledAuth0Config
): TrustedAuth0ClaimsInput {
  const user = session.user
  return Object.freeze({
    iss: config.issuerBaseUrl,
    sub: user.sub,
    connectionClaim: extractConnectionClaim(
      user as Record<string, unknown>,
      config.connectionClaimNamespace
    ),
    email: user.email,
    email_verified: user.email_verified,
  })
}

function assertTrustedIdentity(
  session: SessionData,
  config: EnabledAuth0Config
): TrustedAuthIdentity {
  if (typeof session.user?.sub !== "string" || session.user.sub.length === 0) {
    throw createAuthSessionError("SESSION_INVALID")
  }

  const normalized = normalizeTrustedAuth0Claims(
    sessionToTrustedClaims(session, config),
    {
      expectedIssuer: config.issuerBaseUrl,
      connectionClaimNamespace: config.connectionClaimNamespace,
      allowedConnections: config.allowedConnections,
    }
  )
  return Object.freeze({
    issuer: normalized.issuer,
    subject: normalized.subject,
    connection: normalized.connection,
    authenticatedAt: sessionAuthenticatedAt(session),
  })
}

function createDefaultSessionDeps(): AuthSessionDeps {
  const config = loadConfig()
  return {
    auth0: config.auth0,
    getSession: async () => {
      if (!config.auth0.enabled) {
        return null
      }
      const client = createAuth0Client(config.auth0)
      return client.getSession()
    },
  }
}

let injectableSessionDeps: AuthSessionDeps | null = null

export function setAuthSessionDepsForTests(deps: AuthSessionDeps | null): void {
  injectableSessionDeps = deps
}

function resolveSessionDeps(
  overrides?: Partial<AuthSessionDeps>
): AuthSessionDeps {
  if (overrides?.auth0 !== undefined && overrides?.getSession !== undefined) {
    return {
      auth0: overrides.auth0,
      getSession: overrides.getSession,
    }
  }

  if (injectableSessionDeps) {
    return {
      auth0: overrides?.auth0 ?? injectableSessionDeps.auth0,
      getSession: overrides?.getSession ?? injectableSessionDeps.getSession,
    }
  }

  const base = createDefaultSessionDeps()
  return {
    auth0: overrides?.auth0 ?? base.auth0,
    getSession: overrides?.getSession ?? base.getSession,
  }
}

export async function getOptionalTrustedAuthIdentity(
  overrides?: Partial<AuthSessionDeps>
): Promise<TrustedAuthIdentity | null> {
  const deps = resolveSessionDeps(overrides)
  if (!deps.auth0.enabled) {
    return null
  }

  const session = await deps.getSession()
  if (!session) {
    return null
  }

  try {
    return assertTrustedIdentity(session, deps.auth0)
  } catch {
    return null
  }
}

export async function requireTrustedAuthIdentity(
  overrides?: Partial<AuthSessionDeps>
): Promise<TrustedAuthIdentity> {
  const deps = resolveSessionDeps(overrides)
  if (!deps.auth0.enabled) {
    throw createAuthSessionError("SESSION_DISABLED")
  }

  const session = await deps.getSession()
  if (!session) {
    throw createAuthSessionError("SESSION_MISSING")
  }

  return assertTrustedIdentity(session, deps.auth0)
}

export async function getOptionalJnbkPrincipal(
  deps: JnbkPrincipalSessionDeps
): Promise<JnbkPrincipal | null> {
  const sessionDeps = resolveSessionDeps(deps)
  if (!sessionDeps.auth0.enabled) {
    return null
  }
  const session = await sessionDeps.getSession()
  if (!session) return null
  let identity: TrustedAuthIdentity
  try {
    identity = assertTrustedIdentity(session, sessionDeps.auth0)
  } catch {
    return null
  }

  const result = await resolvePrincipal(
    deps.repositoryContext,
    deps.principal,
    {
      identity,
    }
  )

  if (!result.ok) {
    return null
  }
  if (!deps.webSessions || !deps.sessionConfig) return null
  const authority = await validateWebSessionAuthority({
    sdkSession: session,
    principal: result.principal,
    currentSecurityVersion: result.securityVersion,
    repositoryContext: deps.repositoryContext,
    webSessions: deps.webSessions,
    sessionConfig: deps.sessionConfig,
    now: deps.now,
  })
  return authority.ok ? authority.principal : null
}

export async function requireJnbkPrincipal(
  deps: JnbkPrincipalSessionDeps
): Promise<JnbkPrincipal> {
  const sessionDeps = resolveSessionDeps(deps)
  if (!sessionDeps.auth0.enabled) {
    throw createAuthSessionError("SESSION_DISABLED")
  }
  const session = await sessionDeps.getSession()
  if (!session) {
    throw createAuthSessionError("SESSION_MISSING")
  }
  const identity = assertTrustedIdentity(session, sessionDeps.auth0)
  const result = await resolvePrincipal(
    deps.repositoryContext,
    deps.principal,
    {
      identity,
    }
  )
  if (!result.ok) return assertResolvablePrincipal(result)
  if (!deps.webSessions || !deps.sessionConfig) {
    throw createAuthSessionError("SESSION_DEPENDENCY_UNAVAILABLE")
  }

  const authority = await validateWebSessionAuthority({
    sdkSession: session,
    principal: result.principal,
    currentSecurityVersion: result.securityVersion,
    repositoryContext: deps.repositoryContext,
    webSessions: deps.webSessions,
    sessionConfig: deps.sessionConfig,
    now: deps.now,
  })
  if (!authority.ok) {
    throw createAuthSessionError(
      authority.code === "AUTHENTICATION_INVALID"
        ? "SESSION_INVALID"
        : authority.code === "SESSION_REVOKED"
          ? "SESSION_REVOKED"
          : "SESSION_DEPENDENCY_UNAVAILABLE"
    )
  }
  return authority.principal
}
