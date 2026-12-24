import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

export const WEB_SESSION_STATUSES = ["active", "revoked", "expired"] as const
export type WebSessionStatus = (typeof WEB_SESSION_STATUSES)[number]

export type WebSessionDocument = Readonly<{
  _id: string
  sessionId: string
  userId: InternalUserId
  identityLinkId: string
  tokenDigest: string
  securityVersion: number
  status: WebSessionStatus
  createdAt: Date
  updatedAt: Date
  lastSeenAt: Date
  idleExpiresAt: Date
  absoluteExpiresAt: Date
  purgeAfter: Date
  revokedAt?: Date
  revocationReason?: string
  version: number
}>

export type WebSessionProjection = WebSessionDocument

export const WEB_SESSION_PROJECTION = {
  _id: 1,
  sessionId: 1,
  userId: 1,
  identityLinkId: 1,
  tokenDigest: 1,
  securityVersion: 1,
  status: 1,
  createdAt: 1,
  updatedAt: 1,
  lastSeenAt: 1,
  idleExpiresAt: 1,
  absoluteExpiresAt: 1,
  purgeAfter: 1,
  revokedAt: 1,
  revocationReason: 1,
  version: 1,
} as const satisfies Record<keyof WebSessionProjection, 1>

export type CreateWebSessionInput = Readonly<{
  userId: InternalUserId
  identityLinkId: string
  tokenDigest: string
  securityVersion: number
  idleSeconds: number
  absoluteSeconds: number
  now: Date
}>

export type RotateWebSessionForStepUpInput = Readonly<{
  predecessor: WebSessionProjection
  successorTokenDigest: string
  idleSeconds: number
  absoluteSeconds: number
  now: Date
}>

export type RotateWebSessionForStepUpResult = Readonly<{
  predecessor: WebSessionProjection
  successor: WebSessionProjection
}>
