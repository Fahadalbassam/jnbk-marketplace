import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

import {
  serializeJson,
  sha256Bytes,
  writeImmutableJson,
  writeImmutableText,
} from "./immutable-artifact-writer.mjs"
import { buildVnx1DDevelopmentCandidateMobileExport } from "./export-mobile-taxonomy.mjs"

const RUN_DATE = "2026-08-10"
const TIMEZONE = "Asia/Riyadh"

export const VNX1_D_PATHS = Object.freeze({
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  vocabulary:
    "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json",
  migration:
    "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json",
  b2bManifest:
    "data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json",
  expansion:
    "data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json",
  gig: "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
  brief:
    "data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json",
  vnx1CManifest:
    "data/taxonomy/services/curation/service-vnx1-c-gig-brief-authority-manifest-2026-08-10.json",
  legacyAvailability:
    "data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-3.json",
  bundleManifest:
    "data/taxonomy/services/service-release-bundle.release-manifest.json",
  reviewBundle:
    "data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json",
  taxonomyManifest:
    "data/taxonomy/services/service-taxonomy.release-manifest.json",
  gigManifest:
    "data/taxonomy/services/service-gig-schema.release-manifest.json",
  briefManifest:
    "data/taxonomy/services/service-brief-schema.release-manifest.json",
  availabilityManifest:
    "data/taxonomy/services/service-launch-availability.release-manifest.json",
  taxonomyOutput:
    "data/taxonomy/services/releases/service-taxonomy-vnext-composition-candidate-2026-08-10.json",
  availabilityOutput:
    "data/taxonomy/services/releases/service-launch-availability-vnext-candidate-2026-08-10.json",
  facetOutput:
    "data/taxonomy/services/curation/service-public-facets-vnext-candidate-2026-08-10.json",
  mobileOutput:
    "data/taxonomy/mobile/service-taxonomy-vnext-mobile-development-candidate-2026-08-10.json",
  bundleOutput:
    "data/taxonomy/services/releases/service-release-bundle-vnext-review-candidate-2026-08-10.json",
  manifestOutput:
    "data/taxonomy/services/curation/service-vnx1-d-availability-facets-mobile-bundle-authority-manifest-2026-08-10.json",
  ownerPack:
    "docs/release-reviews/2026-08-10_service-vnext-vnx1-e-owner-review-pack.md",
})

export const VNX1_D_EXPECTED_SHA256 = Object.freeze({
  structure: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  vocabulary:
    "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  migration: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
  b2bManifest:
    "95db897be55802f892316233c4951e9e951126b0aa72f72debce24b980dfc0aa",
  expansion: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
  gig: "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80",
  brief: "c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8",
  vnx1CManifest:
    "272b522cf7f722d3f8b2da8d672413e5d3153b1498ecc97e846b81fc270c4b7b",
  legacyAvailability:
    "d4a7d73b791d09e47b50435a282bd27c896e7d3fb76b9e05b65e02c08890d6cd",
  bundleManifest:
    "763136dd99f656a1092ca27357b7fb1e312ea4962a726e9795853585864bcfca",
  reviewBundle:
    "12eafacd6eee96d8032c5723c3aadd4624f2b9c052be93b983f8c6d7c49874ba",
  taxonomyManifest:
    "c8136ffe281ffc5b6e7c589cec3290921b6661b3a5e136f3747b595842c84d63",
  gigManifest:
    "434bf08e42c05138303728abf87b6f6fedcf2e00daa0b044c8bd38770e9ba21a",
  briefManifest:
    "262d66eaf9a3ff75d102c3cc00ca754018409c551ce1301feab9f4aca37ae8d2",
  availabilityManifest:
    "fa33a7af9402e6a77e047711220a17ba21a42b7c1602998fd21b6797381e31ce",
})

const IDS = Object.freeze({
  taxonomy: "service-taxonomy-vnext-composition-candidate-2026-08-10",
  availability: "service-launch-availability-vnext-candidate-2026-08-10",
  facets: "service-public-facets-vnext-candidate-2026-08-10",
  mobile: "service-taxonomy-vnext-mobile-development-candidate-2026-08-10",
  bundle: "service-release-bundle-vnext-review-candidate-2026-08-10",
  manifest:
    "service-vnx1-d-availability-facets-mobile-bundle-authority-manifest-2026-08-10",
})

const VERSIONS = Object.freeze({
  taxonomy: "0.2.0-candidate.1",
  availability: "0.2.0-candidate.1",
  facets: "0.1.0-candidate.1",
  mobile: "0.1.0-candidate.1",
  bundle: "0.2.0-candidate.1",
  manifest: "0.1.0-candidate.1",
})

const SAFE_DIRECT_METADATA = Object.freeze([
  "language",
  "target-audience",
  "industry",
  "tone",
  "logo-style",
  "logo-type",
  "file-formats",
  "brand-guide-included",
  "source-files-included",
  "print-ready",
  "seo-included",
  "research-included",
  "citations-included",
  "track-changes",
  "translation-direction",
  "aspect-ratio",
  "resolution",
  "captions-included",
  "script-included",
  "storyboard-included",
  "voiceover-included",
  "project-files-included",
  "noise-reduction",
  "stems-included",
  "usage-rights-tier",
  "backend-included",
  "deployment-included",
  "tests-included",
  "documentation-included",
  "support-duration",
  "refresh-setup",
  "rls-included",
  "delivery-artifact",
  "deliverable-format",
  "financial-model-included",
  "depth-level",
  "session-length",
  "homework-included",
  "mock-exam-included",
  "study-plan-included",
  "website-type",
  "website-features",
  "plugins",
  "project-scale",
  "data-sensitivity-level",
])

const SAFE_PRESET_METADATA = Object.freeze([
  "primary-language",
  "region-focus",
  "deliverable-formats",
  "design-tools",
  "design-style",
  "brand-assets",
  "ui-platforms",
  "marketing-platforms",
  "marketing-objective",
  "seo-scope",
  "analytics-tools",
  "email-platforms",
  "writing-tone",
  "content-type",
  "citation-style",
  "word-language",
  "translation-target-language",
  "target-language",
  "video-tools",
  "video-style",
  "subtitles-language",
  "audio-role",
  "instruments",
  "daw-tools",
  "genre",
  "voice-gender",
  "voice-age",
  "accent-en",
  "voice-style",
  "web-languages",
  "web-frontend-frameworks",
  "web-backend-frameworks",
  "mobile-stack",
  "ecommerce-platforms",
  "cms-platforms",
  "databases",
  "api-types",
  "auth-methods",
  "cloud-providers",
  "devops-tools",
  "qa-tools",
  "security-domain",
  "integration-targets",
  "platform-target",
  "data-tools",
  "data-sources",
  "dashboard-type",
  "ml-frameworks",
  "business-stage",
  "business-doc",
  "pm-tools",
  "va-tasks",
  "accounting-scope",
  "hr-scope",
  "coaching-focus",
  "fitness-goal",
  "travel-type",
  "event-type",
  "fashion-service",
  "edu-level",
  "exam-type",
  "tutoring-subject",
  "prog-tutoring-lang",
  "career-focus",
])

const BOUNDED_NUMERIC_METADATA = Object.freeze([
  "expected-volume",
  "area-size",
  "source-record-count",
  "image-count",
  "shoot-duration-minutes",
  "subject-count",
])

const FREE_TEXT_METADATA = Object.freeze([
  "dimensions",
  "service-scope",
  "deliverable-scope",
  "work-unit",
  "period-context",
])

const UNBOUNDED_NUMERIC_METADATA = Object.freeze([
  "slides-count",
  "post-quantity",
  "revisions-included",
  "word-count",
  "video-length",
  "scenes-count",
  "audio-length",
  "tracks-count",
  "episodes-count",
  "pages-count",
  "screens-count",
  "features-modules",
  "data-sources-count",
  "dashboard-pages",
  "sessions-count",
])

const B2B_PUBLIC_REGISTRIES = Object.freeze([
  ["skills", "facet.skill", "skill", "Skills", "المهارات"],
  [
    "toolsSoftware",
    "facet.tool-software",
    "tool-software",
    "Tools and software",
    "الأدوات والبرامج",
  ],
  ["platforms", "facet.platform", "platform", "Platforms", "المنصات"],
  [
    "frameworksSdks",
    "facet.framework-sdk",
    "framework-sdk",
    "Frameworks and SDKs",
    "أطر العمل وحزم التطوير",
  ],
  [
    "programmingLanguages",
    "facet.programming-language",
    "programming-language",
    "Programming languages",
    "لغات البرمجة",
  ],
  [
    "specializations",
    "facet.specialization",
    "specialization",
    "Specializations",
    "التخصصات",
  ],
  [
    "deliverables",
    "facet.deliverable",
    "deliverable",
    "Deliverables",
    "المخرجات",
  ],
])

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

function loadVerified(name) {
  const bytes = readFileSync(VNX1_D_PATHS[name])
  const actual = sha256(bytes)
  if (actual !== VNX1_D_EXPECTED_SHA256[name]) {
    throw new Error(
      `${name} authority drift: expected ${VNX1_D_EXPECTED_SHA256[name]}, received ${actual}`
    )
  }
  return JSON.parse(bytes.toString("utf8"))
}

function release(id, version, extra = {}) {
  return {
    id,
    domain: "services",
    version,
    status: "candidate",
    generatedAt: RUN_DATE,
    timezone: TIMEZONE,
    ...extra,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  }
}

function pin(id, version, artifactPath, sha256Value) {
  return { id, version, artifactPath, sha256: sha256Value }
}

function sourcePin(name, artifact) {
  return pin(
    artifact.release.id,
    artifact.release.version,
    VNX1_D_PATHS[name],
    VNX1_D_EXPECTED_SHA256[name]
  )
}

function outputPin(kind, artifact, sha256Value) {
  return pin(
    artifact.release.id,
    artifact.release.version,
    VNX1_D_PATHS[`${kind}Output`],
    sha256Value
  )
}

function localized(labels, nativeReviewRequired = true) {
  return {
    en: String(labels?.en ?? "Candidate label"),
    ar: String(labels?.ar ?? labels?.en ?? "Candidate label"),
    nativeReviewRequired,
  }
}

function titleCase(value) {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function unique(values) {
  return [...new Set(values)]
}

function countBy(values) {
  return Object.fromEntries(
    unique(values)
      .sort((left, right) => left.localeCompare(right, "en"))
      .map((value) => [value, values.filter((item) => item === value).length])
  )
}

function objectSha(value) {
  return sha256Bytes(Buffer.from(serializeJson(value), "utf8"))
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function composeGigKeys(gig, leaf) {
  const spec = gig.categorySpecs[leaf.leafKey]
  assert(spec, `Missing Gig spec for ${leaf.leafKey}`)
  return unique([
    ...(gig.categoryDefaultKeys[leaf.rootKey] ?? []),
    ...spec.metadata.required,
    ...spec.metadata.optional,
    ...(gig.subcategoryAugmentKeys[leaf.leafKey] ?? []),
  ])
}

function buildTaxonomyComposition(sources) {
  const { structure, vocabulary, migration, b2bManifest } = sources
  const nodes = structure.categories
  const leaves = nodes.filter(
    (node) => node.nodeType === "leaf" && node.selectable === true
  )
  const registryCounts = Object.fromEntries(
    Object.entries(vocabulary.registries).map(([key, values]) => [
      key,
      values.length,
    ])
  )
  const targetCount = Object.values(registryCounts).reduce(
    (total, count) => total + count,
    0
  )
  const activeTargetCount = Object.values(vocabulary.registries)
    .flat()
    .filter(
      (entry) =>
        !entry.replacementMetadata ||
        !Object.hasOwn(entry.replacementMetadata, "canonicalId")
    ).length
  const deferred = migration.mappings.filter(
    (row) => row.proposedAction === "REVIEW_REQUIRED"
  )
  assert(
    nodes.length === 198 && leaves.length === 136,
    "Structure totals drift"
  )
  assert(Object.keys(registryCounts).length === 12, "Registry count drift")
  assert(
    targetCount === 733 &&
      activeTargetCount === 732 &&
      activeTargetCount === b2bManifest.summary.finalActiveTargetTotal,
    "B2B target totals drift"
  )
  assert(
    vocabulary.semanticRelationships.length === 92 &&
      vocabulary.semanticRelationshipRetirements.length === 1 &&
      vocabulary.crossRegistryRelationships.length === 7,
    "B2B semantic relationship totals drift"
  )
  assert(
    migration.mappings.length === 700 &&
      deferred.length === 65 &&
      deferred.every((row) => row.targetIds.length === 0),
    "B2B migration/deferred totals drift"
  )
  return {
    schema: "service-taxonomy-vnext-composition-authority/v1",
    release: release(IDS.taxonomy, VERSIONS.taxonomy),
    components: {
      structureCandidate: sourcePin("structure", structure),
      b2bVocabularyCandidate: sourcePin("vocabulary", vocabulary),
      b2bMigrationCandidate: sourcePin("migration", migration),
      b2bAuthorityManifest: sourcePin("b2bManifest", b2bManifest),
    },
    compositionContract: {
      bindingMode: "EXACT_SHA_REFERENCE_COMPOSITION",
      structureOnlyInput: true,
      materializedLegacySkills: false,
      flattenedSemanticRegistries: false,
      categoryApplicabilityPreserved: true,
      replacementDeprecationPreserved: true,
      semanticRelationshipsPreserved: true,
      runtimeManifestRegistration: false,
      runtimeResolvableById: false,
    },
    summary: {
      structure: {
        nodeCount: nodes.length,
        rootCount: nodes.filter((node) => node.nodeType === "root").length,
        groupCount: nodes.filter((node) => node.nodeType === "group").length,
        selectableLeafCount: leaves.length,
      },
      semanticVocabulary: {
        registryCount: Object.keys(registryCounts).length,
        registryCounts,
        targetCount,
        activeTargetCount,
        semanticRelationshipCount: vocabulary.semanticRelationships.length,
        semanticRelationshipRetirementCount:
          vocabulary.semanticRelationshipRetirements.length,
        crossRegistryRelationshipCount:
          vocabulary.crossRegistryRelationships.length,
        allNativeReviewRequired: Object.values(vocabulary.registries)
          .flat()
          .every((entry) => entry.nativeReviewRequired === true),
      },
      migration: {
        sourceRowCount: migration.mappings.length,
        resolvedSourceRowCount: migration.mappings.length - deferred.length,
        deferredSourceRowCount: deferred.length,
        promotedDeferredSourceRowCount: 0,
        arabicCollisionCount: migration.arabicLabelCollisions.length,
      },
      structureOnlyInput: true,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
  }
}

function buildAvailability(sources, taxonomyComponent, taxonomySha) {
  const {
    structure,
    expansion,
    gig,
    brief,
    vnx1CManifest,
    legacyAvailability,
  } = sources
  const categoryByKey = new Map(
    structure.categories.map((category) => [category.key, category])
  )
  const legacyByKey = new Map(
    legacyAvailability.entries.map((entry) => [entry.categoryKey, entry])
  )
  const entries = expansion.leaves.map((leaf) => {
    const category = categoryByKey.get(leaf.leafKey)
    assert(category, `Missing structure leaf ${leaf.leafKey}`)
    const legacyRows = leaf.sourceLegacyLeafKeys.map((key) => {
      const row = legacyByKey.get(key)
      assert(row, `Missing legacy availability row ${key}`)
      return row
    })
    const safeDirectReuse =
      leaf.expansionMode === "DIRECT_REUSE" &&
      legacyRows.length === 1 &&
      legacyRows[0].proposedState === "ENABLED" &&
      leaf.structureLaunchGate === "STANDARD_POLICY_REVIEW" &&
      leaf.policy.safetyReviewRequired === false &&
      leaf.policy.credentialPolicyRequired === false
    const state = safeDirectReuse ? "ENABLED" : "COMING_SOON"
    const gigKeys = composeGigKeys(gig, leaf)
    const hasServiceAreaMode = gigKeys.includes("service-area-mode")
    const hasLocationMode = gigKeys.includes("location-mode")
    const supportedDeliveryModes = hasServiceAreaMode
      ? ["REMOTE", "ON_SITE", "HYBRID"]
      : hasLocationMode
        ? ["REMOTE", "ON_SITE"]
        : []
    const onSite = supportedDeliveryModes.includes("ON_SITE")
    const evidenceClasses = unique([
      ...(leaf.policy.safetyReviewRequired
        ? ["CATEGORY_SAFETY_REVIEW_RECORD"]
        : []),
      ...(leaf.policy.credentialPolicyRequired
        ? ["PROVIDER_CREDENTIAL_OR_LICENSE_EVIDENCE"]
        : []),
      ...(onSite ? ["BROAD_SERVICE_AREA_POLICY_REVIEW"] : []),
    ])
    const reasonCode = safeDirectReuse
      ? "DIRECT_REUSE_STANDARD_DIGITAL_CARRY_FORWARD"
      : leaf.expansionMode === "DIRECT_REUSE"
        ? legacyRows[0]?.proposedState === "COMING_SOON"
          ? "DIRECT_REUSE_LEGACY_COMING_SOON_RETAINED"
          : "DIRECT_REUSE_NARROWED_FOR_VNEXT_POLICY_REVIEW"
        : `${leaf.expansionMode}_REQUIRES_FRESH_VNEXT_REVIEW`
    const unresolvedReasons = unique([
      `${leaf.expansionMode} mapping requires ${
        leaf.expansionMode === "DIRECT_REUSE"
          ? "state review"
          : "fresh vNext evidence"
      }`,
      ...(legacyRows.length > 0
        ? [
            `legacy state trace: ${legacyRows.map((row) => `${row.categoryKey}=${row.proposedState}`).join(", ")}`,
          ]
        : ["no legacy availability source exists"]),
      ...(leaf.structureLaunchGate !== "STANDARD_POLICY_REVIEW"
        ? [`structure launch gate is ${leaf.structureLaunchGate}`]
        : []),
      ...(leaf.policy.safetyReviewRequired
        ? ["safety review is unresolved"]
        : []),
      ...(leaf.policy.credentialPolicyRequired
        ? ["credential/evidence review is unresolved"]
        : []),
      ...(leaf.vocabularyDependencies.deferredSourceIds.length > 0
        ? [
            `${leaf.vocabularyDependencies.deferredSourceIds.length} B2B source dependency reference(s) remain targetless`,
          ]
        : []),
      ...(onSite ? ["broad-area/on-site policy requires owner review"] : []),
      [
        "the shared 129-field Client Brief Arabic/editorial queue is unresolved",
      ],
    ])
    const rationale = safeDirectReuse
      ? `${leaf.leafKey} directly reuses ${legacyRows[0].categoryKey}; the legacy row was ENABLED, the vNext launch gate is standard, and no new safety or credential gate applies. VNX1-E owner/editorial review is still required.`
      : `${leaf.leafKey} remains fail-closed as COMING_SOON: ${unresolvedReasons.join("; ")}.`
    const traceDisposition = (row) =>
      safeDirectReuse ||
      (leaf.expansionMode === "DIRECT_REUSE" &&
        row.proposedState === "COMING_SOON")
        ? "CARRIED"
        : leaf.expansionMode === "DIRECT_REUSE"
          ? "NARROWED"
          : leaf.expansionMode === "SPLIT_CHILD"
            ? "SPLIT"
            : "SUPERSEDED"
    return {
      leafKey: leaf.leafKey,
      taxonomyNodeId: category.key,
      rootKey: leaf.rootKey,
      groupKey: leaf.groupKey,
      labels: localized(
        category.labels,
        category.nativeReviewRequired === true
      ),
      sourceLegacyLeafKeys: leaf.sourceLegacyLeafKeys,
      expansionMode: leaf.expansionMode,
      legacyAvailabilityTrace: legacyRows.map((row) => {
        const disposition = traceDisposition(row)
        return {
          categoryKey: row.categoryKey,
          state: row.proposedState,
          carriedForward: disposition === "CARRIED",
          disposition,
          rationale:
            disposition === "CARRIED"
              ? `${row.categoryKey} ${row.proposedState} is retained only as this candidate recommendation; it is not owner approval or runtime authority.`
              : disposition === "NARROWED"
                ? `${row.categoryKey} ${row.proposedState} is narrowed because new vNext policy gates apply.`
                : disposition === "SPLIT"
                  ? `${row.categoryKey} contributes to split child ${leaf.leafKey}; its state is not inherited automatically.`
                  : `${row.categoryKey} contributes provenance to ${leaf.expansionMode} target ${leaf.leafKey}; its state is superseded pending fresh review.`,
        }
      }),
      candidateRecommendedState: state,
      candidateSelectable: state === "ENABLED",
      effectiveRuntimeActive: false,
      effectiveRuntimeSelectable: false,
      supportedDeliveryModes,
      onSiteLocationRequirement: onSite ? "OWNER_REVIEW_REQUIRED" : "NONE",
      publicLocationGranularity: onSite
        ? "BROAD_AREA_ONLY_IF_APPROVED"
        : "NONE",
      privateLocationDetails: onSite
        ? ["PRECISE_ADDRESS", "ENTRY_INSTRUCTIONS", "PERSONAL_CONTACT"]
        : [],
      reasonCode,
      rationale,
      policyClassification: leaf.structureLaunchGate,
      regulatedOrHighRisk:
        leaf.structureLaunchGate !== "STANDARD_POLICY_REVIEW" ||
        leaf.policy.safetyReviewRequired ||
        leaf.policy.credentialPolicyRequired,
      safetyReviewRequired: leaf.policy.safetyReviewRequired,
      credentialEvidenceReviewRequired: leaf.policy.credentialPolicyRequired,
      credentialPosture: leaf.policy.credentialPolicyRequired
        ? "POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK"
        : "NONE",
      prohibitedUnsupportedPosture:
        state === "COMING_SOON"
          ? "FAIL_CLOSED_COMING_SOON"
          : "NO_PROHIBITED_OR_DISABLED_AUTHORITY",
      taxonomyLabelNativeReviewRequired: category.nativeReviewRequired === true,
      arabicEditorialReviewRequired: true,
      publicEvidenceSummary: {
        ordinaryProfileCredentialSelfDeclarationPermitted: true,
        selfDeclaredEvidenceSatisfiesCategoryGate: false,
        enabledSelfDeclaredStateAuthorized: false,
        jnbkReviewRequired: leaf.policy.credentialPolicyRequired,
        publicationBlocked: true,
        disclosure: localized(
          {
            en: "Provider-submitted credential — not verified by JNBK.",
            ar: "بيانات اعتماد مقدمة من مزود الخدمة — لم تتحقق منها جَنْبَك.",
          },
          true
        ),
      },
      privateEvidencePolicy: {
        evidenceClasses,
        adminReviewRequired:
          leaf.policy.safetyReviewRequired ||
          leaf.policy.credentialPolicyRequired ||
          onSite,
        expiryRenewalPosture: leaf.policy.credentialPolicyRequired
          ? "OWNER_POLICY_REQUIRED; earliest document expiry and at most one year if later approved"
          : "NOT_APPLICABLE",
        releaseGate: `${leaf.structureLaunchGate}; VNX1-E owner decision required`,
        publicDocumentContentAllowed: false,
      },
      dependencies: {
        b2bDeferredSourceIds: leaf.vocabularyDependencies.deferredSourceIds,
        gigCandidateId: gig.release.id,
        briefCandidateId: brief.release.id,
        taxonomyComponentId: taxonomyComponent.release.id,
        policyEvidenceSources: [
          VNX1_D_PATHS.expansion,
          VNX1_D_PATHS.legacyAvailability,
          VNX1_D_PATHS.vnx1CManifest,
        ],
      },
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
      ownerReviewRequired: true,
    }
  })
  const stateCounts = countBy(
    entries.map((entry) => entry.candidateRecommendedState)
  )
  const expansionModeCounts = countBy(
    entries.map((entry) => entry.expansionMode)
  )
  assert(
    JSON.stringify(stateCounts) ===
      JSON.stringify({ COMING_SOON: 101, ENABLED: 35 }),
    `Availability recommendation counts drift: ${JSON.stringify(stateCounts)}`
  )
  assert(
    entries.filter((entry) => entry.safetyReviewRequired).length === 42 &&
      entries.filter((entry) => entry.credentialEvidenceReviewRequired)
        .length === 27,
    "Availability review queue totals drift"
  )
  return {
    schema: "service-launch-availability-vnext-authority/v1",
    release: release(IDS.availability, VERSIONS.availability),
    pinnedAuthorities: {
      taxonomyComponent: outputPin("taxonomy", taxonomyComponent, taxonomySha),
      leafExpansionAuthority: sourcePin("expansion", expansion),
      legacyAvailabilityCandidate: sourcePin(
        "legacyAvailability",
        legacyAvailability
      ),
      gigSchemaCandidate: sourcePin("gig", gig),
      briefSchemaCandidate: sourcePin("brief", brief),
      vnx1CAuthorityManifest: sourcePin("vnx1CManifest", vnx1CManifest),
    },
    entries,
    summary: {
      coverage: "136/136",
      recommendationCounts: stateCounts,
      candidateSelectableCount: entries.filter(
        (entry) => entry.candidateSelectable
      ).length,
      effectiveRuntimeEnabledCount: 0,
      effectiveRuntimeSelectableCount: 0,
      safetyReviewCount: entries.filter((entry) => entry.safetyReviewRequired)
        .length,
      credentialEvidenceReviewCount: entries.filter(
        (entry) => entry.credentialEvidenceReviewRequired
      ).length,
      enabledSelfDeclaredRecommendationCount: 0,
      ordinaryProfileCredentialSelfDeclarationPermittedCount: entries.length,
      selfDeclaredEvidenceSatisfiesCategoryGateCount: 0,
      deliveryModeBoundLeafCount: entries.filter(
        (entry) => entry.supportedDeliveryModes.length > 0
      ).length,
      onSiteReviewLeafCount: entries.filter(
        (entry) => entry.onSiteLocationRequirement !== "NONE"
      ).length,
      legacyAvailabilitySourceCount: legacyAvailability.entries.length,
      expansionModeCounts,
      untracedAvailabilityMappingCount: 0,
      b2bDeferredSourceCount: 65,
      b2bDeferredPromotedCount: 0,
      ownerReviewRequiredCount: entries.length,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
  }
}

function facetDefinition({
  id,
  publicKey,
  labels,
  dataType,
  allowedValues,
  numericRule = null,
  applicableLeafKeys,
  sourceAuthority,
  cardinality,
  maxSelections,
  projection = "STABLE_ID_ONLY",
  nativeReviewRequired = true,
  provenance,
}) {
  return {
    id,
    publicKey,
    labels: localized(labels, nativeReviewRequired),
    dataType,
    allowedValues,
    numericRule,
    applicableLeafKeys,
    sourceAuthority,
    candidateFilterEligible: true,
    filterable: false,
    sortable: false,
    runtimeFilterable: false,
    runtimeSortable: false,
    cardinality,
    maxSelections,
    publicDtoProjection: projection,
    nativeReviewRequired,
    ownerApproved: false,
    provenance,
  }
}

function buildFacets(
  sources,
  taxonomyComponent,
  taxonomySha,
  availability,
  availabilitySha
) {
  const { structure, expansion, vocabulary, gig, brief } = sources
  const leaves = expansion.leaves
  const leafKeys = leaves.map((leaf) => leaf.leafKey)
  const availabilityByLeaf = new Map(
    availability.entries.map((entry) => [entry.leafKey, entry])
  )
  const composedKeysByLeaf = new Map(
    leaves.map((leaf) => [leaf.leafKey, composeGigKeys(gig, leaf)])
  )
  const usedGigKeys = new Set([...composedKeysByLeaf.values()].flat())
  const definitions = []
  const perLeafValues = Object.fromEntries(leafKeys.map((key) => [key, {}]))
  const categoryByKey = new Map(
    structure.categories.map((category) => [category.key, category])
  )

  const addDefinition = (definition, valuesForLeaf) => {
    definitions.push(definition)
    for (const leafKey of definition.applicableLeafKeys) {
      perLeafValues[leafKey][definition.id] = valuesForLeaf(leafKey)
    }
  }

  addDefinition(
    facetDefinition({
      id: "facet.category",
      publicKey: "category",
      labels: { en: "Category", ar: "الفئة" },
      dataType: "ENUM",
      allowedValues: leafKeys.map((leafKey) => {
        const category = categoryByKey.get(leafKey)
        return {
          id: leafKey,
          labels: localized(category.labels, category.nativeReviewRequired),
        }
      }),
      applicableLeafKeys: leafKeys,
      sourceAuthority: {
        kind: "TAXONOMY",
        id: taxonomyComponent.release.id,
        fieldOrRegistry: "selectable-leaf-key",
      },
      cardinality: "SINGLE",
      maxSelections: 1,
      provenance: [VNX1_D_PATHS.structure, VNX1_D_PATHS.taxonomyOutput],
    }),
    (leafKey) => [leafKey]
  )

  const pricingValues = [
    ["packages", "Packages", "باقات"],
    ["fixed", "Fixed price", "سعر ثابت"],
    ["fixed-unit", "Fixed price per unit", "سعر ثابت لكل وحدة"],
  ].map(([id, en, ar]) => ({ id, labels: localized({ en, ar }, true) }))
  addDefinition(
    facetDefinition({
      id: "facet.pricing-mode",
      publicKey: "pricing-mode",
      labels: { en: "Pricing mode", ar: "نمط التسعير" },
      dataType: "ENUM",
      allowedValues: pricingValues,
      applicableLeafKeys: leafKeys,
      sourceAuthority: {
        kind: "GIG_FIELD",
        id: gig.release.id,
        fieldOrRegistry: "categorySpecs.pricingModeDefault",
      },
      cardinality: "SINGLE",
      maxSelections: 1,
      provenance: [VNX1_D_PATHS.gig],
    }),
    (leafKey) => [gig.categorySpecs[leafKey].pricingModeDefault]
  )

  const serviceTypeLeaves = leafKeys.filter(
    (leafKey) => gig.categorySpecs[leafKey].serviceType.required === true
  )
  const serviceTypeValues = gig.serviceTypeGroups.flatMap((group) =>
    group.localizedValues.map((value) => ({
      id: `${group.key}:${value.value}`,
      labels: localized(value.labels, value.translationReviewRequired === true),
    }))
  )
  addDefinition(
    facetDefinition({
      id: "facet.service-type",
      publicKey: "service-type",
      labels: { en: "Service type", ar: "نوع الخدمة" },
      dataType: "ENUM",
      allowedValues: serviceTypeValues,
      applicableLeafKeys: serviceTypeLeaves,
      sourceAuthority: {
        kind: "GIG_FIELD",
        id: gig.release.id,
        fieldOrRegistry: "categorySpecs.serviceType",
      },
      cardinality: "SINGLE",
      maxSelections: 1,
      provenance: [VNX1_D_PATHS.gig],
    }),
    (leafKey) => {
      const serviceType = gig.categorySpecs[leafKey].serviceType
      return serviceType.allowedValues.map(
        (value) => `${serviceType.groupKey}:${value}`
      )
    }
  )

  const deliveryLeaves = leafKeys.filter(
    (leafKey) =>
      availabilityByLeaf.get(leafKey).supportedDeliveryModes.length > 0
  )
  const deliveryId = { REMOTE: "remote", ON_SITE: "on-site", HYBRID: "hybrid" }
  addDefinition(
    facetDefinition({
      id: "facet.delivery-mode",
      publicKey: "delivery-mode",
      labels: { en: "Delivery mode", ar: "نمط تقديم الخدمة" },
      dataType: "MULTI_ENUM",
      allowedValues: [
        {
          id: "remote",
          labels: localized({ en: "Remote", ar: "عن بُعد" }, true),
        },
        {
          id: "on-site",
          labels: localized({ en: "On-site", ar: "في الموقع" }, true),
        },
        { id: "hybrid", labels: localized({ en: "Hybrid", ar: "هجين" }, true) },
      ],
      applicableLeafKeys: deliveryLeaves,
      sourceAuthority: {
        kind: "AVAILABILITY",
        id: availability.release.id,
        fieldOrRegistry: "supportedDeliveryModes",
      },
      cardinality: "MULTI",
      maxSelections: 3,
      provenance: [VNX1_D_PATHS.availabilityOutput, VNX1_D_PATHS.gig],
    }),
    (leafKey) =>
      availabilityByLeaf
        .get(leafKey)
        .supportedDeliveryModes.map((mode) => deliveryId[mode])
  )

  for (const key of SAFE_DIRECT_METADATA) {
    const field = gig.metadataFields[key]
    assert(
      field && usedGigKeys.has(key),
      `Safe Gig field missing or unused: ${key}`
    )
    const applicableLeafKeys = leafKeys.filter((leafKey) =>
      composedKeysByLeaf.get(leafKey).includes(key)
    )
    const isBoolean = field.type === "boolean"
    const allowedValues = isBoolean
      ? [
          { id: "false", labels: localized({ en: "No", ar: "لا" }, false) },
          { id: "true", labels: localized({ en: "Yes", ar: "نعم" }, false) },
        ]
      : (
          field.options ?? field.localizedOptions.map((option) => option.value)
        ).map((id) => {
          const localizedOption = field.localizedOptions?.find(
            (option) => option.value === id
          )
          return {
            id,
            labels: localized(
              localizedOption?.labels ?? {
                en: titleCase(id),
                ar: titleCase(id),
              },
              localizedOption?.translationReviewRequired !== false
            ),
          }
        })
    const multi = field.type === "multi-select"
    addDefinition(
      facetDefinition({
        id: `facet.gig-${key}`,
        publicKey: `gig-${key}`,
        labels: field.labels ?? { en: titleCase(key), ar: titleCase(key) },
        dataType: isBoolean ? "BOOLEAN" : multi ? "MULTI_ENUM" : "ENUM",
        allowedValues,
        applicableLeafKeys,
        sourceAuthority: {
          kind: "GIG_FIELD",
          id: gig.release.id,
          fieldOrRegistry: key,
        },
        cardinality: multi ? "MULTI" : "SINGLE",
        maxSelections: multi
          ? Math.min(
              field.constraints?.maxSelections ?? allowedValues.length,
              20
            )
          : 1,
        projection: isBoolean ? "BOOLEAN_ONLY" : "STABLE_ID_ONLY",
        nativeReviewRequired: field.translationReviewRequired === true,
        provenance: [VNX1_D_PATHS.gig],
      }),
      () => allowedValues.map((value) => value.id)
    )
  }

  for (const key of SAFE_PRESET_METADATA) {
    const field = gig.presetFieldDefinitions[key]
    assert(
      field && usedGigKeys.has(key),
      `Safe preset field missing or unused: ${key}`
    )
    const options = gig.optionSets[field.optionsKey]
    assert(options, `Missing option set ${field.optionsKey}`)
    const allowedValues = options.map((option) => ({
      id: option.key,
      labels: localized(option.labels, true),
    }))
    const applicableLeafKeys = leafKeys.filter((leafKey) =>
      composedKeysByLeaf.get(leafKey).includes(key)
    )
    const multi = field.type === "multiselect"
    addDefinition(
      facetDefinition({
        id: `facet.gig-${key}`,
        publicKey: `gig-${key}`,
        labels: { en: titleCase(key), ar: titleCase(key) },
        dataType: multi ? "MULTI_ENUM" : "ENUM",
        allowedValues,
        applicableLeafKeys,
        sourceAuthority: {
          kind: "GIG_FIELD",
          id: gig.release.id,
          fieldOrRegistry: key,
        },
        cardinality: multi ? "MULTI" : "SINGLE",
        maxSelections: multi
          ? Math.min(field.maxSelections ?? allowedValues.length, 20)
          : 1,
        nativeReviewRequired: true,
        provenance: [VNX1_D_PATHS.gig],
      }),
      () => allowedValues.map((value) => value.id)
    )
  }

  for (const key of BOUNDED_NUMERIC_METADATA) {
    const field = gig.metadataFields[key]
    assert(
      field && usedGigKeys.has(key),
      `Bounded Gig number missing or unused: ${key}`
    )
    const applicableLeafKeys = leafKeys.filter((leafKey) =>
      composedKeysByLeaf.get(leafKey).includes(key)
    )
    addDefinition(
      facetDefinition({
        id: `facet.gig-${key}`,
        publicKey: `gig-${key}`,
        labels: field.labels,
        dataType: "BOUNDED_INTEGER",
        allowedValues: [],
        numericRule: {
          min: field.constraints.min,
          max: field.constraints.max,
          integerOnly: true,
        },
        applicableLeafKeys,
        sourceAuthority: {
          kind: "GIG_FIELD",
          id: gig.release.id,
          fieldOrRegistry: key,
        },
        cardinality: "SINGLE",
        maxSelections: 1,
        projection: "BOUNDED_INTEGER_ONLY",
        nativeReviewRequired: field.translationReviewRequired === true,
        provenance: [VNX1_D_PATHS.gig],
      }),
      () => []
    )
  }

  const targetRegistry = new Map()
  for (const [registryName, values] of Object.entries(vocabulary.registries)) {
    for (const value of values) targetRegistry.set(value.id, registryName)
  }
  const optionalIdsByLeaf = new Map(
    leaves.map((leaf) => [
      leaf.leafKey,
      leaf.vocabularyDependencies.optionalResolvedTargetIds,
    ])
  )
  const publicRegistryNames = new Set(
    B2B_PUBLIC_REGISTRIES.map(([name]) => name)
  )
  const allPublicOptionalIds = unique([...optionalIdsByLeaf.values()].flat())
  assert(
    allPublicOptionalIds.length === 570 &&
      [...optionalIdsByLeaf.values()].flat().length === 897 &&
      allPublicOptionalIds.every((id) =>
        publicRegistryNames.has(targetRegistry.get(id))
      ),
    "B2B public optional dependency totals drift"
  )
  for (const [registryName, id, publicKey, en, ar] of B2B_PUBLIC_REGISTRIES) {
    const usedIds = allPublicOptionalIds.filter(
      (targetId) => targetRegistry.get(targetId) === registryName
    )
    const registryById = new Map(
      vocabulary.registries[registryName].map((entry) => [entry.id, entry])
    )
    const applicableLeafKeys = leafKeys.filter((leafKey) =>
      optionalIdsByLeaf
        .get(leafKey)
        .some((targetId) => targetRegistry.get(targetId) === registryName)
    )
    addDefinition(
      facetDefinition({
        id,
        publicKey,
        labels: { en, ar },
        dataType: "MULTI_ENUM",
        allowedValues: usedIds.map((targetId) => {
          const target = registryById.get(targetId)
          return {
            id: targetId,
            labels: localized(
              target.labels,
              target.nativeReviewRequired === true
            ),
          }
        }),
        applicableLeafKeys,
        sourceAuthority: {
          kind: "B2B_CONTEXT",
          id: vocabulary.release.id,
          fieldOrRegistry: registryName,
        },
        cardinality: "MULTI",
        maxSelections: 20,
        nativeReviewRequired: true,
        provenance: [VNX1_D_PATHS.vocabulary, VNX1_D_PATHS.expansion],
      }),
      (leafKey) =>
        optionalIdsByLeaf
          .get(leafKey)
          .filter((targetId) => targetRegistry.get(targetId) === registryName)
    )
  }

  const leafFacetBindings = Object.fromEntries(
    leafKeys.map((leafKey) => [
      leafKey,
      definitions
        .filter((definition) => definition.applicableLeafKeys.includes(leafKey))
        .map((definition) => definition.id),
    ])
  )
  const privateFacetCandidates = [
    ["client-brief-answers", "PRIVATE_BUYER_INPUT"],
    ["credential-documents", "PRIVATE_PROVIDER_EVIDENCE"],
    ["credential-status-details", "PRIVATE_ADMIN_EVIDENCE_STATE"],
    [
      "provider-evidence-types",
      "PRIVATE_EVIDENCE_REGISTRY_NO_PUBLIC_APPLICABILITY",
    ],
    ["exact-address", "PRIVATE_PRECISE_LOCATION"],
    ["contact-fields", "PRIVATE_CONTACT_DATA"],
    ["payment-refund-settlement", "PRIVATE_FINANCIAL_DATA"],
    ["moderation-flags", "PRIVATE_MODERATION_DATA"],
    ["admin-owner-notes", "PRIVATE_GOVERNANCE_DATA"],
    ["raw-upload-ids", "PRIVATE_STORAGE_REFERENCE"],
    ["raw-r2-keys", "PRIVATE_STORAGE_REFERENCE"],
    ["signed-urls", "PRIVATE_STORAGE_CAPABILITY"],
  ].map(([key, reasonCode]) => ({ key, reasonCode }))
  const rejectedFacetCandidates = [
    ...FREE_TEXT_METADATA.map((key) => [key, "UNBOUNDED_FREE_TEXT"]),
    ...UNBOUNDED_NUMERIC_METADATA.map((key) => [key, "UNBOUNDED_NUMBER"]),
    ["payments", "UNUSED_PRESET_AND_PAYMENT_CLAIM_RISK"],
    ["service-area-mode", "NORMALIZED_TO_AVAILABILITY_DELIVERY_MODE"],
    ["location-mode", "NORMALIZED_TO_AVAILABILITY_DELIVERY_MODE"],
    ["public-price", "CURRENCY_AND_BOUNDS_POLICY_DEFERRED"],
    ["city-radius", "NO_APPROVED_GEOGRAPHY_AUTHORITY"],
    ["q", "TEXT_RELEVANCE_NOT_AUTHORIZED"],
    ["sort", "ARBITRARY_SORT_NOT_AUTHORIZED"],
    ["projection", "ARBITRARY_PROJECTION_NOT_AUTHORIZED"],
    ["aggregation", "RAW_AGGREGATION_NOT_AUTHORIZED"],
    ["regex", "ARBITRARY_REGEX_NOT_AUTHORIZED"],
  ].map(([key, reasonCode]) => ({ key, reasonCode }))
  const authority = {
    schema: "service-public-facets-vnext-authority/v1",
    release: release(IDS.facets, VERSIONS.facets),
    pinnedAuthorities: {
      taxonomyComponent: outputPin("taxonomy", taxonomyComponent, taxonomySha),
      availabilityCandidate: outputPin(
        "availability",
        availability,
        availabilitySha
      ),
      gigSchemaCandidate: sourcePin("gig", gig),
      briefSchemaPrivacyBoundary: sourcePin("brief", brief),
      b2bVocabularyCandidate: sourcePin("vocabulary", vocabulary),
      leafExpansionAuthority: sourcePin("expansion", expansion),
    },
    queryContract: {
      authorityOnly: true,
      routeImplemented: false,
      indexesDefined: false,
      indexesApplied: false,
      maxFilters: 8,
      maxValuesPerFilter: 20,
      maxLimit: 50,
      exactKeysOnly: true,
      arbitraryTextSearch: false,
      arbitrarySort: false,
      arbitraryProjection: false,
      rawAggregation: false,
    },
    definitions,
    leafFacetBindings,
    leafValueBindings: perLeafValues,
    privateFacetCandidates,
    rejectedFacetCandidates,
    summary: {
      leafCoverage: "136/136",
      definitionCount: definitions.length,
      coreDefinitionCount: 4,
      gigFiniteDefinitionCount:
        SAFE_DIRECT_METADATA.length + SAFE_PRESET_METADATA.length,
      gigBoundedNumericDefinitionCount: BOUNDED_NUMERIC_METADATA.length,
      b2bDefinitionCount: B2B_PUBLIC_REGISTRIES.length,
      b2bUniqueAllowedTargetCount: allPublicOptionalIds.length,
      b2bAllowedTargetReferenceCount: [...optionalIdsByLeaf.values()].flat()
        .length,
      b2bApplicableLeafCount: [...optionalIdsByLeaf.values()].filter(
        (ids) => ids.length > 0
      ).length,
      privateFacetCount: privateFacetCandidates.length,
      rejectedFacetCount: rejectedFacetCandidates.length,
      candidateFilterEligibleDefinitionCount: definitions.length,
      filterableDefinitionCount: 0,
      sortableDefinitionCount: 0,
      runtimeFilterableDefinitionCount: 0,
      runtimeSortableDefinitionCount: 0,
      clientBriefFacetLeakageCount: 0,
      credentialEvidenceLeakageCount: 0,
      contactPaymentLeakageCount: 0,
      rawStorageLeakageCount: 0,
      indexDefinitionCount: 0,
      indexesAppliedCount: 0,
      routeImplemented: false,
      publicSafe: true,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
  }
  assert(
    Object.keys(leafFacetBindings).length === 136 &&
      definitions.every((definition) => definition.filterable === false),
    "Facet coverage/runtime posture drift"
  )
  return authority
}

function buildBundle(
  sources,
  taxonomy,
  taxonomySha,
  availability,
  availabilitySha
) {
  const { gig, brief } = sources
  return {
    release: {
      id: IDS.bundle,
      version: VERSIONS.bundle,
      status: "candidate",
      domain: "services",
      generatedAt: RUN_DATE,
      source: "VNX1-D inert exact-four Services review candidate",
      activationRule:
        "Historical review validation only; not manifest-listed, owner-approved, published, runtime-resolvable, or selectable.",
      componentSummary: {
        taxonomyReleaseId: taxonomy.release.id,
        gigSchemaReleaseId: gig.release.id,
        briefSchemaReleaseId: brief.release.id,
        availabilityReleaseId: availability.release.id,
        componentCount: 4,
        ownerApproved: false,
        runtimeActive: false,
        publishReady: false,
      },
    },
    components: {
      taxonomy: {
        id: taxonomy.release.id,
        version: taxonomy.release.version,
        status: "candidate",
        artifactPath: VNX1_D_PATHS.taxonomyOutput,
        sha256: taxonomySha,
      },
      gigSchema: {
        id: gig.release.id,
        version: gig.release.version,
        status: gig.release.status,
        artifactPath: VNX1_D_PATHS.gig,
        sha256: VNX1_D_EXPECTED_SHA256.gig,
      },
      briefSchema: {
        id: brief.release.id,
        version: brief.release.version,
        status: brief.release.status,
        artifactPath: VNX1_D_PATHS.brief,
        sha256: VNX1_D_EXPECTED_SHA256.brief,
      },
      availability: {
        id: availability.release.id,
        version: availability.release.version,
        status: "candidate",
        artifactPath: VNX1_D_PATHS.availabilityOutput,
        sha256: availabilitySha,
      },
    },
  }
}

function componentRefOrder(bundle) {
  return Object.fromEntries(
    Object.entries(bundle.components).map(([key, value]) => [
      key,
      {
        id: value.id,
        version: value.version,
        status: value.status,
        artifactPath: value.artifactPath,
        sha256: value.sha256,
      },
    ])
  )
}

function buildManifest(sources, outputs, outputHashes) {
  const {
    structure,
    vocabulary,
    migration,
    b2bManifest,
    expansion,
    gig,
    brief,
    vnx1CManifest,
    legacyAvailability,
    bundleManifest,
    reviewBundle,
    taxonomyManifest,
    gigManifest,
    briefManifest,
    availabilityManifest,
  } = sources
  const structureLeafKeys = structure.categories
    .filter(
      (category) => category.nodeType === "leaf" && category.selectable === true
    )
    .map((category) => category.key)
  const expansionLeafKeys = expansion.leaves.map((leaf) => leaf.leafKey)
  const mobileLeafKeys = outputs.mobile.nodes
    .filter((node) => node.nodeKind === "leaf")
    .map((node) => node.key)
  const leafSetsEqual = [
    expansionLeafKeys,
    Object.keys(gig.categorySpecs),
    Object.keys(brief.categoryBriefSpecs),
    outputs.availability.entries.map((entry) => entry.leafKey),
    Object.keys(outputs.facets.leafFacetBindings),
    mobileLeafKeys,
  ].every(
    (leafKeys) => JSON.stringify(leafKeys) === JSON.stringify(structureLeafKeys)
  )
  const rootAndGroupKeys = new Set(
    structure.categories
      .filter((category) => category.nodeType !== "leaf")
      .map((category) => category.key)
  )
  const specKeys = unique([
    ...Object.keys(gig.categorySpecs),
    ...Object.keys(brief.categoryBriefSpecs),
  ])
  const rootOrGroupSpecCount = specKeys.filter((key) =>
    rootAndGroupKeys.has(key)
  ).length
  const orphanSpecCount = specKeys.filter(
    (key) => !structureLeafKeys.includes(key) && !rootAndGroupKeys.has(key)
  ).length
  const mobileAuthoritySetEqual =
    outputs.mobile.authorities.taxonomyComponent.sha256 ===
      outputHashes.taxonomy &&
    outputs.mobile.authorities.gigSchemaCandidate.sha256 ===
      VNX1_D_EXPECTED_SHA256.gig &&
    outputs.mobile.authorities.briefSchemaCandidate.sha256 ===
      VNX1_D_EXPECTED_SHA256.brief &&
    outputs.mobile.authorities.availabilityCandidate.sha256 ===
      outputHashes.availability &&
    outputs.mobile.authorities.facetAuthority.sha256 === outputHashes.facets
  assert(leafSetsEqual, "VNX1-D cross-artifact leaf sets differ")
  assert(
    rootOrGroupSpecCount === 0 && orphanSpecCount === 0,
    "VNX1-D root/group/orphan specs detected"
  )
  assert(mobileAuthoritySetEqual, "VNX1-D mobile authority set differs")
  return {
    schema:
      "service-vnx1-d-availability-facets-mobile-bundle-authority-manifest/v1",
    release: release(IDS.manifest, VERSIONS.manifest),
    pinnedInputAuthorities: {
      structureCandidate: sourcePin("structure", structure),
      b2bVocabularyCandidate: sourcePin("vocabulary", vocabulary),
      b2bMigrationCandidate: sourcePin("migration", migration),
      b2bAuthorityManifest: sourcePin("b2bManifest", b2bManifest),
      leafExpansionAuthority: sourcePin("expansion", expansion),
      gigSchemaCandidate: sourcePin("gig", gig),
      briefSchemaCandidate: sourcePin("brief", brief),
      vnx1CAuthorityManifest: sourcePin("vnx1CManifest", vnx1CManifest),
      legacyAvailabilityCandidate: sourcePin(
        "legacyAvailability",
        legacyAvailability
      ),
    },
    outputAuthorities: {
      taxonomyComponent: outputPin(
        "taxonomy",
        outputs.taxonomy,
        outputHashes.taxonomy
      ),
      availability: outputPin(
        "availability",
        outputs.availability,
        outputHashes.availability
      ),
      facets: outputPin("facet", outputs.facets, outputHashes.facets),
      mobileExport: outputPin("mobile", outputs.mobile, outputHashes.mobile),
      reviewBundle: outputPin("bundle", outputs.bundle, outputHashes.bundle),
    },
    compositionContract: {
      leafSetRule:
        "STRUCTURE_EQUALS_EXPANSION_EQUALS_GIG_EQUALS_BRIEF_EQUALS_AVAILABILITY_EQUALS_FACETS_EQUALS_MOBILE",
      leafSetsEqual,
      rootOrGroupSpecCount,
      orphanSpecCount,
      mobileAuthoritySetEqual,
      bundleComponentNames: Object.keys(outputs.bundle.components),
      bundleComponentCount: Object.keys(outputs.bundle.components).length,
      bundleComponentRefs: componentRefOrder(outputs.bundle),
      facetsAreBundleComponent: false,
      mobileExportIsBundleComponent: false,
      vocabularyIsBundleComponent: false,
      runtimeManifestRegistration: false,
      pointerMovement: false,
      runtimeReachable: false,
      applicationImportClosure: false,
      publicRouteImportClosure: false,
      curationImportBoundary: "PASS",
      ownerApproved: false,
      publishReady: false,
    },
    pointerGuard: {
      bundleManifest: {
        artifactPath: VNX1_D_PATHS.bundleManifest,
        sha256: VNX1_D_EXPECTED_SHA256.bundleManifest,
        currentReviewId: bundleManifest.currentReviewBundleId,
        currentPublishedId: bundleManifest.currentPublishedBundleId ?? null,
      },
      reviewBundle: {
        artifactPath: VNX1_D_PATHS.reviewBundle,
        sha256: VNX1_D_EXPECTED_SHA256.reviewBundle,
        id: reviewBundle.release.id,
      },
      taxonomyManifest: {
        artifactPath: VNX1_D_PATHS.taxonomyManifest,
        sha256: VNX1_D_EXPECTED_SHA256.taxonomyManifest,
        currentReviewId: taxonomyManifest.currentReviewReleaseId,
        currentPublishedId: taxonomyManifest.currentPublishedReleaseId ?? null,
      },
      gigManifest: {
        artifactPath: VNX1_D_PATHS.gigManifest,
        sha256: VNX1_D_EXPECTED_SHA256.gigManifest,
        currentReviewId: gigManifest.currentReviewReleaseId,
        currentPublishedId: gigManifest.currentPublishedReleaseId ?? null,
      },
      briefManifest: {
        artifactPath: VNX1_D_PATHS.briefManifest,
        sha256: VNX1_D_EXPECTED_SHA256.briefManifest,
        currentReviewId: briefManifest.currentReviewReleaseId,
        currentPublishedId: briefManifest.currentPublishedReleaseId ?? null,
      },
      availabilityManifest: {
        artifactPath: VNX1_D_PATHS.availabilityManifest,
        sha256: VNX1_D_EXPECTED_SHA256.availabilityManifest,
        currentReviewId: availabilityManifest.currentReviewReleaseId,
        currentPublishedId:
          availabilityManifest.currentPublishedReleaseId ?? null,
      },
      currentManifestBytesUnchanged: true,
      currentReviewPointersUnchanged: true,
      currentPublishedPointersAbsent: true,
    },
    securityReview: {
      exactKeyValidation: true,
      prototypeDollarDottedKeyRejection: true,
      clientBriefLeakage: false,
      credentialEvidenceLeakage: false,
      contactPaymentLeakage: false,
      rawStorageLeakage: false,
      routesImplemented: false,
      indexesDefined: false,
      indexesApplied: false,
      runtimeImportsAdded: false,
      applicationImportsAdded: false,
      publicRouteImportsAdded: false,
    },
    summary: {
      nodeCount: 198,
      rootCount: 14,
      groupCount: 48,
      selectableLeafCount: 136,
      gigSpecCount: Object.keys(gig.categorySpecs).length,
      briefSpecCount: Object.keys(brief.categoryBriefSpecs).length,
      rootOrGroupSpecCount,
      orphanSpecCount,
      availabilityCoverage: outputs.availability.summary.coverage,
      facetLeafCoverage: outputs.facets.summary.leafCoverage,
      mobileNodeCount: outputs.mobile.summary.nodeCount,
      safetyReviewCount: outputs.availability.summary.safetyReviewCount,
      credentialEvidenceReviewCount:
        outputs.availability.summary.credentialEvidenceReviewCount,
      arabicEditorialFieldCount: brief.arabicReviewDictionary.fields.length,
      arabicOwnerApprovedFieldCount: 0,
      b2bDeferredSourceCount: migration.summary.reviewRequiredCount,
      b2bDeferredPromotedCount: 0,
      taxonomyRegistryCount: Object.keys(vocabulary.registries).length,
      semanticRelationshipCount: vocabulary.semanticRelationships.length,
      semanticRelationshipRetirementCount:
        vocabulary.semanticRelationshipRetirements.length,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
  }
}

function tableRow(values) {
  return `| ${values.map((value) => String(value).replaceAll("|", "\\|")).join(" | ")} |`
}

function buildOwnerPack(sources, outputs, outputHashes, manifestSha) {
  const { structure, vocabulary, migration, brief } = sources
  const { taxonomy, availability, facets, mobile, bundle, manifest } = outputs
  const roots = structure.categories.filter(
    (category) => category.nodeType === "root"
  )
  const rootRows = roots.map((root) => {
    const entries = availability.entries.filter(
      (entry) => entry.rootKey === root.key
    )
    return tableRow([
      `\`${root.key}\``,
      root.labels.en,
      root.labels.ar,
      entries.length,
      entries.filter((entry) => entry.candidateRecommendedState === "ENABLED")
        .length,
      entries.filter(
        (entry) => entry.candidateRecommendedState === "COMING_SOON"
      ).length,
      entries.filter((entry) => entry.safetyReviewRequired).length,
      entries.filter((entry) => entry.credentialEvidenceReviewRequired).length,
    ])
  })
  const availabilityRows = availability.entries.map((entry) =>
    tableRow([
      `\`${entry.leafKey}\``,
      entry.labels.en,
      entry.labels.ar,
      entry.expansionMode,
      entry.candidateRecommendedState,
      entry.candidateSelectable,
      entry.safetyReviewRequired,
      entry.credentialEvidenceReviewRequired,
      entry.supportedDeliveryModes.join(", ") || "none",
      "[ ]",
    ])
  )
  const queueTable = (entries) =>
    [
      "| Leaf | EN candidate | AR candidate | Gate | Owner decision |",
      "| --- | --- | --- | --- | --- |",
      ...entries.map((entry) =>
        tableRow([
          `\`${entry.leafKey}\``,
          entry.labels.en,
          entry.labels.ar,
          entry.policyClassification,
          "[ ]",
        ])
      ),
    ].join("\n")
  const localEntries = availability.entries.filter(
    (entry) => entry.supportedDeliveryModes.length > 0
  )
  const deferredEntries = availability.entries.filter(
    (entry) => entry.dependencies.b2bDeferredSourceIds.length > 0
  )
  const comingSoonEntries = availability.entries.filter(
    (entry) => entry.candidateRecommendedState === "COMING_SOON"
  )
  const selfDeclaredEvidenceEntries = availability.entries.filter(
    (entry) => entry.credentialEvidenceReviewRequired
  )
  const taxonomyReviewEntries = structure.categories.filter(
    (category) => category.nativeReviewRequired === true
  )
  const briefReviewFields = brief.arabicReviewDictionary.fields
  const facetReviewDefinitions = facets.definitions
    .map((definition, index) => ({ definition, index }))
    .filter(({ definition }) => definition.nativeReviewRequired)
  const facetReviewValueCount = facets.definitions
    .flatMap((definition) => definition.allowedValues)
    .filter((value) => value.labels?.nativeReviewRequired).length
  const artifactRows = [
    [
      taxonomy.release.id,
      VERSIONS.taxonomy,
      VNX1_D_PATHS.taxonomyOutput,
      outputHashes.taxonomy,
    ],
    [
      availability.release.id,
      VERSIONS.availability,
      VNX1_D_PATHS.availabilityOutput,
      outputHashes.availability,
    ],
    [
      facets.release.id,
      VERSIONS.facets,
      VNX1_D_PATHS.facetOutput,
      outputHashes.facets,
    ],
    [
      mobile.release.id,
      VERSIONS.mobile,
      VNX1_D_PATHS.mobileOutput,
      outputHashes.mobile,
    ],
    [
      bundle.release.id,
      VERSIONS.bundle,
      VNX1_D_PATHS.bundleOutput,
      outputHashes.bundle,
    ],
    [
      manifest.release.id,
      VERSIONS.manifest,
      VNX1_D_PATHS.manifestOutput,
      manifestSha,
    ],
  ].map((row) =>
    tableRow([
      `\`${row[0]}\``,
      `\`${row[1]}\``,
      `\`${row[2]}\``,
      `\`${row[3]}\``,
    ])
  )
  const inputArtifactRows = Object.entries(manifest.pinnedInputAuthorities).map(
    ([role, pin]) =>
      tableRow([
        `\`${role}\``,
        `\`${pin.id}\``,
        `\`${pin.version}\``,
        `\`${pin.artifactPath}\``,
        `\`${pin.sha256}\``,
      ])
  )
  const bundleComponentRows = Object.entries(bundle.components).map(
    ([component, pin]) =>
      tableRow([
        `\`${component}\``,
        `\`${pin.id}\``,
        `\`${pin.version}\``,
        `\`${pin.artifactPath}\``,
        `\`${pin.sha256}\``,
      ])
  )
  const pointerGuardRows = Object.entries(manifest.pointerGuard)
    .filter(
      ([, guard]) => guard && typeof guard === "object" && guard.artifactPath
    )
    .map(([role, guard]) =>
      tableRow([
        `\`${role}\``,
        `\`${guard.artifactPath}\``,
        `\`${guard.sha256}\``,
        `\`${guard.currentReviewId ?? guard.id ?? "n/a"}\``,
        guard.currentPublishedId == null
          ? "absent"
          : `\`${guard.currentPublishedId}\``,
      ])
    )
  const b2bTargetRows = Object.entries(vocabulary.registries).flatMap(
    ([registryName, records]) =>
      records.map((target, index) =>
        tableRow([
          `\`${registryName}\``,
          `\`${target.id}\``,
          target.labels.en,
          target.labels.ar,
          `\`/registries/${registryName}/${index}\``,
          "[ ]",
        ])
      )
  )
  const privateRows = facets.privateFacetCandidates.map((entry) =>
    tableRow([`\`${entry.key}\``, entry.reasonCode])
  )
  const rejectedRows = facets.rejectedFacetCandidates.map((entry) =>
    tableRow([`\`${entry.key}\``, entry.reasonCode])
  )

  return `# VNX1-E Services vNext owner, native-Arabic, editorial, and policy review pack

Status: **prepared, not reviewed, not approved, not published, not runtime-active**
Prepared: ${RUN_DATE} (${TIMEZONE})
Input phase: VNX1-D immutable candidate authorities

## Executive summary

This pack presents the inert VNX1-D candidate set for explicit VNX1-E decisions. It recommends 35 leaves as \`ENABLED\` candidates and 101 as \`COMING_SOON\`; those recommendations do not create publication or runtime authority. Every one of the 136 leaves still requires owner review. Effective runtime activation and selectability remain false for every leaf.

## Exact immutable artifacts

| Artifact ID | Version | Path | SHA-256 |
| --- | --- | --- | --- |
${artifactRows.join("\n")}

The review bundle has exactly four components: taxonomy composition, Gig schema, private Client Brief schema, and availability. Facets and the mobile export are supplemental authorities, not fifth components.

## Exact bound inputs and exact-four bundle components

| Input role | Artifact ID | Version | Path | SHA-256 |
| --- | --- | --- | --- | --- |
${inputArtifactRows.join("\n")}

| Bundle component | Artifact ID | Version | Path | SHA-256 |
| --- | --- | --- | --- | --- |
${bundleComponentRows.join("\n")}

## Frozen pointer guards

| Guard | Path | SHA-256 | Current review ID | Current published ID |
| --- | --- | --- | --- | --- |
${pointerGuardRows.join("\n")}

## Fourteen-root summary

| Root | EN | AR candidate | Leaves | ENABLED candidate | COMING_SOON | Safety | Credential/evidence |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
${rootRows.join("\n")}

## Availability owner table (136 exact leaves)

| Leaf | EN candidate | AR candidate | Mapping | Recommendation | Candidate selectable | Safety | Credential/evidence | Delivery support candidate | Owner decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${availabilityRows.join("\n")}

Recommendation counts: \`${JSON.stringify(availability.summary.recommendationCounts)}\`. Candidate-selectable count: **${availability.summary.candidateSelectableCount}**. Effective runtime-enabled/selectable counts: **0/0**.

## Safety queue (${availability.summary.safetyReviewCount})

${queueTable(availability.entries.filter((entry) => entry.safetyReviewRequired))}

## Credential/evidence queue (${availability.summary.credentialEvidenceReviewCount})

${queueTable(availability.entries.filter((entry) => entry.credentialEvidenceReviewRequired))}

Ordinary provider evidence intake is self-declared until JNBK reviews the exact evidence and, if later permitted, must be disclosed as equivalent to “Provider-submitted credential — not verified by JNBK.” No VNX1-D leaf is recommended \`ENABLED_SELF_DECLARED\`; the self-declared availability-state recommendation count is **0**. Paid verification must never be presented as proof of competence, quality, regulatory eligibility, correctness, or guaranteed performance.

## Ordinary self-declared credential posture and category-gate queue

Optional ordinary profile certifications may be self-declared for all **136** leaves and remain provider-submitted/not verified by JNBK. Self-declaration satisfies **0** category publication gates. The table below is the **${selfDeclaredEvidenceEntries.length}**-leaf category evidence gate queue; \`ENABLED_SELF_DECLARED\` recommendations remain **0**.

| Leaf | Credential posture | JNBK review required | Publication blocked | Owner decision |
| --- | --- | --- | --- | --- |
${selfDeclaredEvidenceEntries
  .map((entry) =>
    tableRow([
      `\`${entry.leafKey}\``,
      entry.credentialPosture,
      entry.publicEvidenceSummary.jnbkReviewRequired,
      entry.publicEvidenceSummary.publicationBlocked,
      "[ ]",
    ])
  )
  .join("\n")}

## Coming-soon / disabled / prohibited queue (${comingSoonEntries.length})

No committed authority supports inventing a \`DISABLED\` or \`PROHIBITED\` recommendation in VNX1-D. The **101** unresolved rows remain fail-closed as \`COMING_SOON\`. VNX1-E must decide any stricter state explicitly.

| Leaf | Mapping | Reason code | Safety | Credential/evidence | Owner decision |
| --- | --- | --- | --- | --- | --- |
${comingSoonEntries
  .map((entry) =>
    tableRow([
      `\`${entry.leafKey}\``,
      entry.expansionMode,
      entry.reasonCode,
      entry.safetyReviewRequired,
      entry.credentialEvidenceReviewRequired,
      "[ ]",
    ])
  )
  .join("\n")}

## Local/on-site queue (${localEntries.length})

| Leaf | Supported candidate modes | Public location granularity | Private details | Owner decision |
| --- | --- | --- | --- | --- |
${localEntries
  .map((entry) =>
    tableRow([
      `\`${entry.leafKey}\``,
      entry.supportedDeliveryModes.join(", "),
      entry.publicLocationGranularity,
      entry.privateLocationDetails.join(", "),
      "[ ]",
    ])
  )
  .join("\n")}

Exact addresses, entry instructions, and personal contact remain private. No city/radius facet is authorized because there is no approved geography authority.

## B2B deferred dependencies

The sealed migration retains **${migration.summary.reviewRequiredCount}** source rows with no targets, and promotes **0**. Affected availability rows:

| Leaf | Deferred source IDs | Owner decision |
| --- | --- | --- |
${
  deferredEntries
    .map((entry) =>
      tableRow([
        `\`${entry.leafKey}\``,
        entry.dependencies.b2bDeferredSourceIds
          .map((id) => `\`${id}\``)
          .join(", "),
        "[ ]",
      ])
    )
    .join("\n") || "| none | none | [ ] |"
}

## Arabic/native editorial queues

- Taxonomy native-review queue: **${taxonomyReviewEntries.length}** labels (48 group labels and 96 leaf labels currently marked for review; roots are not marked).
- Client Brief native-review queue: **${briefReviewFields.length}** fields; owner-approved count **0**.
- B2B native-review queue: **${Object.values(vocabulary.registries).flat().length}** targets.
- B2B Arabic collision queue: **${migration.arabicLabelCollisions.length}**.
- Public-facet definition-label queue: **${facetReviewDefinitions.length}**; value-label queue: **${facetReviewValueCount}**.
- Availability EN/AR candidate labels and disclosure wording: review all **136** rows in the table above.

### Taxonomy EN/AR label queue (${taxonomyReviewEntries.length})

| Node key | Kind | EN candidate | AR candidate | Native decision |
| --- | --- | --- | --- | --- |
${taxonomyReviewEntries
  .map((category) =>
    tableRow([
      `\`${category.key}\``,
      category.nodeType,
      category.labels.en,
      category.labels.ar,
      "[ ]",
    ])
  )
  .join("\n")}

### Client Brief EN/AR label and help-text queue (${briefReviewFields.length})

| Field key | EN candidate | AR candidate | EN help candidate | AR help candidate | Native decision |
| --- | --- | --- | --- | --- | --- |
${briefReviewFields
  .map((field) =>
    tableRow([
      `\`${field.sectionKey}\``,
      field.enCandidate,
      field.arCandidate,
      field.helpTextEnCandidate,
      field.helpTextArCandidate,
      "[ ]",
    ])
  )
  .join("\n")}

### B2B target decision index (733 exact targets)

Every target has \`nativeReviewRequired=true\`. The exact candidates are byte-pinned at \`${VNX1_D_PATHS.vocabulary}\`; every row below has a resolvable JSON pointer and a separate native decision.

| Registry | Target ID | EN candidate | AR candidate | Exact JSON pointer | Native decision |
| --- | --- | --- | --- | --- | --- |
${b2bTargetRows.join("\n")}

### B2B Arabic collision decisions (${migration.arabicLabelCollisions.length})

| Arabic label | Source IDs | Current disposition | Native decision |
| --- | --- | --- | --- |
${migration.arabicLabelCollisions
  .map((collision) =>
    tableRow([
      collision.arLabel,
      collision.skillIds.map((id) => `\`${id}\``).join(", "),
      collision.disposition,
      "[ ]",
    ])
  )
  .join("\n")}

### Public-facet native-review decision index

The exact value-label candidates are byte-pinned at \`${VNX1_D_PATHS.facetOutput}\`. Review each definition row and every value under its JSON pointer; labels remain presentation only.

| Index | Facet ID | EN candidate | AR candidate | Review-marked values | Exact value index | Native decision |
| ---: | --- | --- | --- | ---: | --- | --- |
${facetReviewDefinitions
  .map(({ definition, index }) =>
    tableRow([
      index,
      `\`${definition.id}\``,
      definition.labels.en,
      definition.labels.ar,
      definition.allowedValues.filter(
        (value) => value.labels?.nativeReviewRequired
      ).length,
      `\`/definitions/${index}/allowedValues\``,
      "[ ]",
    ])
  )
  .join("\n")}

### Native-Arabic checklist

- [ ] Approve or replace every queued taxonomy label.
- [ ] Approve or replace all 129 Client Brief field labels/help text.
- [ ] Approve or replace all 733 B2B target labels and resolve both collisions.
- [ ] Approve availability disclosure wording, especially unverified evidence language.
- [ ] Confirm RTL presentation without using labels as stable identity.

## Public facet summary

Candidate definition count: **${facets.summary.definitionCount}**; exact leaf coverage: **136/136**. Candidate definitions are deterministic and finite, but \`filterable=false\`, \`sortable=false\`, runtime filtering/sorting false, route implementation false, and index counts zero. Public price and city/radius remain deferred.

### Private facet candidates (${facets.privateFacetCandidates.length})

| Candidate | Reason |
| --- | --- |
${privateRows.join("\n")}

### Rejected facet candidates (${facets.rejectedFacetCandidates.length})

| Candidate | Reason |
| --- | --- |
${rejectedRows.join("\n")}

## Mobile development-candidate export

The immutable export binds the same taxonomy/Gig/Brief/availability/facet candidate set and contains ${mobile.summary.nodeCount}/${mobile.summary.rootCount}/${mobile.summary.groupCount}/${mobile.summary.selectableLeafCount} nodes/roots/groups/selectable leaves. It is a public-safe fixture authority only: \`contractStatus=development-candidate\`, \`runtimeActive=false\`, \`effectiveSelectable=false\`, \`ownerApproved=false\`, and \`publishReady=false\`. It is not a live API and grants no permission for payment, shipping, refund, settlement, upload, or provider integration work.

## Public claims and legal/policy uncertainty register

- No wallet, stored-value balance, escrow, guaranteed outcome, provider-quality, or regulatory-eligibility claim is authorized.
- Services use the managed-commerce product contract; OTO applies to physical Shop only for the initial release.
- Regulated/high-risk and safety rows require explicit owner/legal policy decisions; VNX1-D makes no Saudi legal conclusion.
- Evidence documents/status/details remain private. Only a reviewed derived disclosure may later become public.
- Exact location, contact, payment, refund, settlement, moderation, storage, and signed-URL data remain private.
- Public price/currency bounds, city/radius identity, combined facet querying, relevance/best-match, and indexes remain deferred.

## Explicit VNX1-E owner decision checklist

- [ ] Approve, narrow, disable, prohibit, or keep coming-soon each of the 136 availability rows.
- [ ] Decide regulated/high-risk launch posture for every safety and credential/evidence row.
- [ ] Approve, narrow, or reject ordinary optional profile credential self-declaration for all 136 leaves, independently of category evidence gates and the \`ENABLED_SELF_DECLARED\` state.
- [ ] Decide whether any \`ENABLED_SELF_DECLARED\` state and disclosure is acceptable.
- [ ] Approve delivery-mode and broad-area policy for every local/on-site row.
- [ ] Approve public evidence summaries and reject all private evidence leakage.
- [ ] Approve the finite public facet candidate set and all explicit deferrals.
- [ ] Approve or reject the inert exact-four VNX1-D review bundle.
- [ ] Confirm no publication, pointer movement, or runtime activation occurs in VNX1-E.

## Exact R2 prerequisites

R2 alone may create immutable published successors, append published manifest entries, move published pointers, choose the reviewed runtime taxonomy representation, activate runtime selection, and deliver publication bytes to R2/R2-compatible storage. Before that work, VNX1-E must record explicit owner/native-Arabic/editorial/policy approval, all exact successor IDs/versions/SHAs must be known, the exact four-component bundle must pass publication validation, pointer rollback/fail-closed tests must pass, and runtime storage/delivery must be separately authorized.

No checklist item in this pack is pre-approved. No VNX1-D candidate is published or runtime reachable.
`
}

export function buildVnx1DAuthorities() {
  const sources = Object.fromEntries(
    Object.keys(VNX1_D_EXPECTED_SHA256).map((name) => [
      name,
      loadVerified(name),
    ])
  )
  const taxonomy = buildTaxonomyComposition(sources)
  const taxonomySha = objectSha(taxonomy)
  const availability = buildAvailability(sources, taxonomy, taxonomySha)
  const availabilitySha = objectSha(availability)
  const facets = buildFacets(
    sources,
    taxonomy,
    taxonomySha,
    availability,
    availabilitySha
  )
  const facetsSha = objectSha(facets)
  const mobile = buildVnx1DDevelopmentCandidateMobileExport({
    structure: sources.structure,
    gig: sources.gig,
    availability,
    facetAuthority: facets,
    release: release(IDS.mobile, VERSIONS.mobile, {
      contractStatus: "development-candidate",
      effectiveSelectable: false,
    }),
    authorities: {
      taxonomyComponent: outputPin("taxonomy", taxonomy, taxonomySha),
      gigSchemaCandidate: sourcePin("gig", sources.gig),
      briefSchemaCandidate: sourcePin("brief", sources.brief),
      availabilityCandidate: outputPin(
        "availability",
        availability,
        availabilitySha
      ),
      facetAuthority: outputPin("facet", facets, facetsSha),
    },
  })
  const mobileSha = objectSha(mobile)
  const bundle = buildBundle(
    sources,
    taxonomy,
    taxonomySha,
    availability,
    availabilitySha
  )
  const bundleSha = objectSha(bundle)
  const outputs = { taxonomy, availability, facets, mobile, bundle }
  const outputHashes = {
    taxonomy: taxonomySha,
    availability: availabilitySha,
    facets: facetsSha,
    mobile: mobileSha,
    bundle: bundleSha,
  }
  const manifest = buildManifest(sources, outputs, outputHashes)
  const manifestSha = objectSha(manifest)
  outputs.manifest = manifest
  outputHashes.manifest = manifestSha
  const ownerPack = buildOwnerPack(sources, outputs, outputHashes, manifestSha)
  outputHashes.ownerPack = sha256Bytes(
    Buffer.from(ownerPack.endsWith("\n") ? ownerPack : `${ownerPack}\n`, "utf8")
  )
  return { sources, outputs, outputHashes, ownerPack }
}

export function preflightImmutableTargets(plannedBytes) {
  for (const [path, bytes] of plannedBytes) {
    if (existsSync(path) && !readFileSync(path).equals(bytes)) {
      throw new Error(
        `Immutable artifact preflight differs at ${path}; no VNX1-D target was written.`
      )
    }
  }
}

export function writeVnx1DAuthorities(build) {
  const plannedBytes = new Map([
    [
      VNX1_D_PATHS.taxonomyOutput,
      Buffer.from(serializeJson(build.outputs.taxonomy), "utf8"),
    ],
    [
      VNX1_D_PATHS.availabilityOutput,
      Buffer.from(serializeJson(build.outputs.availability), "utf8"),
    ],
    [
      VNX1_D_PATHS.facetOutput,
      Buffer.from(serializeJson(build.outputs.facets), "utf8"),
    ],
    [
      VNX1_D_PATHS.mobileOutput,
      Buffer.from(serializeJson(build.outputs.mobile), "utf8"),
    ],
    [
      VNX1_D_PATHS.bundleOutput,
      Buffer.from(serializeJson(build.outputs.bundle), "utf8"),
    ],
    [
      VNX1_D_PATHS.manifestOutput,
      Buffer.from(serializeJson(build.outputs.manifest), "utf8"),
    ],
    [
      VNX1_D_PATHS.ownerPack,
      Buffer.from(
        build.ownerPack.endsWith("\n")
          ? build.ownerPack
          : `${build.ownerPack}\n`,
        "utf8"
      ),
    ],
  ])
  preflightImmutableTargets(plannedBytes)
  const writes = {
    taxonomy: writeImmutableJson(
      VNX1_D_PATHS.taxonomyOutput,
      build.outputs.taxonomy,
      {
        releaseId: IDS.taxonomy,
      }
    ),
    availability: writeImmutableJson(
      VNX1_D_PATHS.availabilityOutput,
      build.outputs.availability,
      { releaseId: IDS.availability }
    ),
    facets: writeImmutableJson(VNX1_D_PATHS.facetOutput, build.outputs.facets, {
      releaseId: IDS.facets,
    }),
    mobile: writeImmutableJson(
      VNX1_D_PATHS.mobileOutput,
      build.outputs.mobile,
      {
        releaseId: IDS.mobile,
      }
    ),
    bundle: writeImmutableJson(
      VNX1_D_PATHS.bundleOutput,
      build.outputs.bundle,
      {
        releaseId: IDS.bundle,
      }
    ),
    manifest: writeImmutableJson(
      VNX1_D_PATHS.manifestOutput,
      build.outputs.manifest,
      { releaseId: IDS.manifest }
    ),
    ownerPack: writeImmutableText(VNX1_D_PATHS.ownerPack, build.ownerPack, {
      releaseId: "VNX1-E-owner-review-pack-2026-08-10",
    }),
  }
  for (const [name, result] of Object.entries(writes)) {
    if (result.sha256 !== build.outputHashes[name]) {
      throw new Error(`Written ${name} SHA drift`)
    }
  }
  return writes
}

function main() {
  const write = process.argv.slice(2).includes("--write")
  const unknown = process.argv
    .slice(2)
    .filter((argument) => argument !== "--write")
  if (unknown.length > 0)
    throw new Error(`Unknown arguments: ${unknown.join(", ")}`)
  const build = buildVnx1DAuthorities()
  const writes = write ? writeVnx1DAuthorities(build) : null
  process.stdout.write(
    `${JSON.stringify(
      {
        mode: write ? "write" : "dry-run",
        outputHashes: build.outputHashes,
        summary: {
          availability: build.outputs.availability.summary,
          facets: build.outputs.facets.summary,
          mobile: build.outputs.mobile.summary,
          bundleComponents: Object.keys(build.outputs.bundle.components),
        },
        writes,
      },
      null,
      2
    )}\n`
  )
}

const invokedUrl = process.argv[1]
  ? pathToFileURL(process.argv[1]).href
  : undefined
if (invokedUrl === import.meta.url) main()
