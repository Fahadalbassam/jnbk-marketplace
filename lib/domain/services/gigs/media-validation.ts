import { governedServiceMediaReferenceSchema } from "@/lib/domain/services/gigs/command-schemas"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  issue,
  validationFailure,
  validationSuccess,
  type ServiceGigValidationIssue,
  type ServiceGigValidationResult,
} from "@/lib/domain/services/gigs/issues"
import {
  normalizeCanonicalIdentifier,
  normalizePlainText,
} from "@/lib/domain/services/gigs/normalization"
import type { GovernedServiceMediaReference } from "@/lib/domain/services/gigs/types"

export function validateGovernedServiceMediaReferences(
  input: unknown
): ServiceGigValidationResult<readonly GovernedServiceMediaReference[]> {
  let dataOnlyInput: unknown
  try {
    dataOnlyInput = cloneAndDeepFreeze(input)
  } catch {
    return validationFailure([
      issue("MEDIA_REFERENCE_INVALID", "governedMediaReferences"),
    ])
  }
  const parsed = governedServiceMediaReferenceSchema
    .array()
    .max(10)
    .safeParse(dataOnlyInput)
  if (!parsed.success) {
    return validationFailure([
      issue("MEDIA_REFERENCE_INVALID", "governedMediaReferences"),
    ])
  }

  const issues: ServiceGigValidationIssue[] = []
  const uploadIds = new Set<string>()
  const displayOrders = new Set<number>()
  const normalized = parsed.data.map((reference, index) => {
    if (
      uploadIds.has(reference.uploadId) ||
      displayOrders.has(reference.displayOrder)
    ) {
      issues.push(
        issue("MEDIA_REFERENCE_INVALID", `governedMediaReferences.${index}`)
      )
    }
    uploadIds.add(reference.uploadId)
    displayOrders.add(reference.displayOrder)

    try {
      return {
        ...reference,
        uploadId: normalizeCanonicalIdentifier(reference.uploadId),
        ...(reference.caption === undefined
          ? {}
          : { caption: normalizePlainText(reference.caption, "single-line") }),
        ...(reference.altText === undefined
          ? {}
          : { altText: normalizePlainText(reference.altText, "single-line") }),
      }
    } catch {
      issues.push(
        issue("MEDIA_REFERENCE_INVALID", `governedMediaReferences.${index}`)
      )
      return reference
    }
  })

  if (normalized.some((reference, index) => reference.displayOrder !== index)) {
    issues.push(issue("MEDIA_REFERENCE_INVALID", "governedMediaReferences"))
  }
  if (issues.length > 0) return validationFailure(issues)
  return validationSuccess(cloneAndDeepFreeze(normalized))
}
