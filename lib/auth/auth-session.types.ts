import "server-only"

import type { SessionData } from "@auth0/nextjs-auth0/types"

import type { TrustedExternalIdentity } from "@/lib/auth/trusted-external-identity"
import type { PrincipalResolutionDeps } from "@/lib/auth/principal-resolution"
import type { Auth0Config } from "@/lib/config/auth0-schema"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import type { AppConfig } from "@/lib/config/schema"
import type { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"

export type TrustedAuthIdentity = TrustedExternalIdentity

export type AuthSessionReader = () => Promise<SessionData | null>

export type AuthSessionDeps = Readonly<{
  getSession: AuthSessionReader
  auth0: Auth0Config
}>

export type JnbkPrincipalSessionDeps = AuthSessionDeps &
  Readonly<{
    principal: PrincipalResolutionDeps
    repositoryContext: RepositoryContext
    webSessions?: WebSessionRepository
    sessionConfig?: AppConfig["session"]
    now?: Date
  }>
