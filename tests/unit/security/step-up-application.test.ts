import { describe, expect, it } from "vitest"
import type { Collection, Db } from "mongodb"

import {
  AccountSecurityEventRequestError,
  createAccountSecurityEventRequest,
  createStepUpSecurityEventRequest,
  type GenericAccountSecurityEventRequest,
  type StepUpSecurityEventRequest,
} from "@/lib/auth/account-security-events"
import type { StepUpReplayDocument } from "@/lib/db/repositories/step-up-replay-document"
import { parseInternalUserId } from "@/lib/db/object-id"
import { digestRateLimitKey } from "@/lib/security/rate-limit/types"
import {
  consumeStepUpEvidence,
  createStepUpAuthority,
  issueStepUpEvidence,
  StepUpAuthorityKeyMaterialError,
  verifyStepUpEvidence,
} from "@/lib/security/step-up/application"
import { STEP_UP_MAX_HIGH_RISK_AGE_MS } from "@/lib/security/step-up/types"

const keyMaterial = "a".repeat(32)
const now = new Date("2026-08-25T12:00:00.000Z")
const userId = parseInternalUserId("00000000-0000-4000-8000-000000000701")

type Store = Map<string, StepUpReplayDocument>

function matchesFilter(
  doc: StepUpReplayDocument,
  filter: Record<string, unknown>
): boolean {
  for (const [key, value] of Object.entries(filter)) {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const operator = value as Record<string, unknown>
      if ("$gt" in operator) {
        const current = doc[key as keyof StepUpReplayDocument]
        const expected = operator.$gt
        const isGreater =
          current instanceof Date && expected instanceof Date
            ? current.getTime() > expected.getTime()
            : (current as number) > (expected as number)
        if (!isGreater) return false
        continue
      }
    }
    if (doc[key as keyof StepUpReplayDocument] !== value) {
      return false
    }
  }
  return true
}

function createReplayCollection(store: Store): Collection<StepUpReplayDocument> {
  return {
    insertOne: async (doc: StepUpReplayDocument) => {
      const duplicate = [...store.values()].some(
        (existing) =>
          existing.namespace === doc.namespace &&
          existing.keyDigest === doc.keyDigest
      )
      if (duplicate || store.has(doc._id)) {
        throw Object.assign(new Error("duplicate key"), {
          code: 11000,
          name: "MongoServerError",
        })
      }
      store.set(doc._id, { ...doc })
      return { acknowledged: true, insertedId: doc._id }
    },
    findOne: async (filter = {}) =>
      [...store.values()].find((doc) => matchesFilter(doc, filter)) ?? null,
    findOneAndUpdate: async (
      filter: Record<string, unknown>,
      update: {
        $set?: Record<string, unknown>
        $inc?: Record<string, number>
      },
      options: { returnDocument?: "before" | "after" } = {}
    ) => {
      const doc =
        [...store.values()].find((candidate) =>
          matchesFilter(candidate, filter)
        ) ?? null
      if (!doc) return null
      const next = { ...doc, ...(update.$set ?? {}) }
      if (update.$inc?.version) {
        next.version += update.$inc.version
      }
      store.set(next._id, next)
      return options.returnDocument === "after" ? next : doc
    },
  } as unknown as Collection<StepUpReplayDocument>
}

function authorityFor(store: Store) {
  const db = {
    collection: () => createReplayCollection(store),
  } as unknown as Db
  return createStepUpAuthority({ db, keyMaterial })
}

const bindings = Object.freeze({
  userId,
  identityLinkId: "link-1",
  webSessionId: "wsr-1",
  actionFamily: "settlement_beneficiary_write" as const,
  securityVersion: 2,
})

const ctx = Object.freeze({
  requestId: "req-app-1",
  correlationId: "corr-app-1",
  actorUserId: userId,
  securityVersion: 2,
})

function issueInput() {
  return Object.freeze({
    bindings,
    authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1" as const,
    authenticationMethods: Object.freeze(["pwd"]),
    authTime: now,
    now,
  })
}

describe("step-up application authority", () => {
  it("issues, verifies, and consumes evidence end-to-end", async () => {
    const store: Store = new Map()
    const authority = authorityFor(store)
    const issued = await issueStepUpEvidence(authority, ctx, issueInput())
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    expect(
      verifyStepUpEvidence(authority, issued.token, bindings, now)
    ).toMatchObject({ ok: true })

    const consumed = await consumeStepUpEvidence(
      authority,
      ctx,
      issued.token,
      bindings,
      now
    )
    expect(consumed).toMatchObject({ ok: true })

    const replay = await consumeStepUpEvidence(
      authority,
      ctx,
      issued.token,
      bindings,
      now
    )
    expect(replay).toEqual({ ok: false, reason: "replay_denied" })
  })

  it("reserves replay state only from the issued canonical payload", async () => {
    const store: Store = new Map()
    const authority = authorityFor(store)
    const reads = {
      bindings: 0,
      userId: 0,
      identityLinkId: 0,
      webSessionId: 0,
      actionFamily: 0,
      securityVersion: 0,
      authenticationContext: 0,
      authenticationMethods: 0,
      authTime: 0,
      now: 0,
    }
    const hostileBindings = Object.freeze({
      get userId() {
        reads.userId += 1
        return reads.userId <= 2 ? bindings.userId : "poisoned-user"
      },
      get identityLinkId() {
        reads.identityLinkId += 1
        return bindings.identityLinkId
      },
      get webSessionId() {
        reads.webSessionId += 1
        return reads.webSessionId <= 2
          ? bindings.webSessionId
          : "poisoned-session"
      },
      get actionFamily() {
        reads.actionFamily += 1
        return (reads.actionFamily <= 2
          ? "settlement_beneficiary_write"
          : "unsupported_after_validation") as typeof bindings.actionFamily
      },
      get securityVersion() {
        reads.securityVersion += 1
        return bindings.securityVersion
      },
    })
    const hostileInput = Object.freeze({
      get bindings() {
        reads.bindings += 1
        return hostileBindings
      },
      get authenticationContext() {
        reads.authenticationContext += 1
        return "AUTH0_OIDC_FRESH_LOGIN_V1" as const
      },
      get authenticationMethods() {
        reads.authenticationMethods += 1
        return Object.freeze(["pwd"])
      },
      get authTime() {
        reads.authTime += 1
        return now
      },
      get now() {
        reads.now += 1
        return reads.now <= 4 ? now : new Date(now.getTime() + 60_000)
      },
    })

    const issued = await issueStepUpEvidence(authority, ctx, hostileInput)
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    expect(reads).toEqual({
      bindings: 1,
      userId: 1,
      identityLinkId: 1,
      webSessionId: 1,
      actionFamily: 1,
      securityVersion: 1,
      authenticationContext: 1,
      authenticationMethods: 1,
      authTime: 1,
      now: 1,
    })

    const canonicalBindings = Object.freeze({
      userId: issued.payload.userId,
      identityLinkId: issued.payload.identityLinkId,
      webSessionId: issued.payload.webSessionId,
      actionFamily: issued.payload.actionFamily,
      securityVersion: issued.payload.securityVersion,
    })
    const replayRecord = [...store.values()][0]
    expect(replayRecord).toBeDefined()
    expect(replayRecord?.actionFamily).toBe(issued.payload.actionFamily)
    expect(replayRecord?.userBindingDigest).toBe(
      digestRateLimitKey("step_up_user", issued.payload.userId, keyMaterial)
    )
    expect(replayRecord?.sessionBindingDigest).toBe(
      digestRateLimitKey(
        "step_up_session",
        issued.payload.webSessionId,
        keyMaterial
      )
    )
    expect(replayRecord?.createdAt.toISOString()).toBe(issued.payload.issuedAt)
    expect(replayRecord?.expiresAt.toISOString()).toBe(
      issued.payload.expiresAt
    )

    const consumed = await consumeStepUpEvidence(
      authority,
      ctx,
      issued.token,
      canonicalBindings,
      new Date(issued.payload.issuedAt)
    )
    expect(consumed).toMatchObject({ ok: true })
  })

  it("rejects empty key material during authority construction", () => {
    const db = { collection: () => createReplayCollection(new Map()) } as unknown as Db
    expect(() => createStepUpAuthority({ db, keyMaterial: "" })).toThrow(
      StepUpAuthorityKeyMaterialError
    )
  })

  it("rejects short key material during authority construction", () => {
    const db = { collection: () => createReplayCollection(new Map()) } as unknown as Db
    expect(() =>
      createStepUpAuthority({ db, keyMaterial: "short-key" })
    ).toThrow(StepUpAuthorityKeyMaterialError)
  })

  it("accepts key material with at least 32 bytes", async () => {
    const db = { collection: () => createReplayCollection(new Map()) } as unknown as Db
    const authority = createStepUpAuthority({ db, keyMaterial: "x".repeat(32) })
    const issued = await issueStepUpEvidence(authority, ctx, issueInput())
    expect(issued.ok).toBe(true)
  })

  it("does not expose secret or key material on the authority object", () => {
    const suppliedKey = "z".repeat(32)
    const db = { collection: () => createReplayCollection(new Map()) } as unknown as Db
    const authority = createStepUpAuthority({ db, keyMaterial: suppliedKey })
    expect("secret" in authority).toBe(false)
    expect("keyMaterial" in authority).toBe(false)
    expect(Object.keys(authority)).not.toContain("secret")
    expect(Object.keys(authority)).not.toContain("keyMaterial")
    expect(Object.values(authority)).not.toContain(suppliedKey)
    const serialized = JSON.stringify(authority)
    expect(serialized).not.toContain("secret")
    expect(serialized).not.toContain("keyMaterial")
    expect(serialized).not.toContain(suppliedKey)
  })

  it("fails closed when replay reservation is unavailable", async () => {
    const failingDb = {
      collection: () => {
        throw new Error("unavailable")
      },
    } as unknown as Db
    const authority = createStepUpAuthority({ db: failingDb, keyMaterial })
    const issued = await issueStepUpEvidence(authority, ctx, issueInput())
    expect(issued).toEqual({ ok: false, reason: "replay_unavailable" })
  })

  it("builds security event requests without token, jti, or PII", () => {
    const event: StepUpSecurityEventRequest = createStepUpSecurityEventRequest({
      eventType: "step_up_failed",
      correlationId: "corr-safe",
      requestId: "req-safe",
      actorUserId: userId,
      actionFamily: "settlement_beneficiary_write",
      reasonCode: "STEP_UP_VERIFICATION_FAILED",
      occurredAt: now,
    })
    const serialized = JSON.stringify(event)
    expect(serialized).not.toMatch(/jti|token|email|phone|iban/i)
    expect(event.actionFamily).toBe("settlement_beneficiary_write")
  })

  it("creates generic security event requests for non-step-up events", () => {
    const input: GenericAccountSecurityEventRequest = {
      eventType: "identity_resolution_denied",
      correlationId: "corr-generic",
      requestId: "req-generic",
      actorUserId: userId,
      targetUserId: userId,
      identityLinkId: "link-1",
      reasonCode: "DENIED",
      occurredAt: now,
    }
    const event = createAccountSecurityEventRequest(input)
    expect(event).toEqual(input)
  })

  it("rejects step-up event types through the generic security event creator", () => {
    const polluted = {
      eventType: "step_up_failed",
      correlationId: "corr-bypass",
      requestId: "req-bypass",
      actorUserId: userId,
      targetUserId: userId,
      identityLinkId: "link-1",
      actionFamily: "settlement_beneficiary_write",
      reasonCode: "STEP_UP_VERIFICATION_FAILED",
      occurredAt: now,
      token: "secret-token",
      jti: "secret-jti",
    }
    expect(() =>
      createAccountSecurityEventRequest(
        polluted as unknown as GenericAccountSecurityEventRequest
      )
    ).toThrow(AccountSecurityEventRequestError)
  })

  it("rejects boxed step-up event types through the generic creator", () => {
    const input = {
      eventType: new String("step_up_failed"),
      correlationId: "corr-boxed",
      requestId: "req-boxed",
      reasonCode: "DENIED",
      occurredAt: now,
    }
    expect(() =>
      createAccountSecurityEventRequest(
        input as unknown as GenericAccountSecurityEventRequest
      )
    ).toThrow(AccountSecurityEventRequestError)
  })

  it("rejects unsupported primitive event types through the generic creator", () => {
    const input = {
      eventType: "unsupported_event",
      correlationId: "corr-unsupported",
      requestId: "req-unsupported",
      reasonCode: "DENIED",
      occurredAt: now,
    }
    expect(() =>
      createAccountSecurityEventRequest(
        input as unknown as GenericAccountSecurityEventRequest
      )
    ).toThrow(AccountSecurityEventRequestError)
  })

  it("snapshots a stateful generic event type once and drops injected fields", () => {
    let eventTypeReads = 0
    const polluted = {
      get eventType() {
        eventTypeReads += 1
        return (eventTypeReads === 1
          ? "identity_resolution_denied"
          : "step_up_failed") as GenericAccountSecurityEventRequest["eventType"]
      },
      correlationId: "corr-stateful",
      requestId: "req-stateful",
      reasonCode: "DENIED",
      occurredAt: now,
      token: "secret-token",
      jti: "secret-jti",
    }

    const event = createAccountSecurityEventRequest(polluted)

    expect(eventTypeReads).toBe(1)
    expect(event.eventType).toBe("identity_resolution_denied")
    expect(event).not.toHaveProperty("token")
    expect(event).not.toHaveProperty("jti")
  })

  it("projects only generic safe fields from polluted runtime input", () => {
    const polluted = {
      eventType: "identity_resolution_denied" as const,
      correlationId: "corr-generic-safe",
      requestId: "req-generic-safe",
      actorUserId: userId,
      targetUserId: userId,
      identityLinkId: "link-generic-safe",
      reasonCode: "DENIED",
      occurredAt: now,
      token: "secret-token",
      jti: "secret-jti",
      email: "user@example.com",
      phone: "+15551234567",
      iban: "SA0000000000000000000000",
      cookie: "session=secret",
      auth0Token: "auth0-secret-token",
    }

    const event = createAccountSecurityEventRequest(polluted)

    expect(Object.keys(event)).toEqual([
      "eventType",
      "correlationId",
      "requestId",
      "actorUserId",
      "targetUserId",
      "identityLinkId",
      "reasonCode",
      "occurredAt",
    ])
    expect(JSON.stringify(event)).not.toMatch(
      /secret-token|secret-jti|user@example|15551234567|SA000000|session=secret|auth0-secret/i
    )
  })

  it("projects only declared safe fields in security event requests", () => {
    const event = createStepUpSecurityEventRequest({
      eventType: "step_up_failed",
      correlationId: "corr-safe",
      requestId: "req-safe",
      actorUserId: userId,
      actionFamily: "settlement_beneficiary_write",
      reasonCode: "STEP_UP_VERIFICATION_FAILED",
      occurredAt: now,
    })
    expect(Object.keys(event)).toEqual([
      "eventType",
      "correlationId",
      "requestId",
      "actorUserId",
      "actionFamily",
      "reasonCode",
      "occurredAt",
    ])
  })

  it("drops runtime extra fields from security event projection", () => {
    const polluted = {
      eventType: "step_up_failed" as const,
      correlationId: "corr-inject",
      requestId: "req-inject",
      actorUserId: userId,
      actionFamily: "settlement_beneficiary_write" as const,
      reasonCode: "STEP_UP_VERIFICATION_FAILED",
      occurredAt: now,
      token: "secret-token",
      jti: "secret-jti",
      email: "user@example.com",
      phone: "+15551234567",
      iban: "SA0000000000000000000000",
      targetUserId: userId,
      identityLinkId: "link-inject",
    }
    const event = createStepUpSecurityEventRequest(
      polluted as unknown as StepUpSecurityEventRequest
    )
    expect(event).not.toHaveProperty("token")
    expect(event).not.toHaveProperty("jti")
    expect(event).not.toHaveProperty("email")
    expect(event).not.toHaveProperty("phone")
    expect(event).not.toHaveProperty("iban")
    expect(event).not.toHaveProperty("targetUserId")
    expect(event).not.toHaveProperty("identityLinkId")
    expect(JSON.stringify(event)).not.toMatch(
      /secret-token|secret-jti|user@example|15551234567|SA000000|link-inject/i
    )
  })

  it("rejects consume when evidence is expired before replay", async () => {
    const store: Store = new Map()
    const authority = authorityFor(store)
    const issued = await issueStepUpEvidence(authority, ctx, issueInput())
    if (!issued.ok) throw new Error("fixture failed")
    const afterExpiry = new Date(
      now.getTime() + STEP_UP_MAX_HIGH_RISK_AGE_MS + 1
    )
    const consumed = await consumeStepUpEvidence(
      authority,
      ctx,
      issued.token,
      bindings,
      afterExpiry
    )
    expect(consumed).toEqual({ ok: false, reason: "expired" })
  })

  it("uses binding digests derived from key material", () => {
    const digest = digestRateLimitKey("step_up_user", userId, keyMaterial)
    expect(digest).not.toBe(userId)
  })
})
