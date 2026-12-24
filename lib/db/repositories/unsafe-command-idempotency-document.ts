import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

import {
  SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RECORD_TYPE,
  SETTLEMENT_BENEFICIARY_IDEMPOTENCY_SCHEMA_VERSION,
} from "@/lib/account/settlement-beneficiary/policy"

export const UNSAFE_COMMAND_IDEMPOTENCY_STATES = [
  "IN_PROGRESS",
  "COMPLETED",
  "FAILED_RETRYABLE",
  "FAILED_TERMINAL",
  "UNCERTAIN_RECONCILIATION_REQUIRED",
] as const

export type UnsafeCommandIdempotencyState =
  (typeof UNSAFE_COMMAND_IDEMPOTENCY_STATES)[number]

export type SettlementBeneficiaryCreatedResponseRef = Readonly<{
  resultKind: "settlement_beneficiary_created"
  resourceId: string
  resourceVersion: number
  statusCode: 201
}>

export type SettlementBeneficiaryTerminalResponseRef = Readonly<{
  resultKind: "settlement_beneficiary_failed"
  errorCode: "BENEFICIARY_ALREADY_EXISTS"
  statusCode: 409
}>

export type SettlementBeneficiarySafeResponseRef =
  | SettlementBeneficiaryCreatedResponseRef
  | SettlementBeneficiaryTerminalResponseRef

export type UnsafeCommandIdempotencyDocument = Readonly<{
  _id: string
  actorUserId: InternalUserId
  operation: string
  keyFingerprint: string
  requestDigest: string
  resourceId: string
  state: UnsafeCommandIdempotencyState
  statusCode: number | null
  resourceVersion: number | null
  createdAt: Date
  updatedAt: Date
  version: number
  recordType?: typeof SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RECORD_TYPE
  schemaVersion?: typeof SETTLEMENT_BENEFICIARY_IDEMPOTENCY_SCHEMA_VERSION
  securityEventId?: string
  notificationId?: string
  leaseExpiresAt?: Date | null
  safeResponseRef?: SettlementBeneficiarySafeResponseRef | null
  reconcileAfter?: Date | null
  retentionPolicyVersion?: string
  purgeAfter?: Date | null
}>

export type UnsafeCommandIdempotencyV2Record = Readonly<{
  recordId: string
  actorUserId: InternalUserId
  operation: string
  keyFingerprint: string
  requestDigest: string
  resourceId: string
  securityEventId: string
  notificationId: string
  state: UnsafeCommandIdempotencyState
  leaseExpiresAt: Date | null
  safeResponseRef: SettlementBeneficiarySafeResponseRef | null
  reconcileAfter: Date | null
  retentionPolicyVersion: string
  purgeAfter: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type UnsafeCommandIdempotencyProjection = Readonly<
  Omit<UnsafeCommandIdempotencyDocument, "requestDigest" | "keyFingerprint">
> & {
  requestDigest: string
  keyFingerprint: string
}

export const UNSAFE_COMMAND_IDEMPOTENCY_PROJECTION = {
  _id: 1,
  actorUserId: 1,
  operation: 1,
  keyFingerprint: 1,
  requestDigest: 1,
  resourceId: 1,
  state: 1,
  statusCode: 1,
  resourceVersion: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const

export const UNSAFE_COMMAND_IDEMPOTENCY_V2_PROJECTION = {
  ...UNSAFE_COMMAND_IDEMPOTENCY_PROJECTION,
  recordType: 1,
  schemaVersion: 1,
  securityEventId: 1,
  notificationId: 1,
  leaseExpiresAt: 1,
  safeResponseRef: 1,
  reconcileAfter: 1,
  retentionPolicyVersion: 1,
  purgeAfter: 1,
} as const

export type ClaimUnsafeCommandIdempotencyInput = Readonly<{
  recordId: string
  actorUserId: InternalUserId
  operation: string
  keyFingerprint: string
  requestDigest: string
  resourceId: string
}>

export type ClaimSettlementBeneficiaryIdempotencyInput = Readonly<{
  recordId: string
  actorUserId: InternalUserId
  operation: string
  keyFingerprint: string
  requestDigest: string
  resourceId: string
  securityEventId: string
  notificationId: string
  retentionPolicyVersion: string
  leaseExpiresAt: Date
  createdAt: Date
}>
