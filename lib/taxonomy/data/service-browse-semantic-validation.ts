import {
  validateAvailabilityTaxonomyPairing,
} from "@/lib/taxonomy/data/launch-availability-artifact-validation"
import type { ServiceLaunchAvailabilityData } from "@/lib/taxonomy/data/launch-availability-validation"
import { ServiceReleaseManifestError } from "@/lib/taxonomy/data/service-release-manifest-validation"
import {
  validateServiceTaxonomySkillSemantics,
  validateServiceTaxonomyTreeSemantics,
} from "@/lib/taxonomy/data/service-release-semantic-core"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import { categoryIndex } from "@/lib/taxonomy/tree"

function fail(code: string, message: string): never {
  throw new ServiceReleaseManifestError(`${code}: ${message}`)
}

export function validateServiceBrowseBundleSemantics(input: {
  taxonomy: ServiceTaxonomyData
  availability: ServiceLaunchAvailabilityData
}): void {
  validateServiceTaxonomyTreeSemantics(input.taxonomy.categories)
  validateServiceTaxonomySkillSemantics(input.taxonomy)

  const leafKeys = input.taxonomy.categories
    .filter((category) => category.isLeaf)
    .map((category) => category.key)

  validateAvailabilityTaxonomyPairing({
    taxonomyLeafKeys: leafKeys,
    availability: input.availability,
  })

  const categoryByKey = categoryIndex(input.taxonomy.categories)
  const availabilityByKey = new Map(
    input.availability.entries.map((entry) => [entry.categoryKey, entry] as const)
  )

  for (const leaf of input.taxonomy.categories.filter((category) => category.isLeaf)) {
    const entry = availabilityByKey.get(leaf.key)
    if (!entry) {
      continue
    }
    if (entry.proposedState === "COMING_SOON" && entry.selectableUnderState) {
      fail("COMING_SOON_SELECTABLE_CONFLICT", leaf.key)
    }
    if (leaf.selectable && !entry.selectableUnderState) {
      // taxonomy selectable cannot override availability selectability
      continue
    }
    if (
      (entry.proposedState === "DISABLED" || entry.proposedState === "PROHIBITED") &&
      entry.selectableUnderState
    ) {
      fail("DISABLED_VISIBILITY_CONFLICT", leaf.key)
    }
    if (!categoryByKey.has(leaf.key)) {
      fail("BROWSE_UNKNOWN_LEAF", leaf.key)
    }
  }
}
