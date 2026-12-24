import { serviceGigDraftContentSchema } from "@/lib/domain/services/gigs/command-schemas"
import {
  validateContactContent,
  type ContactContentPolicy,
  type ContactTextField,
} from "@/lib/domain/services/gigs/contact-policy"
import { collectProviderAuthoredText } from "@/lib/domain/services/gigs/content-text"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  issue,
  validationFailure,
  validationSuccess,
  type ServiceGigValidationIssue,
  type ServiceGigValidationResult,
} from "@/lib/domain/services/gigs/issues"
import { validateAndNormalizeMetadata } from "@/lib/domain/services/gigs/metadata-validation"
import {
  normalizeCanonicalIdentifier,
  normalizePlainText,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"
import { validateAndNormalizeCommercialContent } from "@/lib/domain/services/gigs/package-validation"
import type {
  PricingPolicy,
  PricingScope,
} from "@/lib/domain/services/gigs/money"
import { isReleaseAuthorized } from "@/lib/domain/services/gigs/release-reference"
import {
  validateBuyerRequirementTemplate,
  validateCategoryAndSkills,
  validateServiceType,
} from "@/lib/domain/services/gigs/selection-validation"
import type {
  CanonicalStoredServiceMoney,
  GovernedServiceMediaReference,
  ResolvedServiceGigValidationContext,
  ServiceGigDraftContent,
} from "@/lib/domain/services/gigs/types"

export type ServiceGigContentValidationOptions = Readonly<{
  pricingPolicy: PricingPolicy | null
  contactPolicy: ContactContentPolicy | null
  governedMediaReferences?: readonly GovernedServiceMediaReference[]
  providerRequirementText?: readonly ContactTextField[]
  pricingScope?: PricingScope
}>

export type NormalizedServiceGigContent = Readonly<{
  content: ServiceGigDraftContent
  normalizedMoney: readonly CanonicalStoredServiceMoney[]
}>

export type ServiceGigContentAnalysis = Readonly<{
  previewReady: boolean
  result: ServiceGigValidationResult<NormalizedServiceGigContent>
}>

function contentAnalysis(
  previewReady: boolean,
  result: ServiceGigValidationResult<NormalizedServiceGigContent>
): ServiceGigContentAnalysis {
  return Object.freeze({ previewReady, result })
}

function addFailure(
  target: ServiceGigValidationIssue[],
  result: ServiceGigValidationResult<unknown>
): void {
  if (!result.ok) target.push(...result.issues)
}

export function analyzeServiceGigContent(
  input: unknown,
  context: ResolvedServiceGigValidationContext,
  options: ServiceGigContentValidationOptions
): ServiceGigContentAnalysis {
  let dataOnlyInput: unknown
  try {
    dataOnlyInput = cloneAndDeepFreeze(input)
  } catch {
    return contentAnalysis(
      false,
      validationFailure([issue("STRUCTURE_INVALID", "$content")])
    )
  }

  const releaseRefs = [
    context.taxonomyRelease,
    context.gigSchemaRelease,
    ...(context.briefSchemaRelease === null
      ? []
      : [context.briefSchemaRelease]),
  ]
  const unauthorizedRelease = releaseRefs.find(
    (release) =>
      !isReleaseAuthorized(
        release,
        context.environment,
        context.releaseAccess
      ) ||
      (context.releaseUsage === "new-draft" && release.status === "deprecated")
  )
  if (unauthorizedRelease !== undefined) {
    return contentAnalysis(
      false,
      validationFailure([
        issue("RELEASE_NOT_AUTHORIZED", "$context.releases", {
          releaseId: unauthorizedRelease.id,
        }),
      ])
    )
  }

  const structural = serviceGigDraftContentSchema.safeParse(dataOnlyInput)
  if (!structural.success) {
    const hasUnknown = structural.error.issues.some(
      (candidate) => candidate.code === "unrecognized_keys"
    )
    return contentAnalysis(
      false,
      validationFailure([
        issue(
          hasUnknown ? "UNKNOWN_FIELD" : "STRUCTURE_INVALID",
          "$content"
        ),
      ])
    )
  }

  const source = structural.data
  const issues: ServiceGigValidationIssue[] = []
  let title = source.title
  let description = source.description
  let titleReady = true
  let descriptionReady = true
  try {
    title = normalizePlainText(source.title, "single-line")
  } catch {
    titleReady = false
    issues.push(issue("TEXT_INVALID", "title"))
  }
  try {
    description = normalizePlainText(source.description, "multiline")
  } catch {
    descriptionReady = false
    issues.push(issue("TEXT_INVALID", "description"))
  }
  const titleLength = unicodeCodePointLength(title)
  const descriptionLength = unicodeCodePointLength(description)
  if (titleLength < 10) {
    titleReady = false
    issues.push(issue("TEXT_TOO_SHORT", "title"))
  }
  if (titleLength > 120) {
    titleReady = false
    issues.push(issue("TEXT_TOO_LONG", "title"))
  }
  if (descriptionLength < 100) {
    descriptionReady = false
    issues.push(issue("TEXT_TOO_SHORT", "description"))
  }
  if (descriptionLength > 5_000) {
    descriptionReady = false
    issues.push(issue("TEXT_TOO_LONG", "description"))
  }

  const categoryAndSkills = validateCategoryAndSkills(
    source.categoryKey,
    source.selectedSkillIds,
    context
  )
  const metadata = validateAndNormalizeMetadata(
    source.metadataValues,
    context.metadataDefinitions
  )
  const serviceType = validateServiceType(source.serviceType, context)
  const commercial = validateAndNormalizeCommercialContent(
    source.packageMode,
    source.packages,
    source.extras,
    context,
    context.pricingPolicyVersion === null ? null : options.pricingPolicy,
    options.pricingScope
  )
  const buyerRequirements = validateBuyerRequirementTemplate(
    source.buyerRequirementTemplate,
    context
  )
  addFailure(issues, categoryAndSkills)
  addFailure(issues, metadata)
  addFailure(issues, serviceType)
  addFailure(issues, commercial)
  addFailure(issues, buyerRequirements)

  if (new Set(source.mediaUploadIds).size !== source.mediaUploadIds.length) {
    issues.push(issue("MEDIA_REFERENCE_INVALID", "mediaUploadIds"))
  }
  const mediaUploadIds: string[] = []
  source.mediaUploadIds.forEach((value, index) => {
    try {
      mediaUploadIds.push(normalizeCanonicalIdentifier(value))
    } catch {
      issues.push(issue("MEDIA_REFERENCE_INVALID", `mediaUploadIds.${index}`))
    }
  })

  const contactSource = cloneAndDeepFreeze<ServiceGigDraftContent>({
    ...source,
    title,
    description,
  })
  const previewContactIssues = validateContactContent(
    collectProviderAuthoredText(
      contactSource,
      [],
      [],
      context.metadataDefinitions
    ),
    options.contactPolicy,
    context.environment,
    context.contactPolicyVersion
  )
  issues.push(
    ...validateContactContent(
      collectProviderAuthoredText(
        contactSource,
        options.governedMediaReferences,
        options.providerRequirementText,
        context.metadataDefinitions
      ),
      options.contactPolicy,
      context.environment,
      context.contactPolicyVersion
    )
  )

  const previewReady =
    titleReady &&
    descriptionReady &&
    categoryAndSkills.ok &&
    metadata.ok &&
    serviceType.ok &&
    commercial.ok &&
    previewContactIssues.length === 0

  if (
    !categoryAndSkills.ok ||
    !metadata.ok ||
    !serviceType.ok ||
    !commercial.ok ||
    !buyerRequirements.ok
  ) {
    return contentAnalysis(previewReady, validationFailure(issues))
  }

  const content = cloneAndDeepFreeze<ServiceGigDraftContent>({
    ...source,
    title,
    description,
    categoryKey: categoryAndSkills.value.categoryKey,
    selectedSkillIds: categoryAndSkills.value.selectedSkillIds,
    metadataValues: metadata.value,
    serviceType: serviceType.value,
    packages: commercial.value.packages,
    extras: commercial.value.extras,
    buyerRequirementTemplate: buyerRequirements.value,
    mediaUploadIds,
  })
  if (issues.length > 0) {
    return contentAnalysis(previewReady, validationFailure(issues))
  }
  return contentAnalysis(
    previewReady,
    validationSuccess(
      cloneAndDeepFreeze({
        content,
        normalizedMoney: commercial.value.normalizedMoney,
      })
    )
  )
}

export function validateAndNormalizeServiceGigContent(
  input: unknown,
  context: ResolvedServiceGigValidationContext,
  options: ServiceGigContentValidationOptions
): ServiceGigValidationResult<NormalizedServiceGigContent> {
  return analyzeServiceGigContent(input, context, options).result
}
