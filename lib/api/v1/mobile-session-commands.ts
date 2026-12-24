import "server-only"

import { randomUUID } from "node:crypto"

import {
  createAccountRepositories,
  type AccountApiRepositories,
} from "@/lib/api/v1/account-api-repositories"
import type { MobileBearerPrincipalContext, MobileProtectedRouteContext } from "@/lib/api/v1/mobile-route-context"
import type { MobileSessionBootstrapInput } from "@/lib/contracts/mobile-session-schemas"
import { connectMongo } from "@/lib/db/client"
import type { MobileDeviceSessionProjection } from "@/lib/db/repositories/mobile-device-session-document"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { runWithOptionalTransaction } from "@/lib/db/run-with-transaction"
import { parseInternalUserId } from "@/lib/db/object-id"

export type MobileCommandFailure = Readonly<{
  ok: false
  code: "IDEMPOTENCY_CONFLICT" | "IN_PROGRESS" | "STATE_CONFLICT" | "UNAVAILABLE"
}>

class MobileCommandAbort extends Error {
  constructor(readonly failure: MobileCommandFailure) {
    super("Mobile command aborted")
    this.name = "MobileCommandAbort"
  }
}

function classifyCommandException(error: unknown): MobileCommandFailure {
  return error instanceof MobileCommandAbort
    ? error.failure
    : { ok: false, code: "UNAVAILABLE" }
}

export type MobileCommandDependencies = Readonly<{
  runTransaction: <T>(
    config: MobileBearerPrincipalContext["config"],
    run: (repositories: AccountApiRepositories, context: RepositoryContext) => Promise<T>
  ) => Promise<T>
}>

const defaultDependencies: MobileCommandDependencies = {
  runTransaction: async (config, run) => {
    const client = await connectMongo()
    const db = client.db(config.mongodb.dbName)
    return runWithOptionalTransaction(client, db, async (session) => {
      const repositories = createAccountRepositories(db)
      const context = Object.freeze({
        requestId: randomUUID(),
        correlationId: randomUUID(),
        actorUserId: parseInternalUserId(
          "00000000-0000-4000-8000-000000000000"
        ),
        securityVersion: 1,
        session,
      }) as unknown as RepositoryContext
      return run(repositories, context)
    })
  },
}

async function withContext<T>(
  auth: MobileBearerPrincipalContext,
  dependencies: MobileCommandDependencies,
  run: (repositories: AccountApiRepositories, context: RepositoryContext) => Promise<T>
): Promise<T> {
  return dependencies.runTransaction(auth.config, async (repositories, base) => {
    const result = await run(
      repositories,
      Object.freeze({
        ...base,
        requestId: auth.requestId,
        correlationId: auth.repositoryContext.correlationId,
        actorUserId: auth.principal.userId,
        securityVersion: auth.securityVersion,
      })
    )
    if (
      result &&
      typeof result === "object" &&
      "ok" in result &&
      result.ok === false
    ) {
      throw new MobileCommandAbort(result as unknown as MobileCommandFailure)
    }
    return result
  })
}

function classifyExisting(
  requestDigest: string,
  record: {
    requestDigest: string
    state: string
  }
): MobileCommandFailure | null {
  if (record.requestDigest !== requestDigest) {
    return { ok: false, code: "IDEMPOTENCY_CONFLICT" }
  }
  if (record.state !== "COMPLETED") {
    return { ok: false, code: "IN_PROGRESS" }
  }
  return null
}

export async function bootstrapMobileSessionCommand(
  auth: MobileBearerPrincipalContext,
  input: MobileSessionBootstrapInput,
  idempotencyKeyFingerprint: string,
  requestDigest: string,
  dependencies: MobileCommandDependencies = defaultDependencies
): Promise<
  | { ok: true; session: MobileDeviceSessionProjection; reused: boolean }
  | MobileCommandFailure
> {
  try {
    return await withContext(auth, dependencies, async (repositories, context) => {
      const claim = await repositories.unsafeCommandIdempotency.claim(context, {
        recordId: randomUUID(),
        actorUserId: auth.principal.userId,
        operation: "mobile.session.bootstrap",
        keyFingerprint: idempotencyKeyFingerprint,
        requestDigest,
        resourceId: input.installationId,
      })
      if (!claim.ok) return { ok: false as const, code: "UNAVAILABLE" as const }
      if (!claim.value.claimed) {
        const classified = classifyExisting(requestDigest, claim.value.record)
        if (classified) return classified
        const replayed = await repositories.mobileDeviceSessions.findActiveByInstallation(
          context,
          auth.principal.userId,
          input.installationId
        )
        return replayed.ok && replayed.value
          ? { ok: true as const, session: replayed.value, reused: true }
          : { ok: false as const, code: "STATE_CONFLICT" as const }
      }

      const currentUser = await repositories.users.findByUserId(
        context,
        auth.principal.userId
      )
      if (
        !currentUser.ok ||
        !currentUser.value ||
        currentUser.value.securityVersion !== auth.securityVersion
      ) {
        return { ok: false as const, code: "STATE_CONFLICT" as const }
      }
      const locked = await repositories.users.updateUser(
        context,
        auth.principal.userId,
        currentUser.value.version,
        {}
      )
      if (!locked.ok) return { ok: false as const, code: "STATE_CONFLICT" as const }

      const created = await repositories.mobileDeviceSessions.createOrReuseForInstallation(
        context,
        {
          userId: auth.principal.userId,
          ...input,
          securityVersion: auth.securityVersion,
          idleSeconds: auth.config.auth0.enabled
            ? auth.config.auth0.mobileDeviceSessionIdleSeconds!
            : 0,
          absoluteSeconds: auth.config.auth0.enabled
            ? auth.config.auth0.mobileDeviceSessionAbsoluteSeconds!
            : 0,
          maxActiveSessions: auth.config.auth0.enabled
            ? auth.config.auth0.mobileMaxActiveSessions!
            : 0,
          now: new Date(),
        }
      )
      if (!created.ok) {
        return {
          ok: false as const,
          code: created.code === "STATE_CONFLICT" ? "STATE_CONFLICT" as const : "UNAVAILABLE" as const,
        }
      }
      if (claim.value.claimed) {
        const completed = await repositories.unsafeCommandIdempotency.complete(
          context,
          claim.value.record._id,
          claim.value.record.version,
          created.value.session.version
        )
        if (!completed.ok) return { ok: false as const, code: "UNAVAILABLE" as const }
      }
      return { ok: true as const, ...created.value }
    })
  } catch (error) {
    return classifyCommandException(error)
  }
}

export async function revokeCurrentMobileSessionCommand(
  auth: MobileProtectedRouteContext,
  idempotencyKeyFingerprint: string,
  requestDigest: string,
  dependencies: MobileCommandDependencies = defaultDependencies
): Promise<{ ok: true } | MobileCommandFailure> {
  try {
    return await withContext(auth, dependencies, async (repositories, context) => {
      const claim = await repositories.unsafeCommandIdempotency.claim(context, {
        recordId: randomUUID(),
        actorUserId: auth.principal.userId,
        operation: "mobile.session.logout-current",
        keyFingerprint: idempotencyKeyFingerprint,
        requestDigest,
        resourceId: auth.deviceSession.deviceSessionId,
      })
      if (!claim.ok) return { ok: false as const, code: "UNAVAILABLE" as const }
      if (!claim.value.claimed) {
        const classified = classifyExisting(requestDigest, claim.value.record)
        return classified ?? { ok: true as const }
      }
      const current = await repositories.mobileDeviceSessions.findByIdForUser(
        context,
        auth.deviceSession.deviceSessionId,
        auth.principal.userId
      )
      if (!current.ok || !current.value) {
        return { ok: false as const, code: "STATE_CONFLICT" as const }
      }
      const revoked = await repositories.mobileDeviceSessions.revokeCurrent(
        context,
        current.value,
        new Date()
      )
      if (!revoked.ok) return { ok: false as const, code: "UNAVAILABLE" as const }
      const completed = await repositories.unsafeCommandIdempotency.complete(
        context,
        claim.value.record._id,
        claim.value.record.version,
        revoked.value.version
      )
      return completed.ok
        ? { ok: true as const }
        : { ok: false as const, code: "UNAVAILABLE" as const }
    })
  } catch (error) {
    return classifyCommandException(error)
  }
}

export async function revokeAllMobileSessionsCommand(
  auth: MobileProtectedRouteContext,
  idempotencyKeyFingerprint: string,
  requestDigest: string,
  dependencies: MobileCommandDependencies = defaultDependencies
): Promise<{ ok: true; securityVersion: number } | MobileCommandFailure> {
  try {
    return await withContext(auth, dependencies, async (repositories, context) => {
      const claim = await repositories.unsafeCommandIdempotency.claim(context, {
        recordId: randomUUID(),
        actorUserId: auth.principal.userId,
        operation: "mobile.session.logout-all",
        keyFingerprint: idempotencyKeyFingerprint,
        requestDigest,
        resourceId: auth.principal.userId,
      })
      if (!claim.ok) return { ok: false as const, code: "UNAVAILABLE" as const }
      if (!claim.value.claimed) {
        const classified = classifyExisting(requestDigest, claim.value.record)
        if (classified) return classified
        return {
          ok: true as const,
          securityVersion: claim.value.record.resourceVersion!,
        }
      }

      const incremented = await repositories.users.incrementSecurityVersion(
        context,
        auth.principal.userId,
        auth.securityVersion
      )
      if (!incremented.ok) {
        return { ok: false as const, code: "STATE_CONFLICT" as const }
      }
      const revoked = await repositories.mobileDeviceSessions.revokeAllForUser(
        context,
        auth.principal.userId,
        new Date()
      )
      if (!revoked.ok) return { ok: false as const, code: "UNAVAILABLE" as const }
      const completed = await repositories.unsafeCommandIdempotency.complete(
        context,
        claim.value.record._id,
        claim.value.record.version,
        incremented.value.securityVersion
      )
      if (!completed.ok) return { ok: false as const, code: "UNAVAILABLE" as const }
      return {
        ok: true as const,
        securityVersion: incremented.value.securityVersion,
      }
    })
  } catch (error) {
    return classifyCommandException(error)
  }
}
