import "server-only"

import {
  STEP_UP_CHALLENGE_ACTION_FAMILY,
  isAllowedStepUpFinalTarget,
  type StepUpFinalTarget,
} from "@/lib/security/step-up/challenge"
import {
  STEP_UP_MAX_HIGH_RISK_AGE_MS,
  STEP_UP_REPLAY_RETENTION_MS,
} from "@/lib/security/step-up/types"

export const STEP_UP_CHALLENGE_ENTRY_TYPE = "replay" as const
export const STEP_UP_CHALLENGE_NAMESPACE = "step_up_challenge" as const
export const STEP_UP_CHALLENGE_POLICY_CODE = "step_up:challenge:v1" as const

export type StepUpChallengeState = "unconsumed" | "consumed"

export type StepUpChallengeDocument = Readonly<{
  _id: string
  entryType: typeof STEP_UP_CHALLENGE_ENTRY_TYPE
  namespace: typeof STEP_UP_CHALLENGE_NAMESPACE
  policyCode: typeof STEP_UP_CHALLENGE_POLICY_CODE
  keyDigest: string
  state: StepUpChallengeState
  actionFamily: typeof STEP_UP_CHALLENGE_ACTION_FAMILY
  userBindingDigest: string
  identityLinkBindingDigest: string
  sessionBindingDigest: string
  securityVersion: number
  finalTarget: StepUpFinalTarget
  createdAt: Date
  expiresAt: Date
  purgeAfter: Date
  consumedAt?: Date
  version: number
}>

export const STEP_UP_CHALLENGE_PROJECTION = {
  _id: 1,
  entryType: 1,
  namespace: 1,
  policyCode: 1,
  keyDigest: 1,
  state: 1,
  actionFamily: 1,
  userBindingDigest: 1,
  identityLinkBindingDigest: 1,
  sessionBindingDigest: 1,
  securityVersion: 1,
  finalTarget: 1,
  createdAt: 1,
  expiresAt: 1,
  purgeAfter: 1,
  consumedAt: 1,
  version: 1,
} as const satisfies Record<keyof StepUpChallengeDocument, 1>

function isValidSecurityVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}

const nativeDateGetTime = Object.getOwnPropertyDescriptor(
  Date.prototype,
  "getTime"
)!.value as (this: Date) => number

function validDateMs(value: unknown): number | null {
  if (!(value instanceof Date)) {
    return null
  }
  try {
    const valueMs = nativeDateGetTime.call(value)
    return Number.isFinite(valueMs) ? valueMs : null
  } catch {
    return null
  }
}

export function validateStepUpChallengeDocument(
  value: unknown
): value is StepUpChallengeDocument {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false
  }

  const record = value as Record<string, unknown>

  if (
    typeof record._id !== "string" ||
    record._id.length === 0 ||
    record.entryType !== STEP_UP_CHALLENGE_ENTRY_TYPE ||
    record.namespace !== STEP_UP_CHALLENGE_NAMESPACE ||
    record.policyCode !== STEP_UP_CHALLENGE_POLICY_CODE ||
    typeof record.keyDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(record.keyDigest) ||
    (record.state !== "unconsumed" && record.state !== "consumed") ||
    record.actionFamily !== STEP_UP_CHALLENGE_ACTION_FAMILY ||
    typeof record.userBindingDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(record.userBindingDigest) ||
    typeof record.identityLinkBindingDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(record.identityLinkBindingDigest) ||
    typeof record.sessionBindingDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(record.sessionBindingDigest) ||
    !isValidSecurityVersion(record.securityVersion) ||
    !isAllowedStepUpFinalTarget(record.finalTarget)
  ) {
    return false
  }

  const createdAtMs = validDateMs(record.createdAt)
  const expiresAtMs = validDateMs(record.expiresAt)
  const purgeAfterMs = validDateMs(record.purgeAfter)

  if (
    createdAtMs === null ||
    expiresAtMs === null ||
    purgeAfterMs === null ||
    typeof record.version !== "number" ||
    !Number.isSafeInteger(record.version) ||
    record.version < 1
  ) {
    return false
  }

  if (
    expiresAtMs - createdAtMs !== STEP_UP_MAX_HIGH_RISK_AGE_MS ||
    purgeAfterMs - expiresAtMs !== STEP_UP_REPLAY_RETENTION_MS
  ) {
    return false
  }

  if (record.state === "unconsumed") {
    if (record.version !== 1 || record.consumedAt !== undefined) {
      return false
    }
  } else {
    const consumedAtMs = validDateMs(record.consumedAt)
    if (
      record.version !== 2 ||
      consumedAtMs === null ||
      consumedAtMs < createdAtMs ||
      consumedAtMs >= expiresAtMs
    ) {
      return false
    }
  }

  return true
}
