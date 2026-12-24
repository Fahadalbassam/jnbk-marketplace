import "server-only"

import { randomUUID } from "node:crypto"
import type { Db } from "mongodb"
import type { AppConfig } from "@/lib/config/schema"
import { parseInternalUserId } from "@/lib/db/object-id"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

export type SocketIdentity = Readonly<{
  userId: string
  sessionId: string
  securityVersion: number
}>

export function socketRepositoryContext(
  identity: SocketIdentity
): RepositoryContext {
  return Object.freeze({
    actorUserId: parseInternalUserId(identity.userId),
    securityVersion: identity.securityVersion,
    requestId: randomUUID(),
    correlationId: randomUUID(),
  })
}

/** Every call reads durable authority. Ticket expiry does not extend session expiry. */
export async function validateSocketAuthority(
  db: Db,
  config: AppConfig,
  identity: SocketIdentity,
  now = new Date()
): Promise<boolean> {
  if (!config.auth0.enabled) return false
  const ctx = socketRepositoryContext(identity)
  const [user, session] = await Promise.all([
    new UserRepository({ db }).findByUserId(ctx, ctx.actorUserId),
    new WebSessionRepository({ db }).findActiveByIdForUser(
      ctx,
      identity.sessionId,
      ctx.actorUserId
    ),
  ])
  if (!user.ok || !session.ok) throw new Error("DEPENDENCY_UNAVAILABLE")
  if (
    !user.value ||
    !session.value ||
    user.value.accountState !== "enabled" ||
    user.value.deletedAt ||
    user.value.securityVersion !== identity.securityVersion ||
    session.value.securityVersion !== identity.securityVersion ||
    session.value.idleExpiresAt.getTime() <= now.getTime() ||
    session.value.absoluteExpiresAt.getTime() <= now.getTime()
  )
    return false
  const link = await new IdentityLinkRepository({ db }).findByLinkId(
    ctx,
    session.value.identityLinkId
  )
  if (!link.ok) throw new Error("DEPENDENCY_UNAVAILABLE")
  return Boolean(
    link.value &&
    link.value.status === "active" &&
    link.value.userId === ctx.actorUserId &&
    link.value.issuer === config.auth0.issuerBaseUrl &&
    config.auth0.allowedConnections.includes(link.value.connection)
  )
}
