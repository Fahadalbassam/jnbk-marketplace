import {
  getServicesReviewBriefData,
  getServicesReviewGigData,
  getServicesReviewTaxonomyData,
} from "@/lib/taxonomy/data/services-review-data"
import {
  shopCatalogData,
  shopTaxonomyData,
  shopWizardData,
} from "@/lib/taxonomy/data"
import type {
  ServiceCategorySpec,
  TaxonomyCategory,
} from "@/lib/taxonomy/types"
import type {
  ServiceBriefData,
  ServiceGigData,
  ServiceTaxonomyData,
  ShopCatalogData,
  ShopTaxonomyData,
  ShopWizardData,
} from "@/lib/taxonomy/data"

export type TaxonomyValidationIssue = Readonly<{
  code: string
  message: string
  severity: "error" | "warning"
  blocking: boolean
}>

type TaxonomyValidationIssueDraft = Readonly<{
  code: string
  message: string
}>

export type TaxonomyValidationSources = Readonly<{
  shopTaxonomy: ShopTaxonomyData
  shopWizard: ShopWizardData
  shopCatalog: ShopCatalogData
  serviceTaxonomy: ServiceTaxonomyData
  serviceGig: ServiceGigData
  serviceBrief: ServiceBriefData
}>

function validateCategoryTree(
  domain: string,
  categories: readonly TaxonomyCategory[]
): TaxonomyValidationIssueDraft[] {
  const issues: TaxonomyValidationIssueDraft[] = []
  const keys = new Set<string>()
  for (const category of categories) {
    if (keys.has(category.key)) {
      issues.push({
        code: "DUPLICATE_CATEGORY_KEY",
        message: `${domain}: duplicate category ${category.key}`,
      })
    }
    keys.add(category.key)
  }
  for (const category of categories) {
    if (category.parentKey && !keys.has(category.parentKey)) {
      issues.push({
        code: "UNKNOWN_PARENT",
        message: `${domain}: ${category.key} references ${category.parentKey}`,
      })
    }
    const seen = new Set<string>()
    let current: TaxonomyCategory | undefined = category
    while (current?.parentKey) {
      if (seen.has(current.key)) {
        issues.push({
          code: "CATEGORY_CYCLE",
          message: `${domain}: cycle detected from ${category.key}`,
        })
        break
      }
      seen.add(current.key)
      current = categories.find((item) => item.key === current?.parentKey)
    }
  }
  return issues
}

function validateShopWizard(
  shopTaxonomy: ShopTaxonomyData,
  shopWizard: ShopWizardData
): TaxonomyValidationIssueDraft[] {
  const issues: TaxonomyValidationIssueDraft[] = []
  const profileKeys = new Set<string>()
  for (const profile of shopWizard.profiles) {
    if (profileKeys.has(profile.key)) {
      issues.push({
        code: "DUPLICATE_PROFILE_KEY",
        message: `shop: duplicate profile ${profile.key}`,
      })
    }
    profileKeys.add(profile.key)

    const fieldKeys = new Set([
      ...profile.bindings.map((item) => item.key),
      ...(profile.formOnlyFields ?? []).map((item) => item.key),
    ])
    for (const section of profile.form?.sections ?? []) {
      for (const field of section.fields) {
        if (!fieldKeys.has(field.key)) {
          issues.push({
            code: "SHOP_FORM_FIELD_UNKNOWN",
            message: `${profile.key} form references ${field.key}`,
          })
        }
      }
    }
  }
  for (const category of shopTaxonomy.categories) {
    if (
      category.isLeaf &&
      (!category.aspectProfileKey ||
        !profileKeys.has(category.aspectProfileKey))
    ) {
      issues.push({
        code: "SHOP_LEAF_PROFILE_MISSING",
        message: `${category.key} has no valid aspect profile`,
      })
    }
  }
  return issues
}

function validateShopCatalog(
  shopCatalog: ShopCatalogData
): TaxonomyValidationIssueDraft[] {
  const issues: TaxonomyValidationIssueDraft[] = []
  const brandIds = new Set(shopCatalog.brands.map((item) => item.id))
  const modelIds = new Set(shopCatalog.models.map((item) => item.id))
  for (const model of shopCatalog.models) {
    if (!brandIds.has(model.brandId)) {
      issues.push({
        code: "MODEL_BRAND_UNKNOWN",
        message: `${model.id} references ${model.brandId}`,
      })
    }
  }
  for (const domain of shopCatalog.brandDomains) {
    for (const brandId of domain.brandIds ?? []) {
      if (!brandIds.has(brandId)) {
        issues.push({
          code: "DOMAIN_BRAND_UNKNOWN",
          message: `${domain.key} references ${brandId}`,
        })
      }
    }
    for (const modelId of domain.modelIds ?? []) {
      if (!modelIds.has(modelId)) {
        issues.push({
          code: "DOMAIN_MODEL_UNKNOWN",
          message: `${domain.key} references ${modelId}`,
        })
      }
    }
  }
  return issues
}

function validateServiceTaxonomy(
  serviceTaxonomy: ServiceTaxonomyData
): TaxonomyValidationIssueDraft[] {
  const issues: TaxonomyValidationIssueDraft[] = []
  const skillIds = new Set<string>()
  const allServiceCategoryKeys = new Set(
    serviceTaxonomy.categories.map((item) => item.key)
  )
  for (const skill of serviceTaxonomy.skills) {
    if (skillIds.has(skill.id)) {
      issues.push({
        code: "DUPLICATE_SKILL_ID",
        message: `services: duplicate skill ${skill.id}`,
      })
    }
    skillIds.add(skill.id)
    for (const categoryKey of skill.categoryKeys) {
      if (!allServiceCategoryKeys.has(categoryKey)) {
        issues.push({
          code: "SKILL_CATEGORY_UNKNOWN",
          message: `${skill.id} references ${categoryKey}`,
        })
      }
    }
  }
  return issues
}

function validateServiceSpecs(
  serviceTaxonomy: ServiceTaxonomyData,
  serviceGig: ServiceGigData,
  serviceBrief: ServiceBriefData
): TaxonomyValidationIssueDraft[] {
  const issues: TaxonomyValidationIssueDraft[] = []
  const serviceLeafKeys = new Set(
    serviceTaxonomy.categories
      .filter((item) => item.isLeaf)
      .map((item) => item.key)
  )
  const serviceCategoryByKey = new Map(
    serviceTaxonomy.categories.map((category) => [category.key, category])
  )
  const metadataKeys = new Set([
    ...Object.keys(serviceGig.metadataFields),
    ...Object.keys(serviceGig.presetFieldDefinitions),
  ])

  type MetadataOptionSemantics = Readonly<{
    source: string
    values: readonly string[]
    labels: readonly string[]
  }>

  type MetadataDefinitionSemantics = Readonly<{
    type: string
    options: MetadataOptionSemantics
    labels: readonly string[]
    constraints: readonly string[]
  }>

  function asRecord(
    value: unknown
  ): Readonly<Record<string, unknown>> | undefined {
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Readonly<Record<string, unknown>>)
      : undefined
  }

  function normalizeMetadataType(type: unknown): string {
    if (type === "multiselect") return "multi-select"
    if (type === "select") return "single-select"
    return typeof type === "string" ? type : "(missing)"
  }

  function optionSemantics(
    definition: Readonly<Record<string, unknown>>
  ): MetadataOptionSemantics {
    const sources: string[] = []
    const values: string[] = []
    const labels: string[] = []

    const addOption = (value: unknown, option: unknown): void => {
      const record = asRecord(option)
      const rawValue = record?.value ?? record?.key ?? value
      const normalizedValue = String(rawValue ?? "(missing)")
      values.push(normalizedValue)
      const optionLabels = asRecord(record?.labels)
      const en =
        typeof optionLabels?.en === "string" ? optionLabels.en : normalizedValue
      const ar = typeof optionLabels?.ar === "string" ? optionLabels.ar : en
      labels.push(`${en}\u0000${ar}`)
    }

    const localizedOptions = definition.localizedOptions
    if (Array.isArray(localizedOptions) && localizedOptions.length > 0) {
      sources.push("localized-options")
      localizedOptions.forEach((option) => addOption(undefined, option))
    }

    const inlineOptions = definition.options
    if (Array.isArray(inlineOptions) && inlineOptions.length > 0) {
      sources.push("inline-options")
      inlineOptions.forEach((option) => addOption(option, option))
    }

    const optionsKey = definition.optionsKey
    if (typeof optionsKey === "string") {
      sources.push(`option-set:${optionsKey}`)
      const optionSet = serviceGig.optionSets[optionsKey]
      if (Array.isArray(optionSet)) {
        optionSet.forEach((option) => addOption(undefined, option))
      }
    }

    return {
      source: sources.join("+") || "none",
      values,
      labels,
    }
  }

  const constraintKeys = [
    "min",
    "max",
    "step",
    "integerOnly",
    "maxSelections",
    "allowOtherText",
    "otherTextMaxLen",
    "maxLength",
    "minLength",
  ] as const

  function constraintSemantics(
    definition: Readonly<Record<string, unknown>>
  ): readonly string[] {
    const nested = asRecord(definition.constraints)
    return constraintKeys.flatMap((key) => {
      const value = nested?.[key] ?? definition[key]
      return value === undefined
        ? []
        : [`${key}=${typeof value}:${String(value)}`]
    })
  }

  function definitionSemantics(
    key: string,
    definition: Readonly<Record<string, unknown>>
  ): MetadataDefinitionSemantics {
    const rawLabels = asRecord(definition.labels)
    const en = typeof rawLabels?.en === "string" ? rawLabels.en : key
    const ar = typeof rawLabels?.ar === "string" ? rawLabels.ar : en
    return {
      type: normalizeMetadataType(definition.type),
      options: optionSemantics(definition),
      labels: [`${en}\u0000${ar}`],
      constraints: constraintSemantics(definition),
    }
  }

  function sameValues(
    left: readonly string[],
    right: readonly string[]
  ): boolean {
    return (
      left.length === right.length &&
      left.every((value, index) => value === right[index])
    )
  }

  function validateDefinitionRegistry(): void {
    const metadataDefinitions = new Map<
      string,
      Readonly<{
        source: string
        definition: Readonly<Record<string, unknown>>
      }>
    >()

    for (const [source, definitions] of [
      ["metadataFields", serviceGig.metadataFields],
      ["presetFieldDefinitions", serviceGig.presetFieldDefinitions],
    ] as const) {
      for (const [key, definition] of Object.entries(definitions)) {
        const existing = metadataDefinitions.get(key)
        if (!existing) {
          metadataDefinitions.set(key, { source, definition })
          continue
        }

        const left = definitionSemantics(key, existing.definition)
        const right = definitionSemantics(key, definition)
        let conflict = false
        if (left.type !== right.type) {
          conflict = true
          issues.push({
            code: "METADATA_DEFINITION_TYPE_CONFLICT",
            message: `services metadata definition ${key} has a type conflict`,
          })
        }
        if (left.options.source !== right.options.source) {
          conflict = true
          issues.push({
            code: "METADATA_DEFINITION_OPTION_SOURCE_CONFLICT",
            message: `services metadata definition ${key} has an option-source conflict`,
          })
        }
        if (!sameValues(left.options.values, right.options.values)) {
          conflict = true
          issues.push({
            code: "METADATA_DEFINITION_OPTION_VALUE_CONFLICT",
            message: `services metadata definition ${key} has an option-value conflict`,
          })
        }
        if (!sameValues(left.constraints, right.constraints)) {
          conflict = true
          issues.push({
            code: "METADATA_DEFINITION_CONSTRAINT_CONFLICT",
            message: `services metadata definition ${key} has a constraint conflict`,
          })
        }
        if (
          !sameValues(left.labels, right.labels) ||
          !sameValues(left.options.labels, right.options.labels)
        ) {
          conflict = true
          issues.push({
            code: "METADATA_DEFINITION_LOCALIZATION_CONFLICT",
            message: `services metadata definition ${key} has a localization conflict`,
          })
        }
        if (!conflict) {
          issues.push({
            code: "METADATA_DEFINITION_DUPLICATE_IDENTICAL",
            message: `services metadata definition ${key} is duplicated identically`,
          })
        }
      }
    }
  }

  validateDefinitionRegistry()

  for (const key of serviceLeafKeys) {
    if (!serviceGig.categorySpecs[key]) {
      issues.push({
        code: "SERVICE_GIG_SPEC_MISSING",
        message: `${key} has no gig specification`,
      })
    }
    if (!serviceBrief.categoryBriefSpecs[key]) {
      issues.push({
        code: "SERVICE_BRIEF_SPEC_MISSING",
        message: `${key} has no brief specification`,
      })
    }
  }

  for (const key of Object.keys(serviceGig.categorySpecs)) {
    if (!serviceLeafKeys.has(key)) {
      issues.push({
        code: "ORPHAN_GIG_SPEC",
        message: `${key} has gig specification but is not a service leaf`,
      })
    }
  }
  for (const key of Object.keys(serviceBrief.categoryBriefSpecs)) {
    if (!serviceLeafKeys.has(key)) {
      issues.push({
        code: "ORPHAN_BRIEF_SPEC",
        message: `${key} has brief specification but is not a service leaf`,
      })
    }
  }

  for (const [categoryKey, spec] of Object.entries(serviceGig.categorySpecs)) {
    const categorySpec = spec as ServiceCategorySpec
    for (const featureKey of categorySpec.featureRows) {
      if (!serviceGig.featureRows[featureKey]) {
        issues.push({
          code: "UNKNOWN_FEATURE_ROW",
          message: `${categoryKey} references unknown feature row ${featureKey}`,
        })
      }
    }
    for (const extraKey of categorySpec.allowedExtras) {
      if (!serviceGig.extras[extraKey]) {
        issues.push({
          code: "UNKNOWN_EXTRA",
          message: `${categoryKey} references unknown extra ${extraKey}`,
        })
      }
    }

    const requiredKeys = new Set<string>()
    for (const key of categorySpec.metadata.required) {
      if (requiredKeys.has(key)) {
        issues.push({
          code: "DUPLICATE_DIRECT_METADATA_KEY",
          message: `${categoryKey} repeats required metadata key ${key}`,
        })
      }
      requiredKeys.add(key)
      if (!metadataKeys.has(key)) {
        issues.push({
          code: "UNKNOWN_DIRECT_METADATA_KEY",
          message: `${categoryKey} references unknown direct metadata key ${key}`,
        })
      }
    }

    const optionalKeys = new Set<string>()
    for (const key of categorySpec.metadata.optional) {
      if (optionalKeys.has(key)) {
        issues.push({
          code: "DUPLICATE_DIRECT_METADATA_KEY",
          message: `${categoryKey} repeats optional metadata key ${key}`,
        })
      }
      optionalKeys.add(key)
      if (requiredKeys.has(key)) {
        issues.push({
          code: "METADATA_REQUIREMENT_CONFLICT",
          message: `${categoryKey} lists metadata key ${key} as required and optional`,
        })
      } else if (!metadataKeys.has(key)) {
        issues.push({
          code: "UNKNOWN_DIRECT_METADATA_KEY",
          message: `${categoryKey} references unknown direct metadata key ${key}`,
        })
      }
    }

    const serviceType = asRecord(categorySpec.serviceType)
    if (serviceType?.required === true) {
      const groupKey = serviceType.groupKey
      const group = serviceGig.serviceTypeGroups.find(
        (candidate) => candidate.key === groupKey
      )
      if (typeof groupKey !== "string" || !group) {
        issues.push({
          code: "UNKNOWN_SERVICE_TYPE_GROUP",
          message: `${categoryKey} references an unknown service type group`,
        })
      } else {
        const groupValues = Array.isArray(group.values)
          ? group.values.filter(
              (item): item is string => typeof item === "string"
            )
          : []
        const allowedValues = Array.isArray(serviceType.allowedValues)
          ? serviceType.allowedValues
          : groupValues
        for (const value of allowedValues) {
          if (typeof value !== "string" || !groupValues.includes(value)) {
            issues.push({
              code: "UNKNOWN_SERVICE_TYPE_VALUE",
              message: `${categoryKey} references an unknown service type value`,
            })
          }
        }
      }
    }
  }

  for (const [targetKey, defaultKeys] of Object.entries(
    serviceGig.categoryDefaultKeys
  )) {
    const target = serviceCategoryByKey.get(targetKey)
    if (!target || target.isLeaf) {
      issues.push({
        code: "INVALID_CATEGORY_DEFAULT_TARGET",
        message: `services category defaults target ${targetKey} outside the ancestor tree`,
      })
      continue
    }

    const seenDefaults = new Set<string>()
    for (const key of defaultKeys) {
      if (seenDefaults.has(key)) {
        issues.push({
          code: "DUPLICATE_CATEGORY_DEFAULT_KEY",
          message: `${targetKey} repeats category-default metadata key ${key}`,
        })
        continue
      }
      seenDefaults.add(key)
      if (!metadataKeys.has(key)) {
        issues.push({
          code: "UNKNOWN_CATEGORY_DEFAULT_METADATA_KEY",
          message: `${targetKey} references unknown category-default metadata key ${key}`,
        })
      }
    }
  }

  function metadataDefinitionForKey(
    key: string
  ): Readonly<Record<string, unknown>> | undefined {
    return (
      serviceGig.metadataFields[key] ?? serviceGig.presetFieldDefinitions[key]
    )
  }

  for (const [categoryKey, augmentKeys] of Object.entries(
    serviceGig.subcategoryAugmentKeys
  )) {
    if (!serviceLeafKeys.has(categoryKey)) {
      issues.push({
        code: "UNKNOWN_AUGMENT_CATEGORY",
        message: `${categoryKey} has augment keys but is not a service leaf`,
      })
      continue
    }

    const seenAugment = new Set<string>()
    for (const key of augmentKeys) {
      if (seenAugment.has(key)) {
        issues.push({
          code: "DUPLICATE_AUGMENT_KEY",
          message: `${categoryKey} repeats augment metadata key ${key}`,
        })
        continue
      }
      seenAugment.add(key)

      const definition = metadataDefinitionForKey(key)
      if (!definition) {
        issues.push({
          code: "UNKNOWN_AUGMENT_METADATA_KEY",
          message: `${categoryKey} augment references unknown metadata ${key}`,
        })
        continue
      }
    }
  }

  return issues
}

export function validateCandidateTaxonomyDataFromSources(
  sources: TaxonomyValidationSources
): readonly TaxonomyValidationIssue[] {
  const issues = [
    ...validateCategoryTree("shop", sources.shopTaxonomy.categories),
    ...validateCategoryTree("services", sources.serviceTaxonomy.categories),
    ...validateShopWizard(sources.shopTaxonomy, sources.shopWizard),
    ...validateShopCatalog(sources.shopCatalog),
    ...validateServiceTaxonomy(sources.serviceTaxonomy),
    ...validateServiceSpecs(
      sources.serviceTaxonomy,
      sources.serviceGig,
      sources.serviceBrief
    ),
  ]
  const informationalCodes = new Set(["REQUIRED_METADATA_PROMOTION"])
  return issues.map((issue) => ({
    ...issue,
    severity: informationalCodes.has(issue.code) ? "warning" : "error",
    blocking: !informationalCodes.has(issue.code),
  }))
}

export function validateCandidateTaxonomyData(): readonly TaxonomyValidationIssue[] {
  return validateCandidateTaxonomyDataFromSources({
    shopTaxonomy: shopTaxonomyData,
    shopWizard: shopWizardData,
    shopCatalog: shopCatalogData,
    serviceTaxonomy: getServicesReviewTaxonomyData(),
    serviceGig: getServicesReviewGigData(),
    serviceBrief: getServicesReviewBriefData(),
  })
}
