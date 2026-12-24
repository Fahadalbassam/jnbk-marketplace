import { describe, expect, it } from "vitest"

import type { UploadRecord } from "@/lib/uploads/contracts"
import {
  getApprovedUploadPurposePolicy,
  getUploadPurposePolicy,
  hasExactServiceMediaGovernanceDecisionOrder,
  isApprovedUploadPurposePolicy,
  createRuntimeEnabledPurposePolicy,
  recomputeUploadPurposePolicyDigest,
  RUNTIME_ENABLED_UPLOAD_PURPOSES,
} from "@/lib/uploads/policy"
import {
  createRuntimeEnabledRetentionPolicy,
  getApprovedUploadEvidenceRetentionPolicy,
  getApprovedUploadRetentionPolicy,
  getUploadRetentionPolicy,
  isApprovedUploadRetentionPolicy,
  isExactUploadEvidenceRetentionPolicy,
  UPLOAD_EVIDENCE_RETENTION_ACTIVE,
} from "@/lib/uploads/retention"
import {
  authoritativeSourceBytesForUpload,
  evaluateServiceMediaActiveQuota,
  isServiceMediaAllowedDeclaredMime,
  isServiceMediaAllowedDetectedMime,
  normalizeServiceMediaAltText,
  SERVICE_MEDIA_ALLOWED_DECLARED_MIME_TYPES,
  SERVICE_MEDIA_MAX_ACTIVE_REFERENCES,
  SERVICE_MEDIA_MAX_ACTIVE_SOURCE_BYTES,
  SERVICE_MEDIA_MAX_DECODED_PIXELS,
  SERVICE_MEDIA_MAX_EDGE_PX,
  SERVICE_MEDIA_MAX_SOURCE_BYTES,
  SERVICE_MEDIA_RESOURCE_POLICY,
  SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
  SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
  SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER,
  SERVICE_MEDIA_PRODUCTION_DERIVATIVES_ENGINE,
  SERVICE_MEDIA_PRODUCTION_INTEGRITY_ENGINE,
  productionServiceMediaTransformParametersDigest,
  validateServiceMediaQuotaAddition,
} from "@/lib/uploads/policy"

function quotaBinding(uploadId: string, sourceBytes: number) {
  return Object.freeze({ uploadId, sourceBytes })
}

describe("service media policy constants", () => {
  it("allows only JPEG, PNG, and WebP declared and detected MIME types", () => {
    expect(SERVICE_MEDIA_ALLOWED_DECLARED_MIME_TYPES).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ])
    for (const mime of SERVICE_MEDIA_ALLOWED_DECLARED_MIME_TYPES) {
      expect(isServiceMediaAllowedDeclaredMime(mime)).toBe(true)
      expect(isServiceMediaAllowedDetectedMime(mime)).toBe(true)
    }
    for (const mime of [
      "image/gif",
      "image/avif",
      "image/svg+xml",
      "application/pdf",
      "text/html",
    ]) {
      expect(isServiceMediaAllowedDeclaredMime(mime)).toBe(false)
      expect(isServiceMediaAllowedDetectedMime(mime)).toBe(false)
    }
  })

  it("locks the 15 MiB per-source boundary and structural resource policy", () => {
    expect(SERVICE_MEDIA_MAX_SOURCE_BYTES).toBe(15 * 1024 * 1024)
    expect(SERVICE_MEDIA_RESOURCE_POLICY).toMatchObject({
      rejectAnimated: true,
      rejectMultiFrame: true,
      maxEdgePx: SERVICE_MEDIA_MAX_EDGE_PX,
      maxDecodedPixels: SERVICE_MEDIA_MAX_DECODED_PIXELS,
      boundedDecoderRequired: true,
    })
    expect(SERVICE_MEDIA_MAX_EDGE_PX).toBe(4096)
    expect(SERVICE_MEDIA_MAX_DECODED_PIXELS).toBe(20_000_000)
  })

  it("does not treat extension hints as authoritative MIME allowlist entries", () => {
    expect(isServiceMediaAllowedDeclaredMime(".png")).toBe(false)
    expect(isServiceMediaAllowedDeclaredMime("png")).toBe(false)
    expect(isServiceMediaAllowedDeclaredMime("image/x-png")).toBe(false)
  })
})

describe("service media active quota", () => {
  it("enforces ten active references and 150 MiB active-source ceiling", () => {
    expect(SERVICE_MEDIA_MAX_ACTIVE_REFERENCES).toBe(10)
    expect(SERVICE_MEDIA_MAX_ACTIVE_SOURCE_BYTES).toBe(150 * 1024 * 1024)

    const bindings = Array.from({ length: 10 }, (_, index) =>
      quotaBinding(
        `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        15 * 1024 * 1024
      )
    )
    const evaluation = evaluateServiceMediaActiveQuota(bindings)
    expect(evaluation).toMatchObject({
      activeReferenceCount: 10,
      activeSourceBytes: 150 * 1024 * 1024,
      maxReferences: 10,
      maxSourceBytes: 150 * 1024 * 1024,
    })
  })

  it("rejects reference-count and byte-quota additions fail-closed", () => {
    const full = Array.from({ length: 10 }, (_, index) =>
      quotaBinding(
        `20000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        1024
      )
    )
    expect(
      validateServiceMediaQuotaAddition({
        currentBindings: full,
        nextUploadId: "30000000-0000-4000-8000-000000000001",
        nextSourceBytes: 1024,
      })
    ).toMatchObject({ ok: false, code: "REFERENCE_QUOTA_EXCEEDED" })

    const nearLimit = [
      quotaBinding("30000000-0000-4000-8000-000000000002", 149 * 1024 * 1024),
    ]
    expect(
      validateServiceMediaQuotaAddition({
        currentBindings: nearLimit,
        nextUploadId: "30000000-0000-4000-8000-000000000003",
        nextSourceBytes: 2 * 1024 * 1024,
      })
    ).toMatchObject({ ok: false, code: "SOURCE_BYTE_QUOTA_EXCEEDED" })
  })

  it("rejects duplicate active references and invalid source byte sizes", () => {
    const existing = [quotaBinding("40000000-0000-4000-8000-000000000004", 512)]
    expect(
      validateServiceMediaQuotaAddition({
        currentBindings: existing,
        nextUploadId: "40000000-0000-4000-8000-000000000004",
        nextSourceBytes: 512,
      })
    ).toMatchObject({ ok: false, code: "DUPLICATE_ACTIVE_REFERENCE" })
    expect(
      validateServiceMediaQuotaAddition({
        currentBindings: [],
        nextUploadId: "40000000-0000-4000-8000-000000000005",
        nextSourceBytes: 0,
      })
    ).toMatchObject({ ok: false, code: "QUOTA_SOURCE_BYTES_INVALID" })
  })
})

describe("service media approved policy composition", () => {
  it("keeps the approved definition valid while runtime remains inactive", () => {
    const approved = getApprovedUploadPurposePolicy("service_media")
    expect(approved).not.toBeNull()
    expect(isApprovedUploadPurposePolicy(approved)).toBe(true)
    expect(approved?.runtimeEnabled).toBe(false)
    expect(approved?.maxSizeBytes).toBe(SERVICE_MEDIA_MAX_SOURCE_BYTES)
    expect(approved?.maxActiveCount).toBe(SERVICE_MEDIA_MAX_ACTIVE_REFERENCES)
    expect(getUploadPurposePolicy("service_media")).toBeNull()
    expect(RUNTIME_ENABLED_UPLOAD_PURPOSES).toEqual([])
    expect(createRuntimeEnabledPurposePolicy("service_media")).toMatchObject({
      purpose: "service_media",
      runtimeEnabled: true,
    })
    expect(createRuntimeEnabledRetentionPolicy("service_media")).not.toBeNull()
    expect(
      getApprovedUploadEvidenceRetentionPolicy("service_media")
    ).not.toBeNull()
  })

  it("locks the exact four-SAFE decision order", () => {
    const approved = getApprovedUploadPurposePolicy("service_media")
    expect(SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER).toEqual([
      "MALWARE_SCAN",
      "MEDIA_INTEGRITY",
      "IMAGE_SAFETY",
      "CONTENT_MODERATION",
    ])
    expect(approved?.requiredDecisions.map((item) => item.decisionType)).toEqual(
      SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER
    )
    expect(hasExactServiceMediaGovernanceDecisionOrder(approved)).toBe(true)
    if (!approved) throw new Error("Expected approved service-media policy")
    const { policyDigest: ignoredDigest, ...facts } = approved
    void ignoredDigest
    const swappedFacts = Object.freeze({
      ...facts,
      requiredDecisions: Object.freeze([
        facts.requiredDecisions[0]!,
        facts.requiredDecisions[2]!,
        facts.requiredDecisions[1]!,
        facts.requiredDecisions[3]!,
      ]),
    })
    const swapped = Object.freeze({
      ...swappedFacts,
      policyDigest: recomputeUploadPurposePolicyDigest(swappedFacts),
    })
    expect(isApprovedUploadPurposePolicy(swapped)).toBe(true)
    expect(hasExactServiceMediaGovernanceDecisionOrder(swapped)).toBe(false)
  })

  it("locks event-relative byte retention while evidence retention stays inactive", () => {
    const retention = getApprovedUploadRetentionPolicy("service_media")
    expect(isApprovedUploadRetentionPolicy(retention)).toBe(true)
    expect(retention).toMatchObject({
      intentExpiryMs: 24 * 60 * 60 * 1000,
      clockOriginForIntent: "INTENT_CREATED",
      detachedCleanPurgeDelayMs: 30 * 24 * 60 * 60 * 1000,
      clockOriginForDetachedClean: "LAST_REFERENCE_DETACHED",
      rejectedQuarantinePurgeDelayMs: 30 * 24 * 60 * 60 * 1000,
      clockOriginForRejected: "REJECTION_OR_QUARANTINE",
      holdBehavior: "BLOCK_DELETION",
    })
    expect(getUploadRetentionPolicy("service_media")).toBeNull()
    expect(UPLOAD_EVIDENCE_RETENTION_ACTIVE).toBe(false)
    const evidence = getApprovedUploadEvidenceRetentionPolicy("service_media")
    expect(isExactUploadEvidenceRetentionPolicy(evidence)).toBe(true)
    expect(evidence?.evidencePurgeAfter).toBeNull()
  })
})

describe("authoritative source bytes", () => {
  it("prefers source manifest bytes over declared metadata", () => {
    const upload = {
      sourceManifest: { actualSizeBytes: 2048 },
      authoritativeMetadata: { actualSizeBytes: 1024 },
    } as UploadRecord
    expect(authoritativeSourceBytesForUpload(upload)).toBe(2048)
  })

  it("normalizes bounded alt text and rejects overflow", () => {
    expect(normalizeServiceMediaAltText("  Studio cover  ")).toBe(
      "Studio cover"
    )
    expect(normalizeServiceMediaAltText("")).toBeNull()
    expect(() => normalizeServiceMediaAltText("x".repeat(201))).toThrow(
      /maximum length/u
    )
  })
})

describe("P3.2B production image policy tuples", () => {
  it("keeps frozen production engine tuples distinct from TEST_FAKE digests", () => {
    expect(SERVICE_MEDIA_PRODUCTION_INTEGRITY_ENGINE.engineAuthorityClass).toBe(
      "PRODUCTION"
    )
    expect(SERVICE_MEDIA_PRODUCTION_DERIVATIVES_ENGINE.policyId).toBe(
      "service-media-derivatives-v1"
    )
    expect(SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST).toMatch(/^[a-f0-9]{64}$/u)
    expect(SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST).toMatch(/^[a-f0-9]{64}$/u)
    const productionThumb = productionServiceMediaTransformParametersDigest(
      "THUMBNAIL",
      "d".repeat(64)
    )
    expect(productionThumb).not.toBe(
      SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS.THUMBNAIL
    )
  })
})
