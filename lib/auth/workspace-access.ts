import "server-only"

import { cache } from "react"
import type { SessionData } from "@auth0/nextjs-auth0/types"

import {
  getAccountApiContext,
  type AccountApiRepositories,
} from "@/lib/api/v1/account-route-context"
import {
  createAuthSessionError,
  AuthSessionError,
} from "@/lib/auth/auth-session-errors"
import { requireJnbkPrincipal } from "@/lib/auth/auth-session"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { loadConfig } from "@/lib/config"
import type { AppConfig } from "@/lib/config/schema"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

export type WorkspaceGuestAccess = Readonly<{ status: "guest" }>

export type WorkspaceUnavailableAccess = Readonly<{ status: "unavailable" }>

export type WorkspaceAuthenticatedAccess = Readonly<{
  status: "authenticated"
  principal: JnbkPrincipal
}>

export type WorkspaceAccess =
  | WorkspaceGuestAccess
  | WorkspaceUnavailableAccess
  | WorkspaceAuthenticatedAccess

type WorkspaceAccountContext = Readonly<{
  repositories: AccountApiRepositories
  repositoryContext: RepositoryContext
}>

export type WorkspaceAccessDependencies = Readonly<{
  loadConfig: () => AppConfig
  getSession: (config: AppConfig) => Promise<SessionData | null>
  getAccountContext: () => Promise<WorkspaceAccountContext>
  requirePrincipal: typeof requireJnbkPrincipal
  hasSessionCookie?: () => Promise<boolean>
}>

const defaultDependencies: WorkspaceAccessDependencies = {
  loadConfig,
  getSession: async (config) => {
    if (!config.auth0.enabled) {
      throw createAuthSessionError("SESSION_DISABLED")
    }

    const { createAuth0Client } = await import("@/lib/auth/auth0-client")
    return createAuth0Client(config.auth0).getSession()
  },
  getAccountContext: getAccountApiContext,
  requirePrincipal: requireJnbkPrincipal,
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
}

/**
 * Resolve the strict Dashboard boundary.
 *
 * No usable Auth0 SDK session is represented as guest only while fresh login is
 * available. Disabled authentication or a disabled fresh-login flow becomes a
 * neutral unavailable state. Configuration, session-integrity,
 * principal-mapping, account-state, and repository failures stay exceptional
 * so private failures cannot silently degrade into public-looking content.
 */
export async function resolveWorkspaceAccess(
  dependencies: WorkspaceAccessDependencies = defaultDependencies
): Promise<WorkspaceAccess> {
  const config = dependencies.loadConfig()

  if (!config.auth0.enabled) {
    return Object.freeze({ status: "unavailable" })
  }

  const session = await dependencies.getSession(config)
  if (!session) {
    if (
      dependencies.hasSessionCookie &&
      (await dependencies.hasSessionCookie())
    ) {
      if (config.auth0.loginEnabled) {
        return Object.freeze({ status: "guest" })
      }
      throw createAuthSessionError("SESSION_INVALID")
    }
    return Object.freeze({
      status: config.auth0.loginEnabled ? "guest" : "unavailable",
    })
  }

  const { repositories, repositoryContext } =
    await dependencies.getAccountContext()
  let principal: JnbkPrincipal
  try {
    principal = await dependencies.requirePrincipal({
      auth0: config.auth0,
      getSession: async () => session,
      repositoryContext,
      principal: {
        identityLinks: repositories.identityLinks,
        users: repositories.users,
        expectedIssuer: config.auth0.issuerBaseUrl,
        connectionClaimNamespace: config.auth0.connectionClaimNamespace,
        allowedConnections: config.auth0.allowedConnections,
      },
      webSessions: repositories.webSessions,
      sessionConfig: config.session,
    })
  } catch (error) {
    if (
      error instanceof AuthSessionError &&
      (error.code === "SESSION_REVOKED" || error.code === "SESSION_INVALID") &&
      config.auth0.loginEnabled
    ) {
      return Object.freeze({ status: "guest" })
    }
    throw error
  }

  return Object.freeze({ status: "authenticated", principal })
}

export const getWorkspaceAccess = cache(resolveWorkspaceAccess)
