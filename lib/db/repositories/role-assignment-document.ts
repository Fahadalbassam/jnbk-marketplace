import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

export type RoleAssignmentStatus =
  | "pending"
  | "active"
  | "suspended"
  | "revoked"
  | "expired"

export type RoleAssignmentDocument = Readonly<{
  _id: string
  userId: InternalUserId
  roleCode: string
  scopeType: string
  scopeId: string | null
  status: RoleAssignmentStatus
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

export type RoleAssignmentProjection = Readonly<{
  _id: string
  userId: InternalUserId
  roleCode: string
  scopeType: string
  scopeId: string | null
  status: RoleAssignmentStatus
  effectiveFrom: Date
  effectiveUntil: Date | null
  version: number
}>

export const ROLE_ASSIGNMENT_PROJECTION = {
  _id: 1,
  userId: 1,
  roleCode: 1,
  scopeType: 1,
  scopeId: 1,
  status: 1,
  effectiveFrom: 1,
  effectiveUntil: 1,
  version: 1,
} as const satisfies Record<keyof RoleAssignmentProjection, 1>

export type CreateRoleAssignmentInput = Readonly<{
  assignmentId: string
  userId: InternalUserId
  roleCode: string
  scopeType: string
  scopeId: string | null
  issuedBy: InternalUserId
  effectiveFrom: Date
  effectiveUntil: Date | null
  policyVersion: string
}>

export type RevokeRoleAssignmentInput = Readonly<{
  assignmentId: string
  userId: InternalUserId
  expectedVersion: number
  revokedBy: InternalUserId
  revokeReasonCode: string
}>

export type RoleAssignmentScopeFilter = Readonly<{
  userId: InternalUserId
  roleCode: string
  scopeType: string
  scopeId: string | null
}>
