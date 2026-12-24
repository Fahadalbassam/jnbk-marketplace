import "server-only"

import { randomUUID } from "node:crypto"
import { cache } from "react"
import type { SessionData } from "@auth0/nextjs-auth0/types"

import { createAuth0Client } from "@/lib/auth/auth0-client"
import { getOptionalJnbkPrincipal } from "@/lib/auth/auth-session"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { loadConfig } from "@/lib/config"
import {
  loadAuthProxyConfig,
  type AuthProxyConfig,
} from "@/lib/config/load-auth-proxy-config"
import { connectMongo } from "@/lib/db/client"
import { parseInternalUserId } from "@/lib/db/object-id"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import {
  AUTHENTICATED_VIEWER,
  GUEST_VIEWER,
  UNAVAILABLE_VIEWER,
  type ViewerPresentation,
} from "@/features/viewer/types"

const PUBLIC_READ_ACTOR = parseInternalUserId(
  "00000000-0000-4000-8000-000000000000"
)

export type ViewerResolverDependencies = Readonly<{
  loadAuthConfig: () => AuthProxyConfig
  getSession: (config: AuthProxyConfig["auth0"]) => Promise<SessionData | null>
  resolveMappedPrincipal: (
    session: SessionData
  ) => Promise<JnbkPrincipal | null>
}>

function createPublicReadContext(): RepositoryContext {
  return Object.freeze({
    requestId: randomUUID(),
    correlationId: randomUUID(),
    actorUserId: PUBLIC_READ_ACTOR,
    securityVersion: 1,
  })
}

async function defaultResolveMappedPrincipal(
  session: SessionData
): Promise<JnbkPrincipal | null> {
  const config = loadConfig()
  if (!config.auth0.enabled) {
    return null
  }

  const client = await connectMongo()
  const db = client.db(config.mongodb.dbName)

  return getOptionalJnbkPrincipal({
    auth0: config.auth0,
    getSession: async () => session,
    principal: {
      identityLinks: new IdentityLinkRepository({ db }),
      users: new UserRepository({ db }),
      expectedIssuer: config.auth0.issuerBaseUrl,
      connectionClaimNamespace: config.auth0.connectionClaimNamespace,
      allowedConnections: config.auth0.allowedConnections,
    },
    repositoryContext: createPublicReadContext(),
    webSessions: new WebSessionRepository({ db }),
    sessionConfig: config.session,
  })
}

const defaultDependencies: ViewerResolverDependencies = {
  loadAuthConfig: loadAuthProxyConfig,
  getSession: async (config) => {
    if (!config.enabled) {
      return null
    }
    return createAuth0Client(config).getSession()
  },
  resolveMappedPrincipal: defaultResolveMappedPrincipal,
}

export type ViewerResolution = Readonly<{
  presentation: ViewerPresentation
  principal: JnbkPrincipal | null
}>

const GUEST_RESOLUTION: ViewerResolution = Object.freeze({
  presentation: GUEST_VIEWER,
  principal: null,
})

const UNAVAILABLE_RESOLUTION: ViewerResolution = Object.freeze({
  presentation: UNAVAILABLE_VIEWER,
  principal: null,
})

export async function resolveViewer(
  dependencies: ViewerResolverDependencies = defaultDependencies
): Promise<ViewerResolution> {
  try {
    const authConfig = dependencies.loadAuthConfig()
    if (!authConfig.auth0.enabled) {
      return UNAVAILABLE_RESOLUTION
    }

    const session = await dependencies.getSession(authConfig.auth0)
    if (!session) {
      return authConfig.auth0.loginEnabled
        ? GUEST_RESOLUTION
        : UNAVAILABLE_RESOLUTION
    }

    const principal = await dependencies.resolveMappedPrincipal(session)
    if (!principal) {
      return authConfig.auth0.loginEnabled
        ? GUEST_RESOLUTION
        : UNAVAILABLE_RESOLUTION
    }

    return Object.freeze({
      presentation: AUTHENTICATED_VIEWER,
      principal,
    })
  } catch {
    return UNAVAILABLE_RESOLUTION
  }
}

export async function resolveViewerPrincipal(
  dependencies: ViewerResolverDependencies = defaultDependencies
): Promise<JnbkPrincipal | null> {
  return (await resolveViewer(dependencies)).principal
}

const getCurrentViewerResolution = cache(() =>
  resolveViewer(defaultDependencies)
)

export async function getCurrentViewerPrincipal(): Promise<JnbkPrincipal | null> {
  return (await getCurrentViewerResolution()).principal
}

export async function getCurrentViewerPresentation(): Promise<ViewerPresentation> {
  return (await getCurrentViewerResolution()).presentation
}
