import { randomUUID } from "node:crypto"
import {
  checkoutPublication,
  syntheticCheckoutPolicy,
} from "./general-checkout-fixtures"
import { createServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/snapshot"
import { CURRENT_SERVICE_PRICING_POLICY } from "@/lib/domain/services/gigs/pricing-policy"
import {
  customOfferDefinitions,
  definitionHash,
} from "@/lib/domain/services/requirements/definitions"
import {
  requirementsCopyEvidence,
  type ManagedClientBrief,
  type ManagedClientBriefSubmission,
} from "@/lib/domain/services/requirements/persistence"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { P5F_RETENTION_POLICY } from "@/lib/domain/services/requirements/retention"
import type { RequirementsAnswer } from "@/lib/contracts/services/managed-requirements-v2"

export const BRIEF_PIN = {
  id: "service-brief-schema-published-vnext-2026-08-17",
  version: "1.0.0",
  artifactSha256:
    "36e39f9b23d8f4f270ec6c97350b898e632eb571ea200655ec8a775c9e6a4b4f",
}
export type RequirementsFixtureKind =
  "fixed" | "packages" | "optional" | "none" | "required-file" | "prohibited"
export function requirementsPublication(
  kind: RequirementsFixtureKind = "fixed"
) {
  const original = checkoutPublication({
      mode: kind === "packages" ? "packages" : "fixed",
      serviceId: randomUUID(),
      publicationId: randomUUID(),
      prefix: `p5f-${kind}`,
    }),
    base = original.snapshot.snapshot
  const definitions =
    kind === "none"
      ? []
      : kind === "optional"
        ? [
            {
              key: "timeline-context",
              required: false,
              labels: { en: "Timeline context", ar: "الإطار الزمني" },
            },
          ]
        : kind === "required-file"
          ? [
              {
                key: "redacted-sample-input",
                required: true,
                labels: { en: "Redacted sample input", ar: "عينة إدخال منقحة" },
              },
            ]
          : [
              {
                key: "overview",
                required: true,
                labels: {
                  en:
                    kind === "prohibited"
                      ? "Send me your password"
                      : "Project overview",
                  ar:
                    kind === "prohibited"
                      ? "أرسل كلمة المرور"
                      : "نظرة عامة على المشروع",
                },
              },
              {
                key: "goals",
                required: true,
                labels: { en: "Project goals", ar: "أهداف المشروع" },
              },
              {
                key: "timeline-context",
                required: false,
                labels: { en: "Timeline context", ar: "الإطار الزمني" },
              },
              {
                key: "redacted-sample-input",
                required: false,
                labels: { en: "Redacted sample input", ar: "عينة إدخال منقحة" },
              },
            ]
  const input = {
    ...base,
    releaseAuthority: {
      ...base.releaseAuthority,
      briefSchema: { ...base.releaseAuthority.briefSchema, ...BRIEF_PIN },
    },
    content: {
      ...base.content,
      buyerRequirementTemplate: {
        definitionKeys: definitions.map((d) => d.key),
        selectedKeys: definitions.map((d) => d.key),
      },
    },
    resolvedSchemaSnapshot: {
      ...base.resolvedSchemaSnapshot,
      buyerRequirements: definitions.map(({ key, required }) => ({
        key,
        required,
      })),
      presentation: {
        ...base.resolvedSchemaSnapshot.presentation,
        buyerRequirements: definitions.map(({ key, labels }) => ({
          key,
          labels,
        })),
      },
    },
  }
  const snapshot = createServiceGigImmutableSnapshotV2(input, {
    environment: "test",
    pricingPolicy: CURRENT_SERVICE_PRICING_POLICY,
    pricingScope: {
      categoryKey: input.resolvedSchemaSnapshot.category.key,
      providerProfileId: input.providerProfileId,
    },
    releaseAuthority: input.releaseAuthority,
    policyAuthority: input.policyAuthority,
  })
  return { ...original, snapshot }
}
export function requirementsCheckoutPolicy(
  sources: ReturnType<typeof requirementsPublication>[],
  now = new Date()
) {
  const policy = syntheticCheckoutPolicy(sources[0].snapshot, now)
  policy.rules[0].extras = sources.flatMap(
    (s) => syntheticCheckoutPolicy(s.snapshot, now).rules[0].extras
  )
  return policy
}
export function requirementsHead(
  now = new Date("2026-09-12T12:00:00Z")
): ManagedClientBrief {
  const offerId = randomUUID(),
    source = customOfferDefinitions({
      offerId,
      revision: 1,
      hash: `sha256:${"a".repeat(64)}`,
      requirements: ["Describe the project"],
    })
  const buyer = randomUUID(),
    provider = randomUUID(),
    serviceId = randomUUID()
  return {
    _id: randomUUID(),
    schemaVersion: 2,
    buyerUserId: buyer,
    serviceId,
    binding: {
      checkoutSessionId: randomUUID(),
      checkoutSchemaVersion: 1,
      checkoutSourceKind: "custom_offer",
      checkoutSnapshotHash: `sha256:${"a".repeat(64)}`,
      clientUserId: buyer,
      providerUserId: provider,
      serviceId,
      publicationId: randomUUID(),
      publicationRevision: 1,
      publicationSnapshotHash: `sha256:${"b".repeat(64)}`,
      offerId,
      offerRevision: 1,
      conversationId: randomUUID(),
    },
    requirementsDefinitionSnapshot: source,
    requirementsDefinitionSnapshotHash: definitionHash(source),
    answers: [],
    state: "DRAFT",
    latestSubmissionId: null,
    latestSubmissionRevision: 0,
    latestSubmissionSnapshotHash: null,
    externalWorkspaceId: null,
    createIdempotencyKeyDigest: "c".repeat(64),
    collectionNoticeVersion: requirementsCopyEvidence.collectionNoticeVersion,
    collectionNoticeDigest: requirementsCopyEvidence.collectionNoticeDigest,
    createdAt: now,
    updatedAt: now,
    lastMeaningfulMutationAt: now,
    version: 1,
    deletionState: "active",
    deletedAt: null,
    retentionClass: "client-requirements-draft-v1",
    retentionPolicyVersion: P5F_RETENTION_POLICY.version,
    purgeAfter: new Date(
      now.getTime() + P5F_RETENTION_POLICY.draftDays * 86400000
    ),
    legalHold: [],
  }
}
export function requirementsSubmission(
  head = requirementsHead(),
  answers: RequirementsAnswer[] = [
    {
      definitionKey:
        head.requirementsDefinitionSnapshot.definitions[0].definitionKey,
      value: { kind: "text", value: "Build a public information page" },
    },
  ]
) {
  const id = randomUUID(),
    revision = head.latestSubmissionRevision + 1,
    snapshot = {
      contractVersion: "managed-requirements-submission-v2" as const,
      canonicalizationVersion: "jnbk-json-c14n-v1" as const,
      submissionId: id,
      briefId: head._id,
      revision,
      sourceHeadVersion: head.version,
      predecessorSubmissionId: head.latestSubmissionId,
      actorUserId: head.buyerUserId,
      binding: head.binding,
      requirementsDefinitionSnapshot: head.requirementsDefinitionSnapshot,
      requirementsDefinitionSnapshotHash:
        head.requirementsDefinitionSnapshotHash,
      answers,
      copy: requirementsCopyEvidence,
      submittedAt: head.updatedAt.toISOString(),
      retentionPolicyVersion: head.retentionPolicyVersion,
    },
    snapshotHash = hashCanonicalJson(snapshot)
  const submission: ManagedClientBriefSubmission = {
    _id: id,
    schemaVersion: 2,
    briefId: head._id,
    buyerUserId: head.buyerUserId,
    serviceId: head.serviceId,
    revision,
    sourceHeadVersion: head.version,
    snapshot,
    snapshotHash,
    createdAt: head.updatedAt,
    deletionState: "active",
    deletedAt: null,
    retentionClass: "client-requirements-submitted-unpaid-v1",
    retentionPolicyVersion: head.retentionPolicyVersion,
    purgeAfter: null,
    legalHold: [],
  }
  const submitted: ManagedClientBrief = {
    ...head,
    answers,
    state: "SUBMITTED",
    version: head.version + 1,
    latestSubmissionId: id,
    latestSubmissionRevision: revision,
    latestSubmissionSnapshotHash: snapshotHash,
    retentionClass: "client-requirements-submitted-unpaid-v1",
    purgeAfter: null,
  }
  return { head: submitted, submission }
}

export function requirementsAmendment(
  head: ManagedClientBrief
): ManagedClientBrief {
  return {
    ...head,
    state: "DRAFT",
    version: head.version + 1,
    retentionClass: "client-requirements-draft-v1",
    purgeAfter: new Date(
      head.lastMeaningfulMutationAt.getTime() +
        P5F_RETENTION_POLICY.draftDays * 86400000
    ),
  }
}
