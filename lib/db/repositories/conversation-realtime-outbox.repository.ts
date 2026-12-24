import "server-only"

import { randomUUID } from "node:crypto"
import type { Db, Filter } from "mongodb"

import {
  CONVERSATION_REALTIME_DELIVERY_CHANNEL,
  CONVERSATION_REALTIME_DELIVERY_CONSUMER,
  CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
  CONVERSATION_REALTIME_DELIVERY_RETENTION_MS,
  conversationRealtimeDeliveryPurgeAfter,
} from "@/lib/domain/conversations/realtime-delivery-policy"
import {
  buildConversationRealtimeOutboxDocument,
  CONVERSATION_REALTIME_OUTBOX_RECORD_TYPE,
  parseConversationRealtimeOutboxDocument,
  type ConversationRealtimeOutboxDocument,
  type ConversationRealtimeOutboxIntent,
} from "@/lib/db/repositories/conversation-realtime-outbox-document"
import { rethrowMongoTransactionControlError } from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export const REALTIME_OUTBOX_LEASE_MS = 30_000
export const REALTIME_OUTBOX_MAX_ATTEMPTS = 8
const scope = {
  recordType: CONVERSATION_REALTIME_OUTBOX_RECORD_TYPE,
  consumerCode: CONVERSATION_REALTIME_DELIVERY_CONSUMER,
  channel: CONVERSATION_REALTIME_DELIVERY_CHANNEL,
  retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
} as const

export class ConversationRealtimeOutboxRepository {
  constructor(
    private readonly deps: Readonly<{
      db: Db
      retentionPolicyVersion: unknown
      now?: () => Date
    }>
  ) {
    // Validate configured policy before any caller can begin a persistent command.
    conversationRealtimeDeliveryPurgeAfter({
      retentionPolicyVersion: deps.retentionPolicyVersion,
      createdAt: new Date(0),
      directHold: false,
    })
  }

  private collection() {
    return this.deps.db.collection<ConversationRealtimeOutboxDocument>(
      "notifications"
    )
  }

  private now(): Date {
    const at = this.deps.now?.() ?? new Date()
    if (!Number.isFinite(at.getTime()))
      throw new TypeError("Invalid server clock")
    return at
  }

  async insertIntent(
    ctx: TransactionalRepositoryContext,
    input: ConversationRealtimeOutboxIntent
  ): Promise<RepositoryResult<ConversationRealtimeOutboxDocument>> {
    assertTransactionalRepositoryContext(ctx)
    let row: ConversationRealtimeOutboxDocument
    try {
      row = buildConversationRealtimeOutboxDocument(input)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Realtime delivery intent invalid"
      )
    }
    if (
      row.event.actor.id !== ctx.actorUserId ||
      row.event.requestId !== ctx.requestId ||
      row.event.correlationId !== ctx.correlationId
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Realtime delivery context mismatch"
      )
    }
    try {
      const stored = await this.collection().findOneAndUpdate(
        {
          sourceEventId: row.sourceEventId,
          consumerCode: row.consumerCode,
          recipientKey: row.recipientKey,
          channel: row.channel,
        },
        { $setOnInsert: row },
        { upsert: true, returnDocument: "after", session: ctx.session }
      )
      if (!stored)
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Realtime delivery insert uncertain"
        )
      const parsed = parseConversationRealtimeOutboxDocument(stored)
      return parsed.sourceEventDigest === row.sourceEventDigest
        ? repositorySuccess(parsed)
        : repositoryFailure(
            "IDEMPOTENCY_CONFLICT",
            "Realtime source identity conflict"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Realtime delivery insert unavailable"
      )
    }
  }

  /** Atomic claim handles due retries and crashed workers. Only this consumer is eligible. */
  async claimDue(
    workerId: string
  ): Promise<ConversationRealtimeOutboxDocument | null> {
    if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(workerId))
      throw new TypeError("Worker ID invalid")
    const now = this.now()
    const due: Filter<ConversationRealtimeOutboxDocument> = {
      ...scope,
      createdAt: { $lte: now },
      nextAttemptAt: { $lte: now },
      $or: [
        { deliveryState: { $in: ["pending", "retry"] } },
        { deliveryState: "claimed", claimExpiresAt: null },
        { deliveryState: "claimed", claimExpiresAt: { $lte: now } },
      ],
    }
    const candidate = await this.collection().findOne(due, {
      sort: { nextAttemptAt: 1, createdAt: 1 },
    })
    if (!candidate) return null
    const cas = { ...due, _id: candidate._id, version: candidate.version }
    let failure: ConversationRealtimeOutboxDocument["failureClass"] = null
    try {
      parseConversationRealtimeOutboxDocument(candidate)
    } catch {
      failure = "INVALID_SOURCE"
    }
    if (
      !failure &&
      candidate.createdAt.getTime() +
        CONVERSATION_REALTIME_DELIVERY_RETENTION_MS <=
        now.getTime()
    )
      failure = "RETENTION_EXPIRED"
    if (!failure && candidate.attemptCount >= REALTIME_OUTBOX_MAX_ATTEMPTS)
      failure = "ATTEMPTS_EXHAUSTED"
    if (failure) {
      // One bounded terminal repair per call; source and hold/purge metadata remain untouched.
      await this.collection().updateOne(cas, {
        $set: {
          deliveryState: "failed",
          failureClass: failure,
          updatedAt: now,
          claimOwner: null,
          claimToken: null,
          claimExpiresAt: null,
          deliveredAt: null,
          resultCorrelationId: randomUUID(),
        },
        $inc: { version: 1 },
      })
      return null
    }
    const row = await this.collection().findOneAndUpdate(
      cas,
      {
        $set: {
          deliveryState: "claimed",
          failureClass: null,
          claimOwner: workerId,
          claimToken: randomUUID(),
          claimExpiresAt: new Date(now.getTime() + REALTIME_OUTBOX_LEASE_MS),
          updatedAt: now,
        },
        $inc: { attemptCount: 1, version: 1 },
      },
      {
        sort: { nextAttemptAt: 1, createdAt: 1 },
        returnDocument: "after",
      }
    )
    return row ? parseConversationRealtimeOutboxDocument(row) : null
  }

  private claimFilter(
    workerId: string,
    claim: ConversationRealtimeOutboxDocument,
    now: Date
  ): Filter<ConversationRealtimeOutboxDocument> | null {
    parseConversationRealtimeOutboxDocument(claim)
    if (workerId !== claim.claimOwner) return null
    if (
      claim.deliveryState !== "claimed" ||
      !claim.claimOwner ||
      !claim.claimToken
    ) {
      throw new TypeError("Active delivery claim required")
    }
    return {
      ...scope,
      _id: claim._id,
      version: claim.version,
      deliveryState: "claimed",
      claimOwner: claim.claimOwner,
      claimToken: claim.claimToken,
      claimExpiresAt: { $gt: now },
      createdAt: {
        $gt: new Date(
          now.getTime() - CONVERSATION_REALTIME_DELIVERY_RETENTION_MS
        ),
      },
    }
  }

  async isClaimCurrent(
    workerId: string,
    claim: ConversationRealtimeOutboxDocument
  ): Promise<boolean> {
    const filter = this.claimFilter(workerId, claim, this.now())
    if (!filter) return false
    const row = await this.collection().findOne(filter)
    if (!row) return false
    parseConversationRealtimeOutboxDocument(row)
    return true
  }

  async markSent(
    workerId: string,
    claim: ConversationRealtimeOutboxDocument
  ): Promise<boolean> {
    const now = this.now()
    const filter = this.claimFilter(workerId, claim, now)
    if (!filter) return false
    const result = await this.collection().updateOne(filter, {
      $set: {
        deliveryState: "sent",
        deliveredAt: now,
        resultCorrelationId: claim.claimToken,
        updatedAt: now,
        failureClass: null,
        claimOwner: null,
        claimToken: null,
        claimExpiresAt: null,
      },
      $inc: { version: 1 },
    })
    return result.modifiedCount === 1
  }

  async recordFailure(
    workerId: string,
    claim: ConversationRealtimeOutboxDocument,
    terminal = false
  ): Promise<boolean> {
    const now = this.now()
    const filter = this.claimFilter(workerId, claim, now)
    if (!filter) return false
    const nextAttemptAt = new Date(
      now.getTime() + Math.min(60_000, 1000 * 2 ** (claim.attemptCount - 1))
    )
    const exhausted = claim.attemptCount >= REALTIME_OUTBOX_MAX_ATTEMPTS
    const expired =
      nextAttemptAt.getTime() >=
      claim.createdAt.getTime() + CONVERSATION_REALTIME_DELIVERY_RETENTION_MS
    const failed = terminal || exhausted || expired
    const result = await this.collection().updateOne(filter, {
      $set: {
        deliveryState: failed ? "failed" : "retry",
        nextAttemptAt,
        resultCorrelationId: claim.claimToken,
        updatedAt: now,
        failureClass: terminal
          ? "INVALID_SOURCE"
          : exhausted
            ? "ATTEMPTS_EXHAUSTED"
            : expired
              ? "RETENTION_EXPIRED"
              : "DELIVERY_UNAVAILABLE",
        claimOwner: null,
        claimToken: null,
        claimExpiresAt: null,
      },
      $inc: { version: 1 },
    })
    return result.modifiedCount === 1
  }
}
