#!/usr/bin/env node
/**
 * VNX1-B2A.3-W1.1 — Generate immutable candidate.2 / registry.2 successors that
 * correct exactly the eight independent-review findings while preserving
 * candidate.1 byte-for-byte as historical evidence.
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION = join(ROOT, "data/taxonomy/services/curation")

const CANDIDATE_1_ID =
  "service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08"
const REGISTRY_1_ID =
  "b2a3-wave1-creative-explicit-decision-registry-2026-08-08"
const CANDIDATE_2_ID = `${CANDIDATE_1_ID}-2`
const REGISTRY_2_ID = `${REGISTRY_1_ID}-2`

const CONTEXT_ONLY_MAP = {
  skill_arabic_subtitles: {
    sourceSkillId: "skill_arabic-subtitles",
    proposedAction: "MAP",
    targetIds: ["skill.subtitling"],
    targetLayers: [
      {
        targetId: "skill.subtitling",
        registry: "skills",
        semanticRole: "capability",
      },
    ],
    targetRegistry: "skills",
    reasonCode: "LANGUAGE_CONTEXT_RELATION",
    rationale:
      "Subtitling is the capability and Arabic is retained as explicit output-language relationship context.",
    relationshipIds: ["subtitling-arabic"],
  },
  skill_english_subtitles: {
    sourceSkillId: "skill_english-subtitles",
    proposedAction: "MAP",
    targetIds: ["skill.subtitling"],
    targetLayers: [
      {
        targetId: "skill.subtitling",
        registry: "skills",
        semanticRole: "capability",
      },
    ],
    targetRegistry: "skills",
    reasonCode: "LANGUAGE_CONTEXT_RELATION",
    rationale:
      "Subtitling is the capability and English is retained as explicit output-language relationship context.",
    relationshipIds: ["subtitling-english"],
  },
  skill_instagram_posts: {
    sourceSkillId: "skill_instagram-posts",
    proposedAction: "MAP",
    targetIds: ["deliverable.social-media-asset"],
    targetLayers: [
      {
        targetId: "deliverable.social-media-asset",
        registry: "deliverables",
        semanticRole: "deliverable",
      },
    ],
    targetRegistry: "deliverables",
    reasonCode: "CONTENT_FORMAT_CONTEXT_RELATION",
    rationale:
      "Instagram Posts is a social-media asset with Instagram platform and post content-format context.",
    relationshipIds: ["instagram-post-format"],
  },
  skill_instagram_stories: {
    sourceSkillId: "skill_instagram-stories",
    proposedAction: "MAP",
    targetIds: ["deliverable.social-media-asset"],
    targetLayers: [
      {
        targetId: "deliverable.social-media-asset",
        registry: "deliverables",
        semanticRole: "deliverable",
      },
    ],
    targetRegistry: "deliverables",
    reasonCode: "CONTENT_FORMAT_CONTEXT_RELATION",
    rationale:
      "Instagram Stories is a social-media asset with Instagram platform and story content-format context.",
    relationshipIds: ["instagram-story-format"],
  },
  skill_mobile_ui: {
    sourceSkillId: "skill_mobile-ui",
    proposedAction: "MAP",
    targetIds: ["skill.ui-design"],
    targetLayers: [
      {
        targetId: "skill.ui-design",
        registry: "skills",
        semanticRole: "capability",
      },
    ],
    targetRegistry: "skills",
    reasonCode: "DOMAIN_CONTEXT_RELATION",
    rationale:
      "Mobile UI composes UI design with the existing mobile specialization as relationship context.",
    relationshipIds: ["mobile-ui-context"],
  },
  skill_podcast_editing: {
    sourceSkillId: "skill_podcast-editing",
    proposedAction: "MAP",
    targetIds: ["skill.audio-editing"],
    targetLayers: [
      {
        targetId: "skill.audio-editing",
        registry: "skills",
        semanticRole: "capability",
      },
    ],
    targetRegistry: "skills",
    reasonCode: "DOMAIN_CONTEXT_RELATION",
    rationale:
      "Podcast editing composes audio-editing capability with podcast-production specialization context.",
    relationshipIds: ["podcast-audio-editing"],
  },
  skill_podcast_video: {
    sourceSkillId: "skill_podcast-video",
    proposedAction: "MAP",
    targetIds: ["deliverable.edited-video"],
    targetLayers: [
      {
        targetId: "deliverable.edited-video",
        registry: "deliverables",
        semanticRole: "deliverable",
      },
    ],
    targetRegistry: "deliverables",
    reasonCode: "DOMAIN_CONTEXT_RELATION",
    rationale:
      "Podcast video is an edited-video output in podcast-production context.",
    relationshipIds: ["podcast-video-output"],
  },
  skill_reels_editing: {
    sourceSkillId: "skill_reels-editing",
    proposedAction: "MAP",
    targetIds: ["skill.video-editing"],
    targetLayers: [
      {
        targetId: "skill.video-editing",
        registry: "skills",
        semanticRole: "capability",
      },
    ],
    targetRegistry: "skills",
    reasonCode: "CONTENT_FORMAT_CONTEXT_RELATION",
    rationale:
      "Reels editing is video editing with Instagram platform and reel content-format context.",
    relationshipIds: ["instagram-reels-editing"],
  },
  skill_tiktok_editing: {
    sourceSkillId: "skill_tiktok-editing",
    proposedAction: "MAP",
    targetIds: ["skill.video-editing"],
    targetLayers: [
      {
        targetId: "skill.video-editing",
        registry: "skills",
        semanticRole: "capability",
      },
    ],
    targetRegistry: "skills",
    reasonCode: "PLATFORM_CONTEXT_RELATION",
    rationale:
      "TikTok editing is video editing with existing TikTok platform context.",
    relationshipIds: ["tiktok-video-editing"],
  },
  skill_tiktok_thumbnails: {
    sourceSkillId: "skill_tiktok-thumbnails",
    proposedAction: "MAP",
    targetIds: ["deliverable.thumbnail-design"],
    targetLayers: [
      {
        targetId: "deliverable.thumbnail-design",
        registry: "deliverables",
        semanticRole: "deliverable",
      },
    ],
    targetRegistry: "deliverables",
    reasonCode: "PLATFORM_CONTEXT_RELATION",
    rationale:
      "TikTok thumbnails are thumbnail-design output with existing TikTok platform context.",
    relationshipIds: ["tiktok-thumbnail"],
  },
  skill_web_ui: {
    sourceSkillId: "skill_web-ui",
    proposedAction: "MAP",
    targetIds: ["skill.ui-design"],
    targetLayers: [
      {
        targetId: "skill.ui-design",
        registry: "skills",
        semanticRole: "capability",
      },
    ],
    targetRegistry: "skills",
    reasonCode: "PLATFORM_CONTEXT_RELATION",
    rationale:
      "Web UI composes UI-design capability with the existing Web platform context.",
    relationshipIds: ["web-ui-platform"],
  },
  skill_youtube_editing: {
    sourceSkillId: "skill_youtube-editing",
    proposedAction: "MAP",
    targetIds: ["skill.video-editing"],
    targetLayers: [
      {
        targetId: "skill.video-editing",
        registry: "skills",
        semanticRole: "capability",
      },
    ],
    targetRegistry: "skills",
    reasonCode: "PLATFORM_CONTEXT_RELATION",
    rationale:
      "YouTube editing is video editing with existing YouTube platform context.",
    relationshipIds: ["youtube-video-editing"],
  },
  skill_youtube_thumbnails: {
    sourceSkillId: "skill_youtube-thumbnails",
    proposedAction: "MAP",
    targetIds: ["deliverable.thumbnail-design"],
    targetLayers: [
      {
        targetId: "deliverable.thumbnail-design",
        registry: "deliverables",
        semanticRole: "deliverable",
      },
    ],
    targetRegistry: "deliverables",
    reasonCode: "PLATFORM_CONTEXT_RELATION",
    rationale:
      "YouTube thumbnails are thumbnail-design output with existing YouTube platform context.",
    relationshipIds: ["youtube-thumbnail"],
  },
}

const VOICE_OVER_SPLIT = {
  skill_arabic_voice_over: {
    sourceSkillId: "skill_arabic-voice-over",
    targetIds: ["skill.voice-performance", "deliverable.voice-over-audio"],
    targetLayers: [
      {
        targetId: "skill.voice-performance",
        registry: "skills",
        semanticRole: "capability",
      },
      {
        targetId: "deliverable.voice-over-audio",
        registry: "deliverables",
        semanticRole: "deliverable",
      },
    ],
    targetRegistry: null,
    reasonCode: "LANGUAGE_CONTEXT_RELATION",
    rationale:
      "Voice performance and voice-over audio are preserved; Arabic is explicit output-language relationship context.",
    relationshipIds: ["voice-performance-output", "voice-arabic"],
  },
  skill_english_voice_over: {
    sourceSkillId: "skill_english-voice-over",
    targetIds: ["skill.voice-performance", "deliverable.voice-over-audio"],
    targetLayers: [
      {
        targetId: "skill.voice-performance",
        registry: "skills",
        semanticRole: "capability",
      },
      {
        targetId: "deliverable.voice-over-audio",
        registry: "deliverables",
        semanticRole: "deliverable",
      },
    ],
    targetRegistry: null,
    reasonCode: "LANGUAGE_CONTEXT_RELATION",
    rationale:
      "Voice performance and voice-over audio are preserved; English is explicit output-language relationship context.",
    relationshipIds: ["voice-performance-output", "voice-english"],
  },
}

const MEDIUM_CONFIDENCE_SOURCES = new Set([
  "skill_brand-guidelines",
  "skill_design-system",
  "skill_motion-graphics",
  "skill_presentation",
])

function readJson(relativePath) {
  return JSON.parse(readFileSync(join(ROOT, relativePath), "utf8"))
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function sameMembers(left, right) {
  return (
    left.length === right.length &&
    [...left].sort().every((value, index) => value === [...right].sort()[index])
  )
}

function buildRelationshipRequirements(decision, relationshipById) {
  return decision.relationshipIds.map((relationshipId) => {
    const relationship = relationshipById.get(relationshipId)
    if (!relationship) {
      throw new Error(`${decision.sourceSkillId}: unknown ${relationshipId}`)
    }
    return {
      relationshipId,
      relationshipType: relationship.relationshipType,
      memberIds: relationship.memberIds,
      ...(relationship.contextRole
        ? { contextRole: relationship.contextRole }
        : {}),
      ...(relationship.contextValue
        ? { contextValue: relationship.contextValue }
        : {}),
    }
  })
}

function recalculateSummary(sourceDecisions, targetOperations, relationshipOperations, editorialQueue) {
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
  return {
    sourceSkillCount: sourceDecisions.length,
    resolvedCandidateCount: sourceDecisions.filter(
      (item) => item.decisionStatus === "RESOLVED_CANDIDATE"
    ).length,
    deferredEditorialCount: editorialQueue.length,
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
    relationshipOperationCount: relationshipOperations.length,
    arabicNativeReviewCount: sourceDecisions.filter(
      (item) => item.nativeReviewRequired
    ).length,
    editorialQueueCount: editorialQueue.length,
    publishReadyCount: 0,
  }
}

function applyDecisionPatch(decision, patch, relationshipById) {
  const next = { ...decision, ...patch }
  if (patch.relationshipIds) {
    next.relationshipRequirements = buildRelationshipRequirements(
      patch,
      relationshipById
    )
    delete next.relationshipIds
  }
  return next
}

function main() {
  const candidate1 = readJson(
    `data/taxonomy/services/curation/${CANDIDATE_1_ID}.json`
  )
  const candidate2 = clone(candidate1)

  candidate2.release = {
    ...candidate1.release,
    id: CANDIDATE_2_ID,
    version: "0.1.0-candidate.2",
  }
  candidate2.decisionRegistryId = REGISTRY_2_ID
  candidate2.predecessorCandidateId = CANDIDATE_1_ID

  const relationshipOperations = candidate1.relationshipOperations
    .filter((item) => item.relationshipId !== "sound-effects-canonical")
    .map((item) => {
      if (item.relationshipId === "ui-ux-core") {
        return {
          ...item,
          sourceDecisionIds: ["skill_ui-design", "skill_ux-design"],
        }
      }
      if (item.relationshipId === "subtitling-arabic") {
        return {
          ...item,
          contextRole: "output-language",
        }
      }
      if (item.relationshipId === "subtitling-english") {
        return {
          ...item,
          contextRole: "output-language",
        }
      }
      if (item.relationshipId === "voice-arabic") {
        return {
          ...item,
          contextRole: "output-language",
        }
      }
      if (item.relationshipId === "voice-english") {
        return {
          ...item,
          contextRole: "output-language",
        }
      }
      if (item.relationshipId === "instagram-social-asset") {
        return null
      }
      if (item.relationshipId === "instagram-video-editing") {
        return null
      }
      return { ...item }
    })
    .filter(Boolean)

  relationshipOperations.push(
    {
      relationshipId: "instagram-post-format",
      relationshipType: "DELIVERABLE_AND_PLATFORM",
      memberIds: ["deliverable.social-media-asset", "platform.instagram"],
      contextRole: "content-format",
      contextValue: "post",
      sourceDecisionIds: ["skill_instagram-posts"],
      reason:
        "Instagram post format is explicit content-format context on the social-media asset.",
    },
    {
      relationshipId: "instagram-story-format",
      relationshipType: "DELIVERABLE_AND_PLATFORM",
      memberIds: ["deliverable.social-media-asset", "platform.instagram"],
      contextRole: "content-format",
      contextValue: "story",
      sourceDecisionIds: ["skill_instagram-stories"],
      reason:
        "Instagram story format is explicit content-format context on the social-media asset.",
    },
    {
      relationshipId: "instagram-reels-editing",
      relationshipType: "CAPABILITY_AND_PLATFORM",
      memberIds: ["skill.video-editing", "platform.instagram"],
      contextRole: "content-format",
      contextValue: "reel",
      sourceDecisionIds: ["skill_reels-editing"],
      reason:
        "Reels editing is video editing with Instagram platform and reel content-format context.",
    }
  )

  const relationshipById = new Map(
    relationshipOperations.map((item) => [item.relationshipId, item])
  )

  const contextOnlyBySource = new Map(
    Object.values(CONTEXT_ONLY_MAP).map((item) => [item.sourceSkillId, item])
  )
  const voiceOverBySource = new Map(
    Object.values(VOICE_OVER_SPLIT).map((item) => [item.sourceSkillId, item])
  )

  candidate2.sourceDecisions = candidate1.sourceDecisions.map((decision) => {
    if (contextOnlyBySource.has(decision.sourceSkillId)) {
      const patch = contextOnlyBySource.get(decision.sourceSkillId)
      return applyDecisionPatch(
        { ...decision, proposedAction: patch.proposedAction, confidence: "MEDIUM" },
        patch,
        relationshipById
      )
    }
    if (voiceOverBySource.has(decision.sourceSkillId)) {
      const patch = voiceOverBySource.get(decision.sourceSkillId)
      return applyDecisionPatch(
        {
          ...decision,
          proposedAction: "SPLIT",
          confidence: "MEDIUM",
        },
        patch,
        relationshipById
      )
    }
    if (decision.sourceSkillId === "skill_prototyping") {
      return applyDecisionPatch(
        {
          ...decision,
          proposedAction: "MAP",
          confidence: "MEDIUM",
          reasonCode: "CAPABILITY_ONLY_MAP",
          rationale:
            "Prototyping resolves to the provider capability; prototype output remains an explicit relationship context.",
        },
        {
          targetIds: ["skill.prototyping"],
          targetLayers: [
            {
              targetId: "skill.prototyping",
              registry: "skills",
              semanticRole: "capability",
            },
          ],
          targetRegistry: "skills",
          relationshipIds: ["prototyping-output"],
        },
        relationshipById
      )
    }
    if (MEDIUM_CONFIDENCE_SOURCES.has(decision.sourceSkillId)) {
      return { ...decision, confidence: "MEDIUM" }
    }
    if (
      decision.sourceSkillId === "skill_sfx" ||
      decision.sourceSkillId === "skill_sound-effects"
    ) {
      return applyDecisionPatch(
        decision,
        { relationshipIds: [] },
        relationshipById
      )
    }
    if (decision.sourceSkillId === "skill_ui-design") {
      return applyDecisionPatch(
        decision,
        { relationshipIds: ["ui-ux-core"] },
        relationshipById
      )
    }
    if (decision.sourceSkillId === "skill_ux-design") {
      return applyDecisionPatch(
        decision,
        { relationshipIds: ["ui-ux-core"] },
        relationshipById
      )
    }
    if (decision.sourceSkillId === "skill_mobile-ui") {
      return applyDecisionPatch(
        decision,
        { relationshipIds: ["mobile-ui-context"] },
        relationshipById
      )
    }
    if (decision.sourceSkillId === "skill_web-ui") {
      return applyDecisionPatch(
        decision,
        { relationshipIds: ["web-ui-platform"] },
        relationshipById
      )
    }
    return decision
  })

  candidate2.relationshipOperations = relationshipOperations
  candidate2.relationshipRetirements = [
    {
      relationshipId: "inherited:color-grading",
      relationshipType: "CAPABILITY_AND_SPECIALIZATION",
      memberIds: ["skill.color-grading", "specialization.color-grading"],
      sourceDecisionIds: ["skill_color-grading"],
      reason:
        "Retire the inherited same-label dual canonical after deprecating specialization.color-grading.",
    },
  ]

  const targetOperations = clone(candidate1.targetOperations).filter((operation) => {
    if (operation.operation !== "AMEND") return true
    const contributors = new Set()
    for (const decision of candidate2.sourceDecisions) {
      if (decision.decisionStatus !== "RESOLVED_CANDIDATE") continue
      if (decision.targetIds.includes(operation.targetId)) {
        contributors.add(decision.sourceSkillId)
      }
    }
    return sameMembers(operation.sourceDecisionIds, [...contributors])
  })

  candidate2.targetOperations = targetOperations
  candidate2.unresolvedEditorialQueue = clone(candidate1.unresolvedEditorialQueue)
  candidate2.summary = recalculateSummary(
    candidate2.sourceDecisions,
    candidate2.targetOperations,
    candidate2.relationshipOperations,
    candidate2.unresolvedEditorialQueue
  )

  const registry2 = {
    schema: "b2a3-wave1-creative-explicit-decision-registry/v1",
    id: REGISTRY_2_ID,
    candidateId: CANDIDATE_2_ID,
    generatedAt: candidate1.release.generatedAt,
    timezone: candidate1.release.timezone,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
    authority: clone(candidate1.authority),
    scope: clone(candidate1.scope),
    decisions: candidate2.sourceDecisions,
    summary: candidate2.summary,
  }

  const candidateResult = writeImmutableJson(
    join(CURATION, `${CANDIDATE_2_ID}.json`),
    candidate2,
    { releaseId: CANDIDATE_2_ID }
  )
  const registryResult = writeImmutableJson(
    join(CURATION, `${REGISTRY_2_ID}.json`),
    registry2,
    { releaseId: REGISTRY_2_ID }
  )

  console.log(
    JSON.stringify(
      {
        candidate: candidateResult,
        registry: registryResult,
        summary: candidate2.summary,
        splitCount: candidate2.sourceDecisions.filter(
          (item) => item.proposedAction === "SPLIT"
        ).length,
        deterministicCount:
          candidate2.summary.confidenceCounts.DETERMINISTIC,
        mediumCount: candidate2.summary.confidenceCounts.MEDIUM,
      },
      null,
      2
    )
  )
}

main()
