import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

export type CapabilityGrantStatus =
  | "pending"
  | "active"
  | "suspended"
  | "revoked"
  | "expired"

export type CapabilityGrantDocument = Readonly<{
  _id: string
  userId: InternalUserId
  capabilityCode: string
  scopeType: string
  scopeId: string | null
  status: CapabilityGrantStatus
  sourceType: string
  sourceId: string
  issuedBy: InternalUserId
  issuedAt: Date
  effectiveFrom: Date
  effectiveUntil: Date | null
  revokedAt: Date | null
  revokedBy: InternalUserId | null
  revokeReasonCode: string | null
  policyVersion: string
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type CapabilityGrantProjection = Readonly<{
  _id: string
  userId: InternalUserId
  capabilityCode: string
  scopeType: string
  scopeId: string | null
  status: CapabilityGrantStatus
  sourceType: string
  sourceId: string
  effectiveFrom: Date
  effectiveUntil: Date | null
  version: number
}>

export const CAPABILITY_GRANT_PROJECTION = {
  _id: 1,
  userId: 1,
  capabilityCode: 1,
  scopeType: 1,
  scopeId: 1,
  status: 1,
  sourceType: 1,
  sourceId: 1,
  effectiveFrom: 1,
  effectiveUntil: 1,
  version: 1,
} as const satisfies Record<keyof CapabilityGrantProjection, 1>

export type CreateCapabilityGrantInput = Readonly<{
  grantId: string
  userId: InternalUserId
  capabilityCode: string
  scopeType: string
  scopeId: string | null
  sourceType: string
  sourceId: string
  issuedBy: InternalUserId
  effectiveFrom: Date
  effectiveUntil: Date | null
  policyVersion: string
}>

export type RevokeCapabilityGrantInput = Readonly<{
  grantId: string
  userId: InternalUserId
  expectedVersion: number
  revokedBy: InternalUserId
  revokeReasonCode: string
}>

export type CapabilityGrantScopeFilter = Readonly<{
  userId: InternalUserId
  capabilityCode: string
  scopeType: string
  scopeId: string | null
}>
