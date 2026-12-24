import "server-only"

import { randomUUID, timingSafeEqual } from "node:crypto"

import type { MongoClient } from "mongodb"

import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  encryptSettlementBeneficiaryIban,
  fingerprintSettlementBeneficiaryIban,
} from "@/lib/account/settlement-beneficiary/field-protection"
import {
  SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
  SETTLEMENT_BENEFICIARY_IDEMPOTENCY_LEASE_MS,
  SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RETENTION_POLICY_VERSION,
  SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
  SETTLEMENT_BENEFICIARY_REQUEST_CANONICALIZATION_VERSION,
  SETTLEMENT_BENEFICIARY_SECURITY_EVENT_RETENTION_POLICY_VERSION,
  SETTLEMENT_BENEFICIARY_SECURITY_EVENT_TYPE,
  SETTLEMENT_BENEFICIARY_SECURITY_SOURCE_SYSTEM,
  SETTLEMENT_BENEFICIARY_TERMINAL_RETENTION_MS,
  SETTLEMENT_BENEFICIARY_UNCERTAIN_RECONCILIATION_DELAY_MS,
  SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
} from "@/lib/account/settlement-beneficiary/policy"
import { extractIbanLastFour } from "@/lib/finance/iban"
import { lookupSaudiBankByCode } from "@/lib/finance/saudi-bank-registry"
import type { Locale } from "@/lib/i18n/locales"
import type { AccountSecurityEventRepository } from "@/lib/db/repositories/account-security-event.repository"
import { settlementBeneficiarySecurityEventDigest } from "@/lib/db/repositories/settlement-beneficiary-notification-document"
import type { SettlementBeneficiaryNotificationRepository } from "@/lib/db/repositories/settlement-beneficiary-notification.repository"
import {
  mapSettlementBeneficiaryCreateToV1,
  parseInitialVerifiedSettlementBeneficiaryDocument,
  type SettlementBeneficiaryCreateV1,
  type SettlementBeneficiaryProjection,
} from "@/lib/db/repositories/settlement-beneficiary-document"
import type { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import type {
  SettlementBeneficiaryCreatedResponseRef,
  SettlementBeneficiaryTerminalResponseRef,
  UnsafeCommandIdempotencyV2Record,
} from "@/lib/db/repositories/unsafe-command-idempotency-document"
import type { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  runRequiredTransaction,
  type RequiredTransactionOutcome,
  type RequiredTransactionRunner,
} from "@/lib/db/run-with-transaction"
import {
  repositoryFailure,
  type RepositoryContext,
  type RepositoryErrorCode,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import {
  consumeStepUpEvidence,
  type StepUpAuthority,
} from "@/lib/security/step-up/application"
import type { StepUpEvidenceBindings } from "@/lib/security/step-up/types"

const HEX_DIGEST_PATTERN = /^[a-f0-9]{64}$/u
const OPAQUE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const SETTLEMENT_BENEFICIARY_APPLICATION_FAILURE_CODES = Object.freeze([
  "BENEFICIARY_ALREADY_EXISTS",
  "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST",
  "IDEMPOTENCY_OPERATION_IN_PROGRESS",
  "WRITE_OUTCOME_UNCERTAIN",
  "STEP_UP_REQUIRED",
  "DEPENDENCY_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const)

export type SettlementBeneficiaryApplicationFailureCode =
  (typeof SETTLEMENT_BENEFICIARY_APPLICATION_FAILURE_CODES)[number]

export type SettlementBeneficiaryApplicationResult =
  | Readonly<{
      ok: true
      value: SettlementBeneficiaryCreateV1
      statusCode: 201
      idempotent?: boolean
    }>
  | Readonly<{
      ok: false
      code: SettlementBeneficiaryApplicationFailureCode
      retryAfterSeconds?: number
    }>

export type SettlementStepUpVerifiedCredential = Readonly<{
  token: string
  authority: StepUpAuthority
  bindings: StepUpEvidenceBindings
}>

export type SettlementBeneficiaryApplicationContext = Readonly<{
  ownerUserId: InternalUserId
  identityLinkId: string
  locale: Locale
  repositoryContext: RepositoryContext
}>

export type SettlementBeneficiaryApplicationInput = Readonly<{
  normalizedIban: string
  normalizedBeneficiaryName: string
  ownerAttestationAccepted: true
  idempotencyKeyFingerprint: string
  stepUpCredential: SettlementStepUpVerifiedCredential
}>

export type SettlementBeneficiaryApplicationDependencies = Readonly<{
  settlementBeneficiaries: Pick<
    SettlementBeneficiaryRepository,
    "findAnyByOwner" | "createInitialVerifiedBeneficiary" | "findByOwnerAndId"
  >
  unsafeCommandIdempotency: Pick<
    UnsafeCommandIdempotencyRepository,
    | "findV2ByScope"
    | "claimSettlementBeneficiaryV2"
    | "reacquireSettlementBeneficiaryLeaseV2"
    | "completeSettlementBeneficiaryV2"
    | "markSettlementBeneficiaryRetryableV2"
    | "markSettlementBeneficiaryTerminalV2"
    | "markSettlementBeneficiaryUncertainV2"
  >
  accountSecurityEvents: Pick<
    AccountSecurityEventRepository,
    "appendSettlementBeneficiaryAdded"
  >
  notifications: Pick<
    SettlementBeneficiaryNotificationRepository,
    "insertIntent"
  >
  runTransaction: RequiredTransactionRunner
  now: () => Date
  createId?: () => string
}>

type SemanticCommandMaterial = Readonly<{
  requestDigest: string
  ibanFingerprint: string
  ibanLastFour: string
  bankCode: string
  bankDisplayName: string
}>

type ReservedCommandIds = Readonly<{
  beneficiaryId: string
  securityEventId: string
  notificationId: string
  idempotencyRecordId: string
}>

type PreparedCommandMaterial = SemanticCommandMaterial &
  Readonly<{
    commandTime: Date
    beneficiaryId: string
    securityEventId: string
    notificationId: string
    ibanEnvelope: ReturnType<typeof encryptSettlementBeneficiaryIban>
    terminalPurgeAfter: Date
  }>

type ActiveCommandClaim = Readonly<{
  record: UnsafeCommandIdempotencyV2Record
  ibanEnvelope: ReturnType<typeof encryptSettlementBeneficiaryIban>
}>

function createOpaqueId(createId: () => string): string | null {
  try {
    const value = createId()
    return OPAQUE_ID_PATTERN.test(value) ? value : null
  } catch {
    return null
  }
}

function mintReservedCommandIds(
  createId: () => string
): ReservedCommandIds | null {
  const beneficiaryId = createOpaqueId(createId)
  const securityEventId = createOpaqueId(createId)
  const notificationId = createOpaqueId(createId)
  const idempotencyRecordId = createOpaqueId(createId)
  if (
    !beneficiaryId ||
    !securityEventId ||
    !notificationId ||
    !idempotencyRecordId
  ) {
    return null
  }
  return Object.freeze({
    beneficiaryId,
    securityEventId,
    notificationId,
    idempotencyRecordId,
  })
}

function applicationFailure(
  code: SettlementBeneficiaryApplicationFailureCode,
  retryAfterSeconds?: number
): SettlementBeneficiaryApplicationResult {
  return Object.freeze(
    retryAfterSeconds === undefined
      ? { ok: false, code }
      : { ok: false, code, retryAfterSeconds }
  )
}

function applicationSuccess(
  value: SettlementBeneficiaryCreateV1,
  idempotent = false
): SettlementBeneficiaryApplicationResult {
  return Object.freeze({
    ok: true,
    value,
    statusCode: 201 as const,
    ...(idempotent ? { idempotent: true } : {}),
  })
}

function requestDigestsEqual(left: string, right: string): boolean {
  if (!HEX_DIGEST_PATTERN.test(left) || !HEX_DIGEST_PATTERN.test(right)) {
    return false
  }
  const leftBytes = Buffer.from(left, "hex")
  const rightBytes = Buffer.from(right, "hex")
  return (
    leftBytes.length === rightBytes.length &&
    timingSafeEqual(leftBytes, rightBytes)
  )
}

function validTrustedTime(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function validKeyFingerprint(value: string): boolean {
  return HEX_DIGEST_PATTERN.test(value)
}

function leaseRetryAfterSeconds(
  leaseExpiresAt: Date | null,
  now: Date
): number {
  if (
    !(leaseExpiresAt instanceof Date) ||
    !Number.isFinite(leaseExpiresAt.getTime())
  ) {
    return 1
  }
  const remainingMs = leaseExpiresAt.getTime() - now.getTime()
  if (remainingMs <= 0) {
    return 1
  }
  return Math.min(3_600, Math.max(1, Math.ceil(remainingMs / 1_000)))
}

function isLiveInProgressLease(
  record: UnsafeCommandIdempotencyV2Record,
  now: Date
): boolean {
  return (
    record.state === "IN_PROGRESS" &&
    record.leaseExpiresAt instanceof Date &&
    Number.isFinite(record.leaseExpiresAt.getTime()) &&
    record.leaseExpiresAt.getTime() > now.getTime()
  )
}

function isExpiredInProgressLease(
  record: UnsafeCommandIdempotencyV2Record,
  now: Date
): boolean {
  return (
    record.state === "IN_PROGRESS" &&
    !(
      record.leaseExpiresAt instanceof Date &&
      Number.isFinite(record.leaseExpiresAt.getTime()) &&
      record.leaseExpiresAt.getTime() > now.getTime()
    )
  )
}

function validV2RecordForScope(
  record: UnsafeCommandIdempotencyV2Record,
  ownerUserId: InternalUserId,
  keyFingerprint: string,
  requestDigest: string
): boolean {
  return (
    record.actorUserId === ownerUserId &&
    record.operation === SETTLEMENT_BENEFICIARY_CREATE_OPERATION &&
    record.keyFingerprint === keyFingerprint &&
    requestDigestsEqual(record.requestDigest, requestDigest) &&
    OPAQUE_ID_PATTERN.test(record.recordId) &&
    OPAQUE_ID_PATTERN.test(record.resourceId) &&
    OPAQUE_ID_PATTERN.test(record.securityEventId) &&
    OPAQUE_ID_PATTERN.test(record.notificationId) &&
    record.retentionPolicyVersion ===
      SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RETENTION_POLICY_VERSION &&
    Number.isSafeInteger(record.version) &&
    record.version >= 1
  )
}

function validActiveClaimForTransaction(
  current: UnsafeCommandIdempotencyV2Record,
  claim: ActiveCommandClaim,
  ownerUserId: InternalUserId,
  keyFingerprint: string,
  requestDigest: string,
  attemptTime: Date
): boolean {
  const claimed = claim.record
  return (
    validV2RecordForScope(
      current,
      ownerUserId,
      keyFingerprint,
      requestDigest
    ) &&
    current.recordId === claimed.recordId &&
    current.resourceId === claimed.resourceId &&
    current.securityEventId === claimed.securityEventId &&
    current.notificationId === claimed.notificationId &&
    current.version === claimed.version &&
    current.state === "IN_PROGRESS" &&
    current.safeResponseRef === null &&
    current.reconcileAfter === null &&
    current.purgeAfter === null &&
    current.leaseExpiresAt instanceof Date &&
    claimed.leaseExpiresAt instanceof Date &&
    Number.isFinite(current.leaseExpiresAt.getTime()) &&
    current.leaseExpiresAt.getTime() === claimed.leaseExpiresAt.getTime() &&
    current.leaseExpiresAt.getTime() > attemptTime.getTime() &&
    current.createdAt instanceof Date &&
    claimed.createdAt instanceof Date &&
    current.createdAt.getTime() === claimed.createdAt.getTime() &&
    current.updatedAt instanceof Date &&
    claimed.updatedAt instanceof Date &&
    current.updatedAt.getTime() === claimed.updatedAt.getTime()
  )
}

function validCompletedRecordForClaim(
  current: UnsafeCommandIdempotencyV2Record,
  claim: ActiveCommandClaim,
  ownerUserId: InternalUserId,
  keyFingerprint: string
): boolean {
  const claimed = claim.record
  return (
    current.state === "COMPLETED" &&
    validV2RecordForScope(
      current,
      ownerUserId,
      keyFingerprint,
      claimed.requestDigest
    ) &&
    current.recordId === claimed.recordId &&
    current.resourceId === claimed.resourceId &&
    current.securityEventId === claimed.securityEventId &&
    current.notificationId === claimed.notificationId &&
    current.version === claimed.version + 1 &&
    current.createdAt instanceof Date &&
    claimed.createdAt instanceof Date &&
    current.createdAt.getTime() === claimed.createdAt.getTime() &&
    current.leaseExpiresAt === null &&
    current.reconcileAfter === null
  )
}

export function buildSettlementBeneficiaryRequestDigest(input: {
  ibanFingerprint: string
  normalizedBeneficiaryName: string
}): string {
  return digestCanonicalRequest({
    command: SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
    canonicalizationVersion:
      SETTLEMENT_BENEFICIARY_REQUEST_CANONICALIZATION_VERSION,
    ibanFingerprint: input.ibanFingerprint,
    beneficiaryName: input.normalizedBeneficiaryName,
    ownerAttestationAccepted: true,
    verificationMethod: SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
  })
}

function buildSafeCreatedResponseRef(
  beneficiaryId: string,
  resourceVersion: number
): SettlementBeneficiaryCreatedResponseRef {
  return Object.freeze({
    resultKind: "settlement_beneficiary_created",
    resourceId: beneficiaryId,
    resourceVersion,
    statusCode: 201,
  })
}

function buildTerminalSafeResponseRef(): SettlementBeneficiaryTerminalResponseRef {
  return Object.freeze({
    resultKind: "settlement_beneficiary_failed",
    errorCode: "BENEFICIARY_ALREADY_EXISTS",
    statusCode: 409,
  })
}

function mapTerminalReplayFailure(
  record: UnsafeCommandIdempotencyV2Record
): SettlementBeneficiaryApplicationResult {
  if (
    record.safeResponseRef?.resultKind === "settlement_beneficiary_failed" &&
    record.safeResponseRef.errorCode === "BENEFICIARY_ALREADY_EXISTS" &&
    record.safeResponseRef.statusCode === 409
  ) {
    return applicationFailure("BENEFICIARY_ALREADY_EXISTS")
  }
  return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
}

function prepareSemanticMaterial(
  context: SettlementBeneficiaryApplicationContext,
  input: SettlementBeneficiaryApplicationInput
): SemanticCommandMaterial | SettlementBeneficiaryApplicationResult {
  if (input.ownerAttestationAccepted !== true) {
    return applicationFailure("INTERNAL_ERROR")
  }
  if (!validKeyFingerprint(input.idempotencyKeyFingerprint)) {
    return applicationFailure("INTERNAL_ERROR")
  }

  const bankCode = input.normalizedIban.slice(4, 6)
  const bank = lookupSaudiBankByCode(bankCode)
  if (!bank) {
    return applicationFailure("INTERNAL_ERROR")
  }

  let ibanFingerprint: string
  let requestDigest: string
  try {
    ibanFingerprint = fingerprintSettlementBeneficiaryIban({
      ownerUserId: context.ownerUserId,
      normalizedIban: input.normalizedIban,
    })
    requestDigest = buildSettlementBeneficiaryRequestDigest({
      ibanFingerprint,
      normalizedBeneficiaryName: input.normalizedBeneficiaryName,
    })
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  return Object.freeze({
    requestDigest,
    ibanFingerprint,
    ibanLastFour: extractIbanLastFour(input.normalizedIban),
    bankCode,
    bankDisplayName: bank.displayNameEn,
  })
}

function finalizeMaterialFromClaim(
  semantic: SemanticCommandMaterial,
  claim: ActiveCommandClaim,
  commandTime: Date
): PreparedCommandMaterial | SettlementBeneficiaryApplicationResult {
  const { record } = claim
  if (
    !OPAQUE_ID_PATTERN.test(record.resourceId) ||
    !OPAQUE_ID_PATTERN.test(record.securityEventId) ||
    !OPAQUE_ID_PATTERN.test(record.notificationId)
  ) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }

  return Object.freeze({
    ...semantic,
    commandTime,
    beneficiaryId: record.resourceId,
    securityEventId: record.securityEventId,
    notificationId: record.notificationId,
    ibanEnvelope: claim.ibanEnvelope,
    terminalPurgeAfter: new Date(
      commandTime.getTime() + SETTLEMENT_BENEFICIARY_TERMINAL_RETENTION_MS
    ),
  })
}

async function replayCompletedBeneficiary(
  context: SettlementBeneficiaryApplicationContext,
  record: UnsafeCommandIdempotencyV2Record,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<SettlementBeneficiaryApplicationResult> {
  const reference = record.safeResponseRef
  if (
    reference === null ||
    reference.resultKind !== "settlement_beneficiary_created" ||
    reference.resourceId !== record.resourceId ||
    reference.statusCode !== 201 ||
    reference.resourceVersion === null ||
    !Number.isSafeInteger(reference.resourceVersion) ||
    reference.resourceVersion < 1
  ) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }

  let read: RepositoryResult<SettlementBeneficiaryProjection | null>
  try {
    read = await dependencies.settlementBeneficiaries.findByOwnerAndId(
      context.repositoryContext,
      { ownerUserId: context.ownerUserId },
      record.resourceId
    )
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
  if (!read.ok) {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
  const parsed = parseInitialVerifiedSettlementBeneficiaryDocument(read.value)
  if (
    !parsed ||
    parsed._id !== record.resourceId ||
    parsed.version < reference.resourceVersion
  ) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }
  return applicationSuccess(
    mapSettlementBeneficiaryCreateToV1(parsed, reference.resourceVersion),
    true
  )
}

async function resolveExistingIdempotencyRecord(
  context: SettlementBeneficiaryApplicationContext,
  input: SettlementBeneficiaryApplicationInput,
  record: UnsafeCommandIdempotencyV2Record,
  requestDigest: string,
  keyFingerprint: string,
  commandTime: Date,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<
  | SettlementBeneficiaryApplicationResult
  | Readonly<{ ok: true; claim: ActiveCommandClaim }>
> {
  if (!requestDigestsEqual(record.requestDigest, requestDigest)) {
    return applicationFailure("IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST")
  }
  if (
    !validV2RecordForScope(
      record,
      context.ownerUserId,
      keyFingerprint,
      requestDigest
    )
  ) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }

  if (record.state === "COMPLETED") {
    return replayCompletedBeneficiary(context, record, dependencies)
  }
  if (record.state === "UNCERTAIN_RECONCILIATION_REQUIRED") {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }
  if (record.state === "FAILED_TERMINAL") {
    return mapTerminalReplayFailure(record)
  }
  if (isLiveInProgressLease(record, commandTime)) {
    return applicationFailure(
      "IDEMPOTENCY_OPERATION_IN_PROGRESS",
      leaseRetryAfterSeconds(record.leaseExpiresAt, commandTime)
    )
  }
  if (
    record.state === "FAILED_RETRYABLE" ||
    isExpiredInProgressLease(record, commandTime)
  ) {
    let ibanEnvelope: ReturnType<typeof encryptSettlementBeneficiaryIban>
    try {
      ibanEnvelope = encryptSettlementBeneficiaryIban({
        beneficiaryId: record.resourceId,
        ownerUserId: context.ownerUserId,
        normalizedIban: input.normalizedIban,
      })
    } catch {
      return applicationFailure("DEPENDENCY_UNAVAILABLE")
    }
    let reacquireTime: Date
    try {
      reacquireTime = dependencies.now()
    } catch {
      return applicationFailure("DEPENDENCY_UNAVAILABLE")
    }
    if (!validTrustedTime(reacquireTime)) {
      return applicationFailure("DEPENDENCY_UNAVAILABLE")
    }
    let reacquired
    try {
      reacquired =
        await dependencies.unsafeCommandIdempotency.reacquireSettlementBeneficiaryLeaseV2(
          context.repositoryContext,
          record,
          new Date(
            reacquireTime.getTime() +
              SETTLEMENT_BENEFICIARY_IDEMPOTENCY_LEASE_MS
          )
        )
    } catch {
      return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
    }
    if (!reacquired.ok) {
      if (reacquired.code !== "VERSION_CONFLICT") {
        return applicationFailure(
          mapRepositoryFailureToApplication(reacquired.code)
        )
      }
      let reread
      try {
        reread = await dependencies.unsafeCommandIdempotency.findV2ByScope(
          context.repositoryContext,
          context.ownerUserId,
          SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
          keyFingerprint
        )
      } catch {
        return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
      }
      if (reread.ok && reread.value) {
        return resolveExistingIdempotencyRecord(
          context,
          input,
          reread.value,
          requestDigest,
          keyFingerprint,
          commandTime,
          dependencies
        )
      }
      return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
    }
    return Object.freeze({
      ok: true as const,
      claim: Object.freeze({ record: reacquired.value, ibanEnvelope }),
    })
  }

  return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
}

async function claimNewLease(
  context: SettlementBeneficiaryApplicationContext,
  input: SettlementBeneficiaryApplicationInput,
  semantic: SemanticCommandMaterial,
  keyFingerprint: string,
  commandTime: Date,
  createId: () => string,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<
  | SettlementBeneficiaryApplicationResult
  | Readonly<{ ok: true; claim: ActiveCommandClaim }>
> {
  const reserved = mintReservedCommandIds(createId)
  if (!reserved) {
    return applicationFailure("INTERNAL_ERROR")
  }

  let ibanEnvelope: ReturnType<typeof encryptSettlementBeneficiaryIban>
  try {
    ibanEnvelope = encryptSettlementBeneficiaryIban({
      beneficiaryId: reserved.beneficiaryId,
      ownerUserId: context.ownerUserId,
      normalizedIban: input.normalizedIban,
    })
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  let claimed
  try {
    claimed =
      await dependencies.unsafeCommandIdempotency.claimSettlementBeneficiaryV2(
        context.repositoryContext,
        {
          recordId: reserved.idempotencyRecordId,
          actorUserId: context.ownerUserId,
          operation: SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
          keyFingerprint,
          requestDigest: semantic.requestDigest,
          resourceId: reserved.beneficiaryId,
          securityEventId: reserved.securityEventId,
          notificationId: reserved.notificationId,
          retentionPolicyVersion:
            SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RETENTION_POLICY_VERSION,
          leaseExpiresAt: new Date(
            commandTime.getTime() + SETTLEMENT_BENEFICIARY_IDEMPOTENCY_LEASE_MS
          ),
          createdAt: commandTime,
        }
      )
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  if (!claimed.ok) {
    if (claimed.code === "UNCERTAIN_WRITE") {
      return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
    }
    if (claimed.code === "IDEMPOTENCY_CONFLICT") {
      let reread
      try {
        reread = await dependencies.unsafeCommandIdempotency.findV2ByScope(
          context.repositoryContext,
          context.ownerUserId,
          SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
          keyFingerprint
        )
      } catch {
        return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
      }
      if (reread.ok && reread.value) {
        return resolveExistingIdempotencyRecord(
          context,
          input,
          reread.value,
          semantic.requestDigest,
          keyFingerprint,
          commandTime,
          dependencies
        )
      }
      return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
    }
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  if (!claimed.value.claimed) {
    return resolveExistingIdempotencyRecord(
      context,
      input,
      claimed.value.record,
      semantic.requestDigest,
      keyFingerprint,
      commandTime,
      dependencies
    )
  }

  if (
    !validV2RecordForScope(
      claimed.value.record,
      context.ownerUserId,
      keyFingerprint,
      semantic.requestDigest
    ) ||
    claimed.value.record.recordId !== reserved.idempotencyRecordId ||
    claimed.value.record.resourceId !== reserved.beneficiaryId ||
    claimed.value.record.securityEventId !== reserved.securityEventId ||
    claimed.value.record.notificationId !== reserved.notificationId
  ) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }

  return Object.freeze({
    ok: true as const,
    claim: Object.freeze({ record: claimed.value.record, ibanEnvelope }),
  })
}

async function acquireCommandClaim(
  context: SettlementBeneficiaryApplicationContext,
  input: SettlementBeneficiaryApplicationInput,
  semantic: SemanticCommandMaterial,
  keyFingerprint: string,
  commandTime: Date,
  createId: () => string,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<
  | SettlementBeneficiaryApplicationResult
  | Readonly<{ ok: true; claim: ActiveCommandClaim }>
> {
  let existing
  try {
    existing = await dependencies.unsafeCommandIdempotency.findV2ByScope(
      context.repositoryContext,
      context.ownerUserId,
      SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
      keyFingerprint
    )
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
  if (!existing.ok) {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
  if (existing.value) {
    return resolveExistingIdempotencyRecord(
      context,
      input,
      existing.value,
      semantic.requestDigest,
      keyFingerprint,
      commandTime,
      dependencies
    )
  }

  return claimNewLease(
    context,
    input,
    semantic,
    keyFingerprint,
    commandTime,
    createId,
    dependencies
  )
}

function mapRepositoryFailureToApplication(
  code: RepositoryErrorCode
): SettlementBeneficiaryApplicationFailureCode {
  switch (code) {
    case "STATE_CONFLICT":
      return "BENEFICIARY_ALREADY_EXISTS"
    case "VERSION_CONFLICT":
    case "UNCERTAIN_WRITE":
      return "WRITE_OUTCOME_UNCERTAIN"
    case "FORBIDDEN":
      return "STEP_UP_REQUIRED"
    case "VALIDATION_FAILED":
      return "INTERNAL_ERROR"
    case "UNAVAILABLE":
      return "DEPENDENCY_UNAVAILABLE"
    default:
      return "DEPENDENCY_UNAVAILABLE"
  }
}

function retryableRepositoryFailure(code: RepositoryErrorCode): boolean {
  return code === "UNAVAILABLE"
}

function terminalRepositoryFailure(code: RepositoryErrorCode): boolean {
  return code === "STATE_CONFLICT"
}

async function markClaimAfterKnownAbort(
  context: SettlementBeneficiaryApplicationContext,
  claim: ActiveCommandClaim,
  material: PreparedCommandMaterial,
  failureCode: RepositoryErrorCode,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<boolean> {
  try {
    if (
      failureCode === "VERSION_CONFLICT" ||
      failureCode === "UNCERTAIN_WRITE"
    ) {
      return markClaimUncertain(
        context,
        claim,
        material.commandTime,
        dependencies
      )
    }
    if (terminalRepositoryFailure(failureCode)) {
      const result =
        await dependencies.unsafeCommandIdempotency.markSettlementBeneficiaryTerminalV2(
          context.repositoryContext,
          claim.record,
          buildTerminalSafeResponseRef(),
          material.terminalPurgeAfter
        )
      return result.ok
    }
    if (retryableRepositoryFailure(failureCode)) {
      const result =
        await dependencies.unsafeCommandIdempotency.markSettlementBeneficiaryRetryableV2(
          context.repositoryContext,
          claim.record
        )
      return result.ok
    }
    const result =
      await dependencies.unsafeCommandIdempotency.markSettlementBeneficiaryRetryableV2(
        context.repositoryContext,
        claim.record
      )
    return result.ok
  } catch {
    return false
  }
}

async function markClaimUncertain(
  context: SettlementBeneficiaryApplicationContext,
  claim: ActiveCommandClaim,
  commandTime: Date,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<boolean> {
  try {
    const result =
      await dependencies.unsafeCommandIdempotency.markSettlementBeneficiaryUncertainV2(
        context.repositoryContext,
        claim.record,
        new Date(
          commandTime.getTime() +
            SETTLEMENT_BENEFICIARY_UNCERTAIN_RECONCILIATION_DELAY_MS
        )
      )
    return result.ok
  } catch {
    return false
  }
}

async function handleUnknownCommit(
  context: SettlementBeneficiaryApplicationContext,
  claim: ActiveCommandClaim,
  keyFingerprint: string,
  commandTime: Date,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<SettlementBeneficiaryApplicationResult> {
  let reread
  try {
    reread = await dependencies.unsafeCommandIdempotency.findV2ByScope(
      context.repositoryContext,
      context.ownerUserId,
      SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
      keyFingerprint
    )
  } catch {
    await markClaimUncertain(context, claim, commandTime, dependencies)
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }
  if (
    reread.ok &&
    reread.value &&
    validCompletedRecordForClaim(
      reread.value,
      claim,
      context.ownerUserId,
      keyFingerprint
    )
  ) {
    return replayCompletedBeneficiary(context, reread.value, dependencies)
  }
  await markClaimUncertain(context, claim, commandTime, dependencies)
  return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
}

async function runAuthoritativeTransaction(
  context: SettlementBeneficiaryApplicationContext,
  input: SettlementBeneficiaryApplicationInput,
  material: PreparedCommandMaterial,
  claim: ActiveCommandClaim,
  keyFingerprint: string,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<SettlementBeneficiaryApplicationResult> {
  if (
    claim.record.resourceId !== material.beneficiaryId ||
    claim.record.securityEventId !== material.securityEventId ||
    claim.record.notificationId !== material.notificationId
  ) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }

  const commandContext: RepositoryContext = Object.freeze({
    ...context.repositoryContext,
    actorUserId: context.ownerUserId,
    idempotencyKeyDigest: keyFingerprint,
  })

  let transaction: RequiredTransactionOutcome<SettlementBeneficiaryProjection>
  try {
    transaction = await dependencies.runTransaction(
      commandContext,
      async (transactionContext) => {
        let transactionAttemptTime: Date
        try {
          transactionAttemptTime = dependencies.now()
        } catch {
          return repositoryFailure(
            "UNAVAILABLE",
            "Trusted transaction time unavailable"
          )
        }
        if (!validTrustedTime(transactionAttemptTime)) {
          return repositoryFailure(
            "UNAVAILABLE",
            "Trusted transaction time unavailable"
          )
        }

        const activeClaim =
          await dependencies.unsafeCommandIdempotency.findV2ByScope(
            transactionContext,
            context.ownerUserId,
            SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
            keyFingerprint
          )
        if (!activeClaim.ok) {
          return activeClaim
        }
        if (
          !activeClaim.value ||
          !validActiveClaimForTransaction(
            activeClaim.value,
            claim,
            context.ownerUserId,
            keyFingerprint,
            material.requestDigest,
            transactionAttemptTime
          )
        ) {
          return repositoryFailure(
            "VERSION_CONFLICT",
            "Idempotency lease is no longer authoritative"
          )
        }

        const history =
          await dependencies.settlementBeneficiaries.findAnyByOwner(
            transactionContext,
            { ownerUserId: context.ownerUserId }
          )
        if (!history.ok) {
          return history
        }
        if (history.value !== null) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Settlement beneficiary already exists"
          )
        }

        const consumed = await consumeStepUpEvidence(
          input.stepUpCredential.authority,
          transactionContext,
          input.stepUpCredential.token,
          input.stepUpCredential.bindings,
          transactionAttemptTime
        )
        if (!consumed.ok) {
          if (consumed.reason === "replay_unavailable") {
            return repositoryFailure(
              "UNAVAILABLE",
              "Step-up replay dependency unavailable"
            )
          }
          return repositoryFailure("FORBIDDEN", "Step-up evidence invalid")
        }

        const created =
          await dependencies.settlementBeneficiaries.createInitialVerifiedBeneficiary(
            transactionContext,
            {
              beneficiaryId: material.beneficiaryId,
              ownerUserId: context.ownerUserId,
              ibanEnvelope: material.ibanEnvelope,
              ibanFingerprint: material.ibanFingerprint,
              ibanLastFour: material.ibanLastFour,
              bankCode: material.bankCode,
              bankDisplayName: material.bankDisplayName,
              beneficiaryName: input.normalizedBeneficiaryName,
              commandTime: material.commandTime,
            }
          )
        if (!created.ok) {
          return created
        }

        const securityEvent =
          await dependencies.accountSecurityEvents.appendSettlementBeneficiaryAdded(
            transactionContext,
            {
              eventId: material.securityEventId,
              eventType: SETTLEMENT_BENEFICIARY_SECURITY_EVENT_TYPE,
              userId: context.ownerUserId.toString(),
              identityLinkId: context.identityLinkId,
              beneficiaryId: material.beneficiaryId,
              actionFamily: "settlement_beneficiary_write",
              reasonCode: SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
              requestId: context.repositoryContext.requestId,
              correlationId: context.repositoryContext.correlationId,
              sourceSystem: SETTLEMENT_BENEFICIARY_SECURITY_SOURCE_SYSTEM,
              sourceEventDigest: settlementBeneficiarySecurityEventDigest({
                ownerUserId: context.ownerUserId,
                beneficiaryId: material.beneficiaryId,
              }),
              occurredAt: material.commandTime,
              retentionPolicyVersion:
                SETTLEMENT_BENEFICIARY_SECURITY_EVENT_RETENTION_POLICY_VERSION,
              purgeAfter: material.terminalPurgeAfter,
            }
          )
        if (!securityEvent.ok) {
          if (securityEvent.code === "STATE_CONFLICT") {
            return repositoryFailure(
              "UNCERTAIN_WRITE",
              "Security event identity conflict"
            )
          }
          return securityEvent
        }

        const notification = await dependencies.notifications.insertIntent(
          transactionContext,
          {
            notificationId: material.notificationId,
            recipientUserId: context.ownerUserId,
            sourceEventId: material.securityEventId,
            locale: context.locale,
            bankCode: material.bankCode,
            ibanLastFour: material.ibanLastFour,
            commandTime: material.commandTime,
            purgeAfter: material.terminalPurgeAfter,
          }
        )
        if (!notification.ok) {
          if (notification.code === "STATE_CONFLICT") {
            return repositoryFailure(
              "UNCERTAIN_WRITE",
              "Notification identity conflict"
            )
          }
          return notification
        }

        const completed =
          await dependencies.unsafeCommandIdempotency.completeSettlementBeneficiaryV2(
            transactionContext,
            activeClaim.value,
            buildSafeCreatedResponseRef(
              created.value._id,
              created.value.version
            ),
            material.terminalPurgeAfter
          )
        if (!completed.ok) {
          return completed
        }

        return created
      }
    )
  } catch {
    await markClaimUncertain(context, claim, material.commandTime, dependencies)
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }

  if (transaction.ok) {
    return applicationSuccess(
      mapSettlementBeneficiaryCreateToV1(transaction.value)
    )
  }

  if (
    transaction.code === "UNKNOWN_COMMIT_RESULT" ||
    transaction.mayHaveCommitted
  ) {
    return handleUnknownCommit(
      context,
      claim,
      keyFingerprint,
      material.commandTime,
      dependencies
    )
  }

  const repositoryCode = transaction.failure?.code ?? "UNAVAILABLE"
  const marked = await markClaimAfterKnownAbort(
    context,
    claim,
    material,
    repositoryCode,
    dependencies
  )
  if (!marked) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }
  return applicationFailure(mapRepositoryFailureToApplication(repositoryCode))
}

export function bindSettlementBeneficiaryTransactionRunner(
  client: MongoClient
): RequiredTransactionRunner {
  return (context, run) => runRequiredTransaction(client, context, run)
}

export async function executeCreateInitialSettlementBeneficiary(
  context: SettlementBeneficiaryApplicationContext,
  input: SettlementBeneficiaryApplicationInput,
  dependencies: SettlementBeneficiaryApplicationDependencies
): Promise<SettlementBeneficiaryApplicationResult> {
  let commandTime: Date
  try {
    commandTime = dependencies.now()
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(commandTime)) {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  const semantic = prepareSemanticMaterial(context, input)
  if (!("requestDigest" in semantic)) {
    return semantic
  }

  const createId = dependencies.createId ?? randomUUID
  const acquired = await acquireCommandClaim(
    context,
    input,
    semantic,
    input.idempotencyKeyFingerprint,
    commandTime,
    createId,
    dependencies
  )
  if (!("claim" in acquired)) {
    return acquired
  }

  const material = finalizeMaterialFromClaim(
    semantic,
    acquired.claim,
    commandTime
  )
  if (!("ibanEnvelope" in material)) {
    return material
  }

  return runAuthoritativeTransaction(
    context,
    input,
    material,
    acquired.claim,
    input.idempotencyKeyFingerprint,
    dependencies
  )
}
