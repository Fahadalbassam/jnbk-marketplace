import "server-only"

import { randomUUID } from "node:crypto"

import type { MongoClient } from "mongodb"

import type {
  PhoneVerificationAuthority,
  PhoneVerificationAuthorityFailure,
  PhoneVerificationAuthorityResult,
} from "@/lib/account/phone-verification/application"
import { ACCOUNT_PRIMARY_PHONE_PURPOSE } from "@/lib/account/phone-verification/phone"
import {
  calculatePhoneChallengePurgeAfter,
  isActivePhoneChallengeStatus,
} from "@/lib/account/phone-verification/policy"
import {
  PHONE_EVIDENCE_VERSION,
  type PhoneCredentialBinding,
  type PhoneVerificationChallenge,
  type PhoneVerificationChallengeStatus,
  type PhoneVerificationEvidence,
} from "@/lib/account/phone-verification/types"
import {
  decryptAndValidatePhoneChallenge,
  isValidPhoneVerificationChallenge,
  isValidPhoneVerificationEvidence,
} from "@/lib/account/phone-verification/validation"
import { isUuidV4, parseInternalUserId } from "@/lib/db/object-id"
import type { PhoneVerificationAuditEvent } from "@/lib/db/repositories/phone-verification-audit-document"
import type { PhoneVerificationAuditRepository } from "@/lib/db/repositories/phone-verification-audit.repository"
import type { PhoneVerificationChallengeRepository } from "@/lib/db/repositories/phone-verification-challenge.repository"
import type { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryErrorCode,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import type { UnsafeCommandIdempotencyProjection } from "@/lib/db/repositories/unsafe-command-idempotency-document"
import type { UserRepository } from "@/lib/db/repositories/user.repository"
import {
  runRequiredTransaction,
  type RequiredTransactionOutcome,
  type RequiredTransactionRunner,
} from "@/lib/db/run-with-transaction"
import type { FieldEncryptionEnvelopeV1 } from "@/lib/security/field-encryption"

const SEND_OPERATION = "account.phone_verification.send" as const
const HEX_DIGEST_PATTERN = /^[a-f0-9]{64}$/u
const OPAQUE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u
const IDEMPOTENCY_STATES = new Set([
  "IN_PROGRESS",
  "COMPLETED",
  "FAILED_RETRYABLE",
  "FAILED_TERMINAL",
  "UNCERTAIN_RECONCILIATION_REQUIRED",
])

type ChallengeRepositoryPort = Pick<
  PhoneVerificationChallengeRepository,
  | "findByOwnerAndId"
  | "findReusableActive"
  | "findActiveForOwnerPurpose"
  | "expireActiveForOwnerPurpose"
  | "create"
  | "transition"
  | "reserveAttempt"
>

type EvidenceRepositoryPort = Pick<
  PhoneVerificationEvidenceRepository,
  | "findCurrentByOwnerPurpose"
  | "findByOwnerChallenge"
  | "supersedeCurrent"
  | "create"
>

type IdempotencyRepositoryPort = Pick<
  UnsafeCommandIdempotencyRepository,
  "findByScope" | "claim" | "complete" | "markTerminal" | "markUncertain"
>

export type MongoPhoneVerificationAuthorityDependencies = Readonly<{
  users: Pick<UserRepository, "findByUserId">
  challenges: ChallengeRepositoryPort
  evidence: EvidenceRepositoryPort
  idempotency: IdempotencyRepositoryPort
  audit: Pick<PhoneVerificationAuditRepository, "append">
  runTransaction: RequiredTransactionRunner
  credentialBinding: PhoneCredentialBinding
  decrypt: (envelope: FieldEncryptionEnvelopeV1) => string
  digest: (value: string) => string
  createId?: () => string
}>

type TransactionDecision<T> =
  | Readonly<{ kind: "success"; value: T }>
  | Readonly<{ kind: "failure"; code: PhoneVerificationAuthorityFailure }>

type BeginChallengeValue =
  | Readonly<{ created: true; challenge: PhoneVerificationChallenge }>
  | Readonly<{ created: false; challenge: PhoneVerificationChallenge }>

function success<T>(value: T): PhoneVerificationAuthorityResult<T> {
  return Object.freeze({ ok: true, value })
}

function failure<T = never>(
  code: PhoneVerificationAuthorityFailure
): PhoneVerificationAuthorityResult<T> {
  return Object.freeze({ ok: false, code })
}

function transactionSuccess<T>(
  value: T
): RepositoryResult<TransactionDecision<T>> {
  return repositorySuccess(Object.freeze({ kind: "success", value }))
}

function transactionFailure<T = never>(
  code: PhoneVerificationAuthorityFailure
): RepositoryResult<TransactionDecision<T>> {
  return repositorySuccess(Object.freeze({ kind: "failure", code }))
}

function mapRepositoryFailure(
  code: RepositoryErrorCode
): PhoneVerificationAuthorityFailure {
  switch (code) {
    case "NOT_FOUND":
    case "FORBIDDEN":
      return "NOT_FOUND"
    case "IDEMPOTENCY_CONFLICT":
      return "IDEMPOTENCY_CONFLICT"
    case "UNCERTAIN_WRITE":
      return "WRITE_OUTCOME_UNCERTAIN"
    case "UNAVAILABLE":
      return "UNAVAILABLE"
    case "STATE_CONFLICT":
    case "VERSION_CONFLICT":
    case "FEATURE_INACTIVE":
    case "VALIDATION_FAILED":
      return "STATE_CONFLICT"
  }
}

function mapTransactionOutcome<T>(
  outcome: RequiredTransactionOutcome<TransactionDecision<T>>
): PhoneVerificationAuthorityResult<T> | "UNKNOWN_COMMIT" {
  if (outcome.ok) {
    return outcome.value.kind === "success"
      ? success(outcome.value.value)
      : failure(outcome.value.code)
  }
  if (outcome.code === "UNKNOWN_COMMIT_RESULT") return "UNKNOWN_COMMIT"
  if (outcome.code === "BUSINESS_OPERATION_REJECTED" && outcome.failure) {
    return failure(mapRepositoryFailure(outcome.failure.code))
  }
  return failure("UNAVAILABLE")
}

function validDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function validOpaqueId(value: string): boolean {
  return typeof value === "string" && OPAQUE_ID_PATTERN.test(value)
}

function validDigest(value: string | undefined): boolean {
  return value === undefined || HEX_DIGEST_PATTERN.test(value)
}

function validBinding(value: PhoneCredentialBinding): boolean {
  return (
    (value.type === "WEB_SESSION" || value.type === "MOBILE_DEVICE_SESSION") &&
    HEX_DIGEST_PATTERN.test(value.referenceDigest)
  )
}

function bindingsEqual(
  left: PhoneCredentialBinding,
  right: PhoneCredentialBinding
): boolean {
  return (
    left.type === right.type && left.referenceDigest === right.referenceDigest
  )
}

function validExpectedVersion(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value >= 1 && value < Number.MAX_SAFE_INTEGER
  )
}

function validIdempotencyRecord(
  value: UnsafeCommandIdempotencyProjection,
  ownerUserId: string,
  keyFingerprint: string
): boolean {
  return (
    validOpaqueId(value._id) &&
    value.actorUserId === ownerUserId &&
    value.operation === SEND_OPERATION &&
    value.keyFingerprint === keyFingerprint &&
    HEX_DIGEST_PATTERN.test(value.requestDigest) &&
    validOpaqueId(value.resourceId) &&
    IDEMPOTENCY_STATES.has(value.state) &&
    Number.isSafeInteger(value.version) &&
    value.version >= 1
  )
}

function validChallengeForOwner(
  challenge: PhoneVerificationChallenge,
  ownerUserId: string,
  credentialBinding: PhoneCredentialBinding
): boolean {
  return (
    isValidPhoneVerificationChallenge(challenge) &&
    challenge.ownerUserId === ownerUserId &&
    challenge.purpose === ACCOUNT_PRIMARY_PHONE_PURPOSE &&
    bindingsEqual(challenge.credentialBinding, credentialBinding)
  )
}

function validChallengeForAccount(
  challenge: PhoneVerificationChallenge,
  ownerUserId: string
): boolean {
  return (
    isValidPhoneVerificationChallenge(challenge) &&
    challenge.ownerUserId === ownerUserId &&
    challenge.purpose === ACCOUNT_PRIMARY_PHONE_PURPOSE
  )
}

function validEvidenceForOwner(
  evidence: PhoneVerificationEvidence,
  ownerUserId: string,
  credentialBinding?: PhoneCredentialBinding
): boolean {
  return (
    isValidPhoneVerificationEvidence(evidence) &&
    evidence.ownerUserId === ownerUserId &&
    evidence.purpose === ACCOUNT_PRIMARY_PHONE_PURPOSE &&
    (!credentialBinding ||
      bindingsEqual(evidence.credentialBinding, credentialBinding))
  )
}

function auditEvent(
  eventId: string,
  ownerUserId: ReturnType<typeof parseInternalUserId>,
  occurredAt: Date,
  variant: Pick<
    PhoneVerificationAuditEvent,
    "actionCode" | "reasonCode" | "challengeState"
  >
): PhoneVerificationAuditEvent {
  return Object.freeze({
    eventId,
    ownerUserId,
    occurredAt,
    ...variant,
  }) as PhoneVerificationAuditEvent
}

function sendAuditVariant(
  outcome: "PENDING" | "DELIVERY_UNCERTAIN" | "CANCELLED",
  reason:
    | "ACCEPTED"
    | "VALIDATION_REJECTED"
    | "RATE_LIMITED"
    | "PROVIDER_UNAVAILABLE"
    | "PROVIDER_PROTOCOL_ERROR"
    | "AMBIGUOUS_RESULT"
): Pick<
  PhoneVerificationAuditEvent,
  "actionCode" | "reasonCode" | "challengeState"
> | null {
  if (outcome === "PENDING" && reason === "ACCEPTED") {
    return {
      actionCode: "account.phone_verification.send_succeeded",
      reasonCode: "SEND_CONFIRMED",
      challengeState: "PENDING",
    }
  }
  if (
    outcome === "DELIVERY_UNCERTAIN" &&
    (reason === "PROVIDER_PROTOCOL_ERROR" || reason === "AMBIGUOUS_RESULT")
  ) {
    return {
      actionCode: "account.phone_verification.send_failed",
      reasonCode: "PROVIDER_RESULT_AMBIGUOUS",
      challengeState: "DELIVERY_UNCERTAIN",
    }
  }
  if (outcome !== "CANCELLED") return null
  const reasonCode =
    reason === "VALIDATION_REJECTED"
      ? "PROVIDER_VALIDATION_REJECTED"
      : reason === "RATE_LIMITED"
        ? "PROVIDER_RATE_LIMITED"
        : reason === "PROVIDER_UNAVAILABLE"
          ? "PROVIDER_UNAVAILABLE"
          : reason === "PROVIDER_PROTOCOL_ERROR"
            ? "PROVIDER_PROTOCOL_ERROR"
            : null
  return reasonCode
    ? ({
        actionCode: "account.phone_verification.send_failed",
        reasonCode,
        challengeState: "CANCELLED",
      } as Pick<
        PhoneVerificationAuditEvent,
        "actionCode" | "reasonCode" | "challengeState"
      >)
    : null
}

function verificationFailureTarget(
  input: Readonly<{
    outcome:
      | "INVALID_CODE"
      | "UNCLASSIFIED_REJECTION"
      | "EXPIRED"
      | "RETRYABLE_PROVIDER_FAILURE"
      | "PROVIDER_CONFIGURATION_FAILURE"
      | "VERIFICATION_UNCERTAIN"
    reason:
      | "INVALID_CODE"
      | "VALIDATION_REJECTED"
      | "EXPIRED"
      | "RATE_LIMITED"
      | "PROVIDER_UNAVAILABLE"
      | "PROVIDER_PROTOCOL_ERROR"
      | "AMBIGUOUS_RESULT"
    attemptCount: number
    maxAttempts: number
  }>
): Readonly<{
  status:
    "PENDING" | "EXPIRED" | "ATTEMPTS_EXHAUSTED" | "VERIFICATION_UNCERTAIN"
  audit: Pick<
    PhoneVerificationAuditEvent,
    "actionCode" | "reasonCode" | "challengeState"
  >
}> | null {
  if (input.outcome === "INVALID_CODE" && input.reason === "INVALID_CODE") {
    return input.attemptCount + 1 >= input.maxAttempts
      ? {
          status: "ATTEMPTS_EXHAUSTED",
          audit: {
            actionCode: "account.phone_verification.verification_locked",
            reasonCode: "MAX_ATTEMPTS_REACHED",
            challengeState: "ATTEMPTS_EXHAUSTED",
          },
        }
      : {
          status: "PENDING",
          audit: {
            actionCode: "account.phone_verification.verification_failed",
            reasonCode: "INVALID_CODE",
            challengeState: "PENDING",
          },
        }
  }
  if (
    input.outcome === "UNCLASSIFIED_REJECTION" &&
    input.reason === "VALIDATION_REJECTED"
  ) {
    return input.attemptCount + 1 >= input.maxAttempts
      ? {
          status: "ATTEMPTS_EXHAUSTED",
          audit: {
            actionCode: "account.phone_verification.verification_locked",
            reasonCode: "MAX_ATTEMPTS_REACHED",
            challengeState: "ATTEMPTS_EXHAUSTED",
          },
        }
      : {
          status: "PENDING",
          audit: {
            actionCode: "account.phone_verification.verification_failed",
            reasonCode: "PROVIDER_VALIDATION_REJECTED",
            challengeState: "PENDING",
          },
        }
  }
  if (input.outcome === "EXPIRED" && input.reason === "EXPIRED") {
    return {
      status: "EXPIRED",
      audit: {
        actionCode: "account.phone_verification.verification_failed",
        reasonCode: "CHALLENGE_EXPIRED",
        challengeState: "EXPIRED",
      },
    }
  }
  if (
    input.outcome === "RETRYABLE_PROVIDER_FAILURE" &&
    (input.reason === "RATE_LIMITED" || input.reason === "PROVIDER_UNAVAILABLE")
  ) {
    return {
      status: "PENDING",
      audit: {
        actionCode: "account.phone_verification.verification_failed",
        reasonCode:
          input.reason === "RATE_LIMITED"
            ? "PROVIDER_RATE_LIMITED"
            : "PROVIDER_UNAVAILABLE",
        challengeState: "PENDING",
      },
    }
  }
  if (
    input.outcome === "PROVIDER_CONFIGURATION_FAILURE" &&
    input.reason === "PROVIDER_PROTOCOL_ERROR"
  ) {
    return {
      status: "PENDING",
      audit: {
        actionCode: "account.phone_verification.verification_failed",
        reasonCode: "PROVIDER_PROTOCOL_ERROR",
        challengeState: "PENDING",
      },
    }
  }
  if (
    input.outcome === "VERIFICATION_UNCERTAIN" &&
    (input.reason === "PROVIDER_PROTOCOL_ERROR" ||
      input.reason === "AMBIGUOUS_RESULT")
  ) {
    return {
      status: "VERIFICATION_UNCERTAIN",
      audit: {
        actionCode: "account.phone_verification.verification_failed",
        reasonCode:
          input.reason === "PROVIDER_PROTOCOL_ERROR"
            ? "PROVIDER_PROTOCOL_ERROR"
            : "PROVIDER_RESULT_AMBIGUOUS",
        challengeState: "VERIFICATION_UNCERTAIN",
      },
    }
  }
  return null
}

export function bindMongoPhoneVerificationTransactionRunner(
  client: MongoClient
): RequiredTransactionRunner {
  return (context, run) => runRequiredTransaction(client, context, run)
}

export function createMongoPhoneVerificationAuthority(
  context: RepositoryContext,
  dependencies: MongoPhoneVerificationAuthorityDependencies
): PhoneVerificationAuthority {
  const createId = dependencies.createId ?? randomUUID
  const capturedOwnerUserId = parseInternalUserId(context.actorUserId)
  if (
    context.session !== undefined ||
    !validExpectedVersion(context.securityVersion) ||
    !validBinding(dependencies.credentialBinding)
  ) {
    throw new TypeError("Phone verification authority context is invalid")
  }

  function validOwner(ownerUserId: string): boolean {
    try {
      return parseInternalUserId(ownerUserId) === capturedOwnerUserId
    } catch {
      return false
    }
  }

  function validCommandContext(
    input: Readonly<{
      ownerUserId: string
      requestId: string
      correlationId: string
    }>
  ): boolean {
    return (
      validOwner(input.ownerUserId) &&
      input.requestId === context.requestId &&
      input.correlationId === context.correlationId
    )
  }

  async function requireEnabledAccount(
    repositoryContext: RepositoryContext
  ): Promise<RepositoryResult<true>> {
    const account = await dependencies.users.findByUserId(
      repositoryContext,
      capturedOwnerUserId
    )
    if (!account.ok) return account
    if (
      !account.value ||
      account.value._id !== capturedOwnerUserId ||
      account.value.accountState !== "enabled" ||
      account.value.deletedAt !== undefined
    ) {
      return repositoryFailure("NOT_FOUND", "Account authority is unavailable")
    }
    if (account.value.securityVersion !== context.securityVersion) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Account security version changed"
      )
    }
    return repositorySuccess(true)
  }

  async function runMutation<T>(
    run: (
      transactionContext: TransactionalRepositoryContext
    ) => Promise<RepositoryResult<TransactionDecision<T>>>
  ): Promise<PhoneVerificationAuthorityResult<T> | "UNKNOWN_COMMIT"> {
    const outcome = await dependencies.runTransaction(context, run)
    return mapTransactionOutcome(outcome)
  }

  async function readChallenge(
    ownerUserId: ReturnType<typeof parseInternalUserId>,
    challengeId: string
  ): Promise<
    PhoneVerificationAuthorityResult<PhoneVerificationChallenge | null>
  > {
    const account = await requireEnabledAccount(context)
    if (!account.ok) return failure(mapRepositoryFailure(account.code))
    const found = await dependencies.challenges.findByOwnerAndId(
      context,
      ownerUserId,
      challengeId
    )
    if (!found.ok) return failure(mapRepositoryFailure(found.code))
    if (!found.value) return success(null)
    return validChallengeForOwner(
      found.value,
      ownerUserId,
      dependencies.credentialBinding
    )
      ? success(found.value)
      : failure("STATE_CONFLICT")
  }

  async function readVerifiedReplay(
    input: Readonly<{
      ownerUserId: ReturnType<typeof parseInternalUserId>
      challengeId: string
      now: Date
    }>
  ): Promise<
    PhoneVerificationAuthorityResult<PhoneVerificationEvidence | null>
  > {
    const challenge = await readChallenge(input.ownerUserId, input.challengeId)
    if (!challenge.ok) return challenge
    if (!challenge.value || challenge.value.status !== "VERIFIED")
      return success(null)
    const evidence = await dependencies.evidence.findByOwnerChallenge(context, {
      ownerUserId: input.ownerUserId,
      challengeId: input.challengeId,
    })
    if (!evidence.ok) return failure(mapRepositoryFailure(evidence.code))
    if (!evidence.value) return success(null)
    if (
      !validEvidenceForOwner(
        evidence.value,
        input.ownerUserId,
        dependencies.credentialBinding
      ) ||
      evidence.value.status !== "CURRENT" ||
      (evidence.value.expiresAt !== undefined &&
        evidence.value.expiresAt.getTime() <= input.now.getTime())
    ) {
      return success(null)
    }
    return success(evidence.value)
  }

  return Object.freeze({
    async findCurrentEvidence(input) {
      try {
        if (
          !validOwner(input.ownerUserId) ||
          input.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
          !validDate(input.now)
        ) {
          return failure("NOT_FOUND")
        }
        const account = await requireEnabledAccount(context)
        if (!account.ok) return failure(mapRepositoryFailure(account.code))
        const evidence = await dependencies.evidence.findCurrentByOwnerPurpose(
          context,
          input
        )
        if (!evidence.ok) return failure(mapRepositoryFailure(evidence.code))
        if (!evidence.value) return success(null)
        return validEvidenceForOwner(evidence.value, capturedOwnerUserId)
          ? success(evidence.value)
          : failure("STATE_CONFLICT")
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async findSendReplay(input) {
      try {
        if (
          !validOwner(input.ownerUserId) ||
          input.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
          !HEX_DIGEST_PATTERN.test(input.idempotencyKeyFingerprint) ||
          !HEX_DIGEST_PATTERN.test(input.requestDigest) ||
          !validDate(input.now)
        ) {
          return failure("NOT_FOUND")
        }
        const account = await requireEnabledAccount(context)
        if (!account.ok) return failure(mapRepositoryFailure(account.code))
        const receipt = await dependencies.idempotency.findByScope(
          context,
          capturedOwnerUserId,
          SEND_OPERATION,
          input.idempotencyKeyFingerprint
        )
        if (!receipt.ok) return failure(mapRepositoryFailure(receipt.code))
        if (!receipt.value) return success(null)
        if (
          !validIdempotencyRecord(
            receipt.value,
            capturedOwnerUserId,
            input.idempotencyKeyFingerprint
          ) ||
          receipt.value.requestDigest !== input.requestDigest ||
          receipt.value.state === "FAILED_TERMINAL"
        ) {
          return failure("IDEMPOTENCY_CONFLICT")
        }
        const replay = await dependencies.challenges.findByOwnerAndId(
          context,
          capturedOwnerUserId,
          receipt.value.resourceId
        )
        if (!replay.ok) return failure(mapRepositoryFailure(replay.code))
        if (
          !replay.value ||
          !validChallengeForAccount(replay.value, capturedOwnerUserId) ||
          !isActivePhoneChallengeStatus(replay.value.status) ||
          replay.value.expiresAt.getTime() <= input.now.getTime()
        ) {
          return failure("IDEMPOTENCY_CONFLICT")
        }
        return success(replay.value)
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async findChallengeForRateLimit(input) {
      try {
        if (
          !validOwner(input.ownerUserId) ||
          input.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
          !validOpaqueId(input.challengeId) ||
          !validBinding(input.credentialBinding) ||
          !bindingsEqual(
            input.credentialBinding,
            dependencies.credentialBinding
          )
        ) {
          return failure("NOT_FOUND")
        }
        const challenge = await readChallenge(
          capturedOwnerUserId,
          input.challengeId
        )
        if (!challenge.ok) return challenge
        if (!challenge.value) return failure("NOT_FOUND")
        return success({
          canonicalPhoneDigest: challenge.value.canonicalPhoneDigest,
          status: challenge.value.status,
        })
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async findCurrentChallenge(input) {
      try {
        if (
          !validOwner(input.ownerUserId) ||
          input.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
          !validDate(input.now)
        ) {
          return failure("NOT_FOUND")
        }
        const account = await requireEnabledAccount(context)
        if (!account.ok) return failure(mapRepositoryFailure(account.code))
        const challenge =
          await dependencies.challenges.findActiveForOwnerPurpose(
            context,
            input
          )
        if (!challenge.ok) return failure(mapRepositoryFailure(challenge.code))
        if (!challenge.value) return success(null)
        return validChallengeForAccount(challenge.value, capturedOwnerUserId)
          ? success(challenge.value)
          : failure("STATE_CONFLICT")
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async findVerifiedReplay(input) {
      try {
        if (
          !validOwner(input.ownerUserId) ||
          input.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
          !validOpaqueId(input.challengeId) ||
          !validDate(input.now) ||
          !validBinding(input.credentialBinding) ||
          !bindingsEqual(
            input.credentialBinding,
            dependencies.credentialBinding
          )
        ) {
          return failure("NOT_FOUND")
        }
        return await readVerifiedReplay({
          ownerUserId: capturedOwnerUserId,
          challengeId: input.challengeId,
          now: input.now,
        })
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async recordPhoneChangeBlocked(input) {
      try {
        if (!validCommandContext(input) || !validDate(input.now)) {
          return failure("STATE_CONFLICT")
        }
        const eventId = createId()
        if (!isUuidV4(eventId)) return failure("UNAVAILABLE")
        const result = await runMutation(async (transactionContext) => {
          const account = await requireEnabledAccount(transactionContext)
          if (!account.ok) return account
          const appended = await dependencies.audit.append(
            transactionContext,
            auditEvent(eventId, capturedOwnerUserId, input.now, {
              actionCode:
                "account.phone_verification.change_blocked_step_up_required",
              reasonCode: "STEP_UP_REQUIRED",
              challengeState: null,
            })
          )
          return appended.ok
            ? transactionSuccess({ recorded: true as const })
            : appended
        })
        return result === "UNKNOWN_COMMIT"
          ? failure("WRITE_OUTCOME_UNCERTAIN")
          : result
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async recordRateLimitRejected(input) {
      try {
        if (!validCommandContext(input) || !validDate(input.now)) {
          return failure("STATE_CONFLICT")
        }
        const eventId = createId()
        if (!isUuidV4(eventId)) return failure("UNAVAILABLE")
        const result = await runMutation(async (transactionContext) => {
          const account = await requireEnabledAccount(transactionContext)
          if (!account.ok) return account
          const appended = await dependencies.audit.append(
            transactionContext,
            auditEvent(eventId, capturedOwnerUserId, input.now, {
              actionCode:
                input.operation === "SEND"
                  ? "account.phone_verification.send_failed"
                  : "account.phone_verification.verification_failed",
              reasonCode: "ABUSE_LIMIT_REJECTED",
              challengeState: null,
            })
          )
          return appended.ok
            ? transactionSuccess({ recorded: true as const })
            : appended
        })
        return result === "UNKNOWN_COMMIT"
          ? failure("WRITE_OUTCOME_UNCERTAIN")
          : result
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async recordProviderPreflightFailure(input) {
      try {
        if (
          !validCommandContext(input) ||
          !validDate(input.now) ||
          (input.operation !== "SEND" && input.operation !== "VERIFY") ||
          (input.reason !== "PROVIDER_DISABLED" &&
            input.reason !== "PROVIDER_PROTOCOL_ERROR")
        ) {
          return failure("STATE_CONFLICT")
        }
        const eventId = createId()
        if (!isUuidV4(eventId)) return failure("UNAVAILABLE")
        const result = await runMutation(async (transactionContext) => {
          const account = await requireEnabledAccount(transactionContext)
          if (!account.ok) return account
          const appended = await dependencies.audit.append(
            transactionContext,
            auditEvent(eventId, capturedOwnerUserId, input.now, {
              actionCode:
                input.operation === "SEND"
                  ? "account.phone_verification.send_failed"
                  : "account.phone_verification.verification_failed",
              reasonCode: input.reason,
              challengeState: null,
            })
          )
          return appended.ok
            ? transactionSuccess({ recorded: true as const })
            : appended
        })
        return result === "UNKNOWN_COMMIT"
          ? failure("WRITE_OUTCOME_UNCERTAIN")
          : result
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async recordChallengeNotCurrent(input) {
      try {
        if (!validCommandContext(input) || !validDate(input.now)) {
          return failure("STATE_CONFLICT")
        }
        const eventId = createId()
        if (!isUuidV4(eventId)) return failure("UNAVAILABLE")
        const result = await runMutation(async (transactionContext) => {
          const account = await requireEnabledAccount(transactionContext)
          if (!account.ok) return account
          const appended = await dependencies.audit.append(
            transactionContext,
            auditEvent(eventId, capturedOwnerUserId, input.now, {
              actionCode: "account.phone_verification.verification_failed",
              reasonCode: "CHALLENGE_NOT_CURRENT",
              challengeState: null,
            })
          )
          return appended.ok
            ? transactionSuccess({ recorded: true as const })
            : appended
        })
        return result === "UNKNOWN_COMMIT"
          ? failure("WRITE_OUTCOME_UNCERTAIN")
          : result
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async beginChallenge(input) {
      try {
        if (
          !validCommandContext({
            ownerUserId: input.challenge.ownerUserId,
            requestId: input.requestId,
            correlationId: input.correlationId,
          }) ||
          !isValidPhoneVerificationChallenge(input.challenge) ||
          input.challenge.status !== "DISPATCHING" ||
          !bindingsEqual(
            input.challenge.credentialBinding,
            dependencies.credentialBinding
          ) ||
          !HEX_DIGEST_PATTERN.test(input.idempotencyKeyFingerprint) ||
          !HEX_DIGEST_PATTERN.test(input.requestDigest)
        ) {
          return failure("STATE_CONFLICT")
        }
        const expiryAuditId = createId()
        const changeBlockedAuditId = createId()
        if (!isUuidV4(expiryAuditId) || !isUuidV4(changeBlockedAuditId)) {
          return failure("UNAVAILABLE")
        }
        const bindCooldownReplay = async (
          transactionContext: TransactionalRepositoryContext,
          active: PhoneVerificationChallenge
        ): Promise<
          RepositoryResult<TransactionDecision<BeginChallengeValue>>
        > => {
          const claim = await dependencies.idempotency.claim(
            transactionContext,
            {
              // The proposed challenge ID is also a fresh receipt ID. Its
              // resource points at the already-active challenge so every
              // successful cooldown command durably consumes its own key.
              recordId: input.challenge.challengeId,
              actorUserId: capturedOwnerUserId,
              operation: SEND_OPERATION,
              keyFingerprint: input.idempotencyKeyFingerprint,
              requestDigest: input.requestDigest,
              resourceId: active.challengeId,
            }
          )
          if (!claim.ok) return claim
          if (!claim.value.claimed) {
            return validIdempotencyRecord(
              claim.value.record,
              capturedOwnerUserId,
              input.idempotencyKeyFingerprint
            ) &&
              claim.value.record.requestDigest === input.requestDigest &&
              claim.value.record.resourceId === active.challengeId &&
              claim.value.record.state !== "FAILED_TERMINAL"
              ? transactionSuccess({
                  created: false as const,
                  challenge: active,
                })
              : transactionFailure("IDEMPOTENCY_CONFLICT")
          }
          const completed = await dependencies.idempotency.complete(
            transactionContext,
            input.challenge.challengeId,
            1,
            active.version,
            200
          )
          return completed.ok
            ? transactionSuccess({ created: false as const, challenge: active })
            : completed
        }
        const result = await runMutation<BeginChallengeValue>(
          async (transactionContext) => {
            const account = await requireEnabledAccount(transactionContext)
            if (!account.ok) return account
            const currentEvidence =
              await dependencies.evidence.findCurrentByOwnerPurpose(
                transactionContext,
                {
                  ownerUserId: capturedOwnerUserId,
                  purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
                  now: input.challenge.createdAt,
                }
              )
            if (!currentEvidence.ok) return currentEvidence
            if (currentEvidence.value) {
              if (
                !validEvidenceForOwner(
                  currentEvidence.value,
                  capturedOwnerUserId
                )
              ) {
                return repositoryFailure(
                  "VALIDATION_FAILED",
                  "Current phone evidence is invalid"
                )
              }
              if (
                currentEvidence.value.canonicalPhoneDigest ===
                input.challenge.canonicalPhoneDigest
              ) {
                return transactionFailure("ALREADY_VERIFIED")
              }
              const blocked = await dependencies.audit.append(
                transactionContext,
                auditEvent(
                  changeBlockedAuditId,
                  capturedOwnerUserId,
                  input.challenge.createdAt,
                  {
                    actionCode:
                      "account.phone_verification.change_blocked_step_up_required",
                    reasonCode: "STEP_UP_REQUIRED",
                    challengeState: null,
                  }
                )
              )
              return blocked.ok
                ? transactionFailure("PHONE_CHANGE_REQUIRES_STEP_UP")
                : blocked
            }
            const expired =
              await dependencies.challenges.expireActiveForOwnerPurpose(
                transactionContext,
                {
                  ownerUserId: capturedOwnerUserId,
                  purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
                  now: input.challenge.createdAt,
                }
              )
            if (!expired.ok) return expired
            if (expired.value.expiredCount > 1) {
              return repositoryFailure(
                "STATE_CONFLICT",
                "Multiple active phone challenges violated the authority invariant"
              )
            }
            if (expired.value.expiredCount === 1) {
              const audited = await dependencies.audit.append(
                transactionContext,
                auditEvent(
                  expiryAuditId,
                  capturedOwnerUserId,
                  input.challenge.createdAt,
                  {
                    actionCode:
                      "account.phone_verification.verification_failed",
                    reasonCode: "CHALLENGE_EXPIRED",
                    challengeState: "EXPIRED",
                  }
                )
              )
              if (!audited.ok) return audited
            }

            const existingReceipt = await dependencies.idempotency.findByScope(
              transactionContext,
              capturedOwnerUserId,
              SEND_OPERATION,
              input.idempotencyKeyFingerprint
            )
            if (!existingReceipt.ok) return existingReceipt
            if (existingReceipt.value) {
              if (
                !validIdempotencyRecord(
                  existingReceipt.value,
                  capturedOwnerUserId,
                  input.idempotencyKeyFingerprint
                ) ||
                existingReceipt.value.requestDigest !== input.requestDigest ||
                existingReceipt.value.state === "FAILED_TERMINAL"
              ) {
                return transactionFailure("IDEMPOTENCY_CONFLICT")
              }
              const replay = await dependencies.challenges.findByOwnerAndId(
                transactionContext,
                capturedOwnerUserId,
                existingReceipt.value.resourceId
              )
              if (!replay.ok) return replay
              if (
                !replay.value ||
                !validChallengeForAccount(replay.value, capturedOwnerUserId) ||
                !isActivePhoneChallengeStatus(replay.value.status)
              ) {
                return transactionFailure("IDEMPOTENCY_CONFLICT")
              }
              return transactionSuccess({
                created: false as const,
                challenge: replay.value,
              })
            }

            const reusable = await dependencies.challenges.findReusableActive(
              transactionContext,
              {
                ownerUserId: capturedOwnerUserId,
                purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
                canonicalPhoneDigest: input.challenge.canonicalPhoneDigest,
                credentialBinding: dependencies.credentialBinding,
                now: input.challenge.createdAt,
              }
            )
            if (!reusable.ok) return reusable
            if (reusable.value) {
              return validChallengeForOwner(
                reusable.value,
                capturedOwnerUserId,
                dependencies.credentialBinding
              )
                ? bindCooldownReplay(transactionContext, reusable.value)
                : repositoryFailure(
                    "VALIDATION_FAILED",
                    "Reusable challenge is invalid"
                  )
            }
            const active =
              await dependencies.challenges.findActiveForOwnerPurpose(
                transactionContext,
                {
                  ownerUserId: capturedOwnerUserId,
                  purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
                  now: input.challenge.createdAt,
                }
              )
            if (!active.ok) return active
            if (active.value) {
              return validChallengeForAccount(active.value, capturedOwnerUserId)
                ? bindCooldownReplay(transactionContext, active.value)
                : repositoryFailure(
                    "VALIDATION_FAILED",
                    "Active challenge is invalid"
                  )
            }

            const claim = await dependencies.idempotency.claim(
              transactionContext,
              {
                recordId: input.challenge.challengeId,
                actorUserId: capturedOwnerUserId,
                operation: SEND_OPERATION,
                keyFingerprint: input.idempotencyKeyFingerprint,
                requestDigest: input.requestDigest,
                resourceId: input.challenge.challengeId,
              }
            )
            if (!claim.ok) return claim
            if (!claim.value.claimed) {
              if (
                !validIdempotencyRecord(
                  claim.value.record,
                  capturedOwnerUserId,
                  input.idempotencyKeyFingerprint
                ) ||
                claim.value.record.requestDigest !== input.requestDigest
              ) {
                return transactionFailure("IDEMPOTENCY_CONFLICT")
              }
              const replay = await dependencies.challenges.findByOwnerAndId(
                transactionContext,
                capturedOwnerUserId,
                claim.value.record.resourceId
              )
              return replay.ok &&
                replay.value &&
                validChallengeForOwner(
                  replay.value,
                  capturedOwnerUserId,
                  dependencies.credentialBinding
                )
                ? transactionSuccess({
                    created: false as const,
                    challenge: replay.value,
                  })
                : transactionFailure("IDEMPOTENCY_CONFLICT")
            }
            const created = await dependencies.challenges.create(
              transactionContext,
              input.challenge
            )
            return created.ok
              ? transactionSuccess({
                  created: true as const,
                  challenge: created.value,
                })
              : created
          }
        )
        if (result !== "UNKNOWN_COMMIT") return result

        const account = await requireEnabledAccount(context)
        if (!account.ok) return failure(mapRepositoryFailure(account.code))
        const receipt = await dependencies.idempotency.findByScope(
          context,
          capturedOwnerUserId,
          SEND_OPERATION,
          input.idempotencyKeyFingerprint
        )
        if (
          !receipt.ok ||
          !receipt.value ||
          !validIdempotencyRecord(
            receipt.value,
            capturedOwnerUserId,
            input.idempotencyKeyFingerprint
          ) ||
          receipt.value.requestDigest !== input.requestDigest ||
          receipt.value.state === "FAILED_TERMINAL"
        ) {
          return failure("WRITE_OUTCOME_UNCERTAIN")
        }
        const reconciled = await dependencies.challenges.findByOwnerAndId(
          context,
          capturedOwnerUserId,
          receipt.value.resourceId
        )
        if (
          !reconciled.ok ||
          !reconciled.value ||
          !validChallengeForAccount(reconciled.value, capturedOwnerUserId) ||
          !isActivePhoneChallengeStatus(reconciled.value.status) ||
          reconciled.value.expiresAt.getTime() <=
            input.challenge.createdAt.getTime()
        ) {
          return failure("WRITE_OUTCOME_UNCERTAIN")
        }
        return receipt.value.resourceId === input.challenge.challengeId &&
          receipt.value.state === "IN_PROGRESS" &&
          reconciled.value.status === "DISPATCHING" &&
          validChallengeForOwner(
            reconciled.value,
            capturedOwnerUserId,
            dependencies.credentialBinding
          )
          ? success({ created: true as const, challenge: reconciled.value })
          : success({ created: false as const, challenge: reconciled.value })
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async recordSendOutcome(input) {
      try {
        const variant = sendAuditVariant(input.outcome, input.reason)
        if (
          !validCommandContext(input) ||
          !validOpaqueId(input.challengeId) ||
          !validExpectedVersion(input.expectedVersion) ||
          !validDate(input.now) ||
          !validDigest(input.providerReferenceDigest) ||
          !variant
        ) {
          return failure("STATE_CONFLICT")
        }
        const eventId = createId()
        if (!isUuidV4(eventId)) return failure("UNAVAILABLE")
        const result = await runMutation(async (transactionContext) => {
          const account = await requireEnabledAccount(transactionContext)
          if (!account.ok) return account
          const current = await dependencies.challenges.findByOwnerAndId(
            transactionContext,
            capturedOwnerUserId,
            input.challengeId
          )
          if (!current.ok) return current
          if (
            !current.value ||
            !validChallengeForOwner(
              current.value,
              capturedOwnerUserId,
              dependencies.credentialBinding
            ) ||
            current.value.status !== "DISPATCHING" ||
            current.value.version !== input.expectedVersion
          ) {
            return transactionFailure("STATE_CONFLICT")
          }
          const terminal = input.outcome !== "PENDING"
          const transitioned = await dependencies.challenges.transition(
            transactionContext,
            {
              ownerUserId: capturedOwnerUserId,
              challengeId: input.challengeId,
              expectedVersion: input.expectedVersion,
              from: ["DISPATCHING"],
              patch: {
                status: input.outcome,
                ...(input.providerReferenceDigest
                  ? { providerReferenceDigest: input.providerReferenceDigest }
                  : {}),
                ...(terminal
                  ? {
                      terminalAt: input.now,
                      purgeAfter: calculatePhoneChallengePurgeAfter({
                        expiresAt: current.value.expiresAt,
                        terminalAt: input.now,
                      }),
                    }
                  : {}),
              },
            }
          )
          if (!transitioned.ok) return transitioned
          if (!isValidPhoneVerificationChallenge(transitioned.value)) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Challenge transition is invalid"
            )
          }
          const appended = await dependencies.audit.append(
            transactionContext,
            auditEvent(eventId, capturedOwnerUserId, input.now, variant)
          )
          if (!appended.ok) return appended
          const receipt =
            input.outcome === "PENDING"
              ? await dependencies.idempotency.complete(
                  transactionContext,
                  input.challengeId,
                  1,
                  transitioned.value.version,
                  200
                )
              : input.outcome === "DELIVERY_UNCERTAIN"
                ? await dependencies.idempotency.markUncertain(
                    transactionContext,
                    input.challengeId,
                    1
                  )
                : await dependencies.idempotency.markTerminal(
                    transactionContext,
                    input.challengeId,
                    1
                  )
          return receipt.ok ? transactionSuccess(transitioned.value) : receipt
        })
        if (result !== "UNKNOWN_COMMIT") return result
        const reconciled = await readChallenge(
          capturedOwnerUserId,
          input.challengeId
        )
        return reconciled.ok &&
          reconciled.value &&
          reconciled.value.status === input.outcome &&
          (!input.providerReferenceDigest ||
            reconciled.value.providerReferenceDigest ===
              input.providerReferenceDigest)
          ? success(reconciled.value)
          : failure("WRITE_OUTCOME_UNCERTAIN")
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async reserveVerificationAttempt(input) {
      try {
        if (
          !validCommandContext(input) ||
          input.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
          !validOpaqueId(input.challengeId) ||
          !validOpaqueId(input.verificationAttemptId) ||
          !validDate(input.now) ||
          !validBinding(input.credentialBinding) ||
          !bindingsEqual(
            input.credentialBinding,
            dependencies.credentialBinding
          )
        ) {
          return failure("NOT_FOUND")
        }
        const expiryAuditId = createId()
        const lockAuditId = createId()
        if (!isUuidV4(expiryAuditId) || !isUuidV4(lockAuditId)) {
          return failure("UNAVAILABLE")
        }
        const result = await runMutation(async (transactionContext) => {
          const account = await requireEnabledAccount(transactionContext)
          if (!account.ok) return account
          const found = await dependencies.challenges.findByOwnerAndId(
            transactionContext,
            capturedOwnerUserId,
            input.challengeId
          )
          if (!found.ok) return found
          if (
            !found.value ||
            !validChallengeForOwner(
              found.value,
              capturedOwnerUserId,
              dependencies.credentialBinding
            )
          ) {
            return transactionFailure("NOT_FOUND")
          }
          if (
            found.value.status === "VERIFYING" &&
            found.value.verificationAttemptId === input.verificationAttemptId
          ) {
            const canonicalPhone = decryptAndValidatePhoneChallenge(
              found.value,
              {
                decrypt: dependencies.decrypt,
                digest: dependencies.digest,
              }
            )
            return transactionSuccess({
              challenge: found.value,
              canonicalPhone,
            })
          }
          if (
            found.value.status === "EXPIRED" ||
            found.value.expiresAt.getTime() <= input.now.getTime()
          ) {
            if (found.value.status === "PENDING") {
              const expired = await dependencies.challenges.transition(
                transactionContext,
                {
                  ownerUserId: capturedOwnerUserId,
                  challengeId: input.challengeId,
                  expectedVersion: found.value.version,
                  from: ["PENDING"],
                  patch: {
                    status: "EXPIRED",
                    terminalAt: found.value.expiresAt,
                    purgeAfter: calculatePhoneChallengePurgeAfter({
                      expiresAt: found.value.expiresAt,
                      terminalAt: found.value.expiresAt,
                    }),
                  },
                }
              )
              if (!expired.ok) return expired
              const appended = await dependencies.audit.append(
                transactionContext,
                auditEvent(expiryAuditId, capturedOwnerUserId, input.now, {
                  actionCode: "account.phone_verification.verification_failed",
                  reasonCode: "CHALLENGE_EXPIRED",
                  challengeState: "EXPIRED",
                })
              )
              if (!appended.ok) return appended
            }
            return transactionFailure("EXPIRED")
          }
          if (
            found.value.status === "ATTEMPTS_EXHAUSTED" ||
            found.value.attemptCount >= found.value.maxAttempts
          ) {
            if (found.value.status === "PENDING") {
              const locked = await dependencies.challenges.transition(
                transactionContext,
                {
                  ownerUserId: capturedOwnerUserId,
                  challengeId: input.challengeId,
                  expectedVersion: found.value.version,
                  from: ["PENDING"],
                  patch: {
                    status: "ATTEMPTS_EXHAUSTED",
                    terminalAt: input.now,
                    purgeAfter: calculatePhoneChallengePurgeAfter({
                      expiresAt: found.value.expiresAt,
                      terminalAt: input.now,
                    }),
                  },
                }
              )
              if (!locked.ok) return locked
              const appended = await dependencies.audit.append(
                transactionContext,
                auditEvent(lockAuditId, capturedOwnerUserId, input.now, {
                  actionCode: "account.phone_verification.verification_locked",
                  reasonCode: "MAX_ATTEMPTS_REACHED",
                  challengeState: "ATTEMPTS_EXHAUSTED",
                })
              )
              if (!appended.ok) return appended
            }
            return transactionFailure("ATTEMPTS_EXHAUSTED")
          }
          if (found.value.status !== "PENDING") {
            return transactionFailure("STATE_CONFLICT")
          }
          const canonicalPhone = decryptAndValidatePhoneChallenge(found.value, {
            decrypt: dependencies.decrypt,
            digest: dependencies.digest,
          })
          const reserved = await dependencies.challenges.reserveAttempt(
            transactionContext,
            {
              ownerUserId: capturedOwnerUserId,
              challengeId: input.challengeId,
              purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
              credentialBinding: dependencies.credentialBinding,
              verificationAttemptId: input.verificationAttemptId,
              now: input.now,
            }
          )
          if (!reserved.ok) return reserved
          if (
            !validChallengeForOwner(
              reserved.value,
              capturedOwnerUserId,
              dependencies.credentialBinding
            ) ||
            reserved.value.status !== "VERIFYING" ||
            reserved.value.verificationAttemptId !== input.verificationAttemptId
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Reserved challenge is invalid"
            )
          }
          return transactionSuccess({
            challenge: reserved.value,
            canonicalPhone,
          })
        })
        if (result !== "UNKNOWN_COMMIT") return result
        const reconciled = await readChallenge(
          capturedOwnerUserId,
          input.challengeId
        )
        if (
          !reconciled.ok ||
          !reconciled.value ||
          reconciled.value.status !== "VERIFYING" ||
          reconciled.value.verificationAttemptId !== input.verificationAttemptId
        ) {
          return failure("WRITE_OUTCOME_UNCERTAIN")
        }
        const canonicalPhone = decryptAndValidatePhoneChallenge(
          reconciled.value,
          {
            decrypt: dependencies.decrypt,
            digest: dependencies.digest,
          }
        )
        return success({ challenge: reconciled.value, canonicalPhone })
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async recordVerificationFailure(input) {
      try {
        if (
          !validCommandContext(input) ||
          !validOpaqueId(input.challengeId) ||
          !validOpaqueId(input.verificationAttemptId) ||
          !validExpectedVersion(input.expectedVersion) ||
          !validDate(input.now)
        ) {
          return failure("STATE_CONFLICT")
        }
        const eventId = createId()
        if (!isUuidV4(eventId)) return failure("UNAVAILABLE")
        let expectedTargetStatus: PhoneVerificationChallengeStatus | null = null
        const result = await runMutation(async (transactionContext) => {
          const account = await requireEnabledAccount(transactionContext)
          if (!account.ok) return account
          const found = await dependencies.challenges.findByOwnerAndId(
            transactionContext,
            capturedOwnerUserId,
            input.challengeId
          )
          if (!found.ok) return found
          if (
            !found.value ||
            !validChallengeForOwner(
              found.value,
              capturedOwnerUserId,
              dependencies.credentialBinding
            ) ||
            found.value.status !== "VERIFYING" ||
            found.value.version !== input.expectedVersion ||
            found.value.verificationAttemptId !== input.verificationAttemptId
          ) {
            return transactionFailure("STATE_CONFLICT")
          }
          const target = verificationFailureTarget({
            outcome: input.outcome,
            reason: input.reason,
            attemptCount: found.value.attemptCount,
            maxAttempts: found.value.maxAttempts,
          })
          if (!target) return transactionFailure("STATE_CONFLICT")
          expectedTargetStatus = target.status
          const terminal = target.status !== "PENDING"
          const transitioned = await dependencies.challenges.transition(
            transactionContext,
            {
              ownerUserId: capturedOwnerUserId,
              challengeId: input.challengeId,
              expectedVersion: input.expectedVersion,
              from: ["VERIFYING"],
              verificationAttemptId: input.verificationAttemptId,
              patch: {
                status: target.status,
                ...(terminal
                  ? {
                      terminalAt:
                        target.status === "EXPIRED"
                          ? new Date(
                              Math.min(
                                found.value.expiresAt.getTime(),
                                input.now.getTime()
                              )
                            )
                          : input.now,
                      purgeAfter: calculatePhoneChallengePurgeAfter({
                        expiresAt: found.value.expiresAt,
                        terminalAt: input.now,
                      }),
                    }
                  : {}),
              },
              incrementAttemptCount:
                input.outcome === "INVALID_CODE" ||
                input.outcome === "UNCLASSIFIED_REJECTION",
            }
          )
          if (!transitioned.ok) return transitioned
          if (!isValidPhoneVerificationChallenge(transitioned.value)) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Failure transition is invalid"
            )
          }
          const appended = await dependencies.audit.append(
            transactionContext,
            auditEvent(eventId, capturedOwnerUserId, input.now, target.audit)
          )
          return appended.ok ? transactionSuccess(transitioned.value) : appended
        })
        if (result !== "UNKNOWN_COMMIT") return result
        const reconciled = await readChallenge(
          capturedOwnerUserId,
          input.challengeId
        )
        return expectedTargetStatus &&
          reconciled.ok &&
          reconciled.value &&
          reconciled.value.status === expectedTargetStatus &&
          reconciled.value.verificationAttemptId === input.verificationAttemptId
          ? success(reconciled.value)
          : failure("WRITE_OUTCOME_UNCERTAIN")
      } catch {
        return failure("UNAVAILABLE")
      }
    },

    async completeVerification(input) {
      try {
        if (
          !validCommandContext({
            ownerUserId: input.ownerUserId,
            requestId: input.requestId,
            correlationId: input.correlationId,
          }) ||
          !validOpaqueId(input.challengeId) ||
          !validOpaqueId(input.verificationAttemptId) ||
          !validExpectedVersion(input.expectedVersion) ||
          !validDate(input.verifiedAt) ||
          !validDigest(input.providerReferenceDigest)
        ) {
          return failure("STATE_CONFLICT")
        }
        const evidenceId = createId()
        const eventId = createId()
        const expiryAuditId = createId()
        const changeBlockedAuditId = createId()
        if (
          !isUuidV4(evidenceId) ||
          !isUuidV4(eventId) ||
          !isUuidV4(expiryAuditId) ||
          !isUuidV4(changeBlockedAuditId)
        ) {
          return failure("UNAVAILABLE")
        }
        const result = await runMutation(async (transactionContext) => {
          const account = await requireEnabledAccount(transactionContext)
          if (!account.ok) return account
          const found = await dependencies.challenges.findByOwnerAndId(
            transactionContext,
            capturedOwnerUserId,
            input.challengeId
          )
          if (!found.ok) return found
          if (
            !found.value ||
            !validChallengeForOwner(
              found.value,
              capturedOwnerUserId,
              dependencies.credentialBinding
            )
          ) {
            return transactionFailure("NOT_FOUND")
          }
          if (
            found.value.status === "VERIFIED" &&
            found.value.verificationAttemptId === input.verificationAttemptId
          ) {
            const replay = await dependencies.evidence.findByOwnerChallenge(
              transactionContext,
              {
                ownerUserId: capturedOwnerUserId,
                challengeId: input.challengeId,
              }
            )
            return replay.ok &&
              replay.value &&
              validEvidenceForOwner(
                replay.value,
                capturedOwnerUserId,
                dependencies.credentialBinding
              ) &&
              replay.value.status === "CURRENT"
              ? transactionSuccess({
                  challenge: found.value,
                  evidence: replay.value,
                })
              : transactionFailure("STATE_CONFLICT")
          }
          if (
            found.value.status !== "VERIFYING" ||
            found.value.version !== input.expectedVersion ||
            found.value.verificationAttemptId !== input.verificationAttemptId
          ) {
            return transactionFailure("STATE_CONFLICT")
          }
          if (input.verifiedAt.getTime() >= found.value.expiresAt.getTime()) {
            const expired = await dependencies.challenges.transition(
              transactionContext,
              {
                ownerUserId: capturedOwnerUserId,
                challengeId: input.challengeId,
                expectedVersion: input.expectedVersion,
                from: ["VERIFYING"],
                verificationAttemptId: input.verificationAttemptId,
                patch: {
                  status: "EXPIRED",
                  terminalAt: found.value.expiresAt,
                  purgeAfter: calculatePhoneChallengePurgeAfter({
                    expiresAt: found.value.expiresAt,
                    terminalAt: found.value.expiresAt,
                  }),
                },
              }
            )
            if (!expired.ok) return expired
            const appended = await dependencies.audit.append(
              transactionContext,
              auditEvent(expiryAuditId, capturedOwnerUserId, input.verifiedAt, {
                actionCode: "account.phone_verification.verification_failed",
                reasonCode: "CHALLENGE_EXPIRED",
                challengeState: "EXPIRED",
              })
            )
            return appended.ok ? transactionFailure("EXPIRED") : appended
          }
          const currentEvidence =
            await dependencies.evidence.findCurrentByOwnerPurpose(
              transactionContext,
              {
                ownerUserId: capturedOwnerUserId,
                purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
                now: input.verifiedAt,
              }
            )
          if (!currentEvidence.ok) return currentEvidence
          if (
            currentEvidence.value &&
            !validEvidenceForOwner(currentEvidence.value, capturedOwnerUserId)
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Current phone evidence is invalid"
            )
          }
          if (
            currentEvidence.value &&
            currentEvidence.value.canonicalPhoneDigest !==
              found.value.canonicalPhoneDigest
          ) {
            const cancelled = await dependencies.challenges.transition(
              transactionContext,
              {
                ownerUserId: capturedOwnerUserId,
                challengeId: input.challengeId,
                expectedVersion: input.expectedVersion,
                from: ["VERIFYING"],
                verificationAttemptId: input.verificationAttemptId,
                patch: {
                  status: "CANCELLED",
                  terminalAt: input.verifiedAt,
                  purgeAfter: calculatePhoneChallengePurgeAfter({
                    expiresAt: found.value.expiresAt,
                    terminalAt: input.verifiedAt,
                  }),
                },
              }
            )
            if (!cancelled.ok) return cancelled
            const blocked = await dependencies.audit.append(
              transactionContext,
              auditEvent(
                changeBlockedAuditId,
                capturedOwnerUserId,
                input.verifiedAt,
                {
                  actionCode:
                    "account.phone_verification.change_blocked_step_up_required",
                  reasonCode: "STEP_UP_REQUIRED",
                  challengeState: null,
                }
              )
            )
            return blocked.ok
              ? transactionFailure("PHONE_CHANGE_REQUIRES_STEP_UP")
              : blocked
          }
          const transitioned = await dependencies.challenges.transition(
            transactionContext,
            {
              ownerUserId: capturedOwnerUserId,
              challengeId: input.challengeId,
              expectedVersion: input.expectedVersion,
              from: ["VERIFYING"],
              verificationAttemptId: input.verificationAttemptId,
              patch: {
                status: "VERIFIED",
                consumedAt: input.verifiedAt,
                terminalAt: input.verifiedAt,
                purgeAfter: calculatePhoneChallengePurgeAfter({
                  expiresAt: found.value.expiresAt,
                  terminalAt: input.verifiedAt,
                }),
                ...(input.providerReferenceDigest
                  ? { providerReferenceDigest: input.providerReferenceDigest }
                  : {}),
              },
            }
          )
          if (!transitioned.ok) return transitioned
          if (!isValidPhoneVerificationChallenge(transitioned.value)) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Verified challenge is invalid"
            )
          }
          const superseded = await dependencies.evidence.supersedeCurrent(
            transactionContext,
            {
              ownerUserId: capturedOwnerUserId,
              purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
              now: input.verifiedAt,
            }
          )
          if (!superseded.ok) return superseded
          const evidence: PhoneVerificationEvidence = Object.freeze({
            evidenceId,
            challengeId: transitioned.value.challengeId,
            ownerUserId: capturedOwnerUserId,
            purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
            canonicalPhoneDigest: transitioned.value.canonicalPhoneDigest,
            phoneDigestVersion: transitioned.value.phoneDigestVersion,
            maskedPhone: transitioned.value.maskedPhone,
            source: "authentica",
            credentialBinding: transitioned.value.credentialBinding,
            status: "CURRENT",
            verifiedAt: input.verifiedAt,
            ...(input.providerReferenceDigest
              ? { providerReferenceDigest: input.providerReferenceDigest }
              : {}),
            evidenceVersion: PHONE_EVIDENCE_VERSION,
            version: 1,
          })
          if (!isValidPhoneVerificationEvidence(evidence)) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Phone evidence is invalid"
            )
          }
          const created = await dependencies.evidence.create(
            transactionContext,
            evidence
          )
          if (!created.ok) return created
          const appended = await dependencies.audit.append(
            transactionContext,
            auditEvent(eventId, capturedOwnerUserId, input.verifiedAt, {
              actionCode: "account.phone_verification.verification_succeeded",
              reasonCode: "VERIFICATION_CONFIRMED",
              challengeState: "VERIFIED",
            })
          )
          return appended.ok
            ? transactionSuccess({
                challenge: transitioned.value,
                evidence: created.value,
              })
            : appended
        })
        if (result !== "UNKNOWN_COMMIT") return result
        const replay = await readVerifiedReplay({
          ownerUserId: capturedOwnerUserId,
          challengeId: input.challengeId,
          now: input.verifiedAt,
        })
        if (!replay.ok || !replay.value)
          return failure("WRITE_OUTCOME_UNCERTAIN")
        const challenge = await readChallenge(
          capturedOwnerUserId,
          input.challengeId
        )
        return challenge.ok &&
          challenge.value &&
          challenge.value.status === "VERIFIED" &&
          challenge.value.verificationAttemptId === input.verificationAttemptId
          ? success({ challenge: challenge.value, evidence: replay.value })
          : failure("WRITE_OUTCOME_UNCERTAIN")
      } catch {
        return failure("UNAVAILABLE")
      }
    },
  })
}
