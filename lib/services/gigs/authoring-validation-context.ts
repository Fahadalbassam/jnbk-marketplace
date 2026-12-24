import "server-only"

import { createResolvedServiceGigValidationContext } from "@/lib/domain/services/gigs/validation-context"
import type {
  ResolvedMetadataDefinition,
  ResolvedMetadataType,
  ResolvedPackageFeatureDefinition,
  ResolvedServiceGigValidationContext,
} from "@/lib/domain/services/gigs/types"
import type { ServiceGigReleaseRefs } from "@/lib/db/repositories/service-persistence"
import {
  resolveServiceGigRelease,
  type ServiceGigReleaseArtifact,
} from "@/lib/taxonomy/data/service-gig-release-registry"
import { resolveServiceTaxonomyRelease } from "@/lib/taxonomy/data/service-taxonomy-release-registry"

/**
 * Builds the resolved validation context the Service Gig domain validators
 * expect, from the exact published releases a draft is frozen to.
 *
 * This is the production caller the validation-context authority was written
 * for. It resolves everything server-side: the browser never names a release,
 * a policy version, or an allowed key set. If a frozen reference cannot be
 * resolved, or resolves to something other than the registered published
 * artifact, this fails closed rather than falling back to a newer bundle.
 */

const PUBLISHED_RELEASE_STATUS = "published"

/**
 * Metadata types the published Gig schema actually uses. Anything outside this
 * set is skipped rather than guessed, so an unmapped future type can never be
 * silently treated as a permissive one.
 */
const METADATA_TYPES: Readonly<Record<string, ResolvedMetadataType>> =
  Object.freeze({
    boolean: "boolean",
    number: "number",
    text: "text",
    textarea: "textarea",
    "single-select": "single-select",
    "multi-select": "multi-select",
  })

const FEATURE_TYPES: Readonly<
  Record<string, ResolvedPackageFeatureDefinition["type"]>
> = Object.freeze({
  boolean: "boolean",
  number: "number",
  "single-select": "single-select",
  "multi-select": "multi-select",
})

const CONSTRAINT_NUMBER_KEYS = [
  "min",
  "max",
  "step",
  "maxSelections",
  "otherTextMaxLen",
  "minLength",
  "maxLength",
] as const

const CONSTRAINT_BOOLEAN_KEYS = ["integerOnly", "allowOtherText"] as const

type UnknownRecord = Readonly<Record<string, unknown>>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readStringArray(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : []
}

function readConstraints(
  source: unknown
): ResolvedMetadataDefinition["constraints"] {
  if (!isRecord(source)) return Object.freeze({})
  const constraints: Record<string, number | boolean> = {}
  for (const key of CONSTRAINT_NUMBER_KEYS) {
    if (Number.isSafeInteger(source[key])) {
      constraints[key] = source[key] as number
    }
  }
  for (const key of CONSTRAINT_BOOLEAN_KEYS) {
    if (typeof source[key] === "boolean") {
      constraints[key] = source[key] as boolean
    }
  }
  return Object.freeze(
    constraints
  ) as ResolvedMetadataDefinition["constraints"]
}

function assertRegisteredPublishedRelease(
  reference: Readonly<{ id: string; version: string; status: string }>,
  artifact: Readonly<{ release: Readonly<{ id: string; version: string; status: string }> }>,
  label: string
): void {
  if (
    reference.status !== PUBLISHED_RELEASE_STATUS ||
    artifact.release.status !== PUBLISHED_RELEASE_STATUS ||
    artifact.release.id !== reference.id ||
    artifact.release.version !== reference.version
  ) {
    throw new TypeError(`${label} is not the registered published release`)
  }
}

function projectMetadata(
  keys: readonly string[],
  required: boolean,
  definitions: Readonly<Record<string, UnknownRecord>>
): readonly ResolvedMetadataDefinition[] {
  const projected: ResolvedMetadataDefinition[] = []
  for (const key of keys) {
    const definition = definitions[key]
    if (!isRecord(definition)) continue
    const type =
      typeof definition.type === "string"
        ? METADATA_TYPES[definition.type]
        : undefined
    if (type === undefined) continue
    projected.push(
      Object.freeze({
        key,
        type,
        required,
        // Every metadata field the Gig schema publishes is provider-authored;
        // the artifact carries no server-only fields.
        clientWritable: true,
        options: Object.freeze(readStringArray(definition.options)),
        constraints: readConstraints(definition.constraints),
      })
    )
  }
  return projected
}

function projectFeatures(
  keys: readonly string[],
  definitions: Readonly<Record<string, UnknownRecord>>
): readonly ResolvedPackageFeatureDefinition[] {
  const projected: ResolvedPackageFeatureDefinition[] = []
  for (const key of keys) {
    const definition = definitions[key]
    if (!isRecord(definition)) continue
    const type =
      typeof definition.type === "string"
        ? FEATURE_TYPES[definition.type]
        : undefined
    if (type === undefined) continue
    projected.push(
      Object.freeze({
        key,
        type,
        // The release publishes which rows a category compares on, not which
        // a provider must fill in, so no feature row is treated as mandatory.
        required: false,
        options: Object.freeze(readStringArray(definition.options)),
      })
    )
  }
  return Object.freeze(projected)
}

function projectServiceType(
  spec: unknown,
  groups: readonly UnknownRecord[]
): ResolvedServiceGigValidationContext["serviceType"] {
  const absent = Object.freeze({
    required: false,
    allowedValues: Object.freeze([]),
  })
  if (!isRecord(spec) || spec.required !== true) return absent

  const groupKey = typeof spec.groupKey === "string" ? spec.groupKey : null
  if (groupKey === null) return absent

  const group = groups.find((entry) => entry.key === groupKey)
  if (!isRecord(group)) return absent

  const allowedValues = readStringArray(group.values)
  if (allowedValues.length === 0) return absent

  return Object.freeze({
    required: true,
    groupKey,
    allowedValues: Object.freeze(allowedValues),
  })
}

export type ServiceAuthoringValidationContextInput = Readonly<{
  releaseRefs: ServiceGigReleaseRefs
  categoryKey: string
  environment: "production" | "development" | "test"
  pricingPolicyVersion: string | null
  /**
   * Retention and contact policy versions are not part of governed-identifier
   * validation, so they default to null. Contact-content enforcement remains a
   * publication-time concern and is deliberately not applied to drafts here.
   */
  retentionPolicyVersion?: string | null
  contactPolicyVersion?: string | null
}>

/**
 * Resolves the governed validation context for one category under one draft's
 * frozen releases.
 *
 * Returns `null` when the category is not a published selectable leaf carrying
 * a category spec — the caller then rejects the content rather than accepting
 * an unvalidatable category. Throws when a frozen release reference cannot be
 * resolved to its registered published artifact.
 */
export function resolveServiceAuthoringValidationContext(
  input: ServiceAuthoringValidationContextInput
): ResolvedServiceGigValidationContext | null {
  const taxonomy = resolveServiceTaxonomyRelease(input.releaseRefs.taxonomy.id)
  assertRegisteredPublishedRelease(
    input.releaseRefs.taxonomy,
    taxonomy,
    "Service taxonomy release"
  )

  const gigSchema: ServiceGigReleaseArtifact = resolveServiceGigRelease(
    input.releaseRefs.gigSchema.id
  )
  assertRegisteredPublishedRelease(
    input.releaseRefs.gigSchema,
    gigSchema,
    "Service Gig schema release"
  )

  const category = taxonomy.data.categories.find(
    (entry) => entry.key === input.categoryKey
  )
  if (
    !category ||
    !category.isLeaf ||
    !category.selectable ||
    category.status !== PUBLISHED_RELEASE_STATUS
  ) {
    return null
  }

  const spec = gigSchema.data.categorySpecs[input.categoryKey]
  if (!spec) return null

  const skills = taxonomy.data.skills.map((skill) =>
    Object.freeze({
      id: skill.id,
      active: skill.isActive && skill.status === PUBLISHED_RELEASE_STATUS,
      categoryKeys: Object.freeze([...skill.categoryKeys]),
    })
  )

  return createResolvedServiceGigValidationContext({
    environment: input.environment,
    releaseAccess: "published-only",
    releaseUsage: "existing-draft",
    taxonomyRelease: input.releaseRefs.taxonomy,
    gigSchemaRelease: input.releaseRefs.gigSchema,
    briefSchemaRelease: input.releaseRefs.briefSchema,
    category: Object.freeze({
      key: category.key,
      domain: "services" as const,
      nodeType: "leaf" as const,
      selectable: true as const,
      active: category.isActive !== false,
    }),
    skills: Object.freeze(skills),
    metadataDefinitions: Object.freeze([
      ...projectMetadata(
        spec.metadata.required,
        true,
        gigSchema.data.metadataFields
      ),
      ...projectMetadata(
        spec.metadata.optional,
        false,
        gigSchema.data.metadataFields
      ),
    ]),
    serviceType: projectServiceType(
      spec.serviceType,
      gigSchema.data.serviceTypeGroups
    ),
    packageFeatures: projectFeatures(
      spec.featureRows,
      gigSchema.data.featureRows
    ),
    allowedExtras: Object.freeze(
      spec.allowedExtras.map((key) =>
        // The approved pricing policy forbids a zero amount outright, so no
        // published extra may carry a zero price effect.
        Object.freeze({ key, allowZeroEffect: false })
      )
    ),
    // No release publishes a per-category unit catalogue. Leaving this empty
    // is the honest state: it makes `fixed-unit` packages fail closed rather
    // than accepting an invented unit key.
    allowedUnitKeys: Object.freeze([]),
    // No release publishes buyer-requirement definitions yet.
    buyerRequirements: Object.freeze([]),
    contactPolicyVersion: input.contactPolicyVersion ?? null,
    pricingPolicyVersion: input.pricingPolicyVersion,
    retentionPolicyVersion: input.retentionPolicyVersion ?? null,
  })
}
