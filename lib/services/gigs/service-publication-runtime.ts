import "server-only"

import { evaluateAccountPrimaryPhoneReadiness } from "@/lib/account/phone-verification/readiness"
import { evaluateSettlementBeneficiaryPublicationReadiness } from "@/lib/account/settlement-beneficiary/readiness"
import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import {
  hasMongoErrorLabel,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import type { PhoneVerificationEvidenceDocument } from "@/lib/db/repositories/phone-verification-evidence-document"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import {
  ServiceGigRepository,
  type ServiceGigOwnerScope,
} from "@/lib/db/repositories/service-gig.repository"
import {
  parseDate,
  parseLowercaseUuid,
  parsePositiveInteger,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"
import { ServicePublicationFenceRepository } from "@/lib/db/repositories/service-publication-fence.repository"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import { UploadRepository } from "@/lib/db/repositories/upload.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import { evaluateProviderCapability } from "@/lib/domain/providers/capability-evaluator"
import { evaluateProviderLimits } from "@/lib/domain/providers/provider-limits"
import {
  parseProviderProfileId,
  parseProviderPublicHandle,
} from "@/lib/domain/providers/provider-profile"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import {
  createContactContentPolicy,
  type ContactContentPolicy,
} from "@/lib/domain/services/gigs/contact-policy"
import { validateAndNormalizeServiceGigContent } from "@/lib/domain/services/gigs/content-validation"
import type { PricingPolicy } from "@/lib/domain/services/gigs/money"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  SERVICE_PRICING_POLICY_VERSION,
} from "@/lib/domain/services/gigs/pricing-policy"
import {
  createServicePublicationPolicy,
  SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
  type ServicePublicationPolicy,
} from "@/lib/domain/services/gigs/publication-policy"
import {
  hasServicePublicationRetentionAuthority,
  resolveServiceRetentionEnvelope,
  type ServiceRetentionPolicySet,
} from "@/lib/domain/services/gigs/retention-policy"
import { createResolvedServiceGigSchemaSnapshot } from "@/lib/domain/services/gigs/snapshot-schema"
import type {
  ResolvedServiceGigSchemaPresentation,
  ResolvedServiceGigValidationContext,
  ServiceGigBilingualLabel,
  ServiceGigPublishedArtifactRefV2,
  ServiceGigPublishedReleaseAuthorityV2,
} from "@/lib/domain/services/gigs/types"
import { getCurrentProviderAgreementReadiness } from "@/lib/providers/agreement/readiness"
import { resolveServiceAuthoringValidationContext } from "@/lib/services/gigs/authoring-validation-context"
import type {
  PublicationFreshAuthority,
  PublicationPreparedContent,
  ServicePublicationDependencies,
} from "@/lib/services/gigs/service-publication-application"
import { publicationEvidenceDigest } from "@/lib/services/gigs/service-publication-reconciliation"
import { resolveServiceBriefRelease } from "@/lib/taxonomy/data/service-brief-release-registry"
import { resolveServiceGigRelease } from "@/lib/taxonomy/data/service-gig-release-registry"
import { resolveServiceLaunchAvailabilityRelease } from "@/lib/taxonomy/data/service-launch-availability-registry"
import { resolveServiceReleaseBundle } from "@/lib/taxonomy/data/service-release-bundle-registry"
import { resolveServiceTaxonomyRelease } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  resolveServiceReleaseSetWithTrustedRuntime,
  type ServiceReleaseSet,
} from "@/lib/taxonomy/internal/service-release-set-selection"
import {
  ServicePublicationTransactionParticipant,
  type PublicationMediaState,
} from "@/lib/uploads/service-publication-transaction-participant"
import type { Db, MongoClient } from "mongodb"
import { createHash, randomBytes, randomUUID } from "node:crypto"

export const SERVICE_PUBLICATION_RUNTIME_POSTURE = "HARD_OFF" as const

/** Stable internal authority-denial tokens consumed by publication application mapping. */
export const PUBLICATION_AUTHORITY_DENIAL = Object.freeze({
  SETTLEMENT_BENEFICIARY_REQUIRED: "SETTLEMENT_BENEFICIARY_REQUIRED",
} as const)
type Environment = "test" | "development" | "production"
class PublicationAuthorityUnavailable extends Error {}
function requireAuthorityRead<T>(result: RepositoryResult<T>): void {
  if (!result.ok)
    throw new PublicationAuthorityUnavailable(
      "Publication authority unavailable"
    )
}
export type PublicationRuntimePolicies = Readonly<{
  pricing: PricingPolicy | null
  contact: ContactContentPolicy | null
  retention: ServiceRetentionPolicySet | null
  publication: ServicePublicationPolicy | null
}>
export type PublicationAuthorityRepositories = Readonly<{
  users: Pick<UserRepository, "findByUserId">
  profiles: Pick<
    ProviderProfileRepository,
    "findByOwner" | "findPublicationTierByOwner"
  >
  restrictions: Pick<ProviderRestrictionRepository, "findByOwner">
  grants: Pick<CapabilityGrantRepository, "findActiveByScope">
  phones: Pick<PhoneVerificationEvidenceRepository, "findCurrentByOwnerPurpose">
  versions: Pick<ProviderAgreementVersionRepository, "findCurrent">
  acceptances: Pick<ProviderAgreementAcceptanceRepository, "findExact">
  beneficiaries: Pick<SettlementBeneficiaryRepository, "findActiveByOwner">
}>

/** Evaluator adapters preserve driver labels even where an older evaluator catches dependency errors. */
function transactionReadGuard() {
  let controlError: unknown
  return {
    async read<T>(run: () => Promise<T>): Promise<T> {
      try {
        return await run()
      } catch (error) {
        if (
          hasMongoErrorLabel(error, "TransientTransactionError") ||
          hasMongoErrorLabel(error, "UnknownTransactionCommitResult")
        )
          controlError = error
        throw error
      }
    },
    assert() {
      if (controlError) throw controlError
    },
  }
}

export function createPublicationAuthorityReaders(
  repositories: PublicationAuthorityRepositories
) {
  const readOwner = async (
    tx: TransactionalRepositoryContext,
    scope: ServiceGigOwnerScope,
    now: Date
  ) => {
    assertTransactionalRepositoryContext(tx)
    if (tx.actorUserId !== scope.ownerUserId)
      throw new TypeError("Publication actor mismatch")
    const user = await repositories.users.findByUserId(tx, scope.ownerUserId)
    requireAuthorityRead(user)
    if (
      !user.ok ||
      !user.value ||
      user.value._id !== scope.ownerUserId ||
      user.value.accountState !== "enabled" ||
      user.value.onboardingState !== "completed" ||
      user.value.deletedAt != null ||
      user.value.securityVersion !== tx.securityVersion
    )
      throw new TypeError("Publication account denied")
    parsePositiveInteger(user.value.version, "Current account version")
    const profileRead = await repositories.profiles.findByOwner(tx, {
      ownerUserId: scope.ownerUserId,
    })
    requireAuthorityRead(profileRead)
    if (
      !profileRead.ok ||
      !profileRead.value ||
      profileRead.value._id !== scope.providerProfileId ||
      profileRead.value.userId !== scope.ownerUserId ||
      profileRead.value.state !== "active" ||
      profileRead.value.publicVisibility !== true
    )
      throw new TypeError("Publication profile denied")
    const mapped = mapProviderProfileOwnerProjectionToDomain(profileRead.value)
    const profile = {
      ...mapped,
      providerProfileId: parseProviderProfileId(mapped.providerProfileId),
    }
    const restrictions = await repositories.restrictions.findByOwner(
      tx,
      scope.ownerUserId
    )
    requireAuthorityRead(restrictions)
    if (
      !restrictions.ok ||
      !restrictions.value ||
      restrictions.value.ownerUserId !== scope.ownerUserId ||
      restrictions.value.providerProfileId !== scope.providerProfileId ||
      restrictions.value.providerActivityBlocked !== false ||
      restrictions.value.publicationBlocked !== false ||
      restrictions.value.publicProfileBlocked !== false
    )
      throw new TypeError("Publication restrictions deny access")
    parsePositiveInteger(
      restrictions.value.version,
      "Current restriction version"
    )
    const grants = []
    for (const capabilityCode of [
      "services.provider",
      "service.publish",
    ] as const) {
      const read = await repositories.grants.findActiveByScope(
        tx,
        {
          ...MARKETPLACE_ACCOUNT_SCOPE,
          userId: scope.ownerUserId,
          capabilityCode,
        },
        now
      )
      requireAuthorityRead(read)
      if (
        !read.ok ||
        !read.value ||
        read.value.userId !== scope.ownerUserId ||
        read.value.capabilityCode !== capabilityCode ||
        read.value.status !== "active" ||
        read.value.scopeType !== MARKETPLACE_ACCOUNT_SCOPE.scopeType ||
        read.value.scopeId !== MARKETPLACE_ACCOUNT_SCOPE.scopeId ||
        parseDate(read.value.effectiveFrom, "Grant effective time") > now ||
        (read.value.effectiveUntil !== null &&
          parseDate(read.value.effectiveUntil, "Grant expiry") <= now)
      )
        throw new TypeError("Publication grant denied")
      parseLowercaseUuid(read.value._id, "Current grant identity")
      parsePositiveInteger(read.value.version, "Current grant version")
      grants.push(read.value)
    }
    return {
      account: user.value,
      profile,
      profileRecord: profileRead.value,
      restrictions: restrictions.value,
      grants,
    }
  }
  return {
    async authorizeOwner(
      tx: TransactionalRepositoryContext,
      scope: ServiceGigOwnerScope,
      now: Date
    ): Promise<RepositoryResult<unknown>> {
      try {
        await readOwner(tx, scope, now)
        return repositorySuccess(null)
      } catch (error) {
        rethrowMongoTransactionControlError(error)
        return repositoryFailure(
          error instanceof TypeError ? "FORBIDDEN" : "UNAVAILABLE",
          "Publication owner access unavailable or denied"
        )
      }
    },
    async resolveAuthority(
      tx: TransactionalRepositoryContext,
      scope: ServiceGigOwnerScope,
      now: Date
    ): Promise<RepositoryResult<PublicationFreshAuthority>> {
      try {
        const current = await readOwner(tx, scope, now)
        const tierRead = await repositories.profiles.findPublicationTierByOwner(
          tx,
          scope
        )
        requireAuthorityRead(tierRead)
        if (
          !tierRead.ok ||
          !tierRead.value ||
          tierRead.value._id !== scope.providerProfileId ||
          tierRead.value.userId !== scope.ownerUserId ||
          tierRead.value.version !== current.profileRecord.version
        )
          throw new TypeError("Publication tier unavailable")
        const limits = evaluateProviderLimits({
          tier: tierRead.value.verificationTier,
        })
        if (limits.limits.activeGigs !== 2 && limits.limits.activeGigs !== 5)
          throw new TypeError("Publication tier policy invalid")
        const guard = transactionReadGuard()
        const capture: { phone: PhoneVerificationEvidenceDocument | null } = {
          phone: null,
        }
        const phone = await evaluateAccountPrimaryPhoneReadiness(
          tx,
          { ownerUserId: scope.ownerUserId, now },
          {
            evidenceRepository: {
              findCurrentByOwnerPurpose: (context, lookup) =>
                guard.read(async () => {
                  if (
                    context !== tx ||
                    lookup.ownerUserId !== scope.ownerUserId
                  )
                    throw new TypeError("Phone session mismatch")
                  const result =
                    await repositories.phones.findCurrentByOwnerPurpose(
                      context,
                      lookup
                    )
                  if (result.ok) capture.phone = result.value
                  return result
                }),
            },
          }
        )
        guard.assert()
        if (!phone.ready && phone.reason === "DEPENDENCY_UNAVAILABLE")
          throw new PublicationAuthorityUnavailable()
        if (!phone.ready || !capture.phone || capture.phone.version !== 1)
          throw new TypeError("Publication phone authority denied")
        const agreement = await getCurrentProviderAgreementReadiness(
          {
            ownerUserId: scope.ownerUserId,
            providerCandidateId: scope.providerProfileId,
            repositoryContext: tx,
            evaluatedAt: now,
          },
          {
            versions: {
              findCurrent: (...args) =>
                guard.read(() => repositories.versions.findCurrent(...args)),
            },
            acceptances: {
              findExact: (...args) =>
                guard.read(() => repositories.acceptances.findExact(...args)),
            },
          }
        )
        guard.assert()
        if (!agreement.ok) throw new PublicationAuthorityUnavailable()
        if (
          !agreement.ok ||
          agreement.value.state !== "CURRENT_ACCEPTED" ||
          !agreement.value.current ||
          !agreement.value.acceptance
        )
          throw new TypeError("Publication Agreement denied")
        const beneficiary =
          await evaluateSettlementBeneficiaryPublicationReadiness(
            tx,
            { ownerUserId: scope.ownerUserId, evaluatedAt: now },
            {
              repository: {
                findActiveByOwner: (...args) =>
                  guard.read(() =>
                    repositories.beneficiaries.findActiveByOwner(...args)
                  ),
              },
            }
          )
        guard.assert()
        if (
          !beneficiary.ready &&
          beneficiary.reason === "DEPENDENCY_UNAVAILABLE"
        )
          throw new PublicationAuthorityUnavailable()
        if (!beneficiary.ready) {
          return repositoryFailure(
            "FORBIDDEN",
            PUBLICATION_AUTHORITY_DENIAL.SETTLEMENT_BENEFICIARY_REQUIRED
          )
        }
        for (const code of ["services.provider", "service.publish"] as const) {
          if (
            !evaluateProviderCapability(code, {
              principalUserId: scope.ownerUserId,
              accountState: current.account.accountState,
              profile: current.profile,
              restrictions: current.restrictions,
              phoneVerification: { verified: true },
              agreements: { allRequiredAccepted: true },
              firstPrivateGigDraftPresent: null,
              evaluatedAt: now,
              now,
            }).allowed
          )
            throw new TypeError("Publication capability denied")
        }
        const profile = current.profileRecord
        const publicHandle = parseProviderPublicHandle(profile.publicHandle)
        if (
          typeof profile.publicTitle !== "string" ||
          profile.publicTitle.trim().length === 0
        )
          throw new TypeError("Public provider label absent")
        const decidedAt = now.toISOString()
        const acceptance = agreement.value.acceptance
        const minimal = {
          providerPublicSnapshot: {
            providerProfileId: scope.providerProfileId,
            publicHandle,
            displayLabel: profile.publicTitle,
            approvedAvatarDerivativeId: null,
            approvedAvatarSha256: null,
          },
          providerCapabilitySnapshot: {
            providerProfileId: scope.providerProfileId,
            providerProfileVersion: profile.version,
            capabilityCodes: ["services.provider", "service.publish"] as const,
            capabilityDecision: "allowed" as const,
            capabilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
            decidedAt,
          },
          phoneAuthority: {
            evidenceId: capture.phone.evidenceId,
            evidenceVersion: 1 as const,
            verifiedAt: capture.phone.verifiedAt.toISOString(),
            decidedAt,
          },
          agreementAuthority: {
            acceptanceId: acceptance.acceptanceId,
            acceptanceSchemaVersion: 1 as const,
            agreementKey: "PROVIDER_AGREEMENT" as const,
            agreementVersion: acceptance.agreementVersion,
            agreementContentHash: acceptance.agreementContentHash,
            acceptedAt: acceptance.acceptedAt.toISOString(),
            decidedAt,
          },
          beneficiaryPublicationAuthority: {
            beneficiaryId: beneficiary.authority.beneficiaryId,
            beneficiaryVersion: beneficiary.authority.beneficiaryVersion,
            evaluatorVersion: beneficiary.authority.evaluatorVersion,
            decidedAt,
          },
          providerTierAuthority: {
            tier: tierRead.value.verificationTier,
            policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
            decidedAt,
          },
        }
        return repositorySuccess({
          ...minimal,
          activeGigLimit: limits.limits.activeGigs,
          authorityDigest: publicationEvidenceDigest({
            accountVersion: current.account.version,
            securityVersion: current.account.securityVersion,
            profileVersion: profile.version,
            grants: current.grants.map((g) => ({
              id: g._id,
              version: g.version,
              code: g.capabilityCode,
            })),
            restrictionVersion: current.restrictions.version,
            facts: Object.fromEntries(
              Object.entries(minimal).map(([key, value]) => [
                key,
                Object.fromEntries(
                  Object.entries(value).filter(
                    ([field]) => field !== "decidedAt"
                  )
                ),
              ])
            ),
          }),
        })
      } catch (error) {
        rethrowMongoTransactionControlError(error)
        return repositoryFailure(
          error instanceof TypeError ? "FORBIDDEN" : "UNAVAILABLE",
          "Current publication authority unavailable or denied"
        )
      }
    },
  }
}

export function hashPublicationReleaseArtifact(data: unknown): string {
  return createHash("sha256")
    .update(`${JSON.stringify(data, null, 2)}\n`, "utf8")
    .digest("hex")
}

export function resolvePublicationReleaseAuthority(environment: Environment) {
  const set = resolveServiceReleaseSetWithTrustedRuntime(
    "published-only",
    environment
  )
  if (
    set.releaseIds.bundle !==
    "service-release-bundle-published-vnext-2026-08-17"
  )
    throw new TypeError("Publication release selection changed")
  const refs = { bundle: set.snapshot.bundleRef, ...set.snapshot.componentRefs }
  const artifacts = {
    bundle: resolveServiceReleaseBundle(set.releaseIds.bundle),
    taxonomy: resolveServiceTaxonomyRelease(set.releaseIds.taxonomy),
    gigSchema: resolveServiceGigRelease(set.releaseIds.gig),
    briefSchema: resolveServiceBriefRelease(set.releaseIds.brief),
    availability: resolveServiceLaunchAvailabilityRelease(
      set.releaseIds.availability
    ),
  }
  const validated = {} as Record<
    keyof typeof refs,
    ServiceGigPublishedArtifactRefV2
  >
  for (const key of Object.keys(refs) as (keyof typeof refs)[]) {
    const ref = refs[key]
    const artifact = artifacts[key]
    if (
      ref.status !== "published" ||
      artifact.release.status !== "published" ||
      ref.id !== artifact.release.id ||
      ref.version !== artifact.release.version ||
      ref.artifactSha256 !== artifact.manifest.sha256 ||
      hashPublicationReleaseArtifact(artifact.data) !== artifact.manifest.sha256
    )
      throw new TypeError("Publication artifact rehash failed")
    validated[key] = Object.freeze({ ...ref, status: "published" })
  }
  return {
    set,
    authority: Object.freeze(
      validated
    ) as ServiceGigPublishedReleaseAuthorityV2,
  }
}

function label(value: unknown): ServiceGigBilingualLabel {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).sort().join() !== "ar,en"
  )
    throw new TypeError("Bilingual labels missing")
  const item = value as Record<string, unknown>
  if (
    typeof item.en !== "string" ||
    !item.en.trim() ||
    typeof item.ar !== "string" ||
    !item.ar.trim()
  )
    throw new TypeError("Bilingual labels missing")
  return { en: item.en, ar: item.ar }
}
function localized(values: unknown, key: string) {
  if (!Array.isArray(values)) throw new TypeError("Localized choices absent")
  const matches = values.filter(
    (value: unknown) =>
      value &&
      typeof value === "object" &&
      (value as Record<string, unknown>).value === key
  )
  if (matches.length !== 1) throw new TypeError("Localized choice ambiguous")
  return { key, labels: label(matches[0].labels) }
}
function presentation(
  set: ServiceReleaseSet,
  context: ResolvedServiceGigValidationContext
): ResolvedServiceGigSchemaPresentation {
  const breadcrumb = []
  let category = set.taxonomy.categories.find(
    (c) => c.key === context.category.key
  )
  const visited = new Set<string>()
  while (category) {
    if (visited.has(category.key))
      throw new TypeError("Category ancestor cycle")
    visited.add(category.key)
    breadcrumb.unshift({ key: category.key, labels: label(category.labels) })
    if (!category.parentKey) break
    category = set.taxonomy.categories.find(
      (c) => c.key === category!.parentKey
    )
    if (!category) throw new TypeError("Category ancestor missing")
  }
  if (!breadcrumb.length || context.buyerRequirements.length)
    throw new TypeError("Schema presentation unavailable")
  const group = context.serviceType.groupKey
    ? set.gig.serviceTypeGroups.find(
        (g) => g.key === context.serviceType.groupKey
      )
    : null
  return {
    categoryBreadcrumb: breadcrumb,
    skills: context.skills
      .filter((s) => s.active && s.categoryKeys.includes(context.category.key))
      .map((s) => ({
        key: s.id,
        labels: label(set.taxonomy.skills.find((t) => t.id === s.id)?.labels),
      })),
    metadataFields: context.metadataDefinitions.map((d) => ({
      key: d.key,
      labels: label(set.gig.metadataFields[d.key]?.labels),
    })),
    metadataOptions: context.metadataDefinitions
      .filter((d) => d.options.length)
      .map((d) => ({
        fieldKey: d.key,
        options: d.options.map((key) =>
          localized(set.gig.metadataFields[d.key]?.localizedOptions, key)
        ),
      })),
    serviceTypeGroup: context.serviceType.groupKey
      ? { key: context.serviceType.groupKey, labels: label(group?.labels) }
      : null,
    serviceTypeValues: context.serviceType.allowedValues.map((key) =>
      localized(group?.localizedValues, key)
    ),
    packageFeatures: context.packageFeatures.map((f) => ({
      key: f.key,
      labels: label(set.gig.featureRows[f.key]?.labels),
    })),
    extras: context.allowedExtras.map((e) => ({
      key: e.key,
      labels: label(set.gig.extras[e.key]?.labels),
    })),
    buyerRequirements: [],
  }
}

export function preparePublicationRuntimeContent(
  head: ServiceGigHeadRecord,
  now: Date,
  options: Readonly<{
    environment: Environment
    policies: PublicationRuntimePolicies
    media?: PublicationMediaState
  }>
): PublicationPreparedContent {
  const { environment, policies } = options
  if (
    !policies.pricing ||
    !policies.contact ||
    !policies.retention ||
    !policies.publication
  )
    throw new TypeError("Publication policy authority missing")
  const publication = createServicePublicationPolicy(policies.publication)
  const contact = createContactContentPolicy(policies.contact)
  const pricing = policies.pricing
  const retention = policies.retention
  if (
    pricing.version !== SERVICE_PRICING_POLICY_VERSION ||
    pricing.approvalStatus !== "approved" ||
    !pricing.compatibleEnvironments.includes(environment) ||
    (environment !== "test" && contact.approval !== "approved") ||
    !hasServicePublicationRetentionAuthority(retention) ||
    publication.approvalState !== "APPROVED" ||
    publication.moderationRequired ||
    !publication.directActivationAllowed ||
    !publication.reactiveEnforcementRequired ||
    (environment !== "test" &&
      publication.policyVersion !==
        SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1.policyVersion) ||
    (publication.policyVersion ===
      SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1.policyVersion &&
      publicationEvidenceDigest(publication) !==
        publicationEvidenceDigest(SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1)) ||
    (publication.mediaEligibilityMode === "ZERO_MEDIA_ONLY" &&
      head.content.mediaUploadIds.length > 0)
  )
    throw new TypeError("Publication policy authority incompatible")
  const { set, authority } = resolvePublicationReleaseAuthority(environment)
  const releaseRefs = {
    taxonomy: { kind: "service-taxonomy" as const, ...authority.taxonomy },
    gigSchema: { kind: "service-gig-schema" as const, ...authority.gigSchema },
    briefSchema: {
      kind: "service-brief-schema" as const,
      ...authority.briefSchema,
    },
  }
  if (
    publicationEvidenceDigest(head.releaseRefs) !==
      publicationEvidenceDigest(releaseRefs) ||
    !head.content.categoryKey
  )
    throw new TypeError("Publication head uses noncurrent releases")
  const availability = set.availability.entries.filter(
    (entry) => entry.categoryKey === head.content.categoryKey
  )
  if (
    availability.length !== 1 ||
    availability[0]!.selectableUnderState !== true ||
    !["ENABLED", "ENABLED_SELF_DECLARED"].includes(
      availability[0]!.proposedState
    )
  )
    throw new TypeError("Publication launch category is unavailable")
  const context = resolveServiceAuthoringValidationContext({
    releaseRefs,
    categoryKey: head.content.categoryKey,
    environment,
    pricingPolicyVersion: pricing.version,
    retentionPolicyVersion: retention.policyVersion,
    contactPolicyVersion: contact.version,
  })
  if (!context)
    throw new TypeError("Publication category authority unavailable")
  const normalized = validateAndNormalizeServiceGigContent(
    head.content,
    context,
    {
      pricingPolicy: pricing,
      contactPolicy: contact,
      pricingScope: {
        command: "submit-publication",
        categoryKey: head.content.categoryKey,
        providerProfileId: head.providerProfileId,
      },
      governedMediaReferences: head.content.mediaUploadIds.map(
        (uploadId, displayOrder) => {
          const drafts = options.media?.roots
            .find((r) => r.root.uploadId === uploadId)
            ?.references.filter(
              (r) =>
                r.referenceType === "PARENT_BINDING" &&
                r.subjectType === "service_gig" &&
                r.subjectId === head.serviceId &&
                r.state === "ACTIVE"
            )
          if (
            !drafts ||
            drafts.length !== 1 ||
            drafts[0]!.displayOrder !== displayOrder
          )
            throw new TypeError("Media text authority missing")
          return {
            uploadId,
            intendedPurpose: "service_media",
            displayOrder,
            ...(drafts[0]!.altText ? { altText: drafts[0]!.altText! } : {}),
          }
        }
      ),
    }
  )
  if (!normalized.ok)
    throw new TypeError("Publication content validation failed")
  const inactiveHold: ServiceRetentionEnvelope["legalHold"] = {
    active: false,
    holdId: null,
    authorityCode: null,
    reviewAt: null,
    version: 1,
  }
  const retain = (
    retentionClass: string,
    clock: Date | null,
    legalHold = inactiveHold
  ) => {
    const classPolicy = retention.classes.find(
      (c) => c.retentionClass === retentionClass
    )
    if (!classPolicy?.purpose)
      throw new TypeError("Publication retention purpose missing")
    const purposes: Readonly<Record<string, string>> = {
      "service-gig-draft": "provider_service_draft_authoring",
      "service-command-idempotency": "service_command_reconciliation",
      "service-audit-event": "service_security_accountability",
      "service-publication": "service_publication_history",
      "service-publication-fence": "service_publication_serialization",
    }
    // Publication/fence purposes are an explicit test contract; production has no approved authority yet.
    const result = resolveServiceRetentionEnvelope({
      policySet: retention,
      environment,
      retentionClass,
      trustedNow: now,
      retentionClockAt: clock,
      legalHoldActive: legalHold.active,
      requiredJurisdiction: "SA",
      requiredPurpose: purposes[retentionClass],
    })
    if (!result.ok) throw new TypeError("Publication retention denied")
    return {
      deletionState: "active",
      deletedAt: null,
      retentionClass: result.decision.retentionClass,
      retentionPolicyVersion: result.decision.retentionPolicyVersion,
      legalHold,
      purgeAfter: result.decision.purgeAfter,
    } as ServiceRetentionEnvelope
  }
  retain("service-gig-draft", now, head.retention.legalHold)
  retain("service-publication-fence", now)
  const publicationRetention = retain("service-publication", now)
  const audit = retain("service-audit-event", now)
  const idempotencyPending = retain("service-command-idempotency", null)
  const idempotencyTerminal = retain("service-command-idempotency", now)
  const { content, normalizedMoney } = normalized.value
  const packageMoney = normalizedMoney.slice(0, content.packages.length)
  if (!packageMoney.length) throw new TypeError("Publication money missing")
  const startingPrice = packageMoney.reduce((minimum, item) =>
    BigInt(item.amountMinor) < BigInt(minimum.amountMinor) ? item : minimum
  )
  const policyAuthority = {
    pricingPolicyVersion: pricing.version,
    contactPolicyVersion: contact.version,
    publicationPolicyVersion: publication.policyVersion,
    retentionPolicyVersion: retention.policyVersion,
  }
  return {
    snapshotInput: {
      releaseAuthority: authority,
      resolvedSchemaSnapshot: createResolvedServiceGigSchemaSnapshot(
        context,
        content.selectedSkillIds,
        presentation(set, context)
      ),
      content,
      normalizedMoney,
      startingPrice,
      policyAuthority,
    },
    snapshotAuthority: {
      environment,
      pricingPolicy: pricing,
      pricingScope: {
        categoryKey: head.content.categoryKey,
        providerProfileId: head.providerProfileId,
      },
      releaseAuthority: authority,
      policyAuthority,
    },
    publicationPolicy: publication,
    policyDigest: publicationEvidenceDigest({
      publication,
      contact,
      pricing,
      retention,
    }),
    retention: {
      publication: publicationRetention,
      audit,
      idempotencyPending,
      idempotencyTerminal,
    },
  }
}

/** No connection, environment lookup, or provider calls occur during construction. */
export function createServicePublicationRuntimeDependencies(
  input: Readonly<{
    client: MongoClient
    db: Db
    environment?: Environment
    now?: () => Date
    uuid?: () => string
    testOnly?: Readonly<{
      execute: true
      policies: () => PublicationRuntimePolicies
      publicMediaRef?: () => string
    }>
  }>
): ServicePublicationDependencies {
  const environment = input.environment ?? "production"
  if (input.testOnly && environment !== "test")
    throw new TypeError("Publication test seam requires test environment")
  const now = input.now ?? (() => new Date())
  const readers = createPublicationAuthorityReaders({
    users: new UserRepository({ db: input.db }),
    profiles: new ProviderProfileRepository({ db: input.db, now }),
    restrictions: new ProviderRestrictionRepository({ db: input.db }),
    grants: new CapabilityGrantRepository({ db: input.db, now }),
    phones: new PhoneVerificationEvidenceRepository({ db: input.db }),
    versions: new ProviderAgreementVersionRepository({ db: input.db }),
    acceptances: new ProviderAgreementAcceptanceRepository({ db: input.db }),
    beneficiaries: new SettlementBeneficiaryRepository({ db: input.db }),
  })
  return Object.freeze({
    environment,
    executionEnabled:
      environment === "test" && input.testOnly?.execute === true,
    serviceGigs: new ServiceGigRepository({ db: input.db, now }),
    publications: new ServicePublicationRepository({ db: input.db }),
    fences: new ServicePublicationFenceRepository({ db: input.db }),
    idempotency: new ServiceGigIdempotencyRepository({ db: input.db, now }),
    audit: new ServiceGigAuditRepository({ db: input.db }),
    media: new ServicePublicationTransactionParticipant(
      new UploadRepository({ db: input.db })
    ),
    ...readers,
    prepareContent: (head, trustedAt, media) =>
      preparePublicationRuntimeContent(head, trustedAt, {
        environment,
        media,
        policies: input.testOnly?.policies() ?? {
          pricing: CURRENT_SERVICE_PRICING_POLICY,
          contact: null,
          retention: null,
          publication: SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
        },
      }),
    runTransaction: (context, run) =>
      runServiceGigTransaction(input.client, context, run),
    now,
    uuid: input.uuid ?? randomUUID,
    publicMediaRef:
      input.testOnly?.publicMediaRef ??
      (() => randomBytes(32).toString("base64url")),
  })
}
