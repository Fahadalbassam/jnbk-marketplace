import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { buildBrowseBundleBindingRegistry } from "@/lib/taxonomy/data/service-browse-bundle-binding-registry"
import { validateServiceReleaseBundleSemantics } from "@/lib/taxonomy/data/service-release-bundle-semantic-validation"
import {
  validateServiceTaxonomySkillSemantics,
  validateServiceTaxonomyTreeSemantics,
} from "@/lib/taxonomy/data/service-release-semantic-core"
import {
  freezeServiceReleaseDomainManifestAuthority,
} from "@/lib/taxonomy/data/service-release-domain-manifest-authority"
import { resolveServiceBrowseBundleBinding } from "@/lib/taxonomy/data/service-browse-bundle-bindings"
import {
  currentServiceTaxonomyReviewReleaseId,
  resolveServiceTaxonomyRelease,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import {
  buildSyntheticPublishedReleaseContext,
} from "@/tests/unit/taxonomy/synthetic-published-release-fixtures"
import {
  currentServiceLaunchAvailabilityReviewReleaseId,
  resolveServiceLaunchAvailabilityRelease,
} from "@/lib/taxonomy/data/service-launch-availability-registry"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"

type Writable<T> =
  T extends ReadonlyArray<infer Item>
    ? Writable<Item>[]
    : T extends object
      ? { -readonly [Key in keyof T]: Writable<T[Key]> }
      : T

function cloneMutable<T>(value: T): Writable<T> {
  return JSON.parse(JSON.stringify(value)) as Writable<T>
}

describe("PR-RELEASES R1.3.3 semantic completeness and browse authority", () => {
  describe("taxonomy semantic completeness", () => {
    it("rejects normalized duplicate category keys", () => {
      const taxonomy = cloneMutable(
        resolveServiceTaxonomyRelease(currentServiceTaxonomyReviewReleaseId).data
      )
      const first = taxonomy.categories[0]
      if (!first) {
        throw new Error("missing category fixture")
      }
      taxonomy.categories = [
        ...taxonomy.categories,
        {
          ...first,
          key: ` ${first.key.toUpperCase()} `,
          labels: { en: "Duplicate", ar: "مكرر" },
        },
      ] as Writable<ServiceTaxonomyData["categories"]>
      expect(() =>
        validateServiceTaxonomyTreeSemantics(taxonomy.categories)
      ).toThrow(/DUPLICATE_NORMALIZED_CATEGORY_KEY/)
    })

    it("rejects root, group, and leaf node-type mismatches", () => {
      const taxonomy = cloneMutable(
        resolveServiceTaxonomyRelease(currentServiceTaxonomyReviewReleaseId).data
      )
      const root = taxonomy.categories.find((category) => category.parentKey === null)
      const leaf = taxonomy.categories.find((category) => category.isLeaf)
      if (!root || !leaf) {
        throw new Error("missing taxonomy node fixtures")
      }

      const badRoot = cloneMutable(taxonomy)
      badRoot.categories = badRoot.categories.map((category) =>
        category.key === root.key
          ? { ...category, nodeType: "group", depth: 0 }
          : category
      )
      expect(() =>
        validateServiceTaxonomyTreeSemantics(badRoot.categories)
      ).toThrow(/ROOT_NODE_TYPE_MISMATCH/)

      const withBranch = cloneMutable(taxonomy)
      withBranch.categories = [
        ...withBranch.categories,
        {
          key: "synthetic.branch",
          parentKey: root.key,
          depth: 1,
          nodeType: "branch",
          isLeaf: false,
          selectable: false,
          labels: { en: "Branch", ar: "فرع" },
          status: "candidate",
        },
        {
          key: "synthetic.branch.leaf",
          parentKey: "synthetic.branch",
          depth: 2,
          nodeType: "leaf",
          isLeaf: true,
          selectable: true,
          labels: { en: "Branch leaf", ar: "ورقة فرع" },
          status: "candidate",
        },
      ] as Writable<ServiceTaxonomyData["categories"]>
      expect(() =>
        validateServiceTaxonomyTreeSemantics(withBranch.categories)
      ).toThrow(/BRANCH_NODE_TYPE_MISMATCH/)

      const badLeaf = cloneMutable(taxonomy)
      badLeaf.categories = badLeaf.categories.map((category) =>
        category.key === leaf.key ? { ...category, nodeType: "group" } : category
      )
      expect(() =>
        validateServiceTaxonomyTreeSemantics(badLeaf.categories)
      ).toThrow(/LEAF_NODE_TYPE_MISMATCH/)
    })

    it("rejects isLeaf disagreements with actual children and invalid sort/order", () => {
      const taxonomy = cloneMutable(
        resolveServiceTaxonomyRelease(currentServiceTaxonomyReviewReleaseId).data
      )
      const root = taxonomy.categories.find((category) => category.parentKey === null)
      const child = taxonomy.categories.find(
        (category) => category.parentKey === root?.key
      )
      if (!root || !child) {
        throw new Error("missing parent/child fixtures")
      }

      const leafWithChild = cloneMutable(taxonomy)
      leafWithChild.categories = [
        ...leafWithChild.categories,
        {
          key: "synthetic.child",
          parentKey: child.key,
          depth: child.depth + 1,
          nodeType: "leaf",
          isLeaf: true,
          selectable: true,
          labels: { en: "Child", ar: "ابن" },
          status: "candidate",
        },
      ] as Writable<ServiceTaxonomyData["categories"]>
      leafWithChild.categories = leafWithChild.categories.map((category) =>
        category.key === child.key ? { ...category, isLeaf: true } : category
      )
      expect(() =>
        validateServiceTaxonomyTreeSemantics(leafWithChild.categories)
      ).toThrow(/LEAF_HAS_CHILDREN/)

      const invalidSort = cloneMutable(taxonomy)
      invalidSort.categories = invalidSort.categories.map((category) =>
        category.key === child.key ? { ...category, sort: Number.NaN } : category
      )
      expect(() =>
        validateServiceTaxonomyTreeSemantics(invalidSort.categories)
      ).toThrow(/INVALID_SORT_ORDER/)
    })

    it("rejects missing, self, and duplicate related skill targets", () => {
      const taxonomy = cloneMutable(
        resolveServiceTaxonomyRelease(currentServiceTaxonomyReviewReleaseId).data
      )
      const firstSkill = taxonomy.skills[0]
      const secondSkill = taxonomy.skills[1]
      if (!firstSkill || !secondSkill) {
        throw new Error("missing skill fixtures")
      }

      const missingTarget = cloneMutable(taxonomy)
      missingTarget.skills = [
        {
          ...firstSkill,
          related: ["missing-related-skill"],
        },
      ]
      expect(() => validateServiceTaxonomySkillSemantics(missingTarget)).toThrow(
        /SKILL_RELATED_UNKNOWN/
      )

      const selfTarget = cloneMutable(taxonomy)
      selfTarget.skills = [
        {
          ...firstSkill,
          related: [firstSkill.slug],
        },
      ]
      expect(() => validateServiceTaxonomySkillSemantics(selfTarget)).toThrow(
        /SKILL_RELATED_SELF/
      )

      const duplicateTarget = cloneMutable(taxonomy)
      duplicateTarget.skills = taxonomy.skills.map((skill) =>
        skill.id === firstSkill.id
          ? {
              ...skill,
              related: [secondSkill.slug, secondSkill.slug],
            }
          : skill
      )
      expect(() => validateServiceTaxonomySkillSemantics(duplicateTarget)).toThrow(
        /DUPLICATE_SKILL_RELATED/
      )
    })
  })

  describe("gig and brief semantic completeness", () => {
    it("rejects unresolved composed metadata keys and overlapping preset definitions", () => {
      const {
        publishedTaxonomy,
        publishedGig,
        publishedBrief,
        publishedAvailability,
      } = buildSyntheticPublishedReleaseContext()

      const unresolved = cloneMutable(publishedGig)
      const leafKey = "graphics-design.logo-design"
      unresolved.categorySpecs = {
        ...unresolved.categorySpecs,
        [leafKey]: {
          ...unresolved.categorySpecs[leafKey],
          metadata: {
            required: ["missing-composed-metadata-key"],
            optional: [],
          },
        },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: unresolved,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/UNRESOLVED_COMPOSED_METADATA_KEY/)

      const overlap = cloneMutable(publishedGig)
      const existingKey = Object.keys(overlap.metadataFields)[0]
      overlap.presetFieldDefinitions = {
        ...overlap.presetFieldDefinitions,
        [existingKey]: overlap.metadataFields[existingKey],
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: overlap,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/OVERLAPPING_METADATA_DEFINITION/)

      const invalidPreset = cloneMutable(publishedGig)
      invalidPreset.presetFieldDefinitions = {
        ...invalidPreset.presetFieldDefinitions,
        "invalid-preset-type": { type: "not-a-type" },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: invalidPreset,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/UNKNOWN_METADATA_TYPE/)
    })

    it("rejects malformed option values and inconsistent metadata constraints", () => {
      const {
        publishedTaxonomy,
        publishedGig,
        publishedBrief,
        publishedAvailability,
      } = buildSyntheticPublishedReleaseContext()

      const duplicateOptions = cloneMutable(publishedGig)
      duplicateOptions.optionSets = {
        ...duplicateOptions.optionSets,
        "duplicate-option-set": [
          { value: "same" },
          { value: "same" },
        ],
      }
      const metadataKey = Object.keys(duplicateOptions.metadataFields)[0]
      duplicateOptions.metadataFields = {
        ...duplicateOptions.metadataFields,
        [metadataKey]: {
          ...duplicateOptions.metadataFields[metadataKey],
          optionsKey: "duplicate-option-set",
        },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: duplicateOptions,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/DUPLICATE_OPTION_VALUE/)

      const badConstraints = cloneMutable(publishedGig)
      const constraintKey = Object.keys(badConstraints.metadataFields)[0]
      badConstraints.metadataFields = {
        ...badConstraints.metadataFields,
        [constraintKey]: {
          ...badConstraints.metadataFields[constraintKey],
          min: 10,
          max: 1,
        },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: badConstraints,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/INVALID_METADATA_CONSTRAINT/)
    })

    it("rejects malformed feature and extra definitions and invalid service-type localized values", () => {
      const {
        publishedTaxonomy,
        publishedGig,
        publishedBrief,
        publishedAvailability,
      } = buildSyntheticPublishedReleaseContext()

      const badFeature = cloneMutable(publishedGig)
      badFeature.featureRows = {
        ...badFeature.featureRows,
        "bad-feature": {
          key: "wrong-key",
          type: "text",
          labels: { en: "Bad", ar: "سيء" },
        },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: badFeature,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/FEATURE_ROW_KEY_MISMATCH/)

      const badExtra = cloneMutable(publishedGig)
      badExtra.extras = {
        ...badExtra.extras,
        "bad-extra": {
          key: "bad-extra",
          labels: { en: "", ar: "" },
        },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: badExtra,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/BLANK_LOCALIZED_LABELS/)

      const badServiceType = cloneMutable(publishedGig)
      badServiceType.serviceTypeGroups = [
        ...badServiceType.serviceTypeGroups,
        {
          key: "bad-group",
          labels: { en: "Bad", ar: "سيء" },
          values: ["one"],
          localizedValues: [
            {
              value: "missing-value",
              labels: { en: "Missing", ar: "مفقود" },
            },
          ],
        },
      ]
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: badServiceType,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/UNKNOWN_SERVICE_TYPE_LOCALIZED_VALUE/)
    })

    it("rejects invalid brief input types, steps, and conditional references", () => {
      const {
        publishedTaxonomy,
        publishedGig,
        publishedBrief,
        publishedAvailability,
      } = buildSyntheticPublishedReleaseContext()
      const leafKey = "graphics-design.logo-design"

      const invalidInputType = cloneMutable(publishedBrief)
      const fields = [...(invalidInputType.categoryBriefSpecs[leafKey] ?? [])]
      const first = fields[0]
      if (!first) {
        throw new Error("missing brief field fixture")
      }
      fields[0] = { ...first, inputType: "not-supported" }
      invalidInputType.categoryBriefSpecs = {
        ...invalidInputType.categoryBriefSpecs,
        [leafKey]: fields,
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: publishedGig,
          brief: invalidInputType,
          availability: publishedAvailability,
        })
      ).toThrow(/BRIEF_INVALID_INPUT_TYPE/)

      const invalidStep = cloneMutable(publishedBrief)
      const stepFields = [...(invalidStep.categoryBriefSpecs[leafKey] ?? [])]
      const second = stepFields[1]
      if (!second) {
        throw new Error("missing brief step fixture")
      }
      stepFields[1] = { ...second, step: 1.5 }
      invalidStep.categoryBriefSpecs = {
        ...invalidStep.categoryBriefSpecs,
        [leafKey]: stepFields,
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: publishedGig,
          brief: invalidStep,
          availability: publishedAvailability,
        })
      ).toThrow(/BRIEF_INVALID_STEP/)

      const outOfOrderStep = cloneMutable(publishedBrief)
      const orderedFields = [...(outOfOrderStep.categoryBriefSpecs[leafKey] ?? [])]
      const orderedSecond = orderedFields[1]
      if (!orderedSecond) {
        throw new Error("missing brief step fixture")
      }
      orderedFields[1] = { ...orderedSecond, step: -1 }
      outOfOrderStep.categoryBriefSpecs = {
        ...outOfOrderStep.categoryBriefSpecs,
        [leafKey]: orderedFields,
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: publishedGig,
          brief: outOfOrderStep,
          availability: publishedAvailability,
        })
      ).toThrow(/BRIEF_INVALID_STEP/)

      const invalidConditional = cloneMutable(publishedBrief)
      invalidConditional.conditionalFields = {
        ...invalidConditional.conditionalFields,
        "orphan-conditional-field": "missing-reference",
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: publishedGig,
          brief: invalidConditional,
          availability: publishedAvailability,
        })
      ).toThrow(/BRIEF_INVALID_CONDITIONAL_REFERENCE/)
    })
  })

  describe("browse manifest binding authority", () => {
    it("rejects forged browse manifest version, status, path, and SHA fixtures", () => {
      const taxonomy = resolveServiceTaxonomyRelease(
        currentServiceTaxonomyReviewReleaseId
      ).data
      const availability = resolveServiceLaunchAvailabilityRelease(
        currentServiceLaunchAvailabilityReviewReleaseId
      ).data
      const binding = resolveServiceBrowseBundleBinding(
        bundleManifestJson.currentReviewBundleId ?? ""
      )
      const bundle = binding.bundle
      const manifestEntry = binding.manifestEntry

      const forgedVersion = {
        ...manifestEntry,
        version: "9.9.9-forged",
      }
      expect(() =>
        buildBrowseBundleBindingRegistry({
          manifest: {
            schema: "service-release-bundle-manifest/v1",
            domain: "services",
            currentReviewBundleId: bundle.release.id,
            bundles: [forgedVersion],
          },
          bindings: [{ bundle, taxonomy, availability }],
        })
      ).toThrow(/BROWSE_MANIFEST_ENTRY_VERSION_MISMATCH/)

      const forgedStatus = {
        ...manifestEntry,
        status: "published",
      }
      expect(() =>
        buildBrowseBundleBindingRegistry({
          manifest: {
            schema: "service-release-bundle-manifest/v1",
            domain: "services",
            currentReviewBundleId: bundle.release.id,
            bundles: [forgedStatus],
          },
          bindings: [{ bundle, taxonomy, availability }],
        })
      ).toThrow(/BROWSE_MANIFEST_ENTRY_STATUS_MISMATCH/)

      const forgedPath = {
        ...manifestEntry,
        artifactPath: "data/forged/path.json",
      }
      expect(() =>
        buildBrowseBundleBindingRegistry({
          manifest: {
            schema: "service-release-bundle-manifest/v1",
            domain: "services",
            currentReviewBundleId: bundle.release.id,
            bundles: [forgedPath],
          },
          bindings: [{ bundle, taxonomy, availability }],
        })
      ).toThrow(/BROWSE_MANIFEST_ENTRY_ARTIFACT_PATH_MISMATCH/)

      const forgedSha = {
        ...manifestEntry,
        sha256: "not-a-valid-sha",
      }
      expect(() =>
        buildBrowseBundleBindingRegistry({
          manifest: {
            schema: "service-release-bundle-manifest/v1",
            domain: "services",
            currentReviewBundleId: bundle.release.id,
            bundles: [forgedSha],
          },
          bindings: [{ bundle, taxonomy, availability }],
        })
      ).toThrow(/BROWSE_MANIFEST_ENTRY_INVALID_SHA256/)
    })

    it("requires bindings only for selected bundles and exposes verified manifest entries", () => {
      const taxonomy = resolveServiceTaxonomyRelease(
        currentServiceTaxonomyReviewReleaseId
      ).data
      const availability = resolveServiceLaunchAvailabilityRelease(
        currentServiceLaunchAvailabilityReviewReleaseId
      ).data
      const binding = resolveServiceBrowseBundleBinding(
        bundleManifestJson.currentReviewBundleId ?? ""
      )
      const bundle = binding.bundle
      const historicalEntry = {
        id: "service-release-bundle-historical-candidate",
        version: "0.0.1-candidate.0",
        status: "candidate",
        artifactPath:
          "data/taxonomy/services/releases/service-release-bundle-historical-candidate.json",
        sha256: "c".repeat(64),
      }

      const registry = buildBrowseBundleBindingRegistry({
        manifest: {
          schema: "service-release-bundle-manifest/v1",
          domain: "services",
          currentReviewBundleId: bundle.release.id,
          bundles: [binding.manifestEntry, historicalEntry],
        },
        bindings: [{ bundle, taxonomy, availability }],
      })

      expect(registry.getVerifiedManifestEntry(bundle.release.id)).toEqual(
        binding.manifestEntry
      )
      expect(() => registry.resolve(bundle.release.id)).not.toThrow()
      expect(() => registry.resolve(historicalEntry.id)).toThrow(
        /BROWSE_UNKNOWN_BINDING/
      )
    })
  })

  describe("domain manifest authority immutability", () => {
    it("deep-freezes each domain-manifest entry object", () => {
      const authority = freezeServiceReleaseDomainManifestAuthority({
        taxonomy: [
          {
            id: "taxonomy-test",
            version: "1.0.0",
            status: "candidate",
            artifactPath: "data/taxonomy/services/releases/taxonomy-test.json",
            sha256: "d".repeat(64),
          },
        ],
        gigSchema: [],
        briefSchema: [],
        availability: [],
      })

      const entry = authority.taxonomy[0]
      expect(Object.isFrozen(authority)).toBe(true)
      expect(Object.isFrozen(authority.taxonomy)).toBe(true)
      expect(Object.isFrozen(entry)).toBe(true)
      expect(() => {
        ;(entry as { version: string }).version = "mutated"
      }).toThrow()
    })
  })
})

describe("PR-RELEASES R1.3.3 public browse import closure", () => {
  it("keeps browse bindings free of gig and brief artifact imports", () => {
    const bindingsSource = readFileSync(
      join(process.cwd(), "lib/taxonomy/data/service-browse-bundle-bindings.ts"),
      "utf8"
    )
    const registrySource = readFileSync(
      join(
        process.cwd(),
        "lib/taxonomy/data/service-browse-bundle-binding-registry.ts"
      ),
      "utf8"
    )
    const combined = `${bindingsSource}\n${registrySource}`
    expect(combined).not.toMatch(/service-gig-release-registry/)
    expect(combined).not.toMatch(/service-brief-release-registry/)
    expect(combined).not.toMatch(/resolveServiceGigRelease/)
    expect(combined).not.toMatch(/resolveServiceBriefRelease/)
  })
})
