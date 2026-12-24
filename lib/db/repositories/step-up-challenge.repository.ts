import "server-only"

import type { Db, Filter } from "mongodb"

import {
  STEP_UP_CHALLENGE_ENTRY_TYPE,
  STEP_UP_CHALLENGE_NAMESPACE,
  STEP_UP_CHALLENGE_POLICY_CODE,
  STEP_UP_CHALLENGE_PROJECTION,
  type StepUpChallengeDocument,
  validateStepUpChallengeDocument,
} from "@/lib/db/repositories/step-up-challenge-document"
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
import {
  stepUpSessionBindingDigest,
  stepUpUserBindingDigest,
} from "@/lib/db/repositories/step-up-replay.repository"
import {
  deriveStepUpChallengeExpiresAtMs,
  deriveStepUpChallengePurgeAfterMs,
  isAllowedStepUpFinalTarget,
  isValidStepUpChallengeHandle,
  STEP_UP_CHALLENGE_ACTION_FAMILY,
  type StepUpChallengeSnapshot,
  type StepUpFinalTarget,
} from "@/lib/security/step-up/challenge"
import { digestRateLimitKey } from "@/lib/security/rate-limit/types"
import type { StepUpActionFamily } from "@/lib/security/step-up/types"

const CHALLENGE_COLLECTION = "rate_limit_state"
const DIGEST_PATTERN = /^[a-f0-9]{64}$/
const nativeDateGetTime = Object.getOwnPropertyDescriptor(
  Date.prototype,
  "getTime"
)!.value as (this: Date) => number

function snapshotFiniteDateMs(value: unknown): number | null {
  if (!(value instanceof Date)) {
    return null
  }
  try {
    const valueMs = nativeDateGetTime.call(value)
    return Number.isFinite(valueMs) ? valueMs : null
  } catch {
    return null
  }
}

function isValidDigest(value: unknown): value is string {
  return typeof value === "string" && DIGEST_PATTERN.test(value)
}

function isValidEpochMs(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}

export type StepUpChallengeRepositoryDeps = Readonly<{
  db: Db
  keyMaterial: string
}>

export type ReserveStepUpChallengeInput = Readonly<{
  recordId: string
  handle: string
  snapshot: StepUpChallengeSnapshot
}>

export type ConsumeStepUpChallengeInput = Readonly<{
  handle: string
  actionFamily: StepUpActionFamily
  userBindingDigest: string
  identityLinkBindingDigest: string
  sessionBindingDigest: string
  securityVersion: number
  finalTarget: StepUpFinalTarget
  challengeCreatedAtMs: number
  evaluatedAt: Date
}>

export function stepUpIdentityLinkBindingDigest(
  keyMaterial: string,
  identityLinkId: string
): string {
  return digestRateLimitKey(
    "step_up_identity_link",
    identityLinkId,
    keyMaterial
  )
}

export class StepUpChallengeRepository {
  constructor(private readonly deps: StepUpChallengeRepositoryDeps) {}

  private collection() {
    return this.deps.db.collection<StepUpChallengeDocument>(
      CHALLENGE_COLLECTION
    )
  }

  digestHandle(handle: string): string {
    return digestRateLimitKey(
      STEP_UP_CHALLENGE_NAMESPACE,
      handle,
      this.deps.keyMaterial
    )
  }

  bindingDigests(snapshot: StepUpChallengeSnapshot): Readonly<{
    userBindingDigest: string
    identityLinkBindingDigest: string
    sessionBindingDigest: string
  }> {
    const { keyMaterial } = this.deps
    return Object.freeze({
      userBindingDigest: stepUpUserBindingDigest(keyMaterial, snapshot.userId),
      identityLinkBindingDigest: stepUpIdentityLinkBindingDigest(
        keyMaterial,
        snapshot.identityLinkId
      ),
      sessionBindingDigest: stepUpSessionBindingDigest(
        keyMaterial,
        snapshot.webSessionId
      ),
    })
  }

  async reserve(
    ctx: RepositoryContext,
    input: ReserveStepUpChallengeInput
  ): Promise<RepositoryResult<StepUpChallengeDocument>> {
    if (!isValidStepUpChallengeHandle(input.handle)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Step-up challenge handle invalid"
      )
    }

    const digests = this.bindingDigests(input.snapshot)
    const createdAt = new Date(input.snapshot.createdAtMs)
    const expiresAt = new Date(input.snapshot.expiresAtMs)
    const purgeAfter = new Date(input.snapshot.purgeAfterMs)

    const document: StepUpChallengeDocument = {
      _id: input.recordId,
      entryType: STEP_UP_CHALLENGE_ENTRY_TYPE,
      namespace: STEP_UP_CHALLENGE_NAMESPACE,
      policyCode: STEP_UP_CHALLENGE_POLICY_CODE,
      keyDigest: this.digestHandle(input.handle),
      state: "unconsumed",
      actionFamily: input.snapshot.actionFamily,
      userBindingDigest: digests.userBindingDigest,
      identityLinkBindingDigest: digests.identityLinkBindingDigest,
      sessionBindingDigest: digests.sessionBindingDigest,
      securityVersion: input.snapshot.securityVersion,
      finalTarget: input.snapshot.finalTarget,
      createdAt,
      expiresAt,
      purgeAfter,
      version: 1,
    }

    if (!validateStepUpChallengeDocument(document)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Step-up challenge reservation invalid"
      )
    }

    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (isAcknowledgedInsertResult(inserted)) {
        return repositorySuccess(document)
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Step-up challenge reserve unavailable"
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (ctx.session?.inTransaction() === true) {
        throw error
      }
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Step-up challenge already reserved"
        )
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Step-up challenge reserve unavailable"
      )
    }
  }

  async consume(
    ctx: RepositoryContext,
    input: ConsumeStepUpChallengeInput
  ): Promise<
    RepositoryResult<
      | { outcome: "consumed"; record: StepUpChallengeDocument }
      | { outcome: "replay_denied"; record: StepUpChallengeDocument | null }
    >
  > {
    const handle = input.handle
    if (!isValidStepUpChallengeHandle(handle)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Step-up challenge handle invalid"
      )
    }

    const actionFamily = input.actionFamily
    const userBindingDigest = input.userBindingDigest
    const identityLinkBindingDigest = input.identityLinkBindingDigest
    const sessionBindingDigest = input.sessionBindingDigest
    const securityVersion = input.securityVersion
    const finalTarget = input.finalTarget
    const challengeCreatedAtMs = input.challengeCreatedAtMs
    const evaluatedAtMs = snapshotFiniteDateMs(input.evaluatedAt)

    if (
      typeof actionFamily !== "string" ||
      actionFamily !== STEP_UP_CHALLENGE_ACTION_FAMILY ||
      !isValidDigest(userBindingDigest) ||
      !isValidDigest(identityLinkBindingDigest) ||
      !isValidDigest(sessionBindingDigest) ||
      typeof securityVersion !== "number" ||
      !Number.isSafeInteger(securityVersion) ||
      securityVersion < 0 ||
      !isAllowedStepUpFinalTarget(finalTarget) ||
      !isValidEpochMs(challengeCreatedAtMs) ||
      evaluatedAtMs === null ||
      challengeCreatedAtMs > evaluatedAtMs
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Step-up challenge consume input invalid"
      )
    }

    const expiresAtMs = deriveStepUpChallengeExpiresAtMs(challengeCreatedAtMs)
    const purgeAfterMs = deriveStepUpChallengePurgeAfterMs(expiresAtMs)
    if (!isValidEpochMs(expiresAtMs) || !isValidEpochMs(purgeAfterMs)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Step-up challenge consume input invalid"
      )
    }

    const keyDigest = this.digestHandle(handle)
    const createdAt = new Date(challengeCreatedAtMs)
    const expiresAt = new Date(expiresAtMs)
    const purgeAfter = new Date(purgeAfterMs)
    const evaluatedAt = new Date(evaluatedAtMs)
    if (
      snapshotFiniteDateMs(createdAt) === null ||
      snapshotFiniteDateMs(expiresAt) === null ||
      snapshotFiniteDateMs(purgeAfter) === null
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Step-up challenge consume input invalid"
      )
    }

    const filter: Filter<StepUpChallengeDocument> = {
      entryType: STEP_UP_CHALLENGE_ENTRY_TYPE,
      namespace: STEP_UP_CHALLENGE_NAMESPACE,
      policyCode: STEP_UP_CHALLENGE_POLICY_CODE,
      keyDigest,
      state: "unconsumed" as const,
      version: 1,
      actionFamily,
      userBindingDigest,
      identityLinkBindingDigest,
      sessionBindingDigest,
      securityVersion,
      finalTarget,
      createdAt,
      purgeAfter,
      $and: [{ expiresAt }, { expiresAt: { $gt: evaluatedAt } }],
    }

    try {
      const updated = await this.collection().findOneAndUpdate(
        filter,
        {
          $set: { state: "consumed", consumedAt: evaluatedAt },
          $inc: { version: 1 },
        },
        {
          returnDocument: "after",
          projection: STEP_UP_CHALLENGE_PROJECTION,
          session: ctx.session,
        }
      )

      if (updated) {
        if (!validateStepUpChallengeDocument(updated)) {
          return repositoryFailure(
            "UNAVAILABLE",
            "Step-up challenge consume unavailable"
          )
        }
        return repositorySuccess({
          outcome: "consumed",
          record: updated,
        })
      }

      const existing = await this.collection().findOne(
        {
          entryType: STEP_UP_CHALLENGE_ENTRY_TYPE,
          namespace: STEP_UP_CHALLENGE_NAMESPACE,
          policyCode: STEP_UP_CHALLENGE_POLICY_CODE,
          keyDigest,
        },
        {
          projection: STEP_UP_CHALLENGE_PROJECTION,
          session: ctx.session,
        }
      )

      if (existing && !validateStepUpChallengeDocument(existing)) {
        return repositoryFailure(
          "UNAVAILABLE",
          "Step-up challenge consume unavailable"
        )
      }

      return repositorySuccess({
        outcome: "replay_denied",
        record: existing,
      })
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (ctx.session?.inTransaction()) throw error
      return repositoryFailure(
        "UNAVAILABLE",
        "Step-up challenge consume unavailable"
      )
    }
  }
}
