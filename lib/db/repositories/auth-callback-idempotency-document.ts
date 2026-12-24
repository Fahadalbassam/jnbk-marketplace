import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

export type AuthCallbackIdempotencyStatus =
  "in_progress" | "completed" | "failed"

export const AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export const AUTH_CALLBACK_PRINCIPAL_DIGEST_PATTERN = /^[0-9a-f]{64}$/
export const AUTH_CALLBACK_IDENTITY_VALUE_MAX_LENGTH = 2048

export type AuthCallbackIdempotencyDocument = Readonly<{
  _id: string
  principalDigest: string
  issuer: string
  subject: string
  status: AuthCallbackIdempotencyStatus
  userId?: InternalUserId
  linkId?: string
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
  version: number
}>

export type AuthCallbackIdempotencyProjection = Readonly<{
  _id: string
  principalDigest: string
  issuer: string
  subject: string
  status: AuthCallbackIdempotencyStatus
  userId?: InternalUserId
  linkId?: string
  version: number
}>

export const AUTH_CALLBACK_IDEMPOTENCY_PROJECTION = {
  _id: 1,
  principalDigest: 1,
  issuer: 1,
  subject: 1,
  status: 1,
  userId: 1,
  linkId: 1,
  version: 1,
} as const satisfies Record<keyof AuthCallbackIdempotencyProjection, 1>

export type ClaimAuthCallbackIdempotencyInput = Readonly<{
  recordId: string
  principalDigest: string
  issuer: string
  subject: string
  expiresAt: Date
}>

export type CompleteAuthCallbackIdempotencyInput = Readonly<{
  principalDigest: string
  expectedVersion: number
  expectedIssuer: string
  expectedSubject: string
  userId: InternalUserId
  linkId: string
}>

function unicodeCodePointLength(value: string): number {
  return Array.from(value).length
}

export function isValidAuthCallbackIdempotencyProjection(
  value: unknown
): value is AuthCallbackIdempotencyProjection {
  if (typeof value !== "object" || value === null) return false
  const record = value as Record<string, unknown>
  const status = record.status
  const hasCompletedRefs =
    typeof record.userId === "string" &&
    AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.test(record.userId) &&
    typeof record.linkId === "string" &&
    AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.test(record.linkId)
  return (
    typeof record._id === "string" &&
    AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.test(record._id) &&
    typeof record.principalDigest === "string" &&
    AUTH_CALLBACK_PRINCIPAL_DIGEST_PATTERN.test(record.principalDigest) &&
    typeof record.issuer === "string" &&
    unicodeCodePointLength(record.issuer) > 0 &&
    unicodeCodePointLength(record.issuer) <=
      AUTH_CALLBACK_IDENTITY_VALUE_MAX_LENGTH &&
    typeof record.subject === "string" &&
    unicodeCodePointLength(record.subject) > 0 &&
    unicodeCodePointLength(record.subject) <=
      AUTH_CALLBACK_IDENTITY_VALUE_MAX_LENGTH &&
    (status === "in_progress" ||
      status === "completed" ||
      status === "failed") &&
    Number.isSafeInteger(record.version) &&
    (record.version as number) > 0 &&
    (status !== "completed" || hasCompletedRefs) &&
    (record.userId === undefined ||
      (typeof record.userId === "string" &&
        AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.test(record.userId))) &&
    (record.linkId === undefined ||
      (typeof record.linkId === "string" &&
        AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.test(record.linkId)))
  )
}
