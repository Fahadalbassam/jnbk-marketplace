import type { ContactTextField } from "@/lib/domain/services/gigs/contact-policy"
import type {
  GovernedServiceMediaReference,
  ResolvedMetadataDefinition,
  ServiceGigDraftContent,
} from "@/lib/domain/services/gigs/types"

export function collectProviderAuthoredText(
  content: ServiceGigDraftContent,
  mediaReferences: readonly GovernedServiceMediaReference[] = [],
  providerRequirementText: readonly ContactTextField[] = [],
  metadataDefinitions: readonly ResolvedMetadataDefinition[] = []
): readonly ContactTextField[] {
  const fields: ContactTextField[] = [
    { path: "title", value: content.title },
    { path: "description", value: content.description },
  ]

  for (const [key, value] of Object.entries(content.metadataValues)) {
    const definition = metadataDefinitions.find(
      (candidate) => candidate.key === key
    )
    if (value.kind === "text") {
      fields.push({ path: `metadataValues.${key}.value`, value: value.value })
    } else if (
      (value.kind === "single" || value.kind === "multi") &&
      value.otherText !== undefined
    ) {
      fields.push({
        path: `metadataValues.${key}.otherText`,
        value: value.otherText,
      })
    } else if (definition?.type === "string-list" && value.kind === "multi") {
      value.optionKeys.forEach((entry, index) => {
        fields.push({
          path: `metadataValues.${key}.optionKeys.${index}`,
          value: entry,
        })
      })
    }
  }
  content.packages.forEach((item, index) => {
    fields.push({ path: `packages.${index}.title`, value: item.title })
    fields.push({
      path: `packages.${index}.description`,
      value: item.description,
    })
  })
  mediaReferences.forEach((reference, index) => {
    if (reference.caption !== undefined) {
      fields.push({
        path: `governedMediaReferences.${index}.caption`,
        value: reference.caption,
      })
    }
    if (reference.altText !== undefined) {
      fields.push({
        path: `governedMediaReferences.${index}.altText`,
        value: reference.altText,
      })
    }
  })
  fields.push(...providerRequirementText)
  return Object.freeze(fields.map((field) => Object.freeze({ ...field })))
}
