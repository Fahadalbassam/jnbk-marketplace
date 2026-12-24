import "server-only"

import type { Db } from "mongodb"

import {
  STEP_UP_REPLAY_ENTRY_TYPE,
  STEP_UP_REPLAY_NAMESPACE,
  STEP_UP_REPLAY_POLICY_CODE,
  STEP_UP_REPLAY_PROJECTION,
  type StepUpReplayDocument,
} from "@/lib/db/repositories/step-up-replay-document"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import type { StepUpActionFamily } from "@/lib/security/step-up/types"
import { digestRateLimitKey } from "@/lib/security/rate-limit/types"

const REPLAY_COLLECTION = "rate_limit_state"

export type StepUpReplayRepositoryDeps = Readonly<{
  db: Db
  keyMaterial: string
}>

export type ReserveStepUpReplayInput = Readonly<{
  recordId: string
  jti: string
  actionFamily: StepUpActionFamily
  userBindingDigest: string
  sessionBindingDigest: string
  createdAt: Date
  expiresAt: Date
  purgeAfter: Date
}>

export type ConsumeStepUpReplayInput = Readonly<{
  jti: string
  actionFamily: StepUpActionFamily
  userBindingDigest: string
  sessionBindingDigest: string
  now: Date
}>

export class StepUpReplayRepository {
  constructor(private readonly deps: StepUpReplayRepositoryDeps) {}

  private collection() {
    return this.deps.db.collection<StepUpReplayDocument>(REPLAY_COLLECTION)
  }

  digestJti(jti: string): string {
    return digestRateLimitKey(STEP_UP_REPLAY_NAMESPACE, jti, this.deps.keyMaterial)
  }

  async reserve(
    ctx: RepositoryContext,
    input: ReserveStepUpReplayInput
  ): Promise<RepositoryResult<StepUpReplayDocument>> {
    const keyDigest = this.digestJti(input.jti)
    const document: StepUpReplayDocument = {
      _id: input.recordId,
      entryType: STEP_UP_REPLAY_ENTRY_TYPE,
      namespace: STEP_UP_REPLAY_NAMESPACE,
      policyCode: STEP_UP_REPLAY_POLICY_CODE,
      keyDigest,
      state: "unconsumed",
      actionFamily: input.actionFamily,
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
      purgeAfter: input.purgeAfter,
      version: 1,
    }

    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (isAcknowledgedInsertResult(inserted)) {
        return repositorySuccess(document)
      }
      return repositoryFailure("UNAVAILABLE", "Step-up replay reserve unavailable")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (ctx.session?.inTransaction() === true) {
        throw error
      }
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Step-up replay already reserved")
      }
      return repositoryFailure("UNAVAILABLE", "Step-up replay reserve unavailable")
    }
  }

  async consume(
    ctx: RepositoryContext,
    input: ConsumeStepUpReplayInput
  ): Promise<
    RepositoryResult<
      | { outcome: "consumed"; record: StepUpReplayDocument }
      | { outcome: "replay_denied"; record: StepUpReplayDocument | null }
    >
  > {
    const keyDigest = this.digestJti(input.jti)
    const filter = {
      entryType: STEP_UP_REPLAY_ENTRY_TYPE,
      namespace: STEP_UP_REPLAY_NAMESPACE,
      keyDigest,
      actionFamily: input.actionFamily,
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      state: "unconsumed" as const,
      expiresAt: { $gt: input.now },
    }

    try {
      const updated = await this.collection().findOneAndUpdate(
        filter,
        {
          $set: { state: "consumed", consumedAt: input.now },
          $inc: { version: 1 },
        },
        {
          returnDocument: "after",
          projection: STEP_UP_REPLAY_PROJECTION,
          session: ctx.session,
        }
      )

      if (updated) {
        return repositorySuccess({
          outcome: "consumed",
          record: updated,
        })
      }

      const existing = await this.collection().findOne(
        {
          entryType: STEP_UP_REPLAY_ENTRY_TYPE,
          namespace: STEP_UP_REPLAY_NAMESPACE,
          keyDigest,
        },
        {
          projection: STEP_UP_REPLAY_PROJECTION,
          session: ctx.session,
        }
      )

      return repositorySuccess({
        outcome: "replay_denied",
        record: existing,
      })
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (ctx.session?.inTransaction()) throw error
      return repositoryFailure("UNAVAILABLE", "Step-up replay consume unavailable")
    }
  }
}

export function stepUpUserBindingDigest(
  keyMaterial: string,
  userId: string
): string {
  return digestRateLimitKey("step_up_user", userId, keyMaterial)
}

export function stepUpSessionBindingDigest(
  keyMaterial: string,
  webSessionId: string
): string {
  return digestRateLimitKey("step_up_session", webSessionId, keyMaterial)
}
