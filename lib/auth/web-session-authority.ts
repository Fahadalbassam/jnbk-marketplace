import "server-only"

import type { SessionData } from "@auth0/nextjs-auth0/types"

import {
  digestWebSessionRef,
  readJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { AppConfig } from "@/lib/config/schema"
import type { WebSessionProjection } from "@/lib/db/repositories/web-session-document"
import type { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

export type WebSessionAuthorityFailureCode =
  "AUTHENTICATION_INVALID" | "SESSION_REVOKED" | "DEPENDENCY_UNAVAILABLE"

export type WebSessionAuthorityResult =
  | Readonly<{
      ok: true
      principal: JnbkPrincipal
      securityVersion: number
      webSessionRef: string
      session: WebSessionProjection
    }>
  | Readonly<{
      ok: false
      code: WebSessionAuthorityFailureCode
    }>

export type ValidateWebSessionInput = Readonly<{
  sdkSession: SessionData
  principal: JnbkPrincipal
  currentSecurityVersion: number
  repositoryContext: RepositoryContext
  webSessions: WebSessionRepository
  sessionConfig: AppConfig["session"]
  now?: Date
  touch?: boolean
}>

export async function validateWebSessionAuthority(
  input: ValidateWebSessionInput
): Promise<WebSessionAuthorityResult> {
  const metadata = readJnbkSessionMetadata(input.sdkSession)
  if (!metadata) {
    return Object.freeze({ ok: false, code: "AUTHENTICATION_INVALID" })
  }

  let tokenDigest: string
  try {
    tokenDigest = digestWebSessionRef(
      input.sessionConfig.secret,
      metadata.webSessionRef
    )
  } catch {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }

  let found
  try {
    found = await input.webSessions.findActiveByDigestForUser(
      input.repositoryContext,
      tokenDigest,
      input.principal.userId
    )
  } catch {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  if (!found.ok) {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  const session = found.value
  if (!session) {
    return Object.freeze({ ok: false, code: "SESSION_REVOKED" })
  }

  const now = input.now ?? new Date()
  if (
    session.userId !== input.principal.userId ||
    session.identityLinkId !== input.principal.identityLinkId ||
    session.status !== "active" ||
    session.securityVersion !== input.currentSecurityVersion ||
    session.idleExpiresAt.getTime() <= now.getTime() ||
    session.absoluteExpiresAt.getTime() <= now.getTime()
  ) {
    return Object.freeze({ ok: false, code: "SESSION_REVOKED" })
  }

  if (input.touch === false) {
    return Object.freeze({
      ok: true,
      principal: input.principal,
      securityVersion: input.currentSecurityVersion,
      webSessionRef: metadata.webSessionRef,
      session,
    })
  }

  let touched
  try {
    touched = await input.webSessions.touchIdleExpiry(
      input.repositoryContext,
      session,
      now,
      input.sessionConfig.idleSeconds
    )
  } catch {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  if (!touched.ok) {
    return Object.freeze({
      ok: false,
      code:
        touched.code === "VERSION_CONFLICT" || touched.code === "STATE_CONFLICT"
          ? "SESSION_REVOKED"
          : "DEPENDENCY_UNAVAILABLE",
    })
  }

  return Object.freeze({
    ok: true,
    principal: input.principal,
    securityVersion: input.currentSecurityVersion,
    webSessionRef: metadata.webSessionRef,
    session: touched.value,
  })
}
