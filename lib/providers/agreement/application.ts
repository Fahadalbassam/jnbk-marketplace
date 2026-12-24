import "server-only"

import { randomUUID } from "node:crypto"
import type { MongoClient } from "mongodb"

import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import {
  PROVIDER_AGREEMENT_KEY,
  PROVIDER_AGREEMENT_VERSION_PATTERN,
} from "@/lib/domain/providers/provider-agreement"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import type { ProviderAgreementAcceptanceEvidenceDocument } from "@/lib/db/repositories/provider-agreement-acceptance-document"
import type { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import type { ProviderAgreementAuditRepository } from "@/lib/db/repositories/provider-agreement-audit.repository"
import type { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import {
  isProviderAgreementVersionDocument,
  type ProviderAgreementVersionDocument,
} from "@/lib/db/repositories/provider-agreement-version-document"
import type { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import type { ProviderOnboardingAuditRepository } from "@/lib/db/repositories/provider-onboarding-audit.repository"
import type { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import type { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import type { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UserRepository } from "@/lib/db/repositories/user.repository"
import {
  runRequiredTransaction,
  type RequiredTransactionOutcome,
  type RequiredTransactionRunner,
} from "@/lib/db/run-with-transaction"
import type { Locale } from "@/lib/i18n/locales"
import { attemptProviderAutoActivationInTransaction } from "@/lib/providers/activation/application"

const HEX_DIGEST_PATTERN = /^[a-f0-9]{32,64}$/u
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu

export const PROVIDER_AGREEMENT_ACCEPT_OPERATION =
  "provider.agreement.accept" as const

export const PROVIDER_AGREEMENT_ACCEPT_FAILURE_CODES = [
  "VALIDATION_FAILED",
  "ACCOUNT_STATE_DENIED",
  "PROVIDER_CANDIDATE_NOT_FOUND",
  "PROVIDER_CAPABILITY_DENIED",
  "NO_CURRENT_AGREEMENT",
  "VERSION_STALE",
  "ACCEPTANCE_CONFLICT",
  "DEPENDENCY_UNAVAILABLE",
  "WRITE_OUTCOME_UNCERTAIN",
] as const

export type ProviderAgreementAcceptFailureCode =
  (typeof PROVIDER_AGREEMENT_ACCEPT_FAILURE_CODES)[number]

export type ProviderAgreementAcceptanceDto = Readonly<{
  agreementKey: typeof PROVIDER_AGREEMENT_KEY
  version: string
  contentHash: string
  acceptedAt: Date
  alreadyAccepted: boolean
}>

export type ProviderAgreementAcceptanceCommandContext = Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
  networkDigest: string
  localePresented: Locale | null
}>

export type ProviderAgreementAcceptanceCommandInput = Readonly<{
  version: string
  contentHash: string
  acceptanceId: string
  auditEventId: string
  activationAuditEventId: string
}>

export type ProviderAgreementAcceptanceCommandDependencies = Readonly<{
  users: Pick<UserRepository, "findByUserId">
  providerProfiles: Pick<
    ProviderProfileRepository,
    "findByOwner" | "transitionStateByOwner"
  >
  providerRestrictions: Pick<ProviderRestrictionRepository, "findByOwner">
  providerFirstPrivateGig: Pick<ServiceGigRepository, "listOwnedHeads">
  capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  versions: Pick<ProviderAgreementVersionRepository, "findCurrent">
  acceptances: Pick<ProviderAgreementAcceptanceRepository, "findExact"> &
    Pick<ProviderAgreementAcceptanceRepository, "create">
  audit: Pick<ProviderAgreementAuditRepository, "appendAgreementAccepted">
  onboardingAudit: Pick<
    ProviderOnboardingAuditRepository,
    "appendActivationCompleted"
  >
  runTransaction: RequiredTransactionRunner
  now?: () => Date
}>

export type ProviderAgreementAcceptanceCommandResult =
  | Readonly<{ ok: true; value: ProviderAgreementAcceptanceDto }>
  | Readonly<{ ok: false; code: ProviderAgreementAcceptFailureCode }>

type OwnedCandidate = Readonly<{
  providerCandidateId: string
}>

type TransactionDecision = Readonly<{
  kind: "CREATED" | "ALREADY_ACCEPTED"
  evidence: ProviderAgreementAcceptanceEvidenceDocument
  activation: Readonly<
    | { kind: "ALREADY_ACTIVE" }
    | { kind: "ACTIVATED"; profileVersion: number }
    | { kind: "NOT_READY" }
    | { kind: "BLOCKED" }
  >
}>

function failure(
  code: ProviderAgreementAcceptFailureCode
): ProviderAgreementAcceptanceCommandResult {
  return Object.freeze({ ok: false, code })
}

export function bindProviderAgreementTransactionRunner(
  client: MongoClient
): RequiredTransactionRunner {
  return (context, run) => runRequiredTransaction(client, context, run)
}

function repositoryFailureCode(
  code: Extract<RepositoryResult<unknown>, { ok: false }>["code"]
): ProviderAgreementAcceptFailureCode {
  switch (code) {
    case "FORBIDDEN":
      return "ACCOUNT_STATE_DENIED"
    case "NOT_FOUND":
      return "PROVIDER_CANDIDATE_NOT_FOUND"
    case "STATE_CONFLICT":
    case "VERSION_CONFLICT":
    case "IDEMPOTENCY_CONFLICT":
    case "FEATURE_INACTIVE":
      return "ACCEPTANCE_CONFLICT"
    case "VALIDATION_FAILED":
      return "VALIDATION_FAILED"
    case "UNCERTAIN_WRITE":
      return "WRITE_OUTCOME_UNCERTAIN"
    case "UNAVAILABLE":
      return "DEPENDENCY_UNAVAILABLE"
  }
}

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function isValidInput(
  context: ProviderAgreementAcceptanceCommandContext,
  input: ProviderAgreementAcceptanceCommandInput,
  now: Date
): boolean {
  return (
    context.repositoryContext.actorUserId === context.principal.userId &&
    context.principal.accountState === "enabled" &&
    isValidDate(now) &&
    PROVIDER_AGREEMENT_VERSION_PATTERN.test(input.version) &&
    /^[a-f0-9]{64}$/u.test(input.contentHash) &&
    UUID_PATTERN.test(input.acceptanceId) &&
    UUID_PATTERN.test(input.auditEventId) &&
    UUID_PATTERN.test(input.activationAuditEventId) &&
    typeof context.networkDigest === "string" &&
    HEX_DIGEST_PATTERN.test(context.networkDigest) &&
    (context.localePresented === null ||
      context.localePresented === "en" ||
      context.localePresented === "ar")
  )
}

async function verifyAccountAndCandidate(
  context: ProviderAgreementAcceptanceCommandContext,
  dependencies: ProviderAgreementAcceptanceCommandDependencies,
  evaluatedAt: Date,
  repositoryContext: RepositoryContext
): Promise<
  | Readonly<{ ok: true; candidate: OwnedCandidate }>
  | Readonly<{ ok: false; code: ProviderAgreementAcceptFailureCode }>
> {
  const user = await dependencies.users.findByUserId(
    repositoryContext,
    context.principal.userId
  )
  if (!user.ok) return failure(repositoryFailureCode(user.code)) as never
  if (
    user.value === null ||
    user.value._id !== context.principal.userId ||
    user.value.accountState !== "enabled" ||
    user.value.securityVersion !== repositoryContext.securityVersion ||
    user.value.deletedAt !== undefined
  ) {
    return Object.freeze({ ok: false, code: "ACCOUNT_STATE_DENIED" as const })
  }

  const profile = await dependencies.providerProfiles.findByOwner(
    repositoryContext,
    { ownerUserId: context.principal.userId }
  )
  if (!profile.ok) return failure(repositoryFailureCode(profile.code)) as never
  if (
    profile.value === null ||
    profile.value.userId !== context.principal.userId
  ) {
    return Object.freeze({
      ok: false,
      code: "PROVIDER_CANDIDATE_NOT_FOUND" as const,
    })
  }

  let providerCandidateId: string
  try {
    providerCandidateId = parseProviderProfileId(profile.value._id)
  } catch {
    return Object.freeze({ ok: false, code: "ACCEPTANCE_CONFLICT" as const })
  }

  const grant = await dependencies.capabilityGrants.findActiveByScope(
    repositoryContext,
    {
      userId: context.principal.userId,
      capabilityCode: "services.provider",
      scopeType: MARKETPLACE_ACCOUNT_SCOPE.scopeType,
      scopeId: MARKETPLACE_ACCOUNT_SCOPE.scopeId,
    },
    evaluatedAt
  )
  if (!grant.ok) return failure(repositoryFailureCode(grant.code)) as never
  if (
    grant.value === null ||
    grant.value.userId !== context.principal.userId ||
    grant.value.capabilityCode !== "services.provider" ||
    grant.value.status !== "active" ||
    grant.value.scopeType !== MARKETPLACE_ACCOUNT_SCOPE.scopeType ||
    grant.value.scopeId !== MARKETPLACE_ACCOUNT_SCOPE.scopeId
  ) {
    return Object.freeze({
      ok: false,
      code: "PROVIDER_CAPABILITY_DENIED" as const,
    })
  }

  return Object.freeze({
    ok: true,
    candidate: Object.freeze({ providerCandidateId }),
  })
}

async function findCurrentAgreement(
  dependencies: ProviderAgreementAcceptanceCommandDependencies,
  evaluatedAt: Date,
  repositoryContext: RepositoryContext
): Promise<
  | Readonly<{ ok: true; value: ProviderAgreementVersionDocument }>
  | Readonly<{ ok: true; value: null }>
  | Readonly<{ ok: false; code: ProviderAgreementAcceptFailureCode }>
> {
  let current
  try {
    current = await dependencies.versions.findCurrent(
      repositoryContext,
      PROVIDER_AGREEMENT_KEY,
      evaluatedAt
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE") as never
  }
  if (!current.ok) return failure(repositoryFailureCode(current.code)) as never
  if (current.value === null) return Object.freeze({ ok: true, value: null })
  if (!isProviderAgreementVersionDocument(current.value)) {
    return failure("ACCEPTANCE_CONFLICT") as never
  }
  return Object.freeze({ ok: true, value: current.value })
}

function currentMatchesRequest(
  current: ProviderAgreementVersionDocument,
  input: ProviderAgreementAcceptanceCommandInput
): boolean {
  return (
    current.version === input.version &&
    current.contentHash === input.contentHash
  )
}

function toDto(
  decision: Pick<TransactionDecision, "kind" | "evidence">
): ProviderAgreementAcceptanceDto {
  return Object.freeze({
    agreementKey: decision.evidence.agreementKey,
    version: decision.evidence.agreementVersion,
    contentHash: decision.evidence.agreementContentHash,
    acceptedAt: new Date(decision.evidence.acceptedAt.getTime()),
    alreadyAccepted: decision.kind === "ALREADY_ACCEPTED",
  })
}

async function finalizeAcceptanceWithActivation(
  context: ProviderAgreementAcceptanceCommandContext,
  input: ProviderAgreementAcceptanceCommandInput,
  dependencies: ProviderAgreementAcceptanceCommandDependencies,
  transactionContext: TransactionalRepositoryContext,
  commandNow: Date,
  decision: Readonly<{
    kind: "CREATED" | "ALREADY_ACCEPTED"
    evidence: ProviderAgreementAcceptanceEvidenceDocument
  }>
): Promise<RepositoryResult<TransactionDecision>> {
  const profileBefore = await dependencies.providerProfiles.findByOwner(
    transactionContext,
    { ownerUserId: context.principal.userId }
  )
  if (!profileBefore.ok) return profileBefore
  if (
    profileBefore.value === null ||
    profileBefore.value.userId !== context.principal.userId
  ) {
    return repositoryFailure("NOT_FOUND", "Provider profile not found")
  }

  const requiresActivationCommit = profileBefore.value.state === "draft"

  const activation = await attemptProviderAutoActivationInTransaction(
    context,
    Object.freeze({
      activationAuditEventId: input.activationAuditEventId,
    }),
    {
      providerProfiles: dependencies.providerProfiles,
      providerRestrictions: dependencies.providerRestrictions,
      providerAgreements: {
        findCurrent: (...args) => dependencies.versions.findCurrent(...args),
        findExact: (...args) => dependencies.acceptances.findExact(...args),
      },
      providerFirstPrivateGig: dependencies.providerFirstPrivateGig,
      onboardingAudit: dependencies.onboardingAudit,
      now: () => commandNow,
    },
    transactionContext
  )
  if (!activation.ok) return activation

  if (requiresActivationCommit) {
    if (
      activation.value.kind === "NOT_READY" ||
      activation.value.kind === "BLOCKED"
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Provider activation required after agreement acceptance"
      )
    }
    if (
      activation.value.kind !== "ACTIVATED" &&
      activation.value.kind !== "ALREADY_ACTIVE"
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Provider activation did not converge"
      )
    }
  }

  return repositorySuccess(
    Object.freeze({
      kind: decision.kind,
      evidence: decision.evidence,
      activation: activation.value,
    })
  )
}

/**
 * Re-reads every authority inside the required transaction. The caller's
 * provider/profile identity is never accepted as input; it is resolved from
 * the authenticated owner on both sides of the transaction boundary.
 */
export async function acceptCurrentProviderAgreement(
  context: ProviderAgreementAcceptanceCommandContext,
  input: ProviderAgreementAcceptanceCommandInput,
  dependencies: ProviderAgreementAcceptanceCommandDependencies
): Promise<ProviderAgreementAcceptanceCommandResult> {
  let now: Date
  try {
    now = (dependencies.now ?? (() => new Date()))()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!isValidInput(context, input, now)) {
    return failure("VALIDATION_FAILED")
  }

  let preflight
  try {
    preflight = await verifyAccountAndCandidate(
      context,
      dependencies,
      now,
      context.repositoryContext
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!preflight.ok) return preflight

  const preflightCurrent = await findCurrentAgreement(
    dependencies,
    now,
    context.repositoryContext
  )
  if (!preflightCurrent.ok) return preflightCurrent
  if (preflightCurrent.value === null) return failure("NO_CURRENT_AGREEMENT")
  if (!currentMatchesRequest(preflightCurrent.value, input)) {
    return failure("VERSION_STALE")
  }

  let transaction: RequiredTransactionOutcome<TransactionDecision>
  try {
    transaction = await dependencies.runTransaction(
      context.repositoryContext,
      async (
        transactionContext
      ): Promise<RepositoryResult<TransactionDecision>> => {
        const verified = await verifyAccountAndCandidate(
          context,
          dependencies,
          now,
          transactionContext
        )
        if (!verified.ok) {
          return {
            ok: false,
            code:
              verified.code === "ACCOUNT_STATE_DENIED"
                ? "FORBIDDEN"
                : verified.code === "PROVIDER_CAPABILITY_DENIED"
                  ? "FORBIDDEN"
                  : "NOT_FOUND",
            message: verified.code,
          }
        }

        const current = await findCurrentAgreement(
          dependencies,
          now,
          transactionContext
        )
        if (!current.ok) {
          return {
            ok: false,
            code:
              current.code === "VERSION_STALE"
                ? "VERSION_CONFLICT"
                : current.code === "NO_CURRENT_AGREEMENT"
                  ? "NOT_FOUND"
                  : current.code === "VALIDATION_FAILED"
                    ? "VALIDATION_FAILED"
                    : current.code === "WRITE_OUTCOME_UNCERTAIN"
                      ? "UNCERTAIN_WRITE"
                      : "UNAVAILABLE",
            message: current.code,
          }
        }
        if (current.value === null) {
          return {
            ok: false,
            code: "NOT_FOUND" as const,
            message: "No current provider agreement exists",
          }
        }
        if (!currentMatchesRequest(current.value, input)) {
          return {
            ok: false,
            code: "VERSION_CONFLICT" as const,
            message: "Provider agreement version is stale",
          }
        }

        const lookup = Object.freeze({
          ownerUserId: context.principal.userId,
          providerCandidateId: verified.candidate.providerCandidateId,
          agreementKey: PROVIDER_AGREEMENT_KEY,
          agreementVersion: current.value.version,
          agreementContentHash: current.value.contentHash,
        })
        const existing = await dependencies.acceptances.findExact(
          transactionContext,
          lookup
        )
        if (!existing.ok) return existing
        if (existing.value !== null) {
          return finalizeAcceptanceWithActivation(
            context,
            input,
            dependencies,
            transactionContext,
            now,
            Object.freeze({
              kind: "ALREADY_ACCEPTED" as const,
              evidence: existing.value,
            })
          )
        }

        const evidence: ProviderAgreementAcceptanceEvidenceDocument =
          Object.freeze({
            _id: input.acceptanceId,
            schemaVersion: 1,
            acceptanceId: input.acceptanceId,
            ownerUserId: context.principal.userId,
            providerCandidateId: verified.candidate.providerCandidateId,
            agreementKey: PROVIDER_AGREEMENT_KEY,
            agreementVersion: current.value.version,
            agreementContentHash: current.value.contentHash,
            acceptedAt: now,
            localePresented: context.localePresented,
            requestId: context.repositoryContext.requestId,
            correlationId: context.repositoryContext.correlationId,
            networkDigest: context.networkDigest,
            createdAt: now,
          })

        const created = await dependencies.acceptances.create(
          transactionContext,
          evidence
        )
        if (!created.ok) return created

        const audit = await dependencies.audit.appendAgreementAccepted(
          transactionContext,
          {
            eventId: input.auditEventId,
            acceptanceId: evidence.acceptanceId,
            providerCandidateId: evidence.providerCandidateId,
            ownerUserId: evidence.ownerUserId,
            agreementVersion: evidence.agreementVersion,
            agreementContentHash: evidence.agreementContentHash,
            occurredAt: evidence.acceptedAt,
          }
        )
        if (!audit.ok) return audit

        return finalizeAcceptanceWithActivation(
          context,
          input,
          dependencies,
          transactionContext,
          now,
          Object.freeze({
            kind: "CREATED" as const,
            evidence: created.value,
          })
        )
      }
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }

  if (transaction.ok)
    return Object.freeze({ ok: true, value: toDto(transaction.value) })

  if (transaction.code === "UNKNOWN_COMMIT_RESULT") {
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }

  if (transaction.failure?.code === "VERSION_CONFLICT") {
    return failure("VERSION_STALE")
  }
  if (transaction.failure?.code === "NOT_FOUND") {
    return transaction.failure.message === "PROVIDER_CANDIDATE_NOT_FOUND"
      ? failure("PROVIDER_CANDIDATE_NOT_FOUND")
      : failure("NO_CURRENT_AGREEMENT")
  }
  if (transaction.failure?.code === "FORBIDDEN") {
    return transaction.failure.message === "ACCOUNT_STATE_DENIED"
      ? failure("ACCOUNT_STATE_DENIED")
      : failure("PROVIDER_CAPABILITY_DENIED")
  }

  if (transaction.failure) {
    return failure(repositoryFailureCode(transaction.failure.code))
  }
  return failure("DEPENDENCY_UNAVAILABLE")
}

export function createProviderAgreementAcceptanceAuditEventId(): string {
  return randomUUID()
}

export { createProviderActivationAuditEventId } from "@/lib/providers/activation/application"
