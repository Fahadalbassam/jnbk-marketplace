import "server-only"

import type { Db } from "mongodb"

import { StepUpChallengeRepository } from "@/lib/db/repositories/step-up-challenge.repository"
import { getStepUpKeyMaterial } from "@/lib/config/load-config"
import type { AppConfig } from "@/lib/config/schema"
import {
  createStepUpAuthority,
  type StepUpAuthority,
} from "@/lib/security/step-up/application"

export type StepUpChallengeAuthority = Readonly<Record<string, never>>

export type ConfiguredStepUpAuthorityResult = Readonly<
  | {
      available: true
      evidenceAuthority: StepUpAuthority
      challengeAuthority: StepUpChallengeAuthority
    }
  | {
      available: false
      reason: "unavailable"
    }
>

const challengeAuthorityRepositories = new WeakMap<
  StepUpChallengeAuthority,
  StepUpChallengeRepository
>()

export function getStepUpChallengeRepository(
  authority: StepUpChallengeAuthority
): StepUpChallengeRepository {
  const repository = challengeAuthorityRepositories.get(authority)
  if (!repository) {
    throw new Error("Step-up challenge authority invalid")
  }
  return repository
}

export function createConfiguredStepUpAuthority(
  config: AppConfig,
  db: Db
): ConfiguredStepUpAuthorityResult {
  const keyMaterial = getStepUpKeyMaterial(config)
  if (!keyMaterial) {
    return Object.freeze({ available: false, reason: "unavailable" })
  }

  const deps = { db, keyMaterial }
  const evidenceAuthority = createStepUpAuthority(deps)
  const challengeAuthority = Object.freeze({}) as StepUpChallengeAuthority
  challengeAuthorityRepositories.set(
    challengeAuthority,
    new StepUpChallengeRepository({ db, keyMaterial })
  )

  return Object.freeze({
    available: true,
    evidenceAuthority,
    challengeAuthority,
  })
}
