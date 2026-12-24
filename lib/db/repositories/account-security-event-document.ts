import "server-only"

import type {
  StepUpSecurityEventType,
  SettlementBeneficiarySecurityEventType,
} from "@/lib/auth/account-security-events"
import type { StepUpActionFamily } from "@/lib/security/step-up/types"
import { isUuidV4 } from "@/lib/db/object-id"

export const ACCOUNT_SECURITY_EVENT_COLLECTION = "account_security_events" as const

export const ACCOUNT_SECURITY_EVENT_SCHEMA_VERSION = 1 as const

export const ACCOUNT_SECURITY_EVENT_STEP_UP_TYPES = Object.freeze([
  "step_up_started",
  "step_up_succeeded",
  "step_up_failed",
] as const)

export const ACCOUNT_SECURITY_EVENT_SETTLEMENT_BENEFICIARY_TYPES =
  Object.freeze(["settlement_beneficiary_added"] as const)

export type AccountSecurityEventStepUpType =
  (typeof ACCOUNT_SECURITY_EVENT_STEP_UP_TYPES)[number]

export type AccountSecurityEventSettlementBeneficiaryType =
  (typeof ACCOUNT_SECURITY_EVENT_SETTLEMENT_BENEFICIARY_TYPES)[number]

const STEP_UP_EVENT_TYPE_SET = new Set<string>(
  ACCOUNT_SECURITY_EVENT_STEP_UP_TYPES
)

const REASON_CODE_PATTERN = /^[A-Z0-9_]{1,64}$/

export type AccountSecurityEventDocument = Readonly<{
  _id: string
  schemaVersion: typeof ACCOUNT_SECURITY_EVENT_SCHEMA_VERSION
  eventType: AccountSecurityEventStepUpType
  userId: string
  actionFamily: StepUpActionFamily
  reasonCode: string
  correlationId: string
  requestId: string
  occurredAt: Date
  createdAt: Date
  version: 1
}>

export type SettlementBeneficiarySecurityEventDocument = Readonly<{
  _id: string
  schemaVersion: typeof ACCOUNT_SECURITY_EVENT_SCHEMA_VERSION
  eventType: SettlementBeneficiarySecurityEventType
  userId: string
  identityLinkId: string
  beneficiaryId: string
  actionFamily: StepUpActionFamily
  reasonCode: string
  requestId: string
  correlationId: string
  sourceSystem: string
  sourceEventDigest: string
  occurredAt: Date
  createdAt: Date
  retentionPolicyVersion: string
  purgeAfter: Date
  version: 1
}>

export const ACCOUNT_SECURITY_EVENT_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  eventType: 1,
  userId: 1,
  actionFamily: 1,
  reasonCode: 1,
  correlationId: 1,
  requestId: 1,
  occurredAt: 1,
  createdAt: 1,
  version: 1,
} as const satisfies Record<keyof AccountSecurityEventDocument, 1>

function finiteDateMs(value: unknown): number | null {
  if (!(value instanceof Date)) return null
  try {
    const valueMs = Date.prototype.getTime.call(value)
    return Number.isFinite(valueMs) ? valueMs : null
  } catch {
    return null
  }
}

function isFiniteDate(value: unknown): value is Date {
  return finiteDateMs(value) !== null
}

function isBoundedIdentifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128
}

export function isAccountSecurityEventStepUpType(
  value: unknown
): value is AccountSecurityEventStepUpType {
  return typeof value === "string" && STEP_UP_EVENT_TYPE_SET.has(value)
}

export function validateAccountSecurityEventDocument(
  value: unknown
): value is AccountSecurityEventDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false
  }
  const record = value as Record<string, unknown>
  const occurredAtMs = finiteDateMs(record.occurredAt)
  const createdAtMs = finiteDateMs(record.createdAt)
  return (
    typeof record._id === "string" &&
    isUuidV4(record._id) &&
    record.schemaVersion === ACCOUNT_SECURITY_EVENT_SCHEMA_VERSION &&
    isAccountSecurityEventStepUpType(record.eventType) &&
    typeof record.userId === "string" &&
    isUuidV4(record.userId) &&
    record.actionFamily === "settlement_beneficiary_write" &&
    typeof record.reasonCode === "string" &&
    REASON_CODE_PATTERN.test(record.reasonCode) &&
    isBoundedIdentifier(record.correlationId) &&
    isBoundedIdentifier(record.requestId) &&
    occurredAtMs !== null &&
    createdAtMs === occurredAtMs &&
    record.version === 1
  )
}

export function buildAccountSecurityEventDocument(input: {
  eventId: string
  eventType: StepUpSecurityEventType
  userId: string
  actionFamily: StepUpActionFamily
  reasonCode: string
  correlationId: string
  requestId: string
  occurredAt: Date
}): AccountSecurityEventDocument | null {
  if (
    !isAccountSecurityEventStepUpType(input.eventType) ||
    input.actionFamily !== "settlement_beneficiary_write" ||
    !REASON_CODE_PATTERN.test(input.reasonCode) ||
    !isUuidV4(input.eventId) ||
    !isUuidV4(input.userId) ||
    !isBoundedIdentifier(input.correlationId) ||
    !isBoundedIdentifier(input.requestId) ||
    !isFiniteDate(input.occurredAt)
  ) {
    return null
  }

  const occurredAt = new Date(Date.prototype.getTime.call(input.occurredAt))
  const createdAt = new Date(occurredAt.getTime())
  return Object.freeze({
    _id: input.eventId,
    schemaVersion: ACCOUNT_SECURITY_EVENT_SCHEMA_VERSION,
    eventType: input.eventType,
    userId: input.userId,
    actionFamily: input.actionFamily,
    reasonCode: input.reasonCode,
    correlationId: input.correlationId,
    requestId: input.requestId,
    occurredAt,
    createdAt,
    version: 1,
  })
}

export function buildSettlementBeneficiarySecurityEventDocument(input: {
  eventId: string
  eventType: SettlementBeneficiarySecurityEventType
  userId: string
  identityLinkId: string
  beneficiaryId: string
  actionFamily: StepUpActionFamily
  reasonCode: string
  requestId: string
  correlationId: string
  sourceSystem: string
  sourceEventDigest: string
  occurredAt: Date
  retentionPolicyVersion: string
  purgeAfter: Date
}): SettlementBeneficiarySecurityEventDocument | null {
  if (
    input.eventType !== "settlement_beneficiary_added" ||
    input.actionFamily !== "settlement_beneficiary_write" ||
    !REASON_CODE_PATTERN.test(input.reasonCode) ||
    !isUuidV4(input.eventId) ||
    !isUuidV4(input.userId) ||
    !isUuidV4(input.beneficiaryId) ||
    !isBoundedIdentifier(input.identityLinkId) ||
    !isBoundedIdentifier(input.correlationId) ||
    !isBoundedIdentifier(input.requestId) ||
    !isBoundedIdentifier(input.sourceSystem) ||
    !/^[0-9a-f]{64}$/.test(input.sourceEventDigest) ||
    !isBoundedIdentifier(input.retentionPolicyVersion) ||
    !isFiniteDate(input.occurredAt) ||
    !isFiniteDate(input.purgeAfter)
  ) {
    return null
  }

  const occurredAt = new Date(Date.prototype.getTime.call(input.occurredAt))
  const createdAt = new Date(occurredAt.getTime())
  return Object.freeze({
    _id: input.eventId,
    schemaVersion: ACCOUNT_SECURITY_EVENT_SCHEMA_VERSION,
    eventType: input.eventType,
    userId: input.userId,
    identityLinkId: input.identityLinkId,
    beneficiaryId: input.beneficiaryId,
    actionFamily: input.actionFamily,
    reasonCode: input.reasonCode,
    requestId: input.requestId,
    correlationId: input.correlationId,
    sourceSystem: input.sourceSystem,
    sourceEventDigest: input.sourceEventDigest,
    occurredAt,
    createdAt,
    retentionPolicyVersion: input.retentionPolicyVersion,
    purgeAfter: input.purgeAfter,
    version: 1,
  })
}
