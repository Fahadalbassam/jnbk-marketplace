import "server-only"

import type { MongoClient } from "mongodb"

import {
  createFirstPrivateGigRepositorySource,
  createProviderAgreementRepositorySource,
  createProviderProfileRepositorySource,
  createProviderRestrictionRepositorySource,
} from "@/lib/account/marketplace-workspace-policy-sources"
import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
import { validateMongoUriPolicy } from "@/lib/db/mongo-uri-policy"
import { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import { ProviderOnboardingAuditRepository } from "@/lib/db/repositories/provider-onboarding-audit.repository"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { type RepositoryContext, type TransactionalRepositoryContext } from "@/lib/db/repositories/repository.types"
import { runRequiredTransaction } from "@/lib/db/run-with-transaction"
import { buildProviderActivationReadinessProof } from "@/lib/domain/providers/provider-readiness"
import {
  attemptProviderAutoActivationInTransaction,
  createProviderActivationAuditEventId,
} from "@/lib/providers/activation/application"
import { verifyReconcileProviderAccountEligibility } from "@/lib/providers/activation/reconcile-eligibility"

export type ReconcileDevProviderActivationMode = "dry-run" | "apply"

export type ReconcileDevProviderActivationEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
  JNBK_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM?: string
  JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID?: string
}>

export type ReconcileDevProviderActivationReport = Readonly<{
  mode: ReconcileDevProviderActivationMode
  database: string
  ownerUserId: string | "missing"
  profileState: "draft" | "active" | "restricted" | "archived" | "missing"
  readyForActivation: "yes" | "no" | "unknown"
  plannedTransition: "draft-to-active" | "none"
  mutationPerformed: "yes" | "no"
  readyToApply: "yes" | "no"
  convergedStatus: "already-active" | "none" | "unknown"
  stopped: boolean
  stopReason?: string
}>

export const RECONCILE_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM_EXPECTED =
  "cluster0/jnbk_v2_dev:provider-auto-activation" as const

const FORBIDDEN_DB_NAMES = new Set(["jnbk_v2_test", "jnbk_v2_prod"])

export function validateReconcileDevProviderActivationEnv(
  env: ReconcileDevProviderActivationEnv,
  apply: boolean
): string | null {
  if (env.APP_ENV !== "development") {
    return "APP_ENV must be development"
  }
  if (!env.MONGODB_URI) {
    return "MONGODB_URI is required"
  }
  try {
    validateMongoUriPolicy(env.MONGODB_URI, "development")
  } catch {
    return "MONGODB_URI policy validation failed"
  }
  if (!env.MONGODB_DB_NAME) {
    return "MONGODB_DB_NAME is required"
  }
  if (FORBIDDEN_DB_NAMES.has(env.MONGODB_DB_NAME)) {
    return `MONGODB_DB_NAME ${env.MONGODB_DB_NAME} is forbidden`
  }
  if (env.MONGODB_DB_NAME !== "jnbk_v2_dev") {
    return "MONGODB_DB_NAME must be jnbk_v2_dev"
  }
  if (!env.JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID) {
    return "JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID is required"
  }
  try {
    parseInternalUserId(env.JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID)
  } catch {
    return "JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID is invalid"
  }
  if (apply) {
    if (
      env.JNBK_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM !==
      RECONCILE_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM_EXPECTED
    ) {
      return "JNBK_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM mismatch"
    }
  }
  return null
}

export function formatReconcileDevProviderActivationReport(
  report: ReconcileDevProviderActivationReport
): string {
  const lines = [
    `MODE: ${report.mode}`,
    `DATABASE: ${report.database}`,
    `OWNER_USER_ID: ${report.ownerUserId}`,
    `PROFILE_STATE: ${report.profileState}`,
    `READY_FOR_ACTIVATION: ${report.readyForActivation}`,
    `PLANNED_TRANSITION: ${report.plannedTransition}`,
    `MUTATION_PERFORMED: ${report.mutationPerformed}`,
    `READY_TO_APPLY: ${report.readyToApply}`,
    `CONVERGED_STATUS: ${report.convergedStatus}`,
    `STOPPED: ${report.stopped ? "yes" : "no"}`,
  ]
  if (report.stopReason) {
    lines.push(`STOP_REASON: ${report.stopReason}`)
  }
  return lines.join("\n")
}

function repositoryContext(
  ownerUserId: InternalUserId,
  securityVersion: number
): RepositoryContext {
  return Object.freeze({
    actorUserId: ownerUserId,
    requestId: "dev-provider-auto-activation",
    correlationId: "dev-provider-auto-activation",
    securityVersion,
  })
}

function stoppedReport(
  mode: ReconcileDevProviderActivationMode,
  database: string,
  ownerUserId: InternalUserId | "missing",
  stopReason: string,
  overrides: Partial<ReconcileDevProviderActivationReport> = {}
): ReconcileDevProviderActivationReport {
  return Object.freeze({
    mode,
    database,
    ownerUserId,
    profileState: "missing",
    readyForActivation: "unknown",
    plannedTransition: "none",
    mutationPerformed: "no",
    readyToApply: "no",
    convergedStatus: "unknown",
    stopped: true,
    stopReason,
    ...overrides,
  })
}

export type ReconcileDevProviderActivationApplyTransactionInput = Readonly<{
  activationAuditEventId: string
  evaluatedAt: Date
  ownerUserId: InternalUserId
  users: Pick<UserRepository, "findByUserId">
  capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  providerProfiles: Pick<
    ProviderProfileRepository,
    "findByOwner" | "transitionStateByOwner"
  >
  providerRestrictions: Pick<ProviderRestrictionRepository, "findByOwner">
  providerAgreements: {
    versions: Pick<ProviderAgreementVersionRepository, "findCurrent">
    acceptances: Pick<ProviderAgreementAcceptanceRepository, "findExact">
  }
  providerFirstPrivateGig: Pick<ServiceGigRepository, "listOwnedHeads">
  onboardingAudit: Pick<
    ProviderOnboardingAuditRepository,
    "appendActivationCompleted"
  >
  attemptActivation?: typeof attemptProviderAutoActivationInTransaction
}>

export function createReconcileDevProviderActivationApplyTransactionRun(
  input: ReconcileDevProviderActivationApplyTransactionInput
) {
  const attemptActivation =
    input.attemptActivation ?? attemptProviderAutoActivationInTransaction

  return async (tx: TransactionalRepositoryContext) => {
    const txEligibility = await verifyReconcileProviderAccountEligibility(
      tx,
      input.ownerUserId,
      input.evaluatedAt,
      {
        users: input.users,
        capabilityGrants: input.capabilityGrants,
      }
    )
    if (!txEligibility.ok) {
      return {
        ok: false as const,
        code: "FORBIDDEN" as const,
        message: txEligibility.reason,
      }
    }

    const txContext = Object.freeze({
      ...tx,
      securityVersion: txEligibility.value.securityVersion,
    })

    return attemptActivation(
      {
        principal: txEligibility.value.principal,
        repositoryContext: txContext,
      },
      { activationAuditEventId: input.activationAuditEventId },
      {
        providerProfiles: input.providerProfiles,
        providerRestrictions: input.providerRestrictions,
        providerAgreements: {
          findCurrent: (...args) =>
            input.providerAgreements.versions.findCurrent(...args),
          findExact: (...args) =>
            input.providerAgreements.acceptances.findExact(...args),
        },
        providerFirstPrivateGig: input.providerFirstPrivateGig,
        onboardingAudit: input.onboardingAudit,
        now: () => input.evaluatedAt,
      },
      txContext
    )
  }
}

export async function runReconcileDevProviderActivation(
  env: ReconcileDevProviderActivationEnv,
  mode: ReconcileDevProviderActivationMode,
  io: Readonly<{
    connect: () => Promise<MongoClient>
    disconnect: () => Promise<void>
  }>
): Promise<ReconcileDevProviderActivationReport> {
  const apply = mode === "apply"
  const validationError = validateReconcileDevProviderActivationEnv(env, apply)
  if (validationError) {
    return stoppedReport(mode, env.MONGODB_DB_NAME ?? "unavailable", "missing", validationError)
  }

  const ownerUserId = parseInternalUserId(
    env.JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID!
  )
  const database = env.MONGODB_DB_NAME!

  let client: MongoClient
  try {
    client = await io.connect()
  } catch {
    return stoppedReport(mode, database, ownerUserId, "database unavailable")
  }

  try {
    const db = client.db(database)
    const users = new UserRepository({ db })
    const capabilityGrants = new CapabilityGrantRepository({ db })
    const providerProfiles = new ProviderProfileRepository({ db })
    const providerRestrictions = new ProviderRestrictionRepository({ db })
    const providerAgreements = {
      versions: new ProviderAgreementVersionRepository({ db }),
      acceptances: new ProviderAgreementAcceptanceRepository({ db }),
    }
    const providerFirstPrivateGig = new ServiceGigRepository({ db })
    const onboardingAudit = new ProviderOnboardingAuditRepository({ db })
    const evaluatedAt = new Date()

    const eligibility = await verifyReconcileProviderAccountEligibility(
      repositoryContext(ownerUserId, 0),
      ownerUserId,
      evaluatedAt,
      { users, capabilityGrants }
    )
    if (!eligibility.ok) {
      return stoppedReport(mode, database, ownerUserId, eligibility.reason)
    }

    const ctx = repositoryContext(
      ownerUserId,
      eligibility.value.securityVersion
    )

    const profile = await providerProfiles.findByOwner(ctx, { ownerUserId })
    if (!profile.ok || profile.value === null) {
      return stoppedReport(mode, database, ownerUserId, "provider profile missing")
    }

    const profileState = profile.value.state
    if (profileState === "active") {
      return Object.freeze({
        mode,
        database,
        ownerUserId,
        profileState,
        readyForActivation: "yes",
        plannedTransition: "none",
        mutationPerformed: "no",
        readyToApply: "no",
        convergedStatus: "already-active",
        stopped: false,
      })
    }

    if (profileState !== "draft") {
      return Object.freeze({
        mode,
        database,
        ownerUserId,
        profileState,
        readyForActivation: "no",
        plannedTransition: "none",
        mutationPerformed: "no",
        readyToApply: "no",
        convergedStatus: "none",
        stopped: true,
        stopReason: "profile state is not eligible",
      })
    }

    const { principal } = eligibility.value

    if (!apply) {
      const sourceContext = Object.freeze({
        principal,
        repositoryContext: ctx,
        evaluatedAt,
      })
      const mappedProfile = await createProviderProfileRepositorySource(
        providerProfiles
      ).readCurrent(sourceContext)
      if (mappedProfile.status !== "AVAILABLE" || mappedProfile.value === null) {
        return Object.freeze({
          mode,
          database,
          ownerUserId,
          profileState,
          readyForActivation: "no",
          plannedTransition: "none",
          mutationPerformed: "no",
          readyToApply: "no",
          convergedStatus: "none",
          stopped: true,
          stopReason: "provider profile unavailable",
        })
      }
      const ownedContext = Object.freeze({
        ...sourceContext,
        providerProfileId: mappedProfile.value.providerProfileId,
      })
      const restrictions = await createProviderRestrictionRepositorySource(
        providerRestrictions
      ).readCurrent(ownedContext)
      if (restrictions.status !== "AVAILABLE") {
        return Object.freeze({
          mode,
          database,
          ownerUserId,
          profileState,
          readyForActivation: "no",
          plannedTransition: "none",
          mutationPerformed: "no",
          readyToApply: "no",
          convergedStatus: "none",
          stopped: true,
          stopReason: "provider not ready for activation",
        })
      }
      const agreements = await createProviderAgreementRepositorySource({
        versions: providerAgreements.versions,
        acceptances: providerAgreements.acceptances,
      }).readCurrent(ownedContext)
      if (agreements.status !== "AVAILABLE") {
        return Object.freeze({
          mode,
          database,
          ownerUserId,
          profileState,
          readyForActivation: "no",
          plannedTransition: "none",
          mutationPerformed: "no",
          readyToApply: "no",
          convergedStatus: "none",
          stopped: true,
          stopReason: "provider not ready for activation",
        })
      }
      const firstPrivateGig = await createFirstPrivateGigRepositorySource(
        providerFirstPrivateGig
      ).readCurrent({
        ...ownedContext,
        profile: mappedProfile.value,
      })
      const ready =
        firstPrivateGig.status === "AVAILABLE" &&
        buildProviderActivationReadinessProof({
          principalUserId: ownerUserId,
          readinessInput: Object.freeze({
            accountState: principal.accountState,
            profile: mappedProfile.value,
            phoneVerification: Object.freeze({ verified: false }),
            agreements: agreements.value,
            restrictions: restrictions.value,
            firstPrivateGigDraftPresent: firstPrivateGig.value.present,
            evaluatedAt,
          }),
        }) !== null
          ? "yes"
          : "no"
      return Object.freeze({
        mode,
        database,
        ownerUserId,
        profileState,
        readyForActivation: ready,
        plannedTransition: ready === "yes" ? "draft-to-active" : "none",
        mutationPerformed: "no",
        readyToApply: ready === "yes" ? "yes" : "no",
        convergedStatus: "none",
        stopped: ready !== "yes",
        stopReason: ready === "yes" ? undefined : "provider not ready for activation",
      })
    }

    const activationAuditEventId = createProviderActivationAuditEventId()
    const transaction = await runRequiredTransaction(
      client,
      ctx,
      createReconcileDevProviderActivationApplyTransactionRun({
        activationAuditEventId,
        evaluatedAt,
        ownerUserId,
        users,
        capabilityGrants,
        providerProfiles,
        providerRestrictions,
        providerAgreements,
        providerFirstPrivateGig,
        onboardingAudit,
      })
    )

    if (!transaction.ok) {
      return Object.freeze({
        mode,
        database,
        ownerUserId,
        profileState,
        readyForActivation: "unknown",
        plannedTransition: "draft-to-active",
        mutationPerformed: "no",
        readyToApply: "no",
        convergedStatus: "none",
        stopped: true,
        stopReason: "activation transaction failed",
      })
    }

    const activated =
      transaction.value.kind === "ACTIVATED" ||
      transaction.value.kind === "ALREADY_ACTIVE"

    return Object.freeze({
      mode,
      database,
      ownerUserId,
      profileState: activated ? "active" : profileState,
      readyForActivation: activated ? "yes" : "no",
      plannedTransition: "draft-to-active",
      mutationPerformed: transaction.value.kind === "ACTIVATED" ? "yes" : "no",
      readyToApply: "no",
      convergedStatus:
        transaction.value.kind === "ALREADY_ACTIVE" ? "already-active" : "none",
      stopped: !activated,
      stopReason: activated ? undefined : transaction.value.kind,
    })
  } finally {
    await io.disconnect()
  }
}
