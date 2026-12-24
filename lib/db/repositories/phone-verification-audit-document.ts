import "server-only"

import { createHash } from "node:crypto"

import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { TransactionalRepositoryContext } from "@/lib/db/repositories/repository.types"

export const PHONE_VERIFICATION_AUDIT_ACTIONS = [
  "account.phone_verification.send_succeeded",
  "account.phone_verification.send_failed",
  "account.phone_verification.verification_succeeded",
  "account.phone_verification.verification_failed",
  "account.phone_verification.verification_locked",
  "account.phone_verification.change_blocked_step_up_required",
] as const

export type PhoneVerificationAuditAction =
  (typeof PHONE_VERIFICATION_AUDIT_ACTIONS)[number]

export const PHONE_VERIFICATION_AUDIT_REASONS = [
  "SEND_CONFIRMED",
  "ABUSE_LIMIT_REJECTED",
  "PROVIDER_DISABLED",
  "PROVIDER_VALIDATION_REJECTED",
  "PROVIDER_RATE_LIMITED",
  "PROVIDER_UNAVAILABLE",
  "PROVIDER_PROTOCOL_ERROR",
  "PROVIDER_RESULT_AMBIGUOUS",
  "VERIFICATION_CONFIRMED",
  "CHALLENGE_NOT_CURRENT",
  "CHALLENGE_EXPIRED",
  "INVALID_CODE",
  "MAX_ATTEMPTS_REACHED",
  "STEP_UP_REQUIRED",
] as const

export type PhoneVerificationAuditReason =
  (typeof PHONE_VERIFICATION_AUDIT_REASONS)[number]

export type PhoneVerificationAuditChallengeState =
  | "PENDING"
  | "DELIVERY_UNCERTAIN"
  | "CANCELLED"
  | "VERIFICATION_UNCERTAIN"
  | "VERIFIED"
  | "EXPIRED"
  | "ATTEMPTS_EXHAUSTED"

type AuditEventBase = Readonly<{
  eventId: string
  ownerUserId: InternalUserId
  occurredAt: Date
}>

export type PhoneVerificationAuditEvent =
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.send_succeeded"
        reasonCode: "SEND_CONFIRMED"
        challengeState: "PENDING"
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.send_failed"
        reasonCode:
          | "ABUSE_LIMIT_REJECTED"
          | "PROVIDER_DISABLED"
          | "PROVIDER_PROTOCOL_ERROR"
        challengeState: null
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.send_failed"
        reasonCode:
          | "PROVIDER_VALIDATION_REJECTED"
          | "PROVIDER_RATE_LIMITED"
          | "PROVIDER_UNAVAILABLE"
          | "PROVIDER_PROTOCOL_ERROR"
        challengeState: "CANCELLED"
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.send_failed"
        reasonCode: "PROVIDER_RESULT_AMBIGUOUS"
        challengeState: "DELIVERY_UNCERTAIN"
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.verification_succeeded"
        reasonCode: "VERIFICATION_CONFIRMED"
        challengeState: "VERIFIED"
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.verification_failed"
        reasonCode:
          | "ABUSE_LIMIT_REJECTED"
          | "CHALLENGE_NOT_CURRENT"
          | "PROVIDER_DISABLED"
          | "PROVIDER_PROTOCOL_ERROR"
        challengeState: null
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.verification_failed"
        reasonCode: "CHALLENGE_EXPIRED"
        challengeState: "EXPIRED"
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.verification_failed"
        reasonCode:
          | "INVALID_CODE"
          | "PROVIDER_VALIDATION_REJECTED"
          | "PROVIDER_RATE_LIMITED"
          | "PROVIDER_UNAVAILABLE"
          | "PROVIDER_PROTOCOL_ERROR"
        challengeState: "PENDING"
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.verification_failed"
        reasonCode:
          | "PROVIDER_PROTOCOL_ERROR"
          | "PROVIDER_RESULT_AMBIGUOUS"
        challengeState: "VERIFICATION_UNCERTAIN"
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.verification_locked"
        reasonCode: "MAX_ATTEMPTS_REACHED"
        challengeState: "ATTEMPTS_EXHAUSTED"
      }>)
  | (AuditEventBase &
      Readonly<{
        actionCode: "account.phone_verification.change_blocked_step_up_required"
        reasonCode: "STEP_UP_REQUIRED"
        challengeState: null
      }>)

export type PhoneVerificationAuditEventDocument = Readonly<{
  _id: string
  schemaVersion: 1
  targetType: "account_phone_verification"
  targetId: InternalUserId
  actorType: "user"
  actorId: InternalUserId
  ownerUserId: InternalUserId
  actionCode: PhoneVerificationAuditAction
  resultCode: "SUCCEEDED" | "FAILED" | "LOCKED" | "BLOCKED"
  reasonCode: PhoneVerificationAuditReason
  requestId: string
  correlationId: string
  policyVersions: Readonly<{
    phoneVerification: "account_phone_verification_v1"
    retention: "account_phone_verification_audit_v1"
  }>
  metadata: Readonly<{
    purpose: "ACCOUNT_PRIMARY_PHONE"
    challengeState: PhoneVerificationAuditChallengeState | null
  }>
  sourceSystem: "jnbk_phone_verification"
  sourceEventDigest: string
  occurredAt: Date
  createdAt: Date
  deletionState: "active"
  deletedAt: null
  retentionClass: "account_phone_verification_audit"
  retentionPolicyVersion: "account_phone_verification_audit_v1"
  legalHold: Readonly<{
    active: false
    holdId: null
    authorityCode: null
    reviewAt: null
    version: 1
  }>
  purgeAfter: null
}>

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SAFE_CONTEXT_VALUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/
const AUDIT_EVENT_KEYS = Object.freeze([
  "actionCode",
  "challengeState",
  "eventId",
  "occurredAt",
  "ownerUserId",
  "reasonCode",
] as const)

const ALLOWED_EVENT_VARIANTS = new Set<string>([
  "account.phone_verification.send_succeeded|SEND_CONFIRMED|PENDING",
  "account.phone_verification.send_failed|ABUSE_LIMIT_REJECTED|NONE",
  "account.phone_verification.send_failed|PROVIDER_DISABLED|NONE",
  "account.phone_verification.send_failed|PROVIDER_PROTOCOL_ERROR|NONE",
  "account.phone_verification.send_failed|PROVIDER_VALIDATION_REJECTED|CANCELLED",
  "account.phone_verification.send_failed|PROVIDER_RATE_LIMITED|CANCELLED",
  "account.phone_verification.send_failed|PROVIDER_UNAVAILABLE|CANCELLED",
  "account.phone_verification.send_failed|PROVIDER_PROTOCOL_ERROR|CANCELLED",
  "account.phone_verification.send_failed|PROVIDER_RESULT_AMBIGUOUS|DELIVERY_UNCERTAIN",
  "account.phone_verification.verification_succeeded|VERIFICATION_CONFIRMED|VERIFIED",
  "account.phone_verification.verification_failed|ABUSE_LIMIT_REJECTED|NONE",
  "account.phone_verification.verification_failed|CHALLENGE_NOT_CURRENT|NONE",
  "account.phone_verification.verification_failed|PROVIDER_DISABLED|NONE",
  "account.phone_verification.verification_failed|PROVIDER_PROTOCOL_ERROR|NONE",
  "account.phone_verification.verification_failed|CHALLENGE_EXPIRED|EXPIRED",
  "account.phone_verification.verification_failed|INVALID_CODE|PENDING",
  "account.phone_verification.verification_failed|PROVIDER_VALIDATION_REJECTED|PENDING",
  "account.phone_verification.verification_failed|PROVIDER_RATE_LIMITED|PENDING",
  "account.phone_verification.verification_failed|PROVIDER_UNAVAILABLE|PENDING",
  "account.phone_verification.verification_failed|PROVIDER_PROTOCOL_ERROR|PENDING",
  "account.phone_verification.verification_failed|PROVIDER_PROTOCOL_ERROR|VERIFICATION_UNCERTAIN",
  "account.phone_verification.verification_failed|PROVIDER_RESULT_AMBIGUOUS|VERIFICATION_UNCERTAIN",
  "account.phone_verification.verification_locked|MAX_ATTEMPTS_REACHED|ATTEMPTS_EXHAUSTED",
  "account.phone_verification.change_blocked_step_up_required|STEP_UP_REQUIRED|NONE",
])

function isSafeContextValue(value: string): boolean {
  if (
    value.length < 8 ||
    value.length > 128 ||
    !SAFE_CONTEXT_VALUE_PATTERN.test(value)
  ) {
    return false
  }

  // UUIDv4 request/correlation IDs are already structurally constrained. A
  // valid UUIDv4 may contain only numeric hex digits, so it must be accepted
  // before the generic human-readable context rule below.
  if (UUID_V4_PATTERN.test(value)) {
    return true
  }

  return /[A-Za-z]/.test(value)
}

function assertExactEventShape(
  event: PhoneVerificationAuditEvent
): asserts event is PhoneVerificationAuditEvent {
  if (
    typeof event !== "object" ||
    event === null ||
    Array.isArray(event) ||
    (Object.getPrototypeOf(event) !== Object.prototype &&
      Object.getPrototypeOf(event) !== null)
  ) {
    throw new TypeError("Phone verification audit event is invalid")
  }
  const keys = Reflect.ownKeys(event)
  if (
    keys.some((key) => typeof key !== "string") ||
    keys.length !== AUDIT_EVENT_KEYS.length ||
    !AUDIT_EVENT_KEYS.every((key) => keys.includes(key))
  ) {
    throw new TypeError("Phone verification audit event is invalid")
  }
  for (const descriptor of Object.values(
    Object.getOwnPropertyDescriptors(event)
  )) {
    if (!("value" in descriptor) || !descriptor.enumerable) {
      throw new TypeError("Phone verification audit event is invalid")
    }
  }
}

function resultCodeForAction(
  actionCode: PhoneVerificationAuditAction
): PhoneVerificationAuditEventDocument["resultCode"] {
  if (
    actionCode === "account.phone_verification.send_succeeded" ||
    actionCode === "account.phone_verification.verification_succeeded"
  ) {
    return "SUCCEEDED"
  }
  if (actionCode === "account.phone_verification.verification_locked") {
    return "LOCKED"
  }
  if (
    actionCode ===
    "account.phone_verification.change_blocked_step_up_required"
  ) {
    return "BLOCKED"
  }
  return "FAILED"
}

export function phoneVerificationAuditSourceDigest(
  eventId: string,
  ownerUserId: InternalUserId,
  actionCode: PhoneVerificationAuditAction
): string {
  return createHash("sha256")
    .update(`${actionCode}\u001f${ownerUserId}\u001f${eventId}`, "utf8")
    .digest("hex")
}

/**
 * Maps a closed event union to a PII-free immutable audit document. There is
 * deliberately no caller-controlled metadata bag: unexpected keys (including
 * phone, OTP, digest, provider, authorization, secret, and rate-key material)
 * fail validation instead of being persisted.
 */
export function mapPhoneVerificationAuditEventToDocument(
  context: TransactionalRepositoryContext,
  event: PhoneVerificationAuditEvent
): PhoneVerificationAuditEventDocument {
  assertExactEventShape(event)
  const ownerUserId = parseInternalUserId(event.ownerUserId)
  if (
    context.actorUserId !== ownerUserId ||
    !UUID_V4_PATTERN.test(event.eventId) ||
    !isSafeContextValue(context.requestId) ||
    !isSafeContextValue(context.correlationId) ||
    !(event.occurredAt instanceof Date) ||
    !Number.isFinite(event.occurredAt.getTime())
  ) {
    throw new TypeError("Phone verification audit event is invalid")
  }
  const variantKey = `${event.actionCode}|${event.reasonCode}|${event.challengeState ?? "NONE"}`
  if (!ALLOWED_EVENT_VARIANTS.has(variantKey)) {
    throw new TypeError("Phone verification audit event is invalid")
  }

  return Object.freeze({
    _id: event.eventId,
    schemaVersion: 1,
    targetType: "account_phone_verification",
    targetId: ownerUserId,
    actorType: "user",
    actorId: context.actorUserId,
    ownerUserId,
    actionCode: event.actionCode,
    resultCode: resultCodeForAction(event.actionCode),
    reasonCode: event.reasonCode,
    requestId: context.requestId,
    correlationId: context.correlationId,
    policyVersions: Object.freeze({
      phoneVerification: "account_phone_verification_v1",
      retention: "account_phone_verification_audit_v1",
    }),
    metadata: Object.freeze({
      purpose: "ACCOUNT_PRIMARY_PHONE",
      challengeState: event.challengeState,
    }),
    sourceSystem: "jnbk_phone_verification",
    sourceEventDigest: phoneVerificationAuditSourceDigest(
      event.eventId,
      ownerUserId,
      event.actionCode
    ),
    occurredAt: event.occurredAt,
    createdAt: event.occurredAt,
    deletionState: "active",
    deletedAt: null,
    retentionClass: "account_phone_verification_audit",
    retentionPolicyVersion: "account_phone_verification_audit_v1",
    legalHold: Object.freeze({
      active: false,
      holdId: null,
      authorityCode: null,
      reviewAt: null,
      version: 1,
    }),
    purgeAfter: null,
  })
}
