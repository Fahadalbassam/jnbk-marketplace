import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
// @vitest-environment node
import {
  encryptSettlementBeneficiaryIban,
  fingerprintSettlementBeneficiaryIban,
} from "@/lib/account/settlement-beneficiary/field-protection"
import * as beneficiaryPolicy from "@/lib/account/settlement-beneficiary/policy"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { SettlementBeneficiaryProjection } from "@/lib/db/repositories/settlement-beneficiary-document"
import { hashProviderAgreementContent } from "@/lib/domain/providers/provider-agreement"
import { validateAndNormalizeServiceGigContent } from "@/lib/domain/services/gigs/content-validation"
import { CURRENT_SERVICE_PRICING_POLICY } from "@/lib/domain/services/gigs/pricing-policy"
import { SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1 } from "@/lib/domain/services/gigs/publication-policy"
import {
  createServiceRetentionPolicySet,
  SERVICE_RETENTION_CLASSES,
} from "@/lib/domain/services/gigs/retention-policy"
import type {
  MetadataValue,
  PackageFeatureValue,
  ServiceGigDraftContent,
} from "@/lib/domain/services/gigs/types"
import { generateSyntheticSaudiIban } from "@/lib/finance/iban"
import { resolveServiceAuthoringValidationContext } from "@/lib/services/gigs/authoring-validation-context"
import {
  createPublicationAuthorityReaders,
  createServicePublicationRuntimeDependencies,
  hashPublicationReleaseArtifact,
  PUBLICATION_AUTHORITY_DENIAL,
  preparePublicationRuntimeContent,
  resolvePublicationReleaseAuthority,
  SERVICE_PUBLICATION_RUNTIME_POSTURE,
  type PublicationAuthorityRepositories,
  type PublicationRuntimePolicies,
} from "@/lib/services/gigs/service-publication-runtime"
import {
  createServiceGigHeadRecord,
  OWNER_ID,
  PROVIDER_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { createCompleteProviderContent } from "@/tests/unit/domain/providers/test-fixtures"
import { createTestContactPolicy } from "@/tests/unit/services/gigs/test-fixtures"
import {
  MongoServerError,
  type ClientSession,
  type Db,
  type MongoClient,
} from "mongodb"
import { describe, expect, it, vi } from "vitest"

const NOW = new Date("2026-09-06T12:00:00.000Z")
const scope = { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID }
const tx = (): TransactionalRepositoryContext => ({
  actorUserId: OWNER_ID,
  securityVersion: 1,
  requestId: "runtime-test",
  correlationId: "runtime-test",
  session: { inTransaction: () => true } as ClientSession,
  transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
})

function policies(): PublicationRuntimePolicies {
  const purposes = [
    "service_security_accountability",
    "service_command_reconciliation",
    "provider_service_draft_authoring",
    "service_publication_history",
    "service_publication_serialization",
  ]
  return {
    pricing: CURRENT_SERVICE_PRICING_POLICY,
    contact: createTestContactPolicy(),
    publication: SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
    retention: createServiceRetentionPolicySet({
      policyVersion: "service-publication-retention-test-v1",
      approvalState: "APPROVED",
      jurisdiction: "SA",
      effectiveFrom: new Date("2026-01-01"),
      effectiveUntil: null,
      classes: SERVICE_RETENTION_CLASSES.map((retentionClass, index) => ({
        retentionClass,
        clockAnchor:
          retentionClass === "service-command-idempotency"
            ? "TERMINAL_OUTCOME"
            : "RECORD_CREATION",
        retentionPeriod: { unit: "DAY", amount: 90 },
        warningPeriod: null,
        purpose: purposes[index]!,
        disposition: "DELETE",
        backupPropagation: { unit: "DAY", amount: 1 },
        operationalOwner: "synthetic-test-owner",
        accessBoundary: "test-purpose-only",
        legalHoldBehavior: "BLOCK_PURGE",
        referenceBehavior: "BLOCK_PURGE",
      })),
    }),
  }
}
function currentHead() {
  const { authority } = resolvePublicationReleaseAuthority("test")
  const releaseRefs = {
    taxonomy: { kind: "service-taxonomy" as const, ...authority.taxonomy },
    gigSchema: { kind: "service-gig-schema" as const, ...authority.gigSchema },
    briefSchema: {
      kind: "service-brief-schema" as const,
      ...authority.briefSchema,
    },
  }
  const categoryKey = "graphics-design.logo-design"
  const context = resolveServiceAuthoringValidationContext({
    releaseRefs,
    categoryKey,
    environment: "test",
    pricingPolicyVersion: CURRENT_SERVICE_PRICING_POLICY.version,
    contactPolicyVersion: "contact-test-v1",
    retentionPolicyVersion: "service-publication-retention-test-v1",
  })!
  const metadataValues: Record<string, MetadataValue> = {}
  for (const d of context.metadataDefinitions.filter(
    (d) => d.required && d.clientWritable
  )) {
    metadataValues[d.key] =
      d.type === "single-select"
        ? { kind: "single", optionKey: d.options[0]! }
        : d.type === "multi-select"
          ? { kind: "multi", optionKeys: [d.options[0]!] }
          : d.type === "number"
            ? { kind: "integer", value: String(d.constraints.min ?? 1) }
            : d.type === "boolean"
              ? { kind: "boolean", value: true }
              : { kind: "text", value: "Synthetic publication content" }
  }
  const featureValues: Record<string, PackageFeatureValue> = {}
  for (const f of context.packageFeatures.filter((f) => f.required))
    featureValues[f.key] =
      f.type === "boolean"
        ? { kind: "boolean", value: true }
        : f.type === "number"
          ? { kind: "integer", value: String(f.min ?? 1) }
          : f.type === "single-select"
            ? { kind: "single", optionKey: f.options[0]! }
            : { kind: "multi", optionKeys: [f.options[0]!] }
  const content: ServiceGigDraftContent = {
    contentLocale: "en",
    title: "Professional logo design for your brand",
    description:
      "Professional bilingual brand identity design and carefully prepared delivery assets with clear revisions and consistent visual identity ".repeat(
        3
      ),
    categoryKey,
    selectedSkillIds: context.skills
      .filter((s) => s.active && s.categoryKeys.includes(categoryKey))
      .slice(0, 1)
      .map((s) => s.id),
    serviceType: context.serviceType.required
      ? {
          groupKey: context.serviceType.groupKey!,
          valueKey: context.serviceType.allowedValues[0]!,
        }
      : null,
    metadataValues,
    packageMode: "fixed",
    packages: [
      {
        packageId: "fixed-package",
        tierKey: "fixed",
        title: "Brand identity",
        description: "A complete brand identity delivery.",
        price: { currency: "SAR", amount: "100" },
        deliveryDays: 5,
        revisions: { kind: "count", count: 2 },
        featureValues,
      },
    ],
    extras: [],
    buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
    mediaUploadIds: [],
  }
  const validated = validateAndNormalizeServiceGigContent(content, context, {
    pricingPolicy: CURRENT_SERVICE_PRICING_POLICY,
    contactPolicy: createTestContactPolicy(),
    pricingScope: {
      command: "submit-publication",
      categoryKey,
      providerProfileId: PROVIDER_ID,
    },
  })
  expect(validated, JSON.stringify(validated)).toMatchObject({ ok: true })
  return createServiceGigHeadRecord({ content, releaseRefs, version: 7 })
}

function authorityFixture() {
  const contentByLocale = {
    en: "Synthetic provider agreement",
    ar: "اتفاقية مزود تجريبية",
  }
  const version = {
    _id: "agreement-test-v1",
    agreementKey: "PROVIDER_AGREEMENT" as const,
    version: "agreement-test-v1",
    publicationState: "PUBLISHED" as const,
    effectiveAt: NOW,
    contentByLocale,
    contentHash: hashProviderAgreementContent(contentByLocale),
    createdAt: NOW,
  }
  const beneficiaryId = "00000000-0000-4000-8000-000000000101"
  const iban = generateSyntheticSaudiIban("p42-runtime-synthetic", "80")
  const beneficiary: SettlementBeneficiaryProjection = {
    _id: beneficiaryId,
    documentKind: beneficiaryPolicy.SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
    schemaVersion: beneficiaryPolicy.SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
    ownerUserId: OWNER_ID,
    country: "SA",
    ibanEnvelope: encryptSettlementBeneficiaryIban({
      beneficiaryId,
      ownerUserId: OWNER_ID,
      normalizedIban: iban,
    }),
    ibanProtectionContextVersion:
      beneficiaryPolicy.SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
    ibanFingerprint: fingerprintSettlementBeneficiaryIban({
      ownerUserId: OWNER_ID,
      normalizedIban: iban,
    }),
    ibanFingerprintDomain:
      beneficiaryPolicy.SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
    ibanFingerprintVersion:
      beneficiaryPolicy.SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
    ibanLastFour: iban.slice(-4),
    bankCode: "80",
    bankRegistryVersion:
      beneficiaryPolicy.SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
    bankDisplayName: "Al Rajhi Bank",
    beneficiaryName: "Synthetic Test Owner",
    bic: null,
    status: "VERIFIED",
    verificationMethod:
      beneficiaryPolicy.SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
    bankOwnershipVerified: false,
    ownerAttestationVersion:
      beneficiaryPolicy.SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
    ownerAttestedAt: NOW,
    verifiedAt: NOW,
    verifiedBy: null,
    changeRequestedAt: null,
    settlementHoldUntil: null,
    supersededById: null,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
  }
  const repositories: PublicationAuthorityRepositories = {
    users: {
      findByUserId: vi.fn<
        PublicationAuthorityRepositories["users"]["findByUserId"]
      >(async () =>
        repositorySuccess({
          _id: OWNER_ID,
          accountState: "enabled",
          onboardingState: "completed",
          defaultLocale: "en",
          securityVersion: 1,
          version: 2,
        })
      ),
    },
    profiles: {
      findByOwner: vi.fn<
        PublicationAuthorityRepositories["profiles"]["findByOwner"]
      >(async () =>
        repositorySuccess({
          _id: PROVIDER_ID,
          userId: OWNER_ID,
          state: "active",
          publicHandle: "synthetic-studio",
          publicVisibility: true,
          ...createCompleteProviderContent(),
          categoryCodes: [...createCompleteProviderContent().categoryCodes],
          createdAt: NOW,
          updatedAt: NOW,
          version: 3,
        })
      ),
      findPublicationTierByOwner: vi.fn<
        PublicationAuthorityRepositories["profiles"]["findPublicationTierByOwner"]
      >(async () =>
        repositorySuccess({
          _id: PROVIDER_ID,
          userId: OWNER_ID,
          verificationTier: "standard",
          version: 3,
        })
      ),
    },
    restrictions: {
      findByOwner: vi.fn<
        PublicationAuthorityRepositories["restrictions"]["findByOwner"]
      >(async () =>
        repositorySuccess({
          ...scope,
          providerProfileId: parseProviderProfileId(PROVIDER_ID),
          providerActivityBlocked: false,
          publicationBlocked: false,
          publicProfileBlocked: false,
          version: 2,
        })
      ),
    },
    grants: {
      findActiveByScope: vi.fn<
        PublicationAuthorityRepositories["grants"]["findActiveByScope"]
      >(async (_ctx, input) =>
        repositorySuccess({
          _id:
            input.capabilityCode === "services.provider"
              ? "00000000-0000-4000-8000-000000000201"
              : "00000000-0000-4000-8000-000000000202",
          ...input,
          status: "active",
          sourceType: "test",
          sourceId: "test",
          effectiveFrom: NOW,
          effectiveUntil: null,
          version: 1,
        })
      ),
    },
    phones: {
      findCurrentByOwnerPurpose: vi.fn<
        PublicationAuthorityRepositories["phones"]["findCurrentByOwnerPurpose"]
      >(async () =>
        repositorySuccess({
          evidenceId: "00000000-0000-4000-8000-000000000603",
          challengeId: "00000000-0000-4000-8000-000000000604",
          ownerUserId: OWNER_ID,
          purpose: "ACCOUNT_PRIMARY_PHONE",
          canonicalPhoneDigest: "a".repeat(64),
          phoneDigestVersion: 1,
          maskedPhone: "+9665****4567",
          source: "authentica",
          credentialBinding: {
            type: "WEB_SESSION",
            referenceDigest: "b".repeat(64),
          },
          status: "CURRENT",
          verifiedAt: NOW,
          evidenceVersion: 1,
          version: 1,
        })
      ),
    },
    versions: { findCurrent: vi.fn(async () => repositorySuccess(version)) },
    acceptances: {
      findExact: vi.fn<
        PublicationAuthorityRepositories["acceptances"]["findExact"]
      >(async () =>
        repositorySuccess({
          _id: "00000000-0000-4000-8000-000000000301",
          acceptanceId: "00000000-0000-4000-8000-000000000301",
          schemaVersion: 1,
          ownerUserId: OWNER_ID,
          providerCandidateId: PROVIDER_ID,
          agreementKey: "PROVIDER_AGREEMENT",
          agreementVersion: version.version,
          agreementContentHash: version.contentHash,
          acceptedAt: NOW,
          localePresented: "en",
          requestId: "fixture",
          correlationId: "fixture",
          networkDigest: null,
          createdAt: NOW,
        })
      ),
    },
    beneficiaries: {
      findActiveByOwner: vi.fn(async () => repositorySuccess(beneficiary)),
    },
  }
  return {
    repositories,
    readers: createPublicationAuthorityReaders(repositories),
    beneficiary,
    iban,
  }
}

describe("P4.2 immutable runtime composition", () => {
  it("keeps production hard off without touching Mongo or resolving missing policies", () => {
    const db = { collection: vi.fn() } as unknown as Db
    const deps = createServicePublicationRuntimeDependencies({
      db,
      client: {} as MongoClient,
    })
    expect(SERVICE_PUBLICATION_RUNTIME_POSTURE).toBe("HARD_OFF")
    expect(deps.executionEnabled).toBe(false)
    expect(db.collection).not.toHaveBeenCalled()
    expect(() =>
      createServicePublicationRuntimeDependencies({
        db,
        client: {} as MongoClient,
        testOnly: { execute: true, policies },
      })
    ).toThrow()
  })
  it("rehashes the five exact published artifacts and freezes complete bilingual schema labels", () => {
    const head = currentHead()
    const prepared = preparePublicationRuntimeContent(head, NOW, {
      environment: "test",
      policies: policies(),
    })
    expect(prepared.snapshotInput.releaseAuthority.bundle.id).toBe(
      "service-release-bundle-published-vnext-2026-08-17"
    )
    expect(prepared.snapshotInput.startingPrice.amountMinor).toBe("10000")
    expect(
      prepared.snapshotInput.resolvedSchemaSnapshot.presentation.skills.length
    ).toBeGreaterThan(0)
    expect(hashPublicationReleaseArtifact({ a: 1 })).not.toBe(
      hashPublicationReleaseArtifact({ a: 2 })
    )
  })
  it("rejects blocked availability, wrong purposes, missing contact, stale releases and policy hybrids", () => {
    const head = currentHead()
    const approved = policies()
    for (const input of [
      {
        head: {
          ...head,
          content: {
            ...head.content,
            categoryKey: "admin-customer-support.data-entry",
          },
        },
        policies: approved,
      },
      { head, policies: { ...approved, contact: null } },
      {
        head: {
          ...head,
          releaseRefs: {
            ...head.releaseRefs,
            taxonomy: {
              ...head.releaseRefs.taxonomy,
              artifactSha256: "0".repeat(64),
            },
          },
        },
        policies: approved,
      },
      {
        head,
        policies: {
          ...approved,
          publication: {
            ...SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
            mediaEligibilityMode: "GOVERNED_MEDIA" as const,
          },
        },
      },
      {
        head,
        policies: {
          ...approved,
          retention: {
            ...approved.retention!,
            classes: approved.retention!.classes.map((c) => ({
              ...c,
              purpose: "unrelated-purpose",
            })),
          },
        },
      },
    ])
      expect(() =>
        preparePublicationRuntimeContent(input.head, NOW, {
          environment: "test",
          policies: input.policies,
        })
      ).toThrow()
  })
})
describe("P4.2 current authority uses real evidence evaluators", () => {
  it("accepts an active account without deletedAt and uses one sequential session for all current authority", async () => {
    const f = authorityFixture()
    const context = tx()
    const result = await f.readers.resolveAuthority(context, scope, NOW)
    expect(result).toMatchObject({
      ok: true,
      value: {
        activeGigLimit: 2,
        phoneAuthority: { evidenceVersion: 1 },
        providerTierAuthority: { tier: "standard" },
      },
    })
    for (const repository of Object.values(f.repositories))
      for (const method of Object.values(repository)) {
        for (const call of vi.mocked(method).mock.calls)
          expect(call[0]).toBe(context)
      }
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain(f.iban)
    expect(serialized).not.toContain("+9665****4567")
    expect(serialized).not.toMatch(
      /ibanEnvelope|canonicalPhoneDigest|credentialBinding|beneficiaryName|contentByLocale/
    )
  })
  it("returns settlement beneficiary required when beneficiary is not publication-ready", async () => {
    const f = authorityFixture()
    vi.mocked(
      f.repositories.beneficiaries.findActiveByOwner
    ).mockResolvedValueOnce(repositorySuccess(null))
    expect(await f.readers.resolveAuthority(tx(), scope, NOW)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
      message: PUBLICATION_AUTHORITY_DENIAL.SETTLEMENT_BENEFICIARY_REQUIRED,
    })
  })
  it("distinguishes missing phone from a failed dependency", async () => {
    const f = authorityFixture()
    vi.mocked(
      f.repositories.phones.findCurrentByOwnerPurpose
    ).mockResolvedValueOnce(repositorySuccess(null))
    expect(await f.readers.resolveAuthority(tx(), scope, NOW)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    })
    vi.mocked(
      f.repositories.phones.findCurrentByOwnerPurpose
    ).mockResolvedValueOnce(repositoryFailure("UNAVAILABLE", "synthetic"))
    expect(await f.readers.resolveAuthority(tx(), scope, NOW)).toMatchObject({
      ok: false,
      code: "UNAVAILABLE",
    })
  })
  it.each(["phones", "versions", "acceptances", "beneficiaries"] as const)(
    "preserves driver retry labels through the %s evaluator",
    async (name) => {
      const f = authorityFixture()
      const error = new MongoServerError({ message: "synthetic" })
      error.addErrorLabel("TransientTransactionError")
      const method = Object.values(f.repositories[name])[0]!
      vi.mocked(method).mockRejectedValueOnce(error)
      await expect(f.readers.resolveAuthority(tx(), scope, NOW)).rejects.toBe(
        error
      )
    }
  )
})
