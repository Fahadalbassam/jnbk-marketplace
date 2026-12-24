import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

export const MOBILE_DEVICE_SESSION_STATUSES = [
  "active",
  "rotated",
  "revoked",
  "expired",
] as const
export type MobileDeviceSessionStatus =
  (typeof MOBILE_DEVICE_SESSION_STATUSES)[number]
export type MobilePlatform = "ios" | "android"

export type MobileDeviceSessionDocument = Readonly<{
  _id: string
  deviceSessionId: string
  userId: InternalUserId
  installationId: string
  platform: MobilePlatform
  appVersion: string
  status: MobileDeviceSessionStatus
  createdAt: Date
  updatedAt: Date
  lastSeenAt: Date
  idleExpiresAt: Date
  absoluteExpiresAt: Date
  revokedAt?: Date
  revocationReason?: string
  securityVersion: number
  version: number
  purgeAfter?: Date
  providerSessionFamilyRefDigest?: string
  deviceKeyRef?: string
}>

export type MobileDeviceSessionProjection = MobileDeviceSessionDocument

export const MOBILE_DEVICE_SESSION_PROJECTION = {
  _id: 1,
  deviceSessionId: 1,
  userId: 1,
  installationId: 1,
  platform: 1,
  appVersion: 1,
  status: 1,
  createdAt: 1,
  updatedAt: 1,
  lastSeenAt: 1,
  idleExpiresAt: 1,
  absoluteExpiresAt: 1,
  revokedAt: 1,
  revocationReason: 1,
  securityVersion: 1,
  version: 1,
  purgeAfter: 1,
  providerSessionFamilyRefDigest: 1,
  deviceKeyRef: 1,
} as const satisfies Record<keyof MobileDeviceSessionProjection, 1>

export type CreateMobileDeviceSessionInput = Readonly<{
  userId: InternalUserId
  installationId: string
  platform: MobilePlatform
  appVersion: string
  securityVersion: number
  idleSeconds: number
  absoluteSeconds: number
  maxActiveSessions: number
  now: Date
}>
