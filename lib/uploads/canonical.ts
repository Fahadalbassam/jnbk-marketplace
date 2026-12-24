import { createHash } from "node:crypto"

import type {
  UploadDecision,
  UploadDeletionReceipt,
  UploadGovernanceSeal,
  UploadHoldRecord,
  UploadObjectManifest,
  UploadPublicBindingMediaAuthorityV4,
  UploadPublicBindingMediaFreezeCoreV4,
  PersistedUploadReferenceRecord,
  UploadTargetObjectManifest,
  UploadTargetSet,
} from "@/lib/uploads/contracts"

const SHA256_PATTERN = /^[0-9a-f]{64}$/u
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"])

export const UPLOAD_DIGEST_DOMAINS = Object.freeze({
  IDEMPOTENCY_KEY: "UPLOAD_IDEMPOTENCY_KEY",
  INTENT_COMMAND: "UPLOAD_INTENT_COMMAND",
  SOURCE_BIND_COMMAND: "UPLOAD_SOURCE_BIND_COMMAND",
  LIFECYCLE_COMMAND: "UPLOAD_LIFECYCLE_COMMAND",
  SCAN_COMMAND: "UPLOAD_SCAN_COMMAND",
  APPROVAL_COMMAND: "UPLOAD_APPROVAL_COMMAND",
  FINALIZATION_COMMAND: "UPLOAD_FINALIZATION_COMMAND",
  PURPOSE_POLICY: "UPLOAD_PURPOSE_POLICY",
  RETENTION_POLICY: "UPLOAD_RETENTION_POLICY",
  PARENT_AUTHORITY: "UPLOAD_PARENT_AUTHORITY",
  OBJECT_MANIFEST: "UPLOAD_OBJECT_MANIFEST",
  TARGET_MANIFEST: "UPLOAD_TARGET_MANIFEST",
  TARGET_SET: "UPLOAD_TARGET_SET",
  DECISION_COMMAND: "UPLOAD_DECISION_COMMAND",
  EFFECTIVE_DECISION_SET: "UPLOAD_EFFECTIVE_DECISION_SET",
  GOVERNANCE_SEAL: "UPLOAD_GOVERNANCE_SEAL",
  REFERENCE_COMMAND: "UPLOAD_REFERENCE_COMMAND",
  REFERENCE_SET: "UPLOAD_REFERENCE_SET",
  PUBLIC_BINDING_MEDIA_AUTHORITY: "UPLOAD_PUBLIC_BINDING_MEDIA_AUTHORITY",
  PUBLIC_BINDING_MEDIA_FREEZE_CORE: "UPLOAD_PUBLIC_BINDING_MEDIA_FREEZE_CORE",
  HOLD_COMMAND: "UPLOAD_HOLD_COMMAND",
  HOLD_SET: "UPLOAD_HOLD_SET",
  DELIVERY_AUTHORIZATION: "UPLOAD_DELIVERY_AUTHORIZATION",
  DELETION_COMMAND: "UPLOAD_DELETION_COMMAND",
  DELETION_PLAN: "UPLOAD_DELETION_PLAN",
  DELETION_RECEIPT: "UPLOAD_DELETION_RECEIPT",
  DELETION_NO_SOURCE_PROOF: "UPLOAD_DELETION_NO_SOURCE_PROOF",
  AUDIT_EVENT: "UPLOAD_AUDIT_EVENT",
  GOVERNANCE_WORK_AUDIT: "jnbk.upload-governance-work-audit",
  EVIDENCE_RETENTION: "UPLOAD_EVIDENCE_RETENTION",
  GOVERNANCE_EVIDENCE: "UPLOAD_GOVERNANCE_EVIDENCE",
  GOVERNANCE_CLAIM_RECEIPT: "UPLOAD_GOVERNANCE_CLAIM_RECEIPT",
  GOVERNANCE_ATTEMPT_RECEIPT: "UPLOAD_GOVERNANCE_ATTEMPT_RECEIPT",
  MALWARE_CLAIM_RECEIPT: "UPLOAD_MALWARE_CLAIM_RECEIPT",
  MALWARE_ATTEMPT_RECEIPT: "UPLOAD_MALWARE_ATTEMPT_RECEIPT",
  GOVERNANCE_ORCHESTRATION_COMMAND:
    "UPLOAD_GOVERNANCE_ORCHESTRATION_COMMAND",
  IMMUTABLE_OBJECT_PROOF: "UPLOAD_IMMUTABLE_OBJECT_PROOF",
  R2_DERIVATIVE_TARGET_AUTHORITY: "UPLOAD_R2_DERIVATIVE_TARGET_AUTHORITY",
  TRANSFORM_PARAMETERS: "UPLOAD_TRANSFORM_PARAMETERS",
  VARIANT_TRANSFORM_AUTHORITY: "UPLOAD_VARIANT_TRANSFORM_AUTHORITY",
  INSPECTION_DECODER_POLICY: "UPLOAD_INSPECTION_DECODER_POLICY",
  DERIVATIVE_TRANSFORM_POLICY: "UPLOAD_DERIVATIVE_TRANSFORM_POLICY",
  IMAGE_DECODER_FINGERPRINT: "UPLOAD_IMAGE_DECODER_FINGERPRINT",
} as const)

export type UploadDigestDomain =
  (typeof UPLOAD_DIGEST_DOMAINS)[keyof typeof UPLOAD_DIGEST_DOMAINS]

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function serialize(value: unknown, ancestors: WeakSet<object>): string {
  if (value === null) return "null"
  if (typeof value === "string") return JSON.stringify(value)
  if (typeof value === "boolean") return value ? "true" : "false"
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
      throw new TypeError(
        "Canonical numbers must be safe non-negative-zero integers"
      )
    }
    return String(value)
  }
  if (
    typeof value === "undefined" ||
    typeof value === "function" ||
    typeof value === "symbol" ||
    typeof value === "bigint"
  ) {
    throw new TypeError("Unsupported canonical value")
  }
  if (ancestors.has(value)) throw new TypeError("Cyclic canonical value")
  ancestors.add(value)
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) {
        throw new TypeError("Canonical arrays must use the standard prototype")
      }
      if (Object.getOwnPropertySymbols(value).length > 0) {
        throw new TypeError("Symbol keys are forbidden")
      }
      const descriptors = Object.getOwnPropertyDescriptors(value)
      const expectedKeys = Array.from({ length: value.length }, (_, index) =>
        String(index)
      )
      const actualKeys = Object.keys(descriptors).filter(
        (key) => key !== "length"
      )
      if (actualKeys.join("|") !== expectedKeys.join("|")) {
        throw new TypeError(
          "Sparse or augmented canonical arrays are forbidden"
        )
      }
      const values = expectedKeys.map((key) => {
        const descriptor = descriptors[key]
        if (
          !descriptor ||
          !descriptor.enumerable ||
          !("value" in descriptor) ||
          descriptor.get !== undefined ||
          descriptor.set !== undefined
        ) {
          throw new TypeError("Canonical array property is unsafe")
        }
        return serialize(descriptor.value, ancestors)
      })
      return `[${values.join(",")}]`
    }

    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Canonical objects must be plain records")
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError("Symbol keys are forbidden")
    }
    const descriptors = Object.getOwnPropertyDescriptors(value)
    const keys = Object.keys(descriptors).sort(compareCodeUnits)
    for (const key of keys) {
      const descriptor = descriptors[key]
      if (
        DANGEROUS_KEYS.has(key) ||
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined ||
        !descriptor.enumerable
      ) {
        throw new TypeError("Canonical object property is unsafe")
      }
    }
    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${serialize(descriptors[key]!.value, ancestors)}`
      )
      .join(",")}}`
  } finally {
    ancestors.delete(value)
  }
}

/** Strict UTF-8 canonical JSON subset. Dates must be converted to ISO strings first. */
export function canonicalize(value: unknown): string {
  return serialize(value, new WeakSet<object>())
}

export function canonicalDigest(
  domain: UploadDigestDomain,
  schemaVersion: number,
  facts: unknown
): string {
  if (!Object.values(UPLOAD_DIGEST_DOMAINS).includes(domain)) {
    throw new TypeError("Unknown upload digest domain")
  }
  if (!Number.isSafeInteger(schemaVersion) || schemaVersion < 1) {
    throw new TypeError("Invalid upload digest schema version")
  }
  const framed = canonicalize([domain, schemaVersion, facts])
  return createHash("sha256").update(framed, "utf8").digest("hex")
}

export function isSha256Digest(value: unknown): value is string {
  return typeof value === "string" && SHA256_PATTERN.test(value)
}

export function digestUploadIntentCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.INTENT_COMMAND, 1, facts)
}

export function digestUploadSourceBindCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.SOURCE_BIND_COMMAND, 1, facts)
}

export function digestUploadLifecycleCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.LIFECYCLE_COMMAND, 1, facts)
}

export function digestUploadScanCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.SCAN_COMMAND, 1, facts)
}

export function digestUploadApprovalCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.APPROVAL_COMMAND, 1, facts)
}

export function digestUploadFinalizationCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.FINALIZATION_COMMAND, 1, facts)
}

export function digestUploadIdempotencyKey(
  scope: string,
  idempotencyKey: string
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.IDEMPOTENCY_KEY, 1, {
    scope,
    idempotencyKey,
  })
}

export function digestUploadPurposePolicy(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.PURPOSE_POLICY, 1, facts)
}

export function digestUploadRetentionPolicy(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.RETENTION_POLICY, 1, facts)
}

export function digestUploadEvidenceRetentionPolicy(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.EVIDENCE_RETENTION, 1, facts)
}

export function digestUploadParentAuthority(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.PARENT_AUTHORITY, 1, facts)
}

export function digestObjectManifest(
  manifest: Omit<UploadObjectManifest, "manifestDigest">
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.OBJECT_MANIFEST, 1, manifest)
}

export function digestTargetManifest(
  manifest: Omit<UploadTargetObjectManifest, "manifestDigest">
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.TARGET_MANIFEST, 1, manifest)
}

export function digestTargetSet(
  targetSet: Omit<UploadTargetSet, "targetSetDigest">
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.TARGET_SET, 1, targetSet)
}

export function digestUploadDecisionCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.DECISION_COMMAND, 1, facts)
}

export function digestDecisionSet(
  decisions: readonly UploadDecision[]
): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.EFFECTIVE_DECISION_SET,
    2,
    decisions.map((decision) => ({
      decisionId: decision.decisionId,
      decisionType: decision.decisionType,
      decisionSource: decision.decisionSource,
      result: decision.result,
      acceptedOrder: decision.acceptedOrder,
      sourceManifestDigest: decision.sourceManifestDigest,
      providerCode: decision.providerCode,
      providerEventDigest: decision.providerEventDigest,
      policyId: decision.policyId,
      policyVersion: decision.policyVersion,
      scanAttemptId: decision.scanAttemptId,
      scanLeaseId: decision.scanLeaseId,
      governanceEpoch: decision.governanceEpoch,
      normalizedEvidenceDigest: decision.normalizedEvidenceDigest,
    }))
  )
}

export function digestGovernanceSeal(
  seal: Omit<UploadGovernanceSeal, "sealDigest">
): string {
  const schemaVersion = seal.schemaVersion
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.GOVERNANCE_SEAL, schemaVersion, {
    ...seal,
    sealedAt: seal.sealedAt.toISOString(),
  })
}

export function digestUploadReferenceCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.REFERENCE_COMMAND, 1, facts)
}

export function digestReferenceSet(
  references: readonly PersistedUploadReferenceRecord[]
): string {
  const facts = references.map((reference) => {
    const v4 =
      "schemaVersion" in reference && reference.schemaVersion === 4
        ? reference
        : null
    return {
      referenceId: reference.referenceId,
      referenceType: reference.referenceType,
      resourceType: reference.resourceType,
      resourceId: reference.resourceId,
      resourceVersion: reference.resourceVersion,
      ...(reference.subjectType !== null
        ? {
            subjectType: reference.subjectType,
            subjectId: reference.subjectId,
            subjectVersion: reference.subjectVersion,
            displayOrder: reference.displayOrder,
            governanceEpoch: reference.governanceEpoch,
            altText: reference.altText,
            ...(reference.sourceManifestDigest !== null
              ? {
                  sourceManifestDigest: reference.sourceManifestDigest,
                  governanceSealDigest: reference.governanceSealDigest,
                  targetSetDigest: reference.targetSetDigest,
                }
              : {}),
          }
        : {}),
      ...(v4
        ? {
            schemaVersion: v4.schemaVersion,
            parentAuthorityDigest: v4.parentAuthorityDigest,
            publicMediaRef: v4.publicMediaRef,
            sourceReferenceId: v4.sourceReferenceId,
            sourceReferenceVersion: v4.sourceReferenceVersion,
            sourceManifestId: v4.sourceManifestId,
            sourceObjectVersion: v4.sourceObjectVersion,
            sourceSha256: v4.sourceSha256,
            sourceSizeBytes: v4.sourceSizeBytes,
            sourceDetectedMimeType: v4.sourceDetectedMimeType,
            governanceSealSchemaVersion: v4.governanceSealSchemaVersion,
            effectiveDecisionCount: v4.effectiveDecisionCount,
            effectiveDecisionSetDigest: v4.effectiveDecisionSetDigest,
            acceptedOrderWatermark: v4.acceptedOrderWatermark,
            targetSetSchemaVersion: v4.targetSetSchemaVersion,
            targets: v4.targets,
            retentionAuthorityEpoch: v4.retentionAuthorityEpoch,
            holdEpoch: v4.holdEpoch,
            activeHoldSetDigest: v4.activeHoldSetDigest,
            deliveryFence: v4.deliveryFence,
            mediaAuthorityDigest: v4.mediaAuthorityDigest,
            mediaFreezeCoreDigest: v4.mediaFreezeCoreDigest,
          }
        : {}),
      version: reference.version,
    }
  })
  const schemaVersion = references.some(
    (reference) => "schemaVersion" in reference && reference.schemaVersion === 4
  )
    ? 3
    : references.some((reference) => reference.sourceManifestDigest !== null)
      ? 2
      : 1
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.REFERENCE_SET,
    schemaVersion,
    facts.sort((left, right) =>
      compareCodeUnits(left.referenceId, right.referenceId)
    )
  )
}

export function digestUploadPublicBindingMediaAuthorityV4(
  authority: UploadPublicBindingMediaAuthorityV4
): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.PUBLIC_BINDING_MEDIA_AUTHORITY,
    1,
    authority
  )
}

export function digestUploadPublicBindingMediaFreezeCoreV4(
  core: UploadPublicBindingMediaFreezeCoreV4
): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.PUBLIC_BINDING_MEDIA_FREEZE_CORE,
    1,
    core
  )
}

export function digestServiceMediaBindingEvidence(
  evidence: Readonly<{
    uploadId: string
    position: number
    sourceManifestDigest: string
    governanceEpoch: number
    governanceSealDigest: string
    targetSetDigest: string
    referenceVersion: number
  }>
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE, 2, evidence)
}

export function digestServiceMediaFreezeCandidateFacts(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE, 3, facts)
}

export function digestUploadHoldCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.HOLD_COMMAND, 1, facts)
}

export function digestHoldSet(
  holds: readonly Pick<
    UploadHoldRecord,
    | "holdId"
    | "holdType"
    | "sourceType"
    | "sourceIdentity"
    | "blocksDelivery"
    | "version"
  >[]
): string {
  const facts = holds.map((hold) => ({
    holdId: hold.holdId,
    holdType: hold.holdType,
    sourceType: hold.sourceType,
    sourceIdentity: hold.sourceIdentity,
    blocksDelivery: hold.blocksDelivery,
    version: hold.version,
  }))
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.HOLD_SET,
    1,
    facts.sort((left, right) => compareCodeUnits(left.holdId, right.holdId))
  )
}

export function digestDeliveryAuthorization(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.DELIVERY_AUTHORIZATION, 1, facts)
}

export function digestUploadDeletionCommand(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.DELETION_COMMAND, 1, facts)
}

export function digestUploadDeletionPlan(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.DELETION_PLAN, 1, facts)
}

export function digestUploadNoSourceProof(facts: unknown): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.DELETION_NO_SOURCE_PROOF,
    1,
    facts
  )
}

export function digestUploadDeletionReceipt(
  receipt: Omit<UploadDeletionReceipt, "receiptDigest">
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.DELETION_RECEIPT, 2, {
    ...receipt,
    completedAt: receipt.completedAt.toISOString(),
  })
}

export function digestUploadAuditEvent(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.AUDIT_EVENT, 1, facts)
}

export function digestUploadGovernanceWorkAuditEvent(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.GOVERNANCE_WORK_AUDIT, 1, facts)
}

export function digestUploadMalwareClaimReceipt(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.MALWARE_CLAIM_RECEIPT, 1, facts)
}

export function digestUploadMalwareAttemptReceipt(facts: unknown): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.MALWARE_ATTEMPT_RECEIPT, 1, facts)
}

export function digestServiceMediaGovernanceCommand(facts: unknown): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.GOVERNANCE_ORCHESTRATION_COMMAND,
    1,
    facts
  )
}

/** Canonical durable authority returned only by the secret-owning R2 adapter. */
export function digestR2DerivativeTargetAuthority(facts: unknown): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.R2_DERIVATIVE_TARGET_AUTHORITY,
    1,
    facts
  )
}

export const EMPTY_UPLOAD_DECISION_SET_DIGEST = digestDecisionSet([])
export const EMPTY_UPLOAD_REFERENCE_SET_DIGEST = digestReferenceSet([])
export const EMPTY_UPLOAD_HOLD_SET_DIGEST = digestHoldSet([])
export function digestInspectionDecoderPolicy(facts: unknown): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.INSPECTION_DECODER_POLICY,
    1,
    facts
  )
}

export function digestDerivativeTransformPolicy(facts: unknown): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.DERIVATIVE_TRANSFORM_POLICY,
    1,
    facts
  )
}

export function digestImageDecoderFingerprint(facts: unknown): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.IMAGE_DECODER_FINGERPRINT,
    1,
    facts
  )
}

export const EMPTY_UPLOAD_TARGET_SET_DIGEST = digestTargetSet({
  schemaVersion: 1,
  sourceManifestDigest: null,
  targetCount: 0,
  targets: [],
})
