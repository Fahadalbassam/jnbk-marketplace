import {
  analyzeServiceGigContent,
  type ServiceGigContentValidationOptions,
} from "@/lib/domain/services/gigs/content-validation"
import {
  cloneAndDeepFreeze,
  isPlainRecord,
} from "@/lib/domain/services/gigs/immutability"
import {
  SERVICE_GIG_MAX_ISSUES,
  issue,
  type ServiceGigValidationIssue,
} from "@/lib/domain/services/gigs/issues"
import { validateGovernedServiceMediaReferences } from "@/lib/domain/services/gigs/media-validation"
import { isReleaseAuthorized } from "@/lib/domain/services/gigs/release-reference"
import type {
  GovernedServiceMediaReference,
  ResolvedServiceGigValidationContext,
  ServiceGigBeneficiaryPublicationReadyState,
  ServiceGigReadinessBlockingCode,
  ServiceGigReadinessResult,
} from "@/lib/domain/services/gigs/types"

export type ServiceGigReadinessInput = Readonly<{
  content: unknown
  context: ResolvedServiceGigValidationContext | null
  pricingPolicy: ServiceGigContentValidationOptions["pricingPolicy"]
  contactPolicy: ServiceGigContentValidationOptions["contactPolicy"]
  governedMediaReferences?: unknown
  governedMediaEvidence: "resolved" | "unresolved" | "not-required"
  providerEligibility: "ALLOWED" | "DENIED" | "UNKNOWN" | null
  beneficiaryPublicationReady: ServiceGigBeneficiaryPublicationReadyState | null
  retentionPolicyVersion: string | null
  pricingScope?: ServiceGigContentValidationOptions["pricingScope"]
}>

function addBlockingCode(
  codes: ServiceGigReadinessBlockingCode[],
  code: ServiceGigReadinessBlockingCode
): void {
  if (!codes.includes(code)) codes.push(code)
}

function classifyValidationIssues(
  issues: readonly ServiceGigValidationIssue[],
  codes: ServiceGigReadinessBlockingCode[]
): void {
  for (const current of issues) {
    switch (current.code) {
      case "PRICING_POLICY_UNAVAILABLE":
        addBlockingCode(codes, "PRICING_POLICY_UNAVAILABLE")
        break
      case "CONTACT_POLICY_UNAVAILABLE":
        addBlockingCode(codes, "CONTACT_POLICY_UNAVAILABLE")
        break
      case "BRIEF_CONTEXT_UNAVAILABLE":
        addBlockingCode(codes, "BRIEF_CONTEXT_UNAVAILABLE")
        break
      case "MEDIA_REFERENCE_INVALID":
        addBlockingCode(codes, "MEDIA_REFERENCE_INVALID")
        break
      case "MEDIA_EVIDENCE_UNAVAILABLE":
        addBlockingCode(codes, "MEDIA_EVIDENCE_UNAVAILABLE")
        break
      case "RELEASE_NOT_AUTHORIZED":
        addBlockingCode(codes, "RELEASE_NOT_AUTHORIZED")
        break
      default:
        addBlockingCode(codes, "INVALID_CONTENT")
    }
  }
}

export function evaluateServiceGigReadiness(
  input: ServiceGigReadinessInput
): ServiceGigReadinessResult {
  const blockingCodes: ServiceGigReadinessBlockingCode[] = []
  const issues: ServiceGigValidationIssue[] = []
  const context = input.context

  if (context === null) {
    addBlockingCode(blockingCodes, "RELEASE_CONTEXT_UNAVAILABLE")
    issues.push(issue("RELEASE_CONTEXT_UNAVAILABLE", "$context"))
    return cloneAndDeepFreeze({
      ready: false,
      previewReady: false,
      blockingCodes,
      issues,
      policyVersions: { contact: null, pricing: null, retention: null },
      releaseRefs: [],
    })
  }

  const releaseRefs = [
    context.taxonomyRelease,
    context.gigSchemaRelease,
    ...(context.briefSchemaRelease === null
      ? []
      : [context.briefSchemaRelease]),
  ]
  for (const release of releaseRefs) {
    if (
      !isReleaseAuthorized(
        release,
        context.environment,
        context.releaseAccess
      ) ||
      (context.releaseUsage === "new-draft" && release.status === "deprecated")
    ) {
      addBlockingCode(blockingCodes, "RELEASE_NOT_AUTHORIZED")
      issues.push(
        issue("RELEASE_NOT_AUTHORIZED", "$context.releases", {
          releaseId: release.id,
        })
      )
    }
  }

  let mediaReferences: readonly GovernedServiceMediaReference[] = []
  const mediaEvidenceIsValid = [
    "resolved",
    "unresolved",
    "not-required",
  ].includes(input.governedMediaEvidence)
  if (!mediaEvidenceIsValid) {
    addBlockingCode(blockingCodes, "MEDIA_EVIDENCE_UNAVAILABLE")
    issues.push(issue("MEDIA_EVIDENCE_UNAVAILABLE", "mediaUploadIds"))
  }
  if (input.governedMediaReferences !== undefined) {
    const media = validateGovernedServiceMediaReferences(
      input.governedMediaReferences
    )
    if (!media.ok) {
      issues.push(...media.issues)
      addBlockingCode(blockingCodes, "MEDIA_REFERENCE_INVALID")
    } else {
      mediaReferences = media.value
    }
  }

  const contentAnalysis = analyzeServiceGigContent(
    input.content,
    context,
    {
      pricingPolicy: input.pricingPolicy,
      contactPolicy: input.contactPolicy,
      governedMediaReferences: mediaReferences,
      pricingScope: input.pricingScope,
    }
  )
  const content = contentAnalysis.result
  if (!content.ok) {
    issues.push(...content.issues)
    classifyValidationIssues(content.issues, blockingCodes)
  }

  const expectedMediaIds = content.ok
    ? content.value.content.mediaUploadIds
    : isPlainRecord(input.content) &&
        Array.isArray(input.content.mediaUploadIds)
      ? input.content.mediaUploadIds
          .filter((value): value is string => typeof value === "string")
          .slice(0, 11)
      : []
  const resolvedIds = mediaReferences.map((reference) => reference.uploadId)
  if (
    resolvedIds.length !== expectedMediaIds.length ||
    resolvedIds.some((id, index) => id !== expectedMediaIds[index])
  ) {
    addBlockingCode(blockingCodes, "MEDIA_REFERENCE_INVALID")
    issues.push(issue("MEDIA_REFERENCE_INVALID", "mediaUploadIds"))
  }
  if (expectedMediaIds.length > 0) {
    if (input.governedMediaEvidence !== "resolved") {
      addBlockingCode(blockingCodes, "MEDIA_EVIDENCE_UNAVAILABLE")
      issues.push(issue("MEDIA_EVIDENCE_UNAVAILABLE", "mediaUploadIds"))
    }
  } else if (
    mediaEvidenceIsValid &&
    input.governedMediaEvidence !== "not-required"
  ) {
    addBlockingCode(blockingCodes, "MEDIA_EVIDENCE_UNAVAILABLE")
    issues.push(issue("MEDIA_EVIDENCE_UNAVAILABLE", "mediaUploadIds"))
  }

  if (input.providerEligibility !== "ALLOWED") {
    addBlockingCode(blockingCodes, "PROVIDER_ELIGIBILITY_UNAVAILABLE")
    issues.push(
      issue("PROVIDER_ELIGIBILITY_UNAVAILABLE", "$providerEligibility")
    )
  }
  if (
    input.retentionPolicyVersion === null ||
    context.retentionPolicyVersion === null ||
    input.retentionPolicyVersion !== context.retentionPolicyVersion
  ) {
    addBlockingCode(blockingCodes, "RETENTION_POLICY_UNAVAILABLE")
    issues.push(issue("RETENTION_POLICY_UNAVAILABLE", "$retentionPolicy"))
  }

  if (input.beneficiaryPublicationReady !== "READY") {
    if (input.beneficiaryPublicationReady === "NOT_READY") {
      addBlockingCode(blockingCodes, "SETTLEMENT_BENEFICIARY_REQUIRED")
      issues.push(
        issue("SETTLEMENT_BENEFICIARY_REQUIRED", "$beneficiaryPublicationReady")
      )
    } else {
      addBlockingCode(
        blockingCodes,
        "SETTLEMENT_BENEFICIARY_AUTHORITY_UNAVAILABLE"
      )
      issues.push(
        issue(
          "SETTLEMENT_BENEFICIARY_AUTHORITY_UNAVAILABLE",
          "$beneficiaryPublicationReady"
        )
      )
    }
  }

  return cloneAndDeepFreeze({
    ready: blockingCodes.length === 0,
    previewReady: contentAnalysis.previewReady,
    blockingCodes,
    issues: issues.slice(0, SERVICE_GIG_MAX_ISSUES),
    policyVersions: {
      contact: context.contactPolicyVersion,
      pricing: context.pricingPolicyVersion,
      retention: input.retentionPolicyVersion,
    },
    releaseRefs,
    ...(content.ok ? { normalizedContent: content.value.content } : {}),
  })
}
