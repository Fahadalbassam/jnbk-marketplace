import {
  canonicalDigest,
  digestDerivativeTransformPolicy,
  digestInspectionDecoderPolicy,
  digestUploadPurposePolicy,
  UPLOAD_DIGEST_DOMAINS,
} from "@/lib/uploads/canonical"
import integrityPolicyJson from "@/lib/uploads/policies/service-media-integrity-v1.json"
import derivativePolicyJson from "@/lib/uploads/policies/service-media-derivatives-v1.json"
import {
  UPLOAD_DECISION_TYPES,
  UPLOAD_OBJECT_RELATIONSHIPS,
  UPLOAD_PARENT_TYPES,
  UPLOAD_PURPOSES,
  UPLOAD_TARGET_ROLES,
  UPLOAD_TARGET_VARIANTS,
  type UploadDecisionType,
  type UploadExposureClass,
  type UploadObjectRelationship,
  type UploadParentType,
  type UploadPurpose,
  type UploadRecord,
  type UploadTargetRole,
  type UploadTargetVariant,
} from "@/lib/uploads/contracts"

/** Locked Service media V1 product constants (owner decision lock v1). */
export const SERVICE_MEDIA_POLICY_VERSION = "service-media-policy-v1" as const
export const SERVICE_MEDIA_GOVERNANCE_POLICY_VERSION =
  "service-media-governance-v1" as const
export const SERVICE_MEDIA_DERIVATIVE_POLICY_ID =
  "service-media-derivatives-v1" as const
export const SERVICE_MEDIA_INTEGRITY_POLICY_ID =
  "service-media-integrity-v1" as const
export const SERVICE_MEDIA_INTEGRITY_POLICY_VERSION = "v1" as const
export const SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION = "v1" as const
export const SERVICE_MEDIA_IMAGE_ENGINE_CONTRACT_VERSION =
  "service-media-image-engine-contract-v1" as const

/** Exact approval order; no other governance dimension may satisfy a slot. */
export const SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER = Object.freeze([
  "MALWARE_SCAN",
  "MEDIA_INTEGRITY",
  "IMAGE_SAFETY",
  "CONTENT_MODERATION",
] as const satisfies readonly UploadDecisionType[])

export const SERVICE_MEDIA_PRODUCTION_INTEGRITY_ENGINE = Object.freeze({
  engineAuthorityClass: "PRODUCTION" as const,
  engineCode: "service-media-sharp-inspection-v1",
  engineContractVersion: SERVICE_MEDIA_IMAGE_ENGINE_CONTRACT_VERSION,
  policyId: SERVICE_MEDIA_INTEGRITY_POLICY_ID,
  policyVersion: SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
})

export const SERVICE_MEDIA_PRODUCTION_DERIVATIVES_ENGINE = Object.freeze({
  engineAuthorityClass: "PRODUCTION" as const,
  engineCode: "service-media-sharp-derivatives-v1",
  engineContractVersion: SERVICE_MEDIA_IMAGE_ENGINE_CONTRACT_VERSION,
  policyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  policyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
})

export const SERVICE_MEDIA_INTEGRITY_POLICY_DOCUMENT = Object.freeze(
  integrityPolicyJson
)
export const SERVICE_MEDIA_DERIVATIVE_POLICY_DOCUMENT = Object.freeze(
  derivativePolicyJson
)

export const SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST =
  digestInspectionDecoderPolicy(SERVICE_MEDIA_INTEGRITY_POLICY_DOCUMENT)
export const SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST =
  digestDerivativeTransformPolicy(SERVICE_MEDIA_DERIVATIVE_POLICY_DOCUMENT)

function fakeTransformParametersDigest(
  variant: "THUMBNAIL" | "PREVIEW" | "PRIMARY",
  targetMaximumWidth: 480 | 960 | 1600
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.TRANSFORM_PARAMETERS, 1, {
    authorityClass: "TEST_FAKE",
    contractVersion: "service-media-test-fake-transform-v1",
    variant,
    targetMaximumWidth,
    outputFormat: "image/webp",
  })
}

/** P3.2A fake-only transform identities; these are not real encoder proof. */
export const SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS = Object.freeze({
  THUMBNAIL: fakeTransformParametersDigest("THUMBNAIL", 480),
  PREVIEW: fakeTransformParametersDigest("PREVIEW", 960),
  PRIMARY: fakeTransformParametersDigest("PRIMARY", 1600),
})

export const SERVICE_MEDIA_MAX_SOURCE_BYTES = 15 * 1024 * 1024
export const SERVICE_MEDIA_MAX_ACTIVE_SOURCE_BYTES = 150 * 1024 * 1024
export const SERVICE_MEDIA_MAX_ACTIVE_REFERENCES = 10
export const SERVICE_MEDIA_MAX_EDGE_PX = 4096
export const SERVICE_MEDIA_MAX_DECODED_PIXELS = 20_000_000
export const SERVICE_MEDIA_MAX_ALT_TEXT_CHARS = 200

export const SERVICE_MEDIA_ALLOWED_DETECTED_MIME_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
] as const)

export const SERVICE_MEDIA_ALLOWED_DECLARED_MIME_TYPES = Object.freeze([
  ...SERVICE_MEDIA_ALLOWED_DETECTED_MIME_TYPES,
] as const)

export const SERVICE_MEDIA_ALLOWED_FILENAME_EXTENSIONS = Object.freeze([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
] as const)

/** Declarative only until P3.2 performs a trusted, resource-bounded decode. */
export const SERVICE_MEDIA_RESOURCE_POLICY = Object.freeze({
  rejectAnimated: true,
  rejectMultiFrame: true,
  maxEdgePx: SERVICE_MEDIA_MAX_EDGE_PX,
  maxDecodedPixels: SERVICE_MEDIA_MAX_DECODED_PIXELS,
  boundedDecoderRequired: true,
} as const)

export type ServiceMediaResourcePolicy = typeof SERVICE_MEDIA_RESOURCE_POLICY

export function productionServiceMediaTransformParametersDigest(
  variant: UploadTargetVariant,
  decoderFingerprintDigest: string
): string {
  if (!/^[0-9a-f]{64}$/u.test(decoderFingerprintDigest)) {
    throw new TypeError("Invalid decoder fingerprint digest")
  }
  const slotWidth =
    variant === "THUMBNAIL" ? 480 : variant === "PREVIEW" ? 960 : 1600
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.TRANSFORM_PARAMETERS, 2, {
    authorityClass: "PRODUCTION",
    contractVersion: SERVICE_MEDIA_IMAGE_ENGINE_CONTRACT_VERSION,
    policyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    policyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
    policyDigest: SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
    decoderFingerprintDigest,
    variant,
    targetMaximumWidth: slotWidth,
    outputFormat: "image/webp",
  })
}

export function serviceMediaTransformParametersDigest(
  variant: UploadTargetVariant,
  options?: Readonly<{ authorityClass?: "TEST_FAKE" | "PRODUCTION"; decoderFingerprintDigest?: string }>
): string {
  if (options?.authorityClass === "PRODUCTION") {
    if (!options.decoderFingerprintDigest) {
      throw new TypeError("Production transform digest requires fingerprint")
    }
    return productionServiceMediaTransformParametersDigest(
      variant,
      options.decoderFingerprintDigest
    )
  }
  if (variant === "THUMBNAIL") {
    return SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS.THUMBNAIL
  }
  if (variant === "PREVIEW") {
    return SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS.PREVIEW
  }
  if (variant === "PRIMARY") {
    return SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS.PRIMARY
  }
  throw new TypeError("Unknown service media variant")
}

export function isServiceMediaAllowedDeclaredMime(
  value: string
): value is (typeof SERVICE_MEDIA_ALLOWED_DECLARED_MIME_TYPES)[number] {
  return (
    SERVICE_MEDIA_ALLOWED_DECLARED_MIME_TYPES as readonly string[]
  ).includes(value)
}

export function isServiceMediaAllowedDetectedMime(
  value: string
): value is (typeof SERVICE_MEDIA_ALLOWED_DETECTED_MIME_TYPES)[number] {
  return (
    SERVICE_MEDIA_ALLOWED_DETECTED_MIME_TYPES as readonly string[]
  ).includes(value)
}

export function normalizeServiceMediaAltText(
  value: string | null | undefined
): string | null {
  if (value === null || value === undefined) return null
  const normalized = value.normalize("NFC").trim()
  if (normalized.length === 0) return null
  if ([...normalized].length > SERVICE_MEDIA_MAX_ALT_TEXT_CHARS) {
    throw new TypeError("Service media alt text exceeds maximum length")
  }
  return normalized
}

export type ServiceMediaQuotaBinding = Readonly<{
  uploadId: string
  sourceBytes: number
}>

export type ServiceMediaQuotaEvaluation = Readonly<{
  activeReferenceCount: number
  activeSourceBytes: number
  maxReferences: number
  maxSourceBytes: number
}>

export function evaluateServiceMediaActiveQuota(
  bindings: readonly ServiceMediaQuotaBinding[]
): ServiceMediaQuotaEvaluation {
  const activeSourceBytes = bindings.reduce(
    (total, binding) => total + binding.sourceBytes,
    0
  )
  return Object.freeze({
    activeReferenceCount: bindings.length,
    activeSourceBytes,
    maxReferences: SERVICE_MEDIA_MAX_ACTIVE_REFERENCES,
    maxSourceBytes: SERVICE_MEDIA_MAX_ACTIVE_SOURCE_BYTES,
  })
}

export function validateServiceMediaQuotaAddition(
  input: Readonly<{
    currentBindings: readonly ServiceMediaQuotaBinding[]
    nextUploadId: string
    nextSourceBytes: number
  }>
):
  | Readonly<{ ok: true; value: ServiceMediaQuotaEvaluation }>
  | Readonly<{ ok: false; code: string }> {
  if (
    !Number.isSafeInteger(input.nextSourceBytes) ||
    input.nextSourceBytes < 1 ||
    input.nextSourceBytes > SERVICE_MEDIA_MAX_SOURCE_BYTES
  ) {
    return Object.freeze({ ok: false, code: "QUOTA_SOURCE_BYTES_INVALID" })
  }
  if (
    input.currentBindings.some(
      (binding) => binding.uploadId === input.nextUploadId
    )
  ) {
    return Object.freeze({ ok: false, code: "DUPLICATE_ACTIVE_REFERENCE" })
  }
  const next = evaluateServiceMediaActiveQuota([
    ...input.currentBindings,
    Object.freeze({
      uploadId: input.nextUploadId,
      sourceBytes: input.nextSourceBytes,
    }),
  ])
  if (next.activeReferenceCount > SERVICE_MEDIA_MAX_ACTIVE_REFERENCES) {
    return Object.freeze({ ok: false, code: "REFERENCE_QUOTA_EXCEEDED" })
  }
  if (next.activeSourceBytes > SERVICE_MEDIA_MAX_ACTIVE_SOURCE_BYTES) {
    return Object.freeze({ ok: false, code: "SOURCE_BYTE_QUOTA_EXCEEDED" })
  }
  return Object.freeze({ ok: true, value: next })
}

export function authoritativeSourceBytesForUpload(
  upload: UploadRecord
): number | null {
  const bytes = upload.sourceManifest?.actualSizeBytes ?? null
  return Number.isSafeInteger(bytes) && bytes !== null && bytes > 0
    ? bytes
    : null
}

export type UploadDecisionRequirement = Readonly<{
  decisionType: UploadDecisionType
  policyId: string
  policyVersion: string
}>

export type UploadTargetRule = Readonly<{
  role: UploadTargetRole
  variants: readonly UploadTargetVariant[]
  relationships: readonly UploadObjectRelationship[]
  detectedMimeTypes: readonly string[]
  transformPolicyId: string
  transformPolicyVersion: string
  transformParametersDigests: readonly (string | null)[]
  bindingPolicyId: string
  bindingPolicyVersion: string
  required: boolean
}>

export type UploadPurposePolicy = Readonly<{
  purpose: UploadPurpose
  runtimeEnabled: boolean
  policyVersion: string
  policyDigest: string
  exposureClass: UploadExposureClass
  maximumExposure: UploadExposureClass
  allowedParentTypes: readonly UploadParentType[]
  allowedDeclaredMimeTypes: readonly string[]
  maxSizeBytes: number
  maxActiveCount: number
  intentTtlMs: number
  deliveryAuthorizationTtlMs: number
  governancePolicyVersion: string
  requiredDecisions: readonly UploadDecisionRequirement[]
  targetRules: readonly UploadTargetRule[]
  retentionPolicyVersion: string
  retentionClass: string
}>

export const UPLOAD_PURPOSE_MAX_EXPOSURE = Object.freeze({
  avatar: "public-derivative",
  listing_media: "public-derivative",
  service_media: "public-derivative",
  message_attachment: "private",
  client_brief_attachment: "private",
  reference_document: "private",
  service_delivery: "private",
  report_evidence: "restricted",
  identity_evidence: "restricted",
  provider_credential_evidence: "restricted",
} as const satisfies Readonly<Record<UploadPurpose, UploadExposureClass>>)

const SERVICE_MEDIA_RETENTION_POLICY_VERSION = "service-media-byte-retention-v1"
const SERVICE_MEDIA_RETENTION_CLASS = "service-media-byte-v1"
const SERVICE_MEDIA_INTENT_TTL_MS = 24 * 60 * 60 * 1000

function buildServiceMediaPurposePolicyFacts(
  runtimeEnabled: boolean
): Omit<UploadPurposePolicy, "policyDigest"> {
  return Object.freeze({
    purpose: "service_media" as const,
    runtimeEnabled,
    policyVersion: SERVICE_MEDIA_POLICY_VERSION,
    exposureClass: "public-derivative" as const,
    maximumExposure: "public-derivative" as const,
    allowedParentTypes: Object.freeze(["service_gig"] as const),
    allowedDeclaredMimeTypes: SERVICE_MEDIA_ALLOWED_DECLARED_MIME_TYPES,
    maxSizeBytes: SERVICE_MEDIA_MAX_SOURCE_BYTES,
    maxActiveCount: SERVICE_MEDIA_MAX_ACTIVE_REFERENCES,
    intentTtlMs: SERVICE_MEDIA_INTENT_TTL_MS,
    deliveryAuthorizationTtlMs: 60_000,
    governancePolicyVersion: SERVICE_MEDIA_GOVERNANCE_POLICY_VERSION,
    requiredDecisions: Object.freeze([
      Object.freeze({
        decisionType: SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER[0],
        policyId: "service-media-malware-v1",
        policyVersion: "v1",
      }),
      Object.freeze({
        decisionType: SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER[1],
        policyId: "service-media-integrity-v1",
        policyVersion: "v1",
      }),
      Object.freeze({
        decisionType: SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER[2],
        policyId: "service-media-image-safety-v1",
        policyVersion: "v1",
      }),
      Object.freeze({
        decisionType: SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER[3],
        policyId: "service-media-moderation-v1",
        policyVersion: "v1",
      }),
    ]),
    targetRules: Object.freeze([
      Object.freeze({
        role: "PUBLIC_DERIVATIVE" as const,
        variants: Object.freeze(["THUMBNAIL", "PREVIEW", "PRIMARY"] as const),
        relationships: Object.freeze([
          "THUMBNAIL_DERIVATIVE",
          "SANITIZED_DERIVATIVE",
        ] as const),
        detectedMimeTypes: Object.freeze(["image/webp"] as const),
        transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
        transformPolicyVersion: "v1",
        transformParametersDigests: Object.freeze([
          SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS.THUMBNAIL,
          SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS.PREVIEW,
          SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS.PRIMARY,
        ] as const),
        bindingPolicyId: "service-media-derivative-bind-v1",
        bindingPolicyVersion: "v1",
        required: true,
      }),
    ]),
    retentionPolicyVersion: SERVICE_MEDIA_RETENTION_POLICY_VERSION,
    retentionClass: SERVICE_MEDIA_RETENTION_CLASS,
  })
}

const APPROVED_SERVICE_MEDIA_PURPOSE_POLICY: UploadPurposePolicy =
  Object.freeze({
    ...buildServiceMediaPurposePolicyFacts(false),
    policyDigest: recomputeUploadPurposePolicyDigest(
      buildServiceMediaPurposePolicyFacts(false)
    ),
  })

/** Approved definitions remain inactive until explicitly runtime-enabled. */
const APPROVED_PURPOSE_POLICIES: Readonly<
  Partial<Record<UploadPurpose, UploadPurposePolicy>>
> = Object.freeze({
  service_media: APPROVED_SERVICE_MEDIA_PURPOSE_POLICY,
})

/** Runtime-active policies; empty in P3.1 production composition. */
const PURPOSE_POLICIES: Readonly<
  Partial<Record<UploadPurpose, UploadPurposePolicy>>
> = Object.freeze({})

export const RUNTIME_ENABLED_UPLOAD_PURPOSES = Object.freeze(
  []
) satisfies readonly UploadPurpose[]

export function isDefinedUploadPurpose(value: unknown): value is UploadPurpose {
  return (
    typeof value === "string" &&
    (UPLOAD_PURPOSES as readonly string[]).includes(value)
  )
}

export function getUploadPurposeMaximumExposure(
  purpose: UploadPurpose
): UploadExposureClass {
  return UPLOAD_PURPOSE_MAX_EXPOSURE[purpose]
}

export function getUploadPurposePolicy(
  purpose: UploadPurpose
): UploadPurposePolicy | null {
  return PURPOSE_POLICIES[purpose] ?? null
}

export function getApprovedUploadPurposePolicy(
  purpose: UploadPurpose
): UploadPurposePolicy | null {
  return APPROVED_PURPOSE_POLICIES[purpose] ?? null
}

export function createRuntimeEnabledPurposePolicy(
  purpose: UploadPurpose
): UploadPurposePolicy | null {
  const approved = getApprovedUploadPurposePolicy(purpose)
  if (!approved || !isApprovedUploadPurposePolicy(approved)) return null
  const { policyDigest: ignoredPolicyDigest, ...approvedFacts } = approved
  void ignoredPolicyDigest
  const facts = Object.freeze({
    ...approvedFacts,
    runtimeEnabled: true,
    policyDigest: recomputeUploadPurposePolicyDigest({
      ...approvedFacts,
      runtimeEnabled: true,
    }),
  })
  return isExactUploadPurposePolicy(facts) ? facts : null
}

const EXPOSURE_RANK: Readonly<Record<UploadExposureClass, number>> =
  Object.freeze({
    "public-derivative": 0,
    private: 1,
    restricted: 2,
  })

function hasExactDataKeys(value: object, expected: readonly string[]): boolean {
  const descriptors = Object.getOwnPropertyDescriptors(value)
  return (
    Object.getOwnPropertySymbols(value).length === 0 &&
    Object.keys(descriptors).sort().join("|") ===
      [...expected].sort().join("|") &&
    Object.values(descriptors).every(
      (descriptor) =>
        descriptor.enumerable &&
        "value" in descriptor &&
        descriptor.get === undefined &&
        descriptor.set === undefined
    )
  )
}

export function isUploadExposureAllowedForPurpose(
  purpose: UploadPurpose,
  exposureClass: UploadExposureClass
): boolean {
  return (
    EXPOSURE_RANK[exposureClass] >=
    EXPOSURE_RANK[UPLOAD_PURPOSE_MAX_EXPOSURE[purpose]]
  )
}

export function recomputeUploadPurposePolicyDigest(
  policy: Omit<UploadPurposePolicy, "policyDigest">
): string {
  return digestUploadPurposePolicy(policy)
}

function validateUploadPurposePolicyShape(
  policy: UploadPurposePolicy,
  requireRuntimeEnabled: boolean
): boolean {
  try {
    if (
      !policy ||
      Object.getPrototypeOf(policy) !== Object.prototype ||
      !hasExactDataKeys(policy, [
        "purpose",
        "runtimeEnabled",
        "policyVersion",
        "policyDigest",
        "exposureClass",
        "maximumExposure",
        "allowedParentTypes",
        "allowedDeclaredMimeTypes",
        "maxSizeBytes",
        "maxActiveCount",
        "intentTtlMs",
        "deliveryAuthorizationTtlMs",
        "governancePolicyVersion",
        "requiredDecisions",
        "targetRules",
        "retentionPolicyVersion",
        "retentionClass",
      ]) ||
      !isDefinedUploadPurpose(policy.purpose) ||
      (requireRuntimeEnabled
        ? policy.runtimeEnabled !== true
        : typeof policy.runtimeEnabled !== "boolean") ||
      policy.maximumExposure !== UPLOAD_PURPOSE_MAX_EXPOSURE[policy.purpose] ||
      !isUploadExposureAllowedForPurpose(
        policy.purpose,
        policy.exposureClass
      ) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(policy.policyVersion) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(
        policy.governancePolicyVersion
      ) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(
        policy.retentionPolicyVersion
      ) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(policy.retentionClass) ||
      !Number.isSafeInteger(policy.maxSizeBytes) ||
      policy.maxSizeBytes < 1 ||
      !Number.isSafeInteger(policy.maxActiveCount) ||
      policy.maxActiveCount < 1 ||
      !Number.isSafeInteger(policy.intentTtlMs) ||
      policy.intentTtlMs < 1 ||
      !Number.isSafeInteger(policy.deliveryAuthorizationTtlMs) ||
      policy.deliveryAuthorizationTtlMs < 1 ||
      policy.deliveryAuthorizationTtlMs > 60_000 ||
      !Array.isArray(policy.allowedParentTypes) ||
      policy.allowedParentTypes.length === 0 ||
      new Set(policy.allowedParentTypes).size !==
        policy.allowedParentTypes.length ||
      policy.allowedParentTypes.some(
        (value) => !UPLOAD_PARENT_TYPES.includes(value)
      ) ||
      !Array.isArray(policy.allowedDeclaredMimeTypes) ||
      policy.allowedDeclaredMimeTypes.length === 0 ||
      new Set(policy.allowedDeclaredMimeTypes).size !==
        policy.allowedDeclaredMimeTypes.length ||
      policy.allowedDeclaredMimeTypes.some(
        (value) =>
          typeof value !== "string" ||
          !/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u.test(
            value
          )
      ) ||
      !Array.isArray(policy.requiredDecisions) ||
      policy.requiredDecisions.length === 0 ||
      new Set(policy.requiredDecisions.map((item) => item.decisionType))
        .size !== policy.requiredDecisions.length ||
      policy.requiredDecisions.some(
        (item) =>
          Object.getPrototypeOf(item) !== Object.prototype ||
          !hasExactDataKeys(item, [
            "decisionType",
            "policyId",
            "policyVersion",
          ]) ||
          !UPLOAD_DECISION_TYPES.includes(item.decisionType) ||
          !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(item.policyId) ||
          !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(item.policyVersion)
      ) ||
      !Array.isArray(policy.targetRules) ||
      policy.targetRules.length === 0 ||
      new Set(policy.targetRules.map((item) => item.role)).size !==
        policy.targetRules.length ||
      policy.targetRules.some(
        (item) =>
          Object.getPrototypeOf(item) !== Object.prototype ||
          !hasExactDataKeys(item, [
            "role",
            "variants",
            "relationships",
            "detectedMimeTypes",
            "transformPolicyId",
            "transformPolicyVersion",
            "transformParametersDigests",
            "bindingPolicyId",
            "bindingPolicyVersion",
            "required",
          ]) ||
          !UPLOAD_TARGET_ROLES.includes(item.role) ||
          typeof item.required !== "boolean" ||
          !Array.isArray(item.variants) ||
          item.variants.length === 0 ||
          new Set(item.variants).size !== item.variants.length ||
          item.variants.some(
            (value: (typeof UPLOAD_TARGET_VARIANTS)[number]) =>
              !UPLOAD_TARGET_VARIANTS.includes(value)
          ) ||
          !Array.isArray(item.relationships) ||
          item.relationships.length === 0 ||
          new Set(item.relationships).size !== item.relationships.length ||
          item.relationships.some(
            (value: (typeof UPLOAD_OBJECT_RELATIONSHIPS)[number]) =>
              !UPLOAD_OBJECT_RELATIONSHIPS.includes(value)
          ) ||
          !Array.isArray(item.detectedMimeTypes) ||
          item.detectedMimeTypes.length === 0 ||
          new Set(item.detectedMimeTypes).size !==
            item.detectedMimeTypes.length ||
          item.detectedMimeTypes.some(
            (value: string) =>
              typeof value !== "string" ||
              !/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u.test(
                value
              )
          ) ||
          !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(
            item.transformPolicyId
          ) ||
          !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(
            item.transformPolicyVersion
          ) ||
          !Array.isArray(item.transformParametersDigests) ||
          item.transformParametersDigests.length === 0 ||
          new Set(item.transformParametersDigests).size !==
            item.transformParametersDigests.length ||
          item.transformParametersDigests.some(
            (value: string | null) =>
              value !== null && !/^[0-9a-f]{64}$/u.test(String(value))
          ) ||
          !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(
            item.bindingPolicyId
          ) ||
          !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(
            item.bindingPolicyVersion
          )
      ) ||
      (policy.exposureClass !== "public-derivative" &&
        policy.targetRules.some((item) => item.role === "PUBLIC_DERIVATIVE"))
    ) {
      return false
    }
    const { policyDigest, ...facts } = policy
    return policyDigest === recomputeUploadPurposePolicyDigest(facts)
  } catch {
    return false
  }
}

export function isApprovedUploadPurposePolicy(
  policy: UploadPurposePolicy | null | undefined
): policy is UploadPurposePolicy {
  return validateUploadPurposePolicyShape(policy as UploadPurposePolicy, false)
}

export function hasExactServiceMediaGovernanceDecisionOrder(
  policy: UploadPurposePolicy | null | undefined
): policy is UploadPurposePolicy {
  return (
    isApprovedUploadPurposePolicy(policy) &&
    policy.purpose === "service_media" &&
    policy.governancePolicyVersion ===
      SERVICE_MEDIA_GOVERNANCE_POLICY_VERSION &&
    policy.requiredDecisions.length ===
      SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.length &&
    policy.requiredDecisions.every(
      (requirement, index) =>
        requirement.decisionType ===
        SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER[index]
    )
  )
}

export function isExactUploadPurposePolicy(
  policy: UploadPurposePolicy | null | undefined
): policy is UploadPurposePolicy {
  return validateUploadPurposePolicyShape(policy as UploadPurposePolicy, true)
}
