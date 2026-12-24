import "server-only"

import type { StepUpActionFamily } from "@/lib/security/step-up/types"

export const STEP_UP_REPLAY_ENTRY_TYPE = "replay" as const
export const STEP_UP_REPLAY_NAMESPACE = "step_up" as const
export const STEP_UP_REPLAY_POLICY_CODE = "step_up:replay:v1" as const

export type StepUpReplayState = "unconsumed" | "consumed"

export type StepUpReplayDocument = Readonly<{
  _id: string
  entryType: typeof STEP_UP_REPLAY_ENTRY_TYPE
  namespace: typeof STEP_UP_REPLAY_NAMESPACE
  policyCode: typeof STEP_UP_REPLAY_POLICY_CODE
  keyDigest: string
  state: StepUpReplayState
  actionFamily: StepUpActionFamily
  userBindingDigest: string
  sessionBindingDigest: string
  createdAt: Date
  expiresAt: Date
  purgeAfter: Date
  consumedAt?: Date
  version: number
}>

export const STEP_UP_REPLAY_PROJECTION = {
  _id: 1,
  entryType: 1,
  namespace: 1,
  policyCode: 1,
  keyDigest: 1,
  state: 1,
  actionFamily: 1,
  userBindingDigest: 1,
  sessionBindingDigest: 1,
  createdAt: 1,
  expiresAt: 1,
  purgeAfter: 1,
  consumedAt: 1,
  version: 1,
} as const satisfies Record<keyof StepUpReplayDocument, 1>
