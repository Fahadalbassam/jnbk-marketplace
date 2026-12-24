import "server-only"
import { z } from "zod"
import {
  offerIdSchema,
  offerHashSchema,
} from "@/lib/contracts/services/managed-offer-v1"
import {
  requirementsAnswersSchema,
  requirementsCopyEvidenceSchema,
  requirementsDefinitionSnapshotSchema,
  requirementsVersionSchema,
} from "@/lib/contracts/services/managed-requirements-v2"
import { REQUIREMENTS_LEGAL_COPY_V1 } from "@/lib/i18n/requirements"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  assertDefinitionStructure,
  definitionHash,
  requireCondition,
  validateRequirementAnswers,
} from "./definitions"
import { P5F_RETENTION_POLICY } from "./retention"

const requirementsCopyEvidenceV1 = Object.freeze({
  collectionNoticeVersion: "p5f-collection-notice-v1",
  collectionNoticeDigest: hashCanonicalJson({
    version: "p5f-collection-notice-v1",
    en: REQUIREMENTS_LEGAL_COPY_V1.en.notice,
    ar: REQUIREMENTS_LEGAL_COPY_V1.ar.notice,
  }),
  submissionDeclarationVersion: "p5f-submission-declaration-v1",
  submissionDeclarationDigest: hashCanonicalJson({
    version: "p5f-submission-declaration-v1",
    en: {
      action: REQUIREMENTS_LEGAL_COPY_V1.en.action,
      effect: REQUIREMENTS_LEGAL_COPY_V1.en.effect,
      declaration: REQUIREMENTS_LEGAL_COPY_V1.en.declaration,
    },
    ar: {
      action: REQUIREMENTS_LEGAL_COPY_V1.ar.action,
      effect: REQUIREMENTS_LEGAL_COPY_V1.ar.effect,
      declaration: REQUIREMENTS_LEGAL_COPY_V1.ar.declaration,
    },
  }),
})
export const REQUIREMENTS_COPY_EVIDENCE_HISTORY = Object.freeze([
  requirementsCopyEvidenceV1,
])
export const requirementsCopyEvidence = requirementsCopyEvidenceV1
function knownCopy(copy: z.infer<typeof requirementsCopyEvidenceSchema>) {
  return REQUIREMENTS_COPY_EVIDENCE_HISTORY.some(
    (e) => hashCanonicalJson(e) === hashCanonicalJson(copy)
  )
}
export const requirementsCheckoutBindingSchema = z
  .object({
    checkoutSessionId: offerIdSchema,
    checkoutSchemaVersion: z.union([z.literal(1), z.literal(2)]),
    checkoutSourceKind: z.enum(["publication", "custom_offer"]),
    checkoutSnapshotHash: offerHashSchema,
    clientUserId: offerIdSchema,
    providerUserId: offerIdSchema,
    serviceId: offerIdSchema,
    publicationId: offerIdSchema,
    publicationRevision: requirementsVersionSchema,
    publicationSnapshotHash: offerHashSchema,
    offerId: offerIdSchema.nullable(),
    offerRevision: requirementsVersionSchema.nullable(),
    conversationId: offerIdSchema.nullable(),
  })
  .strict()
  .refine(
    (b) =>
      b.clientUserId !== b.providerUserId &&
      (b.checkoutSourceKind === "publication"
        ? b.checkoutSchemaVersion === 2 &&
          b.offerId === null &&
          b.offerRevision === null &&
          b.conversationId === null
        : b.checkoutSchemaVersion === 1 &&
          b.offerId !== null &&
          b.offerRevision !== null &&
          b.conversationId !== null)
  )
export type RequirementsCheckoutBinding = z.infer<
  typeof requirementsCheckoutBindingSchema
>
const lifecycle = {
  deletionState: z.literal("active"),
  deletedAt: z.null(),
  retentionClass: z.enum([
    "client-requirements-draft-v1",
    "client-requirements-submitted-unpaid-v1",
  ]),
  retentionPolicyVersion: z.string().min(1).max(128),
  purgeAfter: z.date().nullable(),
  legalHold: z
    .array(
      z
        .object({
          resourceId: offerIdSchema,
          purpose: z.string().min(1).max(128),
          caseId: z.string().min(1).max(128),
          active: z.boolean(),
        })
        .strict()
    )
    .max(100),
}
export const managedClientBriefSchema = z
  .object({
    _id: offerIdSchema,
    schemaVersion: z.literal(2),
    buyerUserId: offerIdSchema,
    serviceId: offerIdSchema,
    binding: requirementsCheckoutBindingSchema,
    requirementsDefinitionSnapshot: requirementsDefinitionSnapshotSchema,
    requirementsDefinitionSnapshotHash: offerHashSchema,
    answers: requirementsAnswersSchema,
    state: z.enum(["DRAFT", "SUBMITTED", "WITHDRAWN"]),
    latestSubmissionId: offerIdSchema.nullable(),
    latestSubmissionRevision: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER),
    latestSubmissionSnapshotHash: offerHashSchema.nullable(),
    externalWorkspaceId: z.null(),
    createIdempotencyKeyDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    collectionNoticeVersion: z.string(),
    collectionNoticeDigest: offerHashSchema,
    createdAt: z.date(),
    updatedAt: z.date(),
    lastMeaningfulMutationAt: z.date(),
    version: requirementsVersionSchema,
    ...lifecycle,
  })
  .strict()
export type ManagedClientBrief = z.infer<typeof managedClientBriefSchema>
export const managedRequirementsSubmissionSnapshotSchema = z
  .object({
    contractVersion: z.literal("managed-requirements-submission-v2"),
    canonicalizationVersion: z.literal("jnbk-json-c14n-v1"),
    submissionId: offerIdSchema,
    briefId: offerIdSchema,
    revision: requirementsVersionSchema,
    sourceHeadVersion: requirementsVersionSchema,
    predecessorSubmissionId: offerIdSchema.nullable(),
    actorUserId: offerIdSchema,
    binding: requirementsCheckoutBindingSchema,
    requirementsDefinitionSnapshot: requirementsDefinitionSnapshotSchema,
    requirementsDefinitionSnapshotHash: offerHashSchema,
    answers: requirementsAnswersSchema,
    copy: requirementsCopyEvidenceSchema,
    submittedAt: z.iso.datetime(),
    retentionPolicyVersion: z.string().min(1).max(128),
  })
  .strict()
export const managedClientBriefSubmissionSchema = z
  .object({
    _id: offerIdSchema,
    schemaVersion: z.literal(2),
    briefId: offerIdSchema,
    buyerUserId: offerIdSchema,
    serviceId: offerIdSchema,
    revision: requirementsVersionSchema,
    sourceHeadVersion: requirementsVersionSchema,
    snapshot: managedRequirementsSubmissionSnapshotSchema,
    snapshotHash: offerHashSchema,
    createdAt: z.date(),
    ...lifecycle,
  })
  .strict()
export type ManagedClientBriefSubmission = z.infer<
  typeof managedClientBriefSubmissionSchema
>
function validateSourceBinding(
  binding: RequirementsCheckoutBinding,
  source: ManagedClientBrief["requirementsDefinitionSnapshot"]
) {
  assertDefinitionStructure(source)
  requireCondition(
    binding.checkoutSourceKind === "publication"
      ? source.sourceKind === "publication_brief_artifact_v1"
      : source.sourceKind === "custom_offer_text_v1" &&
          source.sourceRef.id === binding.offerId &&
          source.sourceRef.version === String(binding.offerRevision) &&
          source.sourceRef.digest === binding.checkoutSnapshotHash,
    "DEPENDENCY_UNAVAILABLE"
  )
}
export function parseManagedClientBrief(raw: unknown): ManagedClientBrief {
  const p = managedClientBriefSchema.safeParse(raw)
  requireCondition(p.success, "DEPENDENCY_UNAVAILABLE")
  const r = p.data
  validateSourceBinding(r.binding, r.requirementsDefinitionSnapshot)
  requireCondition(
    REQUIREMENTS_COPY_EVIDENCE_HISTORY.some(
      (e) =>
        r.collectionNoticeVersion === e.collectionNoticeVersion &&
        r.collectionNoticeDigest === e.collectionNoticeDigest
    ) && r.retentionPolicyVersion === P5F_RETENTION_POLICY.version,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    r.state === "DRAFT"
      ? r.retentionClass === "client-requirements-draft-v1" &&
          r.purgeAfter?.getTime() ===
            r.lastMeaningfulMutationAt.getTime() +
              P5F_RETENTION_POLICY.draftDays * 86400000
      : r.retentionClass === "client-requirements-submitted-unpaid-v1" &&
          r.purgeAfter === null,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    r.buyerUserId === r.binding.clientUserId &&
      r.serviceId === r.binding.serviceId &&
      r.binding.clientUserId !== r.binding.providerUserId,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    definitionHash(r.requirementsDefinitionSnapshot) ===
      r.requirementsDefinitionSnapshotHash,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    (r.latestSubmissionRevision === 0) === (r.latestSubmissionId === null) &&
      (r.latestSubmissionId === null) ===
        (r.latestSubmissionSnapshotHash === null),
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    r.state === "DRAFT" || r.latestSubmissionId !== null,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    r.updatedAt >= r.createdAt &&
      r.lastMeaningfulMutationAt >= r.createdAt &&
      r.lastMeaningfulMutationAt <= r.updatedAt,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    hashCanonicalJson(
      validateRequirementAnswers(
        r.answers,
        r.requirementsDefinitionSnapshot,
        r.state === "SUBMITTED"
      )
    ) === hashCanonicalJson(r.answers),
    "DEPENDENCY_UNAVAILABLE"
  )
  return r
}
export function parseManagedClientBriefSubmission(
  raw: unknown
): ManagedClientBriefSubmission {
  const p = managedClientBriefSubmissionSchema.safeParse(raw)
  requireCondition(p.success, "DEPENDENCY_UNAVAILABLE")
  const r = p.data,
    s = r.snapshot
  validateSourceBinding(s.binding, s.requirementsDefinitionSnapshot)
  requireCondition(
    knownCopy(s.copy) &&
      r.retentionPolicyVersion === P5F_RETENTION_POLICY.version &&
      s.retentionPolicyVersion === r.retentionPolicyVersion &&
      r.retentionClass === "client-requirements-submitted-unpaid-v1" &&
      r.purgeAfter === null,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    r._id === s.submissionId &&
      r.briefId === s.briefId &&
      r.revision === s.revision &&
      r.sourceHeadVersion === s.sourceHeadVersion &&
      r.buyerUserId === s.actorUserId &&
      r.buyerUserId === s.binding.clientUserId &&
      r.serviceId === s.binding.serviceId &&
      r.createdAt.toISOString() === s.submittedAt,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    hashCanonicalJson(s) === r.snapshotHash &&
      definitionHash(s.requirementsDefinitionSnapshot) ===
        s.requirementsDefinitionSnapshotHash,
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    (s.revision === 1) === (s.predecessorSubmissionId === null),
    "DEPENDENCY_UNAVAILABLE"
  )
  requireCondition(
    hashCanonicalJson(
      validateRequirementAnswers(
        s.answers,
        s.requirementsDefinitionSnapshot,
        true
      )
    ) === hashCanonicalJson(s.answers),
    "DEPENDENCY_UNAVAILABLE"
  )
  return r
}
