import "server-only"

import { ACCOUNT_PRIMARY_PHONE_PURPOSE } from "@/lib/account/phone-verification/phone"
import { isValidPhoneVerificationEvidence } from "@/lib/account/phone-verification/validation"
import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"
import type { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

export type AccountPrimaryPhoneReadinessResult =
  | Readonly<{ ready: true }>
  | Readonly<{
      ready: false
      reason: "NOT_VERIFIED" | "DEPENDENCY_UNAVAILABLE"
    }>

export type AccountPrimaryPhoneReadinessDependencies = Readonly<{
  evidenceRepository: Pick<
    PhoneVerificationEvidenceRepository,
    "findCurrentByOwnerPurpose"
  >
}>

export async function evaluateAccountPrimaryPhoneReadiness(
  context: RepositoryContext,
  input: Readonly<{ ownerUserId: InternalUserId; now: Date }>,
  dependencies: AccountPrimaryPhoneReadinessDependencies
): Promise<AccountPrimaryPhoneReadinessResult> {
  const ownerUserId = input.ownerUserId
  const now = input.now
  const nowMs = now instanceof Date ? now.getTime() : Number.NaN

  if (!(now instanceof Date) || !Number.isFinite(nowMs)) {
    return { ready: false, reason: "DEPENDENCY_UNAVAILABLE" }
  }

  let repositoryResult
  try {
    repositoryResult =
      await dependencies.evidenceRepository.findCurrentByOwnerPurpose(context, {
        ownerUserId,
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        now,
      })
  } catch {
    return { ready: false, reason: "DEPENDENCY_UNAVAILABLE" }
  }

  if (!repositoryResult.ok) {
    return { ready: false, reason: "DEPENDENCY_UNAVAILABLE" }
  }

  const evidence = repositoryResult.value
  if (evidence === null) {
    return { ready: false, reason: "NOT_VERIFIED" }
  }

  if (typeof evidence !== "object") {
    return { ready: false, reason: "DEPENDENCY_UNAVAILABLE" }
  }

  try {
    parseInternalUserId(evidence.ownerUserId)
  } catch {
    return { ready: false, reason: "DEPENDENCY_UNAVAILABLE" }
  }

  if (
    evidence.ownerUserId !== ownerUserId ||
    evidence.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
    evidence.status !== "CURRENT"
  ) {
    return { ready: false, reason: "NOT_VERIFIED" }
  }

  if (evidence.expiresAt !== undefined) {
    if (
      !(evidence.expiresAt instanceof Date) ||
      !Number.isFinite(evidence.expiresAt.getTime())
    ) {
      return { ready: false, reason: "DEPENDENCY_UNAVAILABLE" }
    }
    if (evidence.expiresAt.getTime() <= nowMs) {
      return { ready: false, reason: "NOT_VERIFIED" }
    }
  }

  if (!isValidPhoneVerificationEvidence(evidence)) {
    return { ready: false, reason: "DEPENDENCY_UNAVAILABLE" }
  }

  if (evidence.verifiedAt.getTime() > nowMs) {
    return { ready: false, reason: "DEPENDENCY_UNAVAILABLE" }
  }

  return { ready: true }
}
