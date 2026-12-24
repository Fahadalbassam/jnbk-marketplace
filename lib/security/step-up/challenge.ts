import "server-only"

import { randomBytes } from "node:crypto"

import {
  STEP_UP_ACTION_FAMILIES,
  STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH,
  STEP_UP_JTI_BYTE_LENGTH,
  STEP_UP_MAX_HIGH_RISK_AGE_MS,
  STEP_UP_REPLAY_RETENTION_MS,
  STEP_UP_USER_ID_MAX_LENGTH,
  STEP_UP_WEB_SESSION_ID_MAX_LENGTH,
  type StepUpActionFamily,
} from "@/lib/security/step-up/types"

export const STEP_UP_CHALLENGE_ACTION_FAMILY =
  "settlement_beneficiary_write" as const satisfies StepUpActionFamily

export const STEP_UP_FINAL_TARGETS = Object.freeze([
  "/en/dashboard/settings/settlement",
  "/ar/dashboard/settings/settlement",
] as const)

export type StepUpFinalTarget = (typeof STEP_UP_FINAL_TARGETS)[number]

export type StepUpChallengeSnapshot = Readonly<{
  actionFamily: typeof STEP_UP_CHALLENGE_ACTION_FAMILY
  userId: string
  identityLinkId: string
  webSessionId: string
  securityVersion: number
  finalTarget: StepUpFinalTarget
  createdAtMs: number
  expiresAtMs: number
  purgeAfterMs: number
}>

export type CreateStepUpChallengeSnapshotInput = Readonly<{
  userId: unknown
  identityLinkId: unknown
  webSessionId: unknown
  securityVersion: unknown
  finalTarget: unknown
  now: unknown
}>

function isCanonicalBase64Url(encoded: string): boolean {
  if (encoded.length === 0) {
    return false
  }
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) {
    return false
  }
  try {
    const decoded = Buffer.from(encoded, "base64url")
    if (decoded.length === 0) {
      return false
    }
    return decoded.toString("base64url") === encoded
  } catch {
    return false
  }
}

function isBoundedIdentifier(
  value: unknown,
  maxLength: number
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength
  )
}

function isValidSecurityVersion(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0
  )
}

const nativeDateGetTime = Object.getOwnPropertyDescriptor(
  Date.prototype,
  "getTime"
)!.value as (this: Date) => number

function snapshotFiniteDateMs(value: unknown, errorMessage: string): number {
  if (!(value instanceof Date)) {
    throw new Error(errorMessage)
  }
  let valueMs: number
  try {
    valueMs = nativeDateGetTime.call(value)
  } catch {
    throw new Error(errorMessage)
  }
  if (!Number.isFinite(valueMs)) {
    throw new Error(errorMessage)
  }
  return valueMs
}

export function generateStepUpChallengeHandle(): string {
  return randomBytes(STEP_UP_JTI_BYTE_LENGTH).toString("base64url")
}

export function isValidStepUpChallengeHandle(value: unknown): value is string {
  if (typeof value !== "string") {
    return false
  }
  if (value.length !== 43) {
    return false
  }
  if (!isCanonicalBase64Url(value)) {
    return false
  }
  const decoded = Buffer.from(value, "base64url")
  return decoded.length === STEP_UP_JTI_BYTE_LENGTH
}

export function isAllowedStepUpFinalTarget(
  value: unknown
): value is StepUpFinalTarget {
  if (typeof value !== "string") {
    return false
  }
  return (STEP_UP_FINAL_TARGETS as readonly string[]).includes(value)
}

export function deriveStepUpChallengeExpiresAtMs(createdAtMs: number): number {
  return createdAtMs + STEP_UP_MAX_HIGH_RISK_AGE_MS
}

export function deriveStepUpChallengePurgeAfterMs(expiresAtMs: number): number {
  return expiresAtMs + STEP_UP_REPLAY_RETENTION_MS
}

export function createStepUpChallengeSnapshot(
  input: CreateStepUpChallengeSnapshotInput
): StepUpChallengeSnapshot {
  const rawUserId = input.userId
  const rawIdentityLinkId = input.identityLinkId
  const rawWebSessionId = input.webSessionId
  const rawSecurityVersion = input.securityVersion
  const rawFinalTarget = input.finalTarget
  const rawNow = input.now

  const createdAtMs = snapshotFiniteDateMs(
    rawNow,
    "Step-up challenge clock invalid"
  )

  if (!isBoundedIdentifier(rawUserId, STEP_UP_USER_ID_MAX_LENGTH)) {
    throw new Error("Step-up challenge user binding invalid")
  }
  if (
    !isBoundedIdentifier(
      rawIdentityLinkId,
      STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH
    )
  ) {
    throw new Error("Step-up challenge identity-link binding invalid")
  }
  if (
    !isBoundedIdentifier(rawWebSessionId, STEP_UP_WEB_SESSION_ID_MAX_LENGTH)
  ) {
    throw new Error("Step-up challenge session binding invalid")
  }
  if (!isValidSecurityVersion(rawSecurityVersion)) {
    throw new Error("Step-up challenge security version invalid")
  }
  if (!isAllowedStepUpFinalTarget(rawFinalTarget)) {
    throw new Error("Step-up challenge final target invalid")
  }

  const expiresAtMs = deriveStepUpChallengeExpiresAtMs(createdAtMs)
  const purgeAfterMs = deriveStepUpChallengePurgeAfterMs(expiresAtMs)

  return Object.freeze({
    actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
    userId: rawUserId,
    identityLinkId: rawIdentityLinkId,
    webSessionId: rawWebSessionId,
    securityVersion: rawSecurityVersion,
    finalTarget: rawFinalTarget,
    createdAtMs,
    expiresAtMs,
    purgeAfterMs,
  })
}

export function assertStepUpChallengeActionFamily(
  value: unknown
): asserts value is typeof STEP_UP_CHALLENGE_ACTION_FAMILY {
  if (
    typeof value !== "string" ||
    !(STEP_UP_ACTION_FAMILIES as readonly string[]).includes(value) ||
    value !== STEP_UP_CHALLENGE_ACTION_FAMILY
  ) {
    throw new Error("Step-up challenge action family invalid")
  }
}
