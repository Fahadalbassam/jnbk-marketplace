import "server-only"

import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import {
  PROVIDER_AGREEMENT_KEY,
  type ProviderAgreementReadinessState,
  type ProviderAgreementVersionAuthority,
} from "@/lib/domain/providers/provider-agreement"
import type {
  ProviderAgreementAcceptanceEvidenceDocument,
  ProviderAgreementAcceptanceLookup,
} from "@/lib/db/repositories/provider-agreement-acceptance-document"
import type { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import type { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import {
  isProviderAgreementVersionDocument,
  type ProviderAgreementVersionDocument,
} from "@/lib/db/repositories/provider-agreement-version-document"
import { isProviderAgreementAcceptanceEvidence } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"
import {
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"

export type ProviderAgreementReadiness = Readonly<{
  state: ProviderAgreementReadinessState
  current: ProviderAgreementVersionAuthority | null
  acceptance: ProviderAgreementAcceptanceEvidenceDocument | null
}>

export type ProviderAgreementReadinessResult =
  | Readonly<{ ok: true; value: ProviderAgreementReadiness }>
  | Readonly<{
      ok: false
      code: "DEPENDENCY_UNAVAILABLE" | "DATA_INTEGRITY_FAILURE"
    }>

export type ProviderAgreementReadinessDependencies = Readonly<{
  versions: Pick<ProviderAgreementVersionRepository, "findCurrent">
  acceptances: Pick<ProviderAgreementAcceptanceRepository, "findExact">
}>

export type ProviderAgreementReadinessInput = Readonly<{
  ownerUserId: InternalUserId
  providerCandidateId: string
  repositoryContext: RepositoryContext
  evaluatedAt: Date
}>

export type ProviderAgreementPublicEligibility = Readonly<{
  eligible: boolean
}>

export type ProviderAgreementPublicEligibilityResult =
  | Readonly<{ ok: true; value: ProviderAgreementPublicEligibility }>
  | Readonly<{
      ok: false
      code: "DEPENDENCY_UNAVAILABLE" | "DATA_INTEGRITY_FAILURE"
    }>

export type ProviderAgreementPublicEligibilityInput = Readonly<{
  ownerUserId: InternalUserId
  providerCandidateId: string
  repositoryContext: RepositoryContext
  evaluatedAt: Date
}>

function dependencyFailure(): ProviderAgreementReadinessResult {
  return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" as const })
}

function integrityFailure(): ProviderAgreementReadinessResult {
  return Object.freeze({ ok: false, code: "DATA_INTEGRITY_FAILURE" as const })
}

function mapRepositoryFailure(
  result: Extract<RepositoryResult<unknown>, { ok: false }>
): ProviderAgreementReadinessResult {
  return result.code === "VALIDATION_FAILED" ||
    result.code === "VERSION_CONFLICT"
    ? integrityFailure()
    : dependencyFailure()
}

function mapCurrent(
  document: ProviderAgreementVersionDocument
): ProviderAgreementVersionAuthority | null {
  if (
    typeof document._id !== "string" ||
    document._id.length === 0 ||
    !(document.createdAt instanceof Date) ||
    !Number.isFinite(document.createdAt.getTime()) ||
    !isProviderAgreementVersionDocument(document)
  ) {
    return null
  }

  return Object.freeze({
    agreementKey: document.agreementKey,
    version: document.version,
    publicationState: document.publicationState,
    effectiveAt: new Date(document.effectiveAt.getTime()),
    contentByLocale: Object.freeze({ ...document.contentByLocale }),
    contentHash: document.contentHash,
  })
}

function isMatchingAcceptance(
  value: ProviderAgreementAcceptanceEvidenceDocument,
  lookup: ProviderAgreementAcceptanceLookup,
  evaluatedAt: Date
): boolean {
  return (
    isProviderAgreementAcceptanceEvidence(value) &&
    value.ownerUserId === lookup.ownerUserId &&
    value.providerCandidateId === lookup.providerCandidateId &&
    value.agreementKey === lookup.agreementKey &&
    value.agreementVersion === lookup.agreementVersion &&
    value.agreementContentHash === lookup.agreementContentHash &&
    value.acceptedAt.getTime() <= evaluatedAt.getTime()
  )
}

function hasValidSubjectAndEvaluationTime(
  input: ProviderAgreementReadinessInput
): boolean {
  try {
    parseInternalUserId(input.ownerUserId)
    parseProviderProfileId(input.providerCandidateId)
  } catch {
    return false
  }

  return (
    input.evaluatedAt instanceof Date &&
    Number.isFinite(input.evaluatedAt.getTime())
  )
}

async function evaluateCurrentProviderAgreementReadiness(
  input: ProviderAgreementReadinessInput,
  dependencies: ProviderAgreementReadinessDependencies
): Promise<ProviderAgreementReadinessResult> {
  let currentResult
  try {
    currentResult = await dependencies.versions.findCurrent(
      input.repositoryContext,
      PROVIDER_AGREEMENT_KEY,
      input.evaluatedAt
    )
  } catch {
    return dependencyFailure()
  }
  if (!currentResult.ok) return mapRepositoryFailure(currentResult)
  if (currentResult.value === null) {
    return Object.freeze({
      ok: true,
      value: Object.freeze({
        state: "NO_CURRENT_AGREEMENT" as const,
        current: null,
        acceptance: null,
      }),
    })
  }

  const current = mapCurrent(currentResult.value)
  if (current === null) return integrityFailure()

  const lookup: ProviderAgreementAcceptanceLookup = Object.freeze({
    ownerUserId: input.ownerUserId,
    providerCandidateId: input.providerCandidateId,
    agreementKey: PROVIDER_AGREEMENT_KEY,
    agreementVersion: current.version,
    agreementContentHash: current.contentHash,
  })

  let acceptanceResult
  try {
    acceptanceResult = await dependencies.acceptances.findExact(
      input.repositoryContext,
      lookup
    )
  } catch {
    return dependencyFailure()
  }
  if (!acceptanceResult.ok) return mapRepositoryFailure(acceptanceResult)
  if (acceptanceResult.value === null) {
    return Object.freeze({
      ok: true,
      value: Object.freeze({
        state: "CURRENT_NOT_ACCEPTED" as const,
        current,
        acceptance: null,
      }),
    })
  }

  if (
    !isMatchingAcceptance(acceptanceResult.value, lookup, input.evaluatedAt)
  ) {
    return integrityFailure()
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      state: "CURRENT_ACCEPTED" as const,
      current,
      acceptance: acceptanceResult.value,
    }),
  })
}

/**
 * Current-version readiness is derived from the immutable current version and
 * an exact owner/provider acceptance lookup. It never reads a profile boolean,
 * never mutates evidence, and never treats a different hash as acceptance.
 */
export async function getCurrentProviderAgreementReadiness(
  input: ProviderAgreementReadinessInput,
  dependencies: ProviderAgreementReadinessDependencies
): Promise<ProviderAgreementReadinessResult> {
  if (
    !hasValidSubjectAndEvaluationTime(input) ||
    input.repositoryContext.actorUserId !== input.ownerUserId
  ) {
    return integrityFailure()
  }

  return evaluateCurrentProviderAgreementReadiness(input, dependencies)
}

/**
 * Server-only public-projection gate. The viewer remains anonymous while the
 * server checks the provider's exact current Agreement acceptance. The result
 * intentionally excludes Agreement content and acceptance evidence.
 */
export async function getCurrentProviderAgreementEligibilityForPublicProjection(
  input: ProviderAgreementPublicEligibilityInput,
  dependencies: ProviderAgreementReadinessDependencies
): Promise<ProviderAgreementPublicEligibilityResult> {
  if (!hasValidSubjectAndEvaluationTime(input)) {
    return Object.freeze({
      ok: false,
      code: "DATA_INTEGRITY_FAILURE" as const,
    })
  }

  const readiness = await evaluateCurrentProviderAgreementReadiness(
    input,
    dependencies
  )
  if (!readiness.ok) {
    return Object.freeze({ ok: false, code: readiness.code })
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      eligible:
        readiness.value.state === "CURRENT_ACCEPTED" &&
        readiness.value.current !== null &&
        readiness.value.acceptance !== null,
    }),
  })
}
