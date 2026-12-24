#!/usr/bin/env node
/**
 * VNX1-B2A.3-W1 — Generate the immutable creative topic/capability candidate
 * and its exact explicit-decision registry.
 *
 * This generator is intentionally fail-closed: there is no source-type, slug,
 * label, or action fallback. Every W1 source must occur once in DECISIONS and
 * every new target must occur once in TARGET_SPECS.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION = join(ROOT, "data/taxonomy/services/curation")

const GENERATED_AT = "2026-08-08"
const TIMEZONE = "Asia/Riyadh"
const WAVE_ID = "B2A3-W1"
const CANDIDATE_ID =
  "service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08"
const REGISTRY_ID = "b2a3-wave1-creative-explicit-decision-registry-2026-08-08"
const BASE_VOCABULARY_ID =
  "service-vocabularies-vnext-curation-candidate-2026-08-06-2"
const BASE_MIGRATION_ID =
  "service-vocabulary-source-migration-candidate-2026-08-06-2"
const STRUCTURE_CANDIDATE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const TECHNICAL_CANDIDATE_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3"

const EXPECTED_SOURCE_COUNT = 126
const EXPECTED_SOURCE_DIGEST =
  "34327a29e62983b2f7056372b7970eb8db7d11a0bdaeb17a99d8582faed7dd22"
const EXPECTED_TECHNICAL_DIGEST =
  "27b771a2ae5998fa5ab313d4a24578d28631e6d90ca1c3613c4217c8e3ccbf1b"

const AUTHORITY = Object.freeze([
  {
    role: "legacy-700-source-release",
    id: "service-taxonomy-legacy-core-candidate-2026-07-30",
    path: "data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json",
    sha256: "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14",
  },
  {
    role: "authoritative-source-migration",
    id: BASE_MIGRATION_ID,
    path: `data/taxonomy/services/curation/${BASE_MIGRATION_ID}.json`,
    sha256: "5bbd35a90ce22699d8a49e5638383e5175fdb55598d80b300e5069364e0be25a",
  },
  {
    role: "b1.1-category-applicability",
    id: STRUCTURE_CANDIDATE_ID,
    path: `data/taxonomy/services/releases/${STRUCTURE_CANDIDATE_ID}.json`,
    sha256: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  },
  {
    role: "base-twelve-layer-vocabulary",
    id: BASE_VOCABULARY_ID,
    path: `data/taxonomy/services/curation/${BASE_VOCABULARY_ID}.json`,
    sha256: "ba7a3ba9e784de386b79157851b4585a5c91e29a2d21935289634efd62ad8b61",
  },
  {
    role: "frozen-b2a2-technical-candidate",
    id: TECHNICAL_CANDIDATE_ID,
    path: `data/taxonomy/services/curation/${TECHNICAL_CANDIDATE_ID}.json`,
    sha256: "d7eeda5840412950cb0996487bb73e199dd4161ff9c514a3de3ab42c0878c311",
  },
  {
    role: "frozen-b2a2-explicit-registry",
    id: "b2a2-wave1-technical-explicit-decision-registry-2026-08-07",
    path: "data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json",
    sha256: "c456008d4fe9691a64d4adabe4496b07bac0edc7175b4a79ef683dc7bd9f1b6f",
  },
  {
    role: "frozen-b2a2-seal",
    id: "b2a2-wave1-technical-curation-seal-manifest-2026-08-07",
    path: "data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json",
    sha256: "9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3",
  },
  {
    role: "approved-partition-plan",
    id: "2026-08-08_1109_vnx1-b2a_3-domain-partition-plan",
    path: "docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-plan.md",
    sha256: "fb796888815fbde5464d2d5c607d1f5d3f701e9a9f537e5d03753929a530f031",
  },
  {
    role: "approved-partition-matrix",
    id: "2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix",
    path: "docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json",
    sha256: "0612eae439e67ca5a8da9d54623f7294a0637a92f71ded5b3427c85aaba2fea3",
  },
])

const BASE_REF = (registry, targetId) =>
  `data/taxonomy/services/curation/${BASE_VOCABULARY_ID}.json#registries.${registry}[id=${targetId}]`
const MIGRATION_REF = (sourceSkillId) =>
  `data/taxonomy/services/curation/${BASE_MIGRATION_ID}.json#mappings[sourceSkillId=${sourceSkillId}]`
const EDITORIAL_REF = (cluster) => `B2A3-W1 semantic review: ${cluster}`

const target = (targetId, registry, semanticRole) => ({
  targetId,
  registry,
  semanticRole,
})

function decision(
  sourceSkillId,
  decisionStatus,
  proposedAction,
  targets,
  confidence,
  reasonCode,
  rationale,
  evidenceKind,
  evidenceReference,
  relationshipIds,
  notes
) {
  return {
    sourceSkillId,
    decisionStatus,
    proposedAction,
    targets,
    confidence,
    reasonCode,
    rationale,
    evidenceKind,
    evidenceReference,
    relationshipIds,
    notes,
  }
}

const E = (
  id,
  action,
  targets,
  reason,
  rationale,
  cluster,
  relations = [],
  notes = ""
) =>
  decision(
    id,
    "RESOLVED_CANDIDATE",
    action,
    targets,
    "MEDIUM",
    reason,
    rationale,
    "EDITORIAL_JUDGMENT",
    EDITORIAL_REF(cluster),
    relations,
    notes
  )

const X = (
  id,
  action,
  targets,
  reason,
  rationale,
  registry,
  targetId,
  relations = [],
  notes = ""
) =>
  decision(
    id,
    "RESOLVED_CANDIDATE",
    action,
    targets,
    "DETERMINISTIC",
    reason,
    rationale,
    "REPOSITORY_EXACT",
    BASE_REF(registry, targetId),
    relations,
    notes
  )

const R = (
  id,
  action,
  targets,
  confidence,
  reason,
  rationale,
  sourceId,
  relations = [],
  notes = ""
) =>
  decision(
    id,
    "RESOLVED_CANDIDATE",
    action,
    targets,
    confidence,
    reason,
    rationale,
    "REPOSITORY_EXACT",
    MIGRATION_REF(sourceId),
    relations,
    notes
  )

const F = (id, reason, rationale, cluster, notes = "") =>
  decision(
    id,
    "DEFERRED_EDITORIAL",
    "REVIEW_REQUIRED",
    [],
    "EDITORIAL_REVIEW_REQUIRED",
    reason,
    rationale,
    "EDITORIAL_JUDGMENT",
    EDITORIAL_REF(cluster),
    [],
    notes
  )

const DECISIONS = [
  E(
    "skill_2d-animation",
    "RETAIN_AS_CAPABILITY",
    [target("skill.2d-animation", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "2D animation is a distinct provider capability, not an alias for general motion design.",
    "animation"
  ),
  E(
    "skill_3d-animation",
    "RETAIN_AS_CAPABILITY",
    [target("skill.3d-animation", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "3D animation is a distinct provider capability and remains separate from 3D modeling and rigging.",
    "animation"
  ),
  E(
    "skill_3d-logo",
    "MAP",
    [target("deliverable.3d-logo", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A 3D logo is a buyer-facing output, not a software/tool identity.",
    "branding-logo"
  ),
  E(
    "skill_3d-modeling",
    "RETAIN_AS_CAPABILITY",
    [target("skill.3d-modeling", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "3D modeling is a selectable production capability distinct from animation and rendering.",
    "3d-design"
  ),
  E(
    "skill_3d-rendering",
    "RETAIN_AS_CAPABILITY",
    [target("skill.3d-rendering", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "3D rendering is a selectable production capability distinct from modeling.",
    "3d-design"
  ),
  E(
    "skill_3d-rigging",
    "RETAIN_AS_CAPABILITY",
    [target("skill.3d-rigging", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "3D rigging is a distinct production capability.",
    "3d-design"
  ),
  F(
    "skill_ambience",
    "AMBIGUOUS_NOUN_OR_CAPABILITY",
    "The source can mean an audio asset, environmental sound layer, or sound-design method; W1 does not invent a canonical class without editorial scope.",
    "audio-sound-design"
  ),
  F(
    "skill_animation-principles",
    "METHOD_LAYER_POLICY_REQUIRED",
    "Animation principles describe knowledge/method rather than an unambiguous capability, specialization, or deliverable in the current twelve layers.",
    "animation"
  ),
  E(
    "skill_arabic-subtitles",
    "SPLIT",
    [
      target("skill.subtitling", "skills", "capability"),
      target("natural-language.arabic", "naturalLanguages", "language-context"),
    ],
    "LANGUAGE_CONTEXT_SPLIT",
    "The capability is subtitling and Arabic is an existing natural-language context; no new language identity is created.",
    "subtitle-language-boundary",
    ["subtitling-arabic"]
  ),
  E(
    "skill_arabic-voice-over",
    "SPLIT",
    [
      target("skill.voice-performance", "skills", "capability"),
      target("deliverable.voice-over-audio", "deliverables", "deliverable"),
      target("natural-language.arabic", "naturalLanguages", "language-context"),
    ],
    "LANGUAGE_CONTEXT_SPLIT",
    "The source composes voice performance, a voice-over output, and existing Arabic language context.",
    "voice-language-boundary",
    ["voice-performance-output", "voice-arabic"]
  ),
  E(
    "skill_audio-branding",
    "MAP",
    [
      target(
        "specialization.audio-branding",
        "specializations",
        "specialization"
      ),
    ],
    "NEW_CANONICAL_SPECIALIZATION",
    "Audio branding is a focused practice area spanning sonic identity outputs, not one generic audio-editing action.",
    "audio-branding"
  ),
  E(
    "skill_audio-cleanup",
    "RETAIN_AS_CAPABILITY",
    [target("skill.audio-cleanup", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Audio cleanup is a distinct restoration capability and is not collapsed into general editing.",
    "audio-production"
  ),
  E(
    "skill_audio-editing",
    "RETAIN_AS_CAPABILITY",
    [target("skill.audio-editing", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Audio editing is a core provider capability distinct from mixing and mastering.",
    "audio-production"
  ),
  E(
    "skill_audio-mixing",
    "RETAIN_AS_CAPABILITY",
    [target("skill.audio-mixing", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Audio mixing is a distinct provider capability; the existing mix/master target remains an output relationship.",
    "audio-production",
    ["mixing-output"]
  ),
  E(
    "skill_audio-sync",
    "RETAIN_AS_CAPABILITY",
    [target("skill.audio-sync", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Audio synchronization is a distinct post-production capability.",
    "video-post-production"
  ),
  E(
    "skill_banner-design",
    "MAP",
    [target("deliverable.banner-design", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Banner design names a buyer-facing design output.",
    "print-design"
  ),
  E(
    "skill_beat-making",
    "RETAIN_AS_CAPABILITY",
    [target("skill.beat-making", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Beat making is a distinct music-production capability.",
    "music-production"
  ),
  X(
    "skill_brand-guidelines",
    "MAP",
    [target("deliverable.brand-guide", "deliverables", "deliverable")],
    "EXACT_BASE_DELIVERABLE",
    "Brand guidelines resolve to the existing brand-guide deliverable.",
    "deliverables",
    "deliverable.brand-guide",
    ["brand-identity-guide"]
  ),
  E(
    "skill_brand-identity",
    "RETAIN_AS_CAPABILITY",
    [target("skill.brand-identity", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Brand identity is a creative capability distinct from brand strategy, the branding specialization, and guide/logo outputs.",
    "branding",
    ["brand-identity-specialization", "brand-identity-guide"]
  ),
  E(
    "skill_brand-mark",
    "MAP",
    [target("skill.logo-design", "skills", "capability")],
    "LOGO_SUBTYPE_TO_CAPABILITY",
    "Brand mark is a logo-design subtype; the subtype remains in source trace and is not made an alias for every logo form.",
    "branding-logo",
    ["logo-capability-output"],
    "Preserve brand-mark discovery as a future logo-style facet."
  ),
  E(
    "skill_brand-style-guide",
    "MERGE",
    [target("deliverable.brand-guide", "deliverables", "deliverable")],
    "CANONICAL_DELIVERABLE_MERGE",
    "Brand Style Guide and Brand Guide name the same buyer-facing guide identity.",
    "branding",
    ["brand-identity-guide"]
  ),
  E(
    "skill_brand-templates",
    "MAP",
    [target("deliverable.brand-templates", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Brand templates are reusable outputs rather than the branding specialization itself.",
    "branding"
  ),
  E(
    "skill_brochure-design",
    "MAP",
    [target("deliverable.brochure-design", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Brochure design names a distinct print-design output.",
    "print-design"
  ),
  E(
    "skill_business-card",
    "MAP",
    [target("deliverable.business-card", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A business card is a distinct stationery output.",
    "print-design"
  ),
  E(
    "skill_captions",
    "RETAIN_AS_CAPABILITY",
    [target("skill.captioning", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Captioning is retained separately from subtitling because accessibility/dialogue representation and translation are not exact aliases.",
    "subtitle-language-boundary",
    ["captioning-output"]
  ),
  E(
    "skill_character-design",
    "RETAIN_AS_CAPABILITY",
    [target("skill.character-design", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Character design is a distinct illustration/design capability.",
    "illustration"
  ),
  E(
    "skill_character-rigging",
    "RETAIN_AS_CAPABILITY",
    [target("skill.character-rigging", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Character rigging is a distinct animation-production capability.",
    "animation"
  ),
  E(
    "skill_childrens-book-illustration",
    "MAP",
    [
      target(
        "specialization.childrens-book-illustration",
        "specializations",
        "specialization"
      ),
    ],
    "NEW_CANONICAL_SPECIALIZATION",
    "Children's-book illustration is a domain specialization of illustration, not a tool or generic illustration alias.",
    "illustration"
  ),
  F(
    "skill_cmyk-print",
    "TECHNIQUE_OR_DELIVERABLE_POLICY_REQUIRED",
    "CMYK print is a color/production method and does not unambiguously name a provider capability or output in the current layers.",
    "print-design"
  ),
  E(
    "skill_color-grading",
    "MAP",
    [target("skill.color-grading", "skills", "capability")],
    "COLOR_GRADING_SINGLE_CAPABILITY",
    "Color grading resolves to the existing capability. The same-label specialization is deprecated by overlay to prevent an unsupported dual canonical identity.",
    "video-post-production",
    ["color-grading-post-production"]
  ),
  E(
    "skill_color-palette",
    "MAP",
    [target("deliverable.color-palette", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A color palette is a buyer-facing brand/design output.",
    "branding"
  ),
  E(
    "skill_component-library",
    "MAP",
    [target("deliverable.component-library", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A component library is a concrete design-system output, not an alias for the full design system.",
    "design-systems",
    ["component-library-design-system"]
  ),
  E(
    "skill_cutout-animation",
    "RETAIN_AS_CAPABILITY",
    [target("skill.cutout-animation", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Cutout animation is a distinct 2D animation technique providers can select.",
    "animation"
  ),
  X(
    "skill_design-system",
    "MAP",
    [target("deliverable.design-system", "deliverables", "deliverable")],
    "EXACT_BASE_DELIVERABLE",
    "The repository already classifies Design System as a deliverable; W1 does not create a competing capability identity.",
    "deliverables",
    "deliverable.design-system",
    [
      "component-library-design-system",
      "design-tokens-design-system",
      "typography-system-design-system",
    ]
  ),
  E(
    "skill_design-tokens",
    "MAP",
    [target("deliverable.design-tokens", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Design tokens are a concrete design-system output distinct from the full system.",
    "design-systems",
    ["design-tokens-design-system"]
  ),
  E(
    "skill_dielines",
    "MAP",
    [target("deliverable.dielines", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Dielines are a concrete packaging/prepress output.",
    "print-design"
  ),
  X(
    "skill_digital-illustration",
    "MAP",
    [target("skill.digital-illustration", "skills", "capability")],
    "EXACT_BASE_CAPABILITY",
    "The exact digital-illustration capability already exists.",
    "skills",
    "skill.digital-illustration"
  ),
  E(
    "skill_english-subtitles",
    "SPLIT",
    [
      target("skill.subtitling", "skills", "capability"),
      target(
        "natural-language.english",
        "naturalLanguages",
        "language-context"
      ),
    ],
    "LANGUAGE_CONTEXT_SPLIT",
    "The capability is subtitling and English is an existing natural-language context.",
    "subtitle-language-boundary",
    ["subtitling-english"]
  ),
  E(
    "skill_english-voice-over",
    "SPLIT",
    [
      target("skill.voice-performance", "skills", "capability"),
      target("deliverable.voice-over-audio", "deliverables", "deliverable"),
      target(
        "natural-language.english",
        "naturalLanguages",
        "language-context"
      ),
    ],
    "LANGUAGE_CONTEXT_SPLIT",
    "The source composes voice performance, a voice-over output, and existing English language context.",
    "voice-language-boundary",
    ["voice-performance-output", "voice-english"]
  ),
  E(
    "skill_explainer-animation",
    "MAP",
    [target("deliverable.explainer-animation", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Explainer animation names a buyer-facing animated output.",
    "video-animation"
  ),
  E(
    "skill_explainer-video",
    "MAP",
    [target("deliverable.explainer-video", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Explainer video is a buyer-facing video output and remains distinct from animation technique.",
    "video-animation"
  ),
  E(
    "skill_flyer-design",
    "MAP",
    [target("deliverable.flyer-design", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Flyer design names a distinct print-design output.",
    "print-design"
  ),
  E(
    "skill_foley",
    "RETAIN_AS_CAPABILITY",
    [target("skill.foley", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Foley is a distinct sound-effects production capability.",
    "audio-sound-design"
  ),
  E(
    "skill_frame-by-frame-animation",
    "RETAIN_AS_CAPABILITY",
    [target("skill.frame-by-frame-animation", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Frame-by-frame animation is a distinct 2D animation capability.",
    "animation"
  ),
  E(
    "skill_game-audio",
    "MAP",
    [target("specialization.game-audio", "specializations", "specialization")],
    "NEW_CANONICAL_SPECIALIZATION",
    "Game audio is an audiovisual domain specialization spanning sound design and production.",
    "audio-sound-design"
  ),
  E(
    "skill_heuristic-evaluation",
    "RETAIN_AS_CAPABILITY",
    [target("skill.heuristic-evaluation", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Heuristic evaluation is a distinct UX evaluation capability.",
    "ui-ux"
  ),
  E(
    "skill_icon-design",
    "RETAIN_AS_CAPABILITY",
    [target("skill.icon-design", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Icon design is a distinct visual-design capability.",
    "illustration"
  ),
  E(
    "skill_illustration",
    "RETAIN_AS_CAPABILITY",
    [target("skill.illustration", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Illustration is the general creative capability; digital illustration remains a distinct existing capability.",
    "illustration"
  ),
  E(
    "skill_infographic-slides",
    "SPLIT",
    [
      target("deliverable.infographic", "deliverables", "deliverable"),
      target(
        "deliverable.presentation-deck",
        "deliverables",
        "presentation-context"
      ),
    ],
    "COMPOSED_DELIVERABLE_SPLIT",
    "Infographic slides compose infographic content with a presentation-deck output; neither identity is an alias of the other.",
    "presentation",
    ["infographic-slides-composition"]
  ),
  E(
    "skill_infographics",
    "MAP",
    [target("deliverable.infographic", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "An infographic is a buyer-facing visual communication output.",
    "illustration"
  ),
  X(
    "skill_information-architecture",
    "MAP",
    [target("skill.information-architecture", "skills", "capability")],
    "EXACT_BASE_CAPABILITY",
    "The exact information-architecture capability already exists.",
    "skills",
    "skill.information-architecture"
  ),
  E(
    "skill_instagram-posts",
    "SPLIT",
    [
      target("deliverable.social-media-asset", "deliverables", "deliverable"),
      target("platform.instagram", "platforms", "platform-context"),
    ],
    "PLATFORM_CONTEXT_SPLIT",
    "Instagram Posts is a social-media design output plus an existing platform context, not a new platform identity.",
    "platform-design",
    ["instagram-social-asset"],
    "Preserve post format as a future content/design-type facet."
  ),
  E(
    "skill_instagram-stories",
    "SPLIT",
    [
      target("deliverable.social-media-asset", "deliverables", "deliverable"),
      target("platform.instagram", "platforms", "platform-context"),
    ],
    "PLATFORM_CONTEXT_SPLIT",
    "Instagram Stories is a social-media design output plus an existing platform context.",
    "platform-design",
    ["instagram-social-asset"],
    "Preserve story format as a future content/design-type facet."
  ),
  E(
    "skill_interaction-design",
    "RETAIN_AS_CAPABILITY",
    [target("skill.interaction-design", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Interaction design is a distinct UX capability rather than an alias for UI or UX design.",
    "ui-ux"
  ),
  E(
    "skill_invoice-template",
    "MAP",
    [target("deliverable.invoice-template", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "An invoice template is a concrete design output.",
    "print-design"
  ),
  E(
    "skill_ivr-recording",
    "SPLIT",
    [
      target("skill.voice-performance", "skills", "capability"),
      target("deliverable.ivr-recording", "deliverables", "deliverable"),
    ],
    "CAPABILITY_DELIVERABLE_SPLIT",
    "IVR recording composes voice performance with a distinct IVR audio output.",
    "voice",
    ["ivr-voice-output"]
  ),
  E(
    "skill_jingle",
    "MAP",
    [target("deliverable.jingle", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A jingle is a buyer-facing sonic-branding output.",
    "audio-branding"
  ),
  E(
    "skill_label-design",
    "MAP",
    [target("deliverable.label-design", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Label design names a concrete packaging output.",
    "print-design"
  ),
  E(
    "skill_letterhead",
    "MAP",
    [target("deliverable.letterhead", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Letterhead is a concrete stationery output.",
    "print-design"
  ),
  F(
    "skill_lighting",
    "AMBIGUOUS_PRODUCTION_CONTEXT",
    "The row does not distinguish 3D scene lighting, cinematography lighting, or lighting design; W1 defers instead of choosing an arbitrary canonical.",
    "3d-video"
  ),
  E(
    "skill_lip-sync",
    "RETAIN_AS_CAPABILITY",
    [target("skill.lip-sync", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Lip sync is a distinct animation-production capability.",
    "animation"
  ),
  E(
    "skill_logo-concepts",
    "MAP",
    [target("skill.logo-design", "skills", "capability")],
    "LOGO_METHOD_TO_CAPABILITY",
    "Logo concepts are an ideation stage within logo design, not a separate canonical deliverable.",
    "branding-logo",
    ["logo-capability-output"],
    "Preserve concept-stage discovery as a future workflow facet."
  ),
  E(
    "skill_logo-design",
    "RETAIN_AS_CAPABILITY",
    [target("skill.logo-design", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Logo design is a core creative capability distinct from branding strategy and the logo-package output.",
    "branding-logo",
    ["logo-capability-output"]
  ),
  E(
    "skill_logo-redesign",
    "MAP",
    [target("skill.logo-design", "skills", "capability")],
    "LOGO_METHOD_TO_CAPABILITY",
    "Logo redesign is a service mode within logo design rather than a second canonical capability.",
    "branding-logo",
    ["logo-capability-output"],
    "Preserve redesign as a future service-mode facet."
  ),
  E(
    "skill_logo-usage-rules",
    "MAP",
    [target("deliverable.brand-guide", "deliverables", "deliverable")],
    "GUIDE_COMPONENT_TO_DELIVERABLE",
    "Logo usage rules are a component of the brand-guide output, not a separate brand strategy or logo capability.",
    "branding",
    ["brand-identity-guide"]
  ),
  E(
    "skill_logotype",
    "MAP",
    [target("skill.logo-design", "skills", "capability")],
    "LOGO_SUBTYPE_TO_CAPABILITY",
    "Logotype is a logo-design subtype and remains source-traceable without becoming a duplicate canonical.",
    "branding-logo",
    ["logo-capability-output"],
    "Preserve logotype as a future logo-style facet."
  ),
  E(
    "skill_lottie-animation",
    "RETAIN_AS_CAPABILITY",
    [target("skill.lottie-animation", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Lottie animation is an applied animation capability; no tool/platform identity is created.",
    "animation"
  ),
  E(
    "skill_mascot-logo",
    "MAP",
    [target("skill.logo-design", "skills", "capability")],
    "LOGO_SUBTYPE_TO_CAPABILITY",
    "Mascot logo is a logo-design subtype, not an alias for character design.",
    "branding-logo",
    ["logo-capability-output"],
    "Preserve mascot-logo discovery as a future logo-style facet."
  ),
  E(
    "skill_mastering",
    "RETAIN_AS_CAPABILITY",
    [target("skill.audio-mastering", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Audio mastering is distinct from mixing while relating to the combined mix/master output.",
    "audio-production",
    ["mastering-output"]
  ),
  E(
    "skill_menu-design",
    "MAP",
    [target("deliverable.menu-design", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Menu design names a concrete print/digital design output.",
    "print-design"
  ),
  E(
    "skill_minimalist-logo",
    "MAP",
    [target("skill.logo-design", "skills", "capability")],
    "LOGO_SUBTYPE_TO_CAPABILITY",
    "Minimalist logo is a style within logo design, not a separate canonical capability.",
    "branding-logo",
    ["logo-capability-output"],
    "Preserve minimalist as a future logo-style facet."
  ),
  E(
    "skill_mobile-ui",
    "SPLIT",
    [
      target("skill.ui-design", "skills", "capability"),
      target("specialization.mobile", "specializations", "domain-context"),
    ],
    "DOMAIN_CONTEXT_SPLIT",
    "Mobile UI composes UI design with the existing mobile specialization; it does not duplicate iOS, Android, or a design tool.",
    "ui-ux",
    ["mobile-ui-context", "ui-ux-core"]
  ),
  E(
    "skill_monogram-logo",
    "MAP",
    [target("skill.logo-design", "skills", "capability")],
    "LOGO_SUBTYPE_TO_CAPABILITY",
    "Monogram logo is a logo-design subtype and remains source-traceable.",
    "branding-logo",
    ["logo-capability-output"],
    "Preserve monogram as a future logo-style facet."
  ),
  X(
    "skill_motion-graphics",
    "MAP",
    [
      target(
        "specialization.motion-graphics",
        "specializations",
        "specialization"
      ),
    ],
    "EXACT_BASE_SPECIALIZATION",
    "The repository already defines Motion Graphics as a specialization distinct from motion-design capability and output.",
    "specializations",
    "specialization.motion-graphics",
    ["motion-graphics-capability", "motion-graphics-output"]
  ),
  E(
    "skill_music-composition",
    "RETAIN_AS_CAPABILITY",
    [target("skill.music-composition", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Music composition is a distinct creative capability.",
    "music-production"
  ),
  E(
    "skill_music-production",
    "RETAIN_AS_CAPABILITY",
    [target("skill.music-production", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Music production is a distinct provider capability spanning production work without collapsing composition or beat making.",
    "music-production"
  ),
  E(
    "skill_noise-reduction",
    "RETAIN_AS_CAPABILITY",
    [target("skill.noise-reduction", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Noise reduction is a specific audio-restoration capability and remains distinct from broad cleanup.",
    "audio-production"
  ),
  E(
    "skill_packaging-design",
    "MAP",
    [target("deliverable.packaging-design", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Packaging design names a buyer-facing packaging output.",
    "print-design"
  ),
  E(
    "skill_pitch-deck",
    "MAP",
    [target("deliverable.pitch-deck", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A pitch deck is a distinct business-facing presentation output, not an alias for presentation-design capability.",
    "presentation"
  ),
  E(
    "skill_podcast-editing",
    "SPLIT",
    [
      target("skill.audio-editing", "skills", "capability"),
      target(
        "specialization.podcast-production",
        "specializations",
        "domain-context"
      ),
    ],
    "DOMAIN_CONTEXT_SPLIT",
    "Podcast editing composes audio-editing capability with the existing podcast-production specialization.",
    "podcast",
    ["podcast-audio-editing"]
  ),
  E(
    "skill_podcast-intro",
    "MAP",
    [target("deliverable.podcast-intro", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A podcast intro is a distinct buyer-facing audio output.",
    "podcast"
  ),
  E(
    "skill_podcast-outro",
    "MAP",
    [target("deliverable.podcast-outro", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A podcast outro is a distinct buyer-facing audio output.",
    "podcast"
  ),
  E(
    "skill_podcast-video",
    "SPLIT",
    [
      target("deliverable.edited-video", "deliverables", "deliverable"),
      target(
        "specialization.podcast-production",
        "specializations",
        "domain-context"
      ),
    ],
    "DOMAIN_CONTEXT_SPLIT",
    "Podcast video is an edited-video output in podcast-production context.",
    "podcast",
    ["podcast-video-output"]
  ),
  E(
    "skill_poster-design",
    "MAP",
    [target("deliverable.poster-design", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Poster design names a distinct print-design output.",
    "print-design"
  ),
  E(
    "skill_prepress",
    "RETAIN_AS_CAPABILITY",
    [target("skill.prepress", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Prepress is a distinct production capability rather than a color-mode alias.",
    "print-design"
  ),
  X(
    "skill_presentation",
    "MAP",
    [target("deliverable.presentation-deck", "deliverables", "deliverable")],
    "EXACT_BASE_DELIVERABLE",
    "Presentation resolves to the existing presentation-deck output; presentation design remains a separate capability.",
    "deliverables",
    "deliverable.presentation-deck",
    ["presentation-capability-output"]
  ),
  E(
    "skill_presentation-design",
    "RETAIN_AS_CAPABILITY",
    [target("skill.presentation-design", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Presentation design is a provider capability distinct from a completed presentation deck or pitch deck.",
    "presentation",
    ["presentation-capability-output"]
  ),
  E(
    "skill_print-ready-files",
    "MAP",
    [target("deliverable.print-ready-files", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Print-ready files are a concrete production output.",
    "print-design"
  ),
  E(
    "skill_prototyping",
    "SPLIT",
    [
      target("skill.prototyping", "skills", "capability"),
      target("deliverable.prototype", "deliverables", "deliverable"),
    ],
    "CAPABILITY_DELIVERABLE_SPLIT",
    "Prototyping names both the provider capability and its existing prototype output; both meanings are preserved explicitly.",
    "ui-ux",
    ["prototyping-output"]
  ),
  E(
    "skill_reels-editing",
    "SPLIT",
    [
      target("skill.video-editing", "skills", "capability"),
      target("platform.instagram", "platforms", "platform-context"),
    ],
    "PLATFORM_CONTEXT_SPLIT",
    "Reels editing is video editing in Instagram context; no Reels platform identity is created.",
    "platform-video",
    ["instagram-video-editing"],
    "Preserve Reels format as a future video-format facet."
  ),
  E(
    "skill_roll-up-banner",
    "MAP",
    [target("deliverable.roll-up-banner", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A roll-up banner is a distinct large-format print output.",
    "print-design"
  ),
  R(
    "skill_sfx",
    "MERGE",
    [target("skill.sound-effects", "skills", "capability")],
    "HIGH",
    "SFX_ALIAS_CANONICALIZATION",
    "SFX is the exact English abbreviation of Sound Effects; one canonical capability preserves the abbreviation as an alias.",
    "skill_sound-effects",
    ["sound-effects-canonical"],
    "Arabic wording remains candidate-only and collision-isolated pending native review."
  ),
  E(
    "skill_short-form-video",
    "MAP",
    [target("deliverable.short-form-video", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Short-form video is a buyer-facing output independent of any one platform.",
    "video-post-production"
  ),
  E(
    "skill_show-notes",
    "MAP",
    [target("deliverable.show-notes", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Show notes are a concrete podcast-production output; no broader writing identity is imported from W4.",
    "podcast",
    [],
    "Record a future relationship to writing capability policy; do not import W4 sources."
  ),
  E(
    "skill_slide-master",
    "MAP",
    [target("deliverable.slide-master", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A slide master is a reusable presentation output distinct from a completed deck.",
    "presentation"
  ),
  E(
    "skill_social-media-design",
    "RETAIN_AS_CAPABILITY",
    [target("skill.social-media-design", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Social media design is a cross-platform creative capability; platform-specific outputs remain contextual splits.",
    "platform-design"
  ),
  X(
    "skill_sound-design",
    "MAP",
    [target("skill.sound-design", "skills", "capability")],
    "EXACT_BASE_CAPABILITY",
    "The exact sound-design capability already exists and remains distinct from sound-effects production.",
    "skills",
    "skill.sound-design"
  ),
  R(
    "skill_sound-effects",
    "MERGE",
    [target("skill.sound-effects", "skills", "capability")],
    "HIGH",
    "SFX_ALIAS_CANONICALIZATION",
    "Sound Effects is the canonical expanded identity and the repository explicitly records SFX as its English alias.",
    "skill_sound-effects",
    ["sound-effects-canonical"],
    "Arabic wording remains candidate-only and collision-isolated pending native review."
  ),
  E(
    "skill_sound-logo",
    "MAP",
    [target("deliverable.sound-logo", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A sound logo is a concrete sonic-branding output distinct from the audio-branding specialization.",
    "audio-branding"
  ),
  E(
    "skill_srt-files",
    "MAP",
    [target("deliverable.caption-file", "deliverables", "deliverable")],
    "CAPTION_FILE_FORMAT_MAP",
    "SRT identifies a file format for the existing caption-file deliverable, not a separate language or capability.",
    "subtitle-language-boundary",
    ["caption-file-srt"],
    "Preserve SRT as a file-format context; do not alias all caption files to SRT."
  ),
  E(
    "skill_stationery-design",
    "MAP",
    [target("deliverable.stationery-design", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "Stationery design is a buyer-facing coordinated output distinct from individual business-card and letterhead outputs.",
    "print-design"
  ),
  E(
    "skill_storyboard",
    "MAP",
    [target("deliverable.storyboard", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A storyboard is a concrete pre-production output.",
    "video-animation"
  ),
  E(
    "skill_storyboard-animation",
    "RETAIN_AS_CAPABILITY",
    [target("skill.storyboard-animation", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Storyboard animation is an animation capability distinct from producing a static storyboard.",
    "video-animation"
  ),
  E(
    "skill_storyboarding-slides",
    "RETAIN_AS_CAPABILITY",
    [target("skill.presentation-storytelling", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Storyboarding slides is the presentation-storytelling capability, not the storyboard video deliverable.",
    "presentation"
  ),
  E(
    "skill_subtitles",
    "RETAIN_AS_CAPABILITY",
    [target("skill.subtitling", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Subtitling is a distinct audiovisual language-mediated capability; language-qualified rows relate to existing language identities.",
    "subtitle-language-boundary",
    ["subtitling-output"]
  ),
  E(
    "skill_texturing",
    "RETAIN_AS_CAPABILITY",
    [target("skill.3d-texturing", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Within the exact 3D-animation applicability, texturing is a distinct 3D production capability.",
    "3d-design"
  ),
  E(
    "skill_tiktok-editing",
    "SPLIT",
    [
      target("skill.video-editing", "skills", "capability"),
      target("platform.tiktok", "platforms", "platform-context"),
    ],
    "PLATFORM_CONTEXT_SPLIT",
    "TikTok editing is video editing plus the existing TikTok platform context.",
    "platform-video",
    ["tiktok-video-editing"]
  ),
  E(
    "skill_tiktok-thumbnails",
    "SPLIT",
    [
      target("deliverable.thumbnail-design", "deliverables", "deliverable"),
      target("platform.tiktok", "platforms", "platform-context"),
    ],
    "PLATFORM_CONTEXT_SPLIT",
    "TikTok thumbnails are a generic thumbnail-design output plus existing TikTok context.",
    "platform-design",
    ["tiktok-thumbnail"]
  ),
  E(
    "skill_typography",
    "RETAIN_AS_CAPABILITY",
    [target("skill.typography", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Typography is a distinct visual-design capability.",
    "branding"
  ),
  E(
    "skill_typography-system",
    "MAP",
    [target("deliverable.typography-system", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A typography system is a concrete brand/design-system output, not an alias for typography capability.",
    "design-systems",
    ["typography-system-design-system"]
  ),
  X(
    "skill_ui-design",
    "MAP",
    [target("skill.ui-design", "skills", "capability")],
    "EXACT_BASE_CAPABILITY",
    "UI Design remains its own exact capability and is not merged with UX Design or UI/UX specialization.",
    "skills",
    "skill.ui-design",
    ["ui-ux-core"]
  ),
  E(
    "skill_usability-testing",
    "RETAIN_AS_CAPABILITY",
    [target("skill.usability-testing", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Usability testing is a distinct UX research/evaluation capability.",
    "ui-ux"
  ),
  E(
    "skill_user-flows",
    "MAP",
    [target("deliverable.user-flow", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A user flow is a concrete UX design output.",
    "ui-ux"
  ),
  X(
    "skill_user-research",
    "MAP",
    [target("skill.user-research", "skills", "capability")],
    "EXACT_BASE_CAPABILITY",
    "User Research remains the exact existing capability; UX Research Report remains a separate output.",
    "skills",
    "skill.user-research"
  ),
  E(
    "skill_ux-audit",
    "MAP",
    [target("deliverable.ux-audit", "deliverables", "deliverable")],
    "NEW_CANONICAL_DELIVERABLE",
    "A UX audit is a buyer-facing evaluation output rather than an alias for UX design.",
    "ui-ux"
  ),
  X(
    "skill_ux-design",
    "MAP",
    [target("skill.ux-design", "skills", "capability")],
    "EXACT_BASE_CAPABILITY",
    "UX Design remains its own exact capability and is not merged with UI Design.",
    "skills",
    "skill.ux-design",
    ["ui-ux-core"]
  ),
  E(
    "skill_vector-art",
    "RETAIN_AS_CAPABILITY",
    [target("skill.vector-art", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Vector art is a distinct illustration capability and does not duplicate a specific design tool.",
    "illustration"
  ),
  E(
    "skill_vector-tracing",
    "RETAIN_AS_CAPABILITY",
    [target("skill.vector-tracing", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Vector tracing is a distinct applied conversion capability.",
    "illustration"
  ),
  X(
    "skill_video-editing",
    "MAP",
    [target("skill.video-editing", "skills", "capability")],
    "EXACT_BASE_CAPABILITY",
    "The exact video-editing capability already exists and remains distinct from post-production specialization and edited-video output.",
    "skills",
    "skill.video-editing",
    ["video-post-production", "video-editing-output"]
  ),
  E(
    "skill_video-transitions",
    "MAP",
    [target("skill.video-editing", "skills", "capability")],
    "EDITING_TECHNIQUE_TO_CAPABILITY",
    "Video transitions are a technique within video editing, not a separate canonical skill or deliverable.",
    "video-post-production",
    [],
    "Preserve transitions as a future editing-technique facet."
  ),
  E(
    "skill_voice-over",
    "SPLIT",
    [
      target("skill.voice-performance", "skills", "capability"),
      target("deliverable.voice-over-audio", "deliverables", "deliverable"),
    ],
    "CAPABILITY_DELIVERABLE_SPLIT",
    "Voice over denotes both voice-performance capability and the resulting voice-over audio; the split preserves both without inventing language identity.",
    "voice-language-boundary",
    ["voice-performance-output"]
  ),
  E(
    "skill_vtt-files",
    "MAP",
    [target("deliverable.caption-file", "deliverables", "deliverable")],
    "CAPTION_FILE_FORMAT_MAP",
    "VTT identifies a file format for the existing caption-file deliverable.",
    "subtitle-language-boundary",
    ["caption-file-vtt"],
    "Preserve VTT as a file-format context; do not alias all caption files to VTT."
  ),
  E(
    "skill_web-ui",
    "SPLIT",
    [
      target("skill.ui-design", "skills", "capability"),
      target("platform.web", "platforms", "platform-context"),
    ],
    "PLATFORM_CONTEXT_SPLIT",
    "Web UI composes UI-design capability with the existing Web platform context.",
    "ui-ux",
    ["web-ui-platform", "ui-ux-core"]
  ),
  E(
    "skill_wireframing",
    "RETAIN_AS_CAPABILITY",
    [target("skill.wireframing", "skills", "capability")],
    "NEW_CANONICAL_CAPABILITY",
    "Wireframing is a distinct UX design capability.",
    "ui-ux"
  ),
  E(
    "skill_youtube-editing",
    "SPLIT",
    [
      target("skill.video-editing", "skills", "capability"),
      target("platform.youtube", "platforms", "platform-context"),
    ],
    "PLATFORM_CONTEXT_SPLIT",
    "YouTube editing is video editing plus the existing YouTube platform context.",
    "platform-video",
    ["youtube-video-editing"]
  ),
  E(
    "skill_youtube-thumbnails",
    "SPLIT",
    [
      target("deliverable.thumbnail-design", "deliverables", "deliverable"),
      target("platform.youtube", "platforms", "platform-context"),
    ],
    "PLATFORM_CONTEXT_SPLIT",
    "YouTube thumbnails are a generic thumbnail-design output plus existing YouTube context.",
    "platform-design",
    ["youtube-thumbnail"]
  ),
]

const RELATIONSHIPS = [
  {
    relationshipId: "ui-ux-core",
    relationshipType: "CAPABILITY_AND_SPECIALIZATION",
    memberIds: ["skill.ui-design", "skill.ux-design", "specialization.ui-ux"],
    sourceDecisionIds: [
      "skill_ui-design",
      "skill_ux-design",
      "skill_mobile-ui",
      "skill_web-ui",
    ],
    reason:
      "UI and UX remain distinct capabilities related to the combined UI/UX specialization.",
  },
  {
    relationshipId: "mobile-ui-context",
    relationshipType: "CAPABILITY_AND_SPECIALIZATION",
    memberIds: ["skill.ui-design", "specialization.mobile"],
    sourceDecisionIds: ["skill_mobile-ui"],
    reason: "Mobile UI composes UI capability with mobile domain context.",
  },
  {
    relationshipId: "web-ui-platform",
    relationshipType: "CAPABILITY_AND_PLATFORM",
    memberIds: ["skill.ui-design", "platform.web"],
    sourceDecisionIds: ["skill_web-ui"],
    reason: "Web UI uses existing Web platform context.",
  },
  {
    relationshipId: "component-library-design-system",
    relationshipType: "DELIVERABLE_COMPONENT_OF",
    memberIds: ["deliverable.component-library", "deliverable.design-system"],
    sourceDecisionIds: ["skill_component-library", "skill_design-system"],
    reason: "A component library is a design-system component, not its alias.",
  },
  {
    relationshipId: "design-tokens-design-system",
    relationshipType: "DELIVERABLE_COMPONENT_OF",
    memberIds: ["deliverable.design-tokens", "deliverable.design-system"],
    sourceDecisionIds: ["skill_design-tokens", "skill_design-system"],
    reason: "Design tokens are a design-system component.",
  },
  {
    relationshipId: "typography-system-design-system",
    relationshipType: "DELIVERABLE_COMPONENT_OF",
    memberIds: ["deliverable.typography-system", "deliverable.design-system"],
    sourceDecisionIds: ["skill_typography-system", "skill_design-system"],
    reason:
      "A typography system may compose a design system while remaining a distinct output.",
  },
  {
    relationshipId: "brand-identity-specialization",
    relationshipType: "CAPABILITY_AND_SPECIALIZATION",
    memberIds: ["skill.brand-identity", "specialization.branding"],
    sourceDecisionIds: ["skill_brand-identity"],
    reason:
      "Brand identity capability participates in, but does not collapse into, the branding specialization.",
  },
  {
    relationshipId: "brand-identity-guide",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.brand-identity", "deliverable.brand-guide"],
    sourceDecisionIds: [
      "skill_brand-identity",
      "skill_brand-guidelines",
      "skill_brand-style-guide",
      "skill_logo-usage-rules",
    ],
    reason:
      "Brand-identity work can produce a brand guide; strategy, capability, and output remain separate.",
  },
  {
    relationshipId: "logo-capability-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.logo-design", "deliverable.logo-package"],
    sourceDecisionIds: [
      "skill_brand-mark",
      "skill_logo-concepts",
      "skill_logo-design",
      "skill_logo-redesign",
      "skill_logotype",
      "skill_mascot-logo",
      "skill_minimalist-logo",
      "skill_monogram-logo",
    ],
    reason:
      "Logo design capability relates to the existing logo-package output while logo subtypes remain discovery context.",
  },
  {
    relationshipId: "presentation-capability-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.presentation-design", "deliverable.presentation-deck"],
    sourceDecisionIds: ["skill_presentation", "skill_presentation-design"],
    reason:
      "Presentation design capability and presentation-deck output are distinct related identities.",
  },
  {
    relationshipId: "infographic-slides-composition",
    relationshipType: "COMPOSED_DELIVERABLE",
    memberIds: ["deliverable.infographic", "deliverable.presentation-deck"],
    sourceDecisionIds: ["skill_infographic-slides"],
    reason: "Infographic slides compose two deliverable meanings.",
  },
  {
    relationshipId: "motion-graphics-capability",
    relationshipType: "CAPABILITY_AND_SPECIALIZATION",
    memberIds: ["skill.motion-design", "specialization.motion-graphics"],
    sourceDecisionIds: ["skill_motion-graphics"],
    reason:
      "Motion design capability and motion-graphics specialization remain distinct related identities.",
  },
  {
    relationshipId: "motion-graphics-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.motion-design", "deliverable.motion-graphics-video"],
    sourceDecisionIds: ["skill_motion-graphics"],
    reason: "Motion design capability can produce a motion-graphics video.",
  },
  {
    relationshipId: "color-grading-post-production",
    relationshipType: "CAPABILITY_AND_SPECIALIZATION",
    memberIds: ["skill.color-grading", "specialization.video-post-production"],
    sourceDecisionIds: ["skill_color-grading"],
    reason:
      "Color grading is one capability within video post-production; the duplicate color-grading specialization is deprecated.",
  },
  {
    relationshipId: "video-post-production",
    relationshipType: "CAPABILITY_AND_SPECIALIZATION",
    memberIds: ["skill.video-editing", "specialization.video-post-production"],
    sourceDecisionIds: ["skill_video-editing"],
    reason:
      "Video editing is a capability within the broader post-production specialization.",
  },
  {
    relationshipId: "video-editing-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.video-editing", "deliverable.edited-video"],
    sourceDecisionIds: ["skill_video-editing"],
    reason: "Video editing capability produces an edited-video output.",
  },
  {
    relationshipId: "podcast-audio-editing",
    relationshipType: "CAPABILITY_AND_SPECIALIZATION",
    memberIds: ["skill.audio-editing", "specialization.podcast-production"],
    sourceDecisionIds: ["skill_podcast-editing"],
    reason:
      "Podcast editing applies audio editing in podcast-production context.",
  },
  {
    relationshipId: "podcast-video-output",
    relationshipType: "DELIVERABLE_AND_SPECIALIZATION",
    memberIds: [
      "deliverable.edited-video",
      "specialization.podcast-production",
    ],
    sourceDecisionIds: ["skill_podcast-video"],
    reason:
      "Podcast video is an edited-video output in podcast-production context.",
  },
  {
    relationshipId: "mixing-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.audio-mixing", "deliverable.mix-master"],
    sourceDecisionIds: ["skill_audio-mixing"],
    reason:
      "Audio mixing capability contributes to the combined mix/master output.",
  },
  {
    relationshipId: "mastering-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.audio-mastering", "deliverable.mix-master"],
    sourceDecisionIds: ["skill_mastering"],
    reason:
      "Audio mastering capability contributes to the combined mix/master output.",
  },
  {
    relationshipId: "captioning-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.captioning", "deliverable.caption-file"],
    sourceDecisionIds: ["skill_captions"],
    reason: "Captioning capability can produce a caption file.",
  },
  {
    relationshipId: "subtitling-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.subtitling", "deliverable.caption-file"],
    sourceDecisionIds: ["skill_subtitles"],
    reason:
      "Subtitling capability can produce the existing caption-file output.",
  },
  {
    relationshipId: "subtitling-arabic",
    relationshipType: "CAPABILITY_AND_NATURAL_LANGUAGE",
    memberIds: ["skill.subtitling", "natural-language.arabic"],
    sourceDecisionIds: ["skill_arabic-subtitles"],
    reason: "Arabic is context for subtitling, not a new W1 language identity.",
  },
  {
    relationshipId: "subtitling-english",
    relationshipType: "CAPABILITY_AND_NATURAL_LANGUAGE",
    memberIds: ["skill.subtitling", "natural-language.english"],
    sourceDecisionIds: ["skill_english-subtitles"],
    reason: "English is context for subtitling.",
  },
  {
    relationshipId: "caption-file-srt",
    relationshipType: "FILE_FORMAT_CONTEXT",
    memberIds: ["deliverable.caption-file"],
    contextValue: "SRT",
    sourceDecisionIds: ["skill_srt-files"],
    reason: "SRT is a caption-file format context.",
  },
  {
    relationshipId: "caption-file-vtt",
    relationshipType: "FILE_FORMAT_CONTEXT",
    memberIds: ["deliverable.caption-file"],
    contextValue: "VTT",
    sourceDecisionIds: ["skill_vtt-files"],
    reason: "VTT is a caption-file format context.",
  },
  {
    relationshipId: "voice-performance-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.voice-performance", "deliverable.voice-over-audio"],
    sourceDecisionIds: [
      "skill_voice-over",
      "skill_arabic-voice-over",
      "skill_english-voice-over",
    ],
    reason:
      "Voice performance capability and voice-over audio output are distinct related identities.",
  },
  {
    relationshipId: "voice-arabic",
    relationshipType: "CAPABILITY_AND_NATURAL_LANGUAGE",
    memberIds: ["skill.voice-performance", "natural-language.arabic"],
    sourceDecisionIds: ["skill_arabic-voice-over"],
    reason: "Arabic is context for voice performance.",
  },
  {
    relationshipId: "voice-english",
    relationshipType: "CAPABILITY_AND_NATURAL_LANGUAGE",
    memberIds: ["skill.voice-performance", "natural-language.english"],
    sourceDecisionIds: ["skill_english-voice-over"],
    reason: "English is context for voice performance.",
  },
  {
    relationshipId: "ivr-voice-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.voice-performance", "deliverable.ivr-recording"],
    sourceDecisionIds: ["skill_ivr-recording"],
    reason: "Voice performance can produce an IVR recording.",
  },
  {
    relationshipId: "prototyping-output",
    relationshipType: "CAPABILITY_AND_DELIVERABLE",
    memberIds: ["skill.prototyping", "deliverable.prototype"],
    sourceDecisionIds: ["skill_prototyping"],
    reason: "Prototyping capability and prototype output are distinct.",
  },
  {
    relationshipId: "instagram-social-asset",
    relationshipType: "DELIVERABLE_AND_PLATFORM",
    memberIds: ["deliverable.social-media-asset", "platform.instagram"],
    sourceDecisionIds: ["skill_instagram-posts", "skill_instagram-stories"],
    reason: "Instagram-specific assets reuse the existing platform identity.",
  },
  {
    relationshipId: "instagram-video-editing",
    relationshipType: "CAPABILITY_AND_PLATFORM",
    memberIds: ["skill.video-editing", "platform.instagram"],
    sourceDecisionIds: ["skill_reels-editing"],
    reason: "Reels editing reuses Instagram platform context.",
  },
  {
    relationshipId: "tiktok-video-editing",
    relationshipType: "CAPABILITY_AND_PLATFORM",
    memberIds: ["skill.video-editing", "platform.tiktok"],
    sourceDecisionIds: ["skill_tiktok-editing"],
    reason: "TikTok editing reuses the existing platform identity.",
  },
  {
    relationshipId: "tiktok-thumbnail",
    relationshipType: "DELIVERABLE_AND_PLATFORM",
    memberIds: ["deliverable.thumbnail-design", "platform.tiktok"],
    sourceDecisionIds: ["skill_tiktok-thumbnails"],
    reason:
      "TikTok thumbnails reuse generic thumbnail output plus existing platform context.",
  },
  {
    relationshipId: "youtube-video-editing",
    relationshipType: "CAPABILITY_AND_PLATFORM",
    memberIds: ["skill.video-editing", "platform.youtube"],
    sourceDecisionIds: ["skill_youtube-editing"],
    reason: "YouTube editing reuses the existing platform identity.",
  },
  {
    relationshipId: "youtube-thumbnail",
    relationshipType: "DELIVERABLE_AND_PLATFORM",
    memberIds: ["deliverable.thumbnail-design", "platform.youtube"],
    sourceDecisionIds: ["skill_youtube-thumbnails"],
    reason:
      "YouTube thumbnails reuse generic thumbnail output plus existing platform context.",
  },
  {
    relationshipId: "sound-effects-canonical",
    relationshipType: "ALIAS_CANONICALIZATION",
    memberIds: ["skill.sound-effects"],
    contextValue: "SFX",
    sourceDecisionIds: ["skill_sfx", "skill_sound-effects"],
    reason:
      "SFX is the exact English abbreviation of Sound Effects; one canonical concept prevents a duplicate.",
  },
]

const CUSTOM_TARGET_LABELS = new Map([
  ["skill.captioning", { en: "Captioning", ar: "إعداد النصوص المصاحبة" }],
  ["skill.subtitling", { en: "Subtitling", ar: "إعداد ترجمات الفيديو" }],
  ["skill.audio-mastering", { en: "Audio Mastering", ar: "ماستر الصوت" }],
  ["skill.3d-texturing", { en: "3D Texturing", ar: "خامات ثلاثية الأبعاد" }],
  [
    "skill.presentation-storytelling",
    { en: "Presentation Storytelling", ar: "بناء قصة العرض التقديمي" },
  ],
  ["deliverable.infographic", { en: "Infographic", ar: "إنفوجرافيك" }],
  [
    "deliverable.social-media-asset",
    { en: "Social Media Asset", ar: "تصميم لمنصات التواصل" },
  ],
  [
    "deliverable.thumbnail-design",
    { en: "Thumbnail Design", ar: "تصميم صور مصغرة" },
  ],
])

const CUSTOM_TARGET_ALIASES = new Map([
  ["skill.sound-effects", { en: ["SFX"], ar: [] }],
])

const AMENDMENTS = [
  {
    targetId: "deliverable.brand-guide",
    registry: "deliverables",
    sourceDecisionIds: [
      "skill_brand-guidelines",
      "skill_brand-style-guide",
      "skill_logo-usage-rules",
    ],
    changedFields: {
      aliases: { en: ["Brand Guidelines", "Brand Style Guide"], ar: [] },
    },
    reason:
      "Preserve exact guide synonyms without collapsing logo-usage scope into an alias.",
  },
  {
    targetId: "skill.color-grading",
    registry: "skills",
    sourceDecisionIds: ["skill_color-grading"],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason:
      "Apply exact B1.1 category authority to the retained color-grading capability.",
  },
  {
    targetId: "skill.ui-design",
    registry: "skills",
    sourceDecisionIds: ["skill_ui-design", "skill_mobile-ui", "skill_web-ui"],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason:
      "Compose exact UI, mobile-UI, and web-UI applicability without creating platform identities.",
  },
  {
    targetId: "specialization.mobile",
    registry: "specializations",
    sourceDecisionIds: ["skill_mobile-ui"],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason:
      "Record mobile UI applicability on the existing mobile specialization overlay.",
  },
  {
    targetId: "deliverable.caption-file",
    registry: "deliverables",
    sourceDecisionIds: ["skill_srt-files", "skill_vtt-files"],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason: "Record exact caption-file format source applicability.",
  },
  {
    targetId: "skill.voice-performance",
    registry: "skills",
    sourceDecisionIds: [
      "skill_voice-over",
      "skill_arabic-voice-over",
      "skill_english-voice-over",
      "skill_ivr-recording",
    ],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason: "Record exact voice-performance source applicability.",
  },
  {
    targetId: "deliverable.voice-over-audio",
    registry: "deliverables",
    sourceDecisionIds: [
      "skill_voice-over",
      "skill_arabic-voice-over",
      "skill_english-voice-over",
    ],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason: "Record exact voice-over output applicability.",
  },
  {
    targetId: "specialization.podcast-production",
    registry: "specializations",
    sourceDecisionIds: ["skill_podcast-editing", "skill_podcast-video"],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason: "Record exact podcast-production context applicability.",
  },
  {
    targetId: "deliverable.edited-video",
    registry: "deliverables",
    sourceDecisionIds: ["skill_podcast-video"],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason: "Record exact podcast-video output applicability.",
  },
  {
    targetId: "deliverable.presentation-deck",
    registry: "deliverables",
    sourceDecisionIds: ["skill_presentation", "skill_infographic-slides"],
    changedFields: {
      aliases: { en: ["Presentation"], ar: [] },
      applicableCategoryKeysFromContributors: true,
    },
    reason:
      "Preserve Presentation as an output alias and exact deck applicability.",
  },
  {
    targetId: "deliverable.prototype",
    registry: "deliverables",
    sourceDecisionIds: ["skill_prototyping"],
    changedFields: { applicableCategoryKeysFromContributors: true },
    reason: "Record exact prototype applicability.",
  },
]

const DEPRECATIONS = [
  {
    operation: "DEPRECATE",
    targetId: "specialization.color-grading",
    registry: "specializations",
    replacementTargetId: "skill.color-grading",
    sourceDecisionIds: ["skill_color-grading"],
    reason:
      "Remove the unsupported same-label dual canonical; retain Color Grading as one capability related to video post-production.",
  },
]

function sha256Bytes(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

function sha256Ids(ids) {
  return sha256Bytes(Buffer.from([...ids].sort().join("\n"), "utf8"))
}

function readJson(relativePath) {
  return JSON.parse(readFileSync(join(ROOT, relativePath), "utf8"))
}

function assertAuthorityHashes() {
  for (const entry of AUTHORITY) {
    const actual = sha256Bytes(readFileSync(join(ROOT, entry.path)))
    if (actual !== entry.sha256) {
      throw new Error(`Authority hash drift for ${entry.role}: ${actual}`)
    }
  }
}

function unique(values) {
  return [...new Set(values)]
}

function sortedUnique(values) {
  return unique(values).sort()
}

function registryForTargetId(targetId) {
  const prefixes = [
    ["skill.", "skills"],
    ["specialization.", "specializations"],
    ["deliverable.", "deliverables"],
    ["platform.", "platforms"],
    ["natural-language.", "naturalLanguages"],
  ]
  const match = prefixes.find(([prefix]) => targetId.startsWith(prefix))
  if (!match) throw new Error(`Unknown target prefix: ${targetId}`)
  return match[1]
}

function buildTargetIndex(vocabulary, technicalCandidate) {
  const index = new Map()
  for (const [registry, records] of Object.entries(vocabulary.registries)) {
    for (const record of records) index.set(record.id, { ...record, registry })
  }
  for (const operation of technicalCandidate.targetOperations) {
    if (operation.operation === "ADD") {
      if (index.has(operation.targetId)) {
        throw new Error(
          `Technical ADD collides with base target ${operation.targetId}`
        )
      }
      index.set(operation.targetId, { ...operation, id: operation.targetId })
    }
  }
  return index
}

function expandAmendment(amendment, decisionById) {
  const changedFields = { ...amendment.changedFields }
  if (changedFields.applicableCategoryKeysFromContributors) {
    delete changedFields.applicableCategoryKeysFromContributors
    changedFields.applicableCategoryKeys = sortedUnique(
      amendment.sourceDecisionIds.flatMap(
        (sourceSkillId) => decisionById.get(sourceSkillId).categoryApplicability
      )
    )
  }
  return { operation: "AMEND", ...amendment, changedFields }
}

function main() {
  assertAuthorityHashes()

  const migration = readJson(
    `data/taxonomy/services/curation/${BASE_MIGRATION_ID}.json`
  )
  const vocabulary = readJson(
    `data/taxonomy/services/curation/${BASE_VOCABULARY_ID}.json`
  )
  const technicalCandidate = readJson(
    `data/taxonomy/services/curation/${TECHNICAL_CANDIDATE_ID}.json`
  )
  const matrix = readJson(
    "docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json"
  )

  const matrixWave = matrix.waves.find((wave) => wave.waveId === WAVE_ID)
  if (!matrixWave) throw new Error(`Missing approved matrix wave ${WAVE_ID}`)
  const approvedIds = [...matrixWave.sourceSkillIds].sort()
  if (
    approvedIds.length !== EXPECTED_SOURCE_COUNT ||
    sha256Ids(approvedIds) !== EXPECTED_SOURCE_DIGEST
  ) {
    throw new Error("Approved W1 count/digest drift")
  }

  const migrationById = new Map(
    migration.mappings.map((row) => [row.sourceSkillId, row])
  )
  const topicIds = migration.mappings
    .filter((row) => row.sourceType === "topic")
    .map((row) => row.sourceSkillId)
  const technicalIds = [...technicalCandidate.scope.sourceSkillIds]
  if (
    technicalIds.length !== 222 ||
    sha256Ids(technicalIds) !== EXPECTED_TECHNICAL_DIGEST
  ) {
    throw new Error("Frozen technical scope drift")
  }
  const technicalSet = new Set(technicalIds)
  if (approvedIds.some((id) => technicalSet.has(id)))
    throw new Error("W1 overlaps technical seal")
  if (topicIds.length !== 478)
    throw new Error(`Expected 478 topic rows, found ${topicIds.length}`)

  const configIds = DECISIONS.map((entry) => entry.sourceSkillId)
  const duplicateConfigIds = configIds.filter(
    (id, index) => configIds.indexOf(id) !== index
  )
  const missing = approvedIds.filter((id) => !configIds.includes(id))
  const extra = configIds.filter((id) => !approvedIds.includes(id))
  if (duplicateConfigIds.length || missing.length || extra.length) {
    throw new Error(
      `Explicit decision coverage failure: duplicate=${duplicateConfigIds} missing=${missing} extra=${extra}`
    )
  }

  const relationshipById = new Map(
    RELATIONSHIPS.map((item) => [item.relationshipId, item])
  )
  if (relationshipById.size !== RELATIONSHIPS.length)
    throw new Error("Duplicate relationshipId")

  const provenance = {
    kind: "legacy-skill-monolith",
    sourceReleaseId: "service-taxonomy-legacy-core-candidate-2026-07-30",
    structureCandidateId: STRUCTURE_CANDIDATE_ID,
    generatedAt: GENERATED_AT,
    ownerApproved: false,
  }

  const sourceDecisions = DECISIONS.map((explicit) => {
    const row = migrationById.get(explicit.sourceSkillId)
    if (!row) throw new Error(`Fabricated source ${explicit.sourceSkillId}`)
    if (row.sourceType !== "topic")
      throw new Error(`Non-topic W1 source ${explicit.sourceSkillId}`)
    for (const item of explicit.targets) {
      if (registryForTargetId(item.targetId) !== item.registry) {
        throw new Error(
          `${explicit.sourceSkillId}: target layer mismatch for ${item.targetId}`
        )
      }
    }
    const requirements = explicit.relationshipIds.map((relationshipId) => {
      const relationship = relationshipById.get(relationshipId)
      if (!relationship)
        throw new Error(
          `${explicit.sourceSkillId}: unknown relationship ${relationshipId}`
        )
      if (!relationship.sourceDecisionIds.includes(explicit.sourceSkillId)) {
        throw new Error(
          `${explicit.sourceSkillId}: relationship ${relationshipId} lacks source trace`
        )
      }
      return {
        relationshipId,
        relationshipType: relationship.relationshipType,
        memberIds: relationship.memberIds,
        ...(relationship.contextValue
          ? { contextValue: relationship.contextValue }
          : {}),
      }
    })
    const registries = unique(explicit.targets.map((item) => item.registry))
    return {
      sourceSkillId: row.sourceSkillId,
      sourceSlug: row.sourceSlug,
      legacySourceType: row.sourceType,
      sourceLabels: row.sourceLabels,
      sourceAliases: row.sourceAliases,
      categoryApplicability: row.categoryApplicability,
      previousAction: row.proposedAction,
      previousTargetIds: row.targetIds,
      decisionStatus: explicit.decisionStatus,
      proposedAction: explicit.proposedAction,
      targetIds: explicit.targets.map((item) => item.targetId),
      targetRegistry: registries.length === 1 ? registries[0] : null,
      targetLayers: explicit.targets,
      confidence: explicit.confidence,
      reasonCode: explicit.reasonCode,
      rationale: explicit.rationale,
      evidenceKind: explicit.evidenceKind,
      evidenceReference: explicit.evidenceReference,
      provenance,
      nativeReviewRequired: true,
      editorialReviewRequired:
        explicit.evidenceKind === "EDITORIAL_JUDGMENT" ||
        explicit.decisionStatus === "DEFERRED_EDITORIAL",
      relationshipRequirements: requirements,
      notes: explicit.notes,
    }
  }).sort((left, right) =>
    left.sourceSkillId < right.sourceSkillId
      ? -1
      : left.sourceSkillId > right.sourceSkillId
        ? 1
        : 0
  )

  const decisionById = new Map(
    sourceDecisions.map((item) => [item.sourceSkillId, item])
  )
  for (const relationship of RELATIONSHIPS) {
    for (const sourceSkillId of relationship.sourceDecisionIds) {
      if (!decisionById.has(sourceSkillId))
        throw new Error(
          `${relationship.relationshipId}: unknown source ${sourceSkillId}`
        )
    }
  }

  const targetIndex = buildTargetIndex(vocabulary, technicalCandidate)
  const targetedBy = new Map()
  for (const sourceDecision of sourceDecisions) {
    if (sourceDecision.decisionStatus === "DEFERRED_EDITORIAL") continue
    for (const targetId of sourceDecision.targetIds) {
      const contributors = targetedBy.get(targetId) ?? []
      contributors.push(sourceDecision.sourceSkillId)
      targetedBy.set(targetId, contributors)
    }
  }

  const targetAdds = []
  for (const [targetId, sourceDecisionIds] of targetedBy) {
    if (targetIndex.has(targetId)) continue
    const registry = registryForTargetId(targetId)
    if (!new Set(["skills", "specializations", "deliverables"]).has(registry)) {
      throw new Error(`W1 may not ADD to ${registry}: ${targetId}`)
    }
    const canonicalSourceId =
      sourceDecisionIds.find((sourceId) => {
        const source = migrationById.get(sourceId)
        return source.sourceSlug === targetId.split(".").slice(1).join("-")
      }) ?? sourceDecisionIds[0]
    const canonicalSource = migrationById.get(canonicalSourceId)
    const labels =
      CUSTOM_TARGET_LABELS.get(targetId) ?? canonicalSource.sourceLabels
    const aliases = CUSTOM_TARGET_ALIASES.get(targetId) ?? { en: [], ar: [] }
    targetAdds.push({
      operation: "ADD",
      targetId,
      registry,
      labels,
      aliases,
      applicableCategoryKeys: sortedUnique(
        sourceDecisionIds.flatMap(
          (sourceId) => decisionById.get(sourceId).categoryApplicability
        )
      ),
      nativeReviewRequired: true,
      provenance,
      sourceDecisionIds: [...sourceDecisionIds].sort(),
      reason: `Explicit W1 ${registry} authority contributed by ${sourceDecisionIds.join(", ")}.`,
    })
  }

  const effectiveTargetIds = new Set([
    ...targetIndex.keys(),
    ...targetAdds.map((op) => op.targetId),
  ])
  for (const relationship of RELATIONSHIPS) {
    for (const memberId of relationship.memberIds) {
      if (!effectiveTargetIds.has(memberId)) {
        throw new Error(
          `${relationship.relationshipId}: unknown relationship target ${memberId}`
        )
      }
    }
  }

  const targetOperations = [
    ...targetAdds.sort((left, right) =>
      left.targetId.localeCompare(right.targetId)
    ),
    ...AMENDMENTS.map((item) => expandAmendment(item, decisionById)),
    ...DEPRECATIONS,
  ]

  const unresolvedEditorialQueue = sourceDecisions
    .filter((item) => item.decisionStatus === "DEFERRED_EDITORIAL")
    .map((item) => ({
      sourceSkillId: item.sourceSkillId,
      reasonCode: item.reasonCode,
      rationale: item.rationale,
      nativeReviewRequired: true,
    }))

  const actionNames = [
    "RETAIN_AS_CAPABILITY",
    "MAP",
    "MERGE",
    "SPLIT",
    "DEPRECATE",
    "REVIEW_REQUIRED",
  ]
  const confidenceNames = [
    "DETERMINISTIC",
    "HIGH",
    "MEDIUM",
    "LOW",
    "EDITORIAL_REVIEW_REQUIRED",
  ]
  const actionCounts = Object.fromEntries(actionNames.map((name) => [name, 0]))
  const confidenceCounts = Object.fromEntries(
    confidenceNames.map((name) => [name, 0])
  )
  for (const item of sourceDecisions) {
    actionCounts[item.proposedAction] += 1
    confidenceCounts[item.confidence] += 1
  }

  const summary = {
    sourceSkillCount: sourceDecisions.length,
    resolvedCandidateCount: sourceDecisions.filter(
      (item) => item.decisionStatus === "RESOLVED_CANDIDATE"
    ).length,
    deferredEditorialCount: unresolvedEditorialQueue.length,
    actionCounts,
    confidenceCounts,
    targetAddCount: targetOperations.filter((item) => item.operation === "ADD")
      .length,
    targetAmendCount: targetOperations.filter(
      (item) => item.operation === "AMEND"
    ).length,
    targetDeprecateCount: targetOperations.filter(
      (item) => item.operation === "DEPRECATE"
    ).length,
    relationshipOperationCount: RELATIONSHIPS.length,
    arabicNativeReviewCount: sourceDecisions.filter(
      (item) => item.nativeReviewRequired
    ).length,
    editorialQueueCount: unresolvedEditorialQueue.length,
    publishReadyCount: 0,
  }

  const authority = Object.fromEntries(
    AUTHORITY.map((entry) => [entry.role, entry])
  )
  const scope = {
    waveId: WAVE_ID,
    domain: "Creative Design, UI/UX, Video, Animation and Audio",
    sourceTypes: ["topic"],
    sourceSkillIds: approvedIds,
    sourceSkillCount: EXPECTED_SOURCE_COUNT,
    sourceScopeDigestSha256: EXPECTED_SOURCE_DIGEST,
    sourceScopeDigestCanonicalization:
      "Require ASCII source IDs, sort ascending by Unicode code unit, join with U+000A LF and no trailing LF, encode UTF-8, emit lowercase SHA-256.",
    technicalSourceScopeDigestSha256: EXPECTED_TECHNICAL_DIGEST,
    mutableTargetRegistries: ["skills", "specializations", "deliverables"],
    contextualReferenceRegistries: ["platforms", "naturalLanguages"],
  }

  const registry = {
    schema: "b2a3-wave1-creative-explicit-decision-registry/v1",
    id: REGISTRY_ID,
    candidateId: CANDIDATE_ID,
    generatedAt: GENERATED_AT,
    timezone: TIMEZONE,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
    authority,
    scope,
    decisions: sourceDecisions,
    summary,
  }

  const candidate = {
    schema: "service-vocabulary-topic-wave-curation/v1",
    release: {
      id: CANDIDATE_ID,
      version: "0.1.0-candidate.1",
      status: "candidate",
      generatedAt: GENERATED_AT,
      timezone: TIMEZONE,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    decisionRegistryId: REGISTRY_ID,
    authority,
    baseVocabularyCandidateId: BASE_VOCABULARY_ID,
    baseMigrationCandidateId: BASE_MIGRATION_ID,
    structureCandidateId: STRUCTURE_CANDIDATE_ID,
    frozenTechnicalCandidateId: TECHNICAL_CANDIDATE_ID,
    scope,
    sourceDecisions,
    targetOperations,
    relationshipOperations: RELATIONSHIPS,
    unresolvedEditorialQueue,
    summary,
  }

  const candidateResult = writeImmutableJson(
    join(CURATION, `${CANDIDATE_ID}.json`),
    candidate,
    { releaseId: CANDIDATE_ID }
  )
  const registryResult = writeImmutableJson(
    join(CURATION, `${REGISTRY_ID}.json`),
    registry,
    { releaseId: REGISTRY_ID }
  )

  console.log(
    JSON.stringify(
      {
        candidate: candidateResult,
        registry: registryResult,
        summary,
        deferred: unresolvedEditorialQueue.map((item) => item.sourceSkillId),
      },
      null,
      2
    )
  )
}

main()
