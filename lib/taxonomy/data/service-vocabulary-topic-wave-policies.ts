import {
  B2A3_W1_CREATIVE_CANDIDATE_2_ID,
  B2A3_W1_CREATIVE_CANDIDATE_ID,
  B2A3_W1_EXPLICIT_DECISION_REGISTRY_2_ID,
  B2A3_W1_EXPLICIT_DECISION_REGISTRY_ID,
  B2A3_W1_SOURCE_COUNT,
  B2A3_W1_SOURCE_DIGEST_SHA256,
  B2A3_W1_WAVE_ID,
  B2A3_W3_EXPLICIT_DECISION_REGISTRY_ID,
  B2A3_W3_EXPLICIT_DECISION_REGISTRY_2_ID,
  B2A3_W3_EXPLICIT_DECISION_REGISTRY_3_ID,
  B2A3_W3_SOFTWARE_CANDIDATE_ID,
  B2A3_W3_SOFTWARE_CANDIDATE_2_ID,
  B2A3_W3_SOFTWARE_CANDIDATE_3_ID,
  B2A3_W3_SOURCE_COUNT,
  B2A3_W3_SOURCE_DIGEST_SHA256,
  B2A3_W3_WAVE_ID,
  B2A3_W2_BUSINESS_CANDIDATE_ID,
  B2A3_W2_BUSINESS_CANDIDATE_2_ID,
  B2A3_W2_EXPLICIT_DECISION_REGISTRY_ID,
  B2A3_W2_EXPLICIT_DECISION_REGISTRY_2_ID,
  B2A3_W2_SOURCE_COUNT,
  B2A3_W2_SOURCE_DIGEST_SHA256,
  B2A3_W2_WAVE_ID,
  B2A3_W4_EXPLICIT_DECISION_REGISTRY_ID,
  B2A3_W4_EXPLICIT_DECISION_REGISTRY_2_ID,
  B2A3_W4_SOURCE_COUNT,
  B2A3_W4_SOURCE_DIGEST_SHA256,
  B2A3_W4_WAVE_ID,
  B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID,
  B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_2_ID,
  type ServiceVocabularyTopicWavePolicy,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"
import partitionMatrixJson from "@/docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json"

function sourceIdsFor(waveId: string): readonly string[] {
  const wave = partitionMatrixJson.waves.find((item) => item.waveId === waveId)
  if (!wave) throw new Error(`Missing partition authority for ${waveId}`)
  return wave.sourceSkillIds
}

export const B2A3_W1_TOPIC_WAVE_POLICY: ServiceVocabularyTopicWavePolicy = {
  waveId: B2A3_W1_WAVE_ID,
  domain:
    "Creative production, design, video, audio and related applied capabilities",
  sourceCount: B2A3_W1_SOURCE_COUNT,
  sourceDigestSha256: B2A3_W1_SOURCE_DIGEST_SHA256,
  sourceSkillIds: sourceIdsFor(B2A3_W1_WAVE_ID),
  candidateRegistryPairs: [
    [B2A3_W1_CREATIVE_CANDIDATE_ID, B2A3_W1_EXPLICIT_DECISION_REGISTRY_ID],
    [B2A3_W1_CREATIVE_CANDIDATE_2_ID, B2A3_W1_EXPLICIT_DECISION_REGISTRY_2_ID],
  ],
  registrySchema: "b2a3-wave1-creative-explicit-decision-registry/v1",
}

export const B2A3_W3_TOPIC_WAVE_POLICY: ServiceVocabularyTopicWavePolicy = {
  waveId: B2A3_W3_WAVE_ID,
  domain: "Software, Web, Data, AI, IT, QA, Security and DevOps Capabilities",
  sourceCount: B2A3_W3_SOURCE_COUNT,
  sourceDigestSha256: B2A3_W3_SOURCE_DIGEST_SHA256,
  sourceSkillIds: sourceIdsFor(B2A3_W3_WAVE_ID),
  candidateRegistryPairs: [
    [B2A3_W3_SOFTWARE_CANDIDATE_ID, B2A3_W3_EXPLICIT_DECISION_REGISTRY_ID],
    [B2A3_W3_SOFTWARE_CANDIDATE_2_ID, B2A3_W3_EXPLICIT_DECISION_REGISTRY_2_ID],
    [B2A3_W3_SOFTWARE_CANDIDATE_3_ID, B2A3_W3_EXPLICIT_DECISION_REGISTRY_3_ID],
  ],
  registrySchema: "b2a3-wave3-software-data-explicit-decision-registry/v1",
}

export const B2A3_W2_TOPIC_WAVE_POLICY: ServiceVocabularyTopicWavePolicy = {
  waveId: B2A3_W2_WAVE_ID,
  domain: "Business, Administration, Finance, Marketing, Sales and Commerce",
  sourceCount: B2A3_W2_SOURCE_COUNT,
  sourceDigestSha256: B2A3_W2_SOURCE_DIGEST_SHA256,
  sourceSkillIds: sourceIdsFor(B2A3_W2_WAVE_ID),
  candidateRegistryPairs: [
    [B2A3_W2_BUSINESS_CANDIDATE_ID, B2A3_W2_EXPLICIT_DECISION_REGISTRY_ID],
    [B2A3_W2_BUSINESS_CANDIDATE_2_ID, B2A3_W2_EXPLICIT_DECISION_REGISTRY_2_ID],
  ],
  registrySchema: "b2a3-wave2-business-marketing-explicit-decision-registry/v1",
}

export const B2A3_W4_TOPIC_WAVE_POLICY: ServiceVocabularyTopicWavePolicy = {
  waveId: B2A3_W4_WAVE_ID,
  domain:
    "Writing, Language, Education, Coaching, Lifestyle and Local Services",
  sourceCount: B2A3_W4_SOURCE_COUNT,
  sourceDigestSha256: B2A3_W4_SOURCE_DIGEST_SHA256,
  sourceSkillIds: sourceIdsFor(B2A3_W4_WAVE_ID),
  candidateRegistryPairs: [
    [
      B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID,
      B2A3_W4_EXPLICIT_DECISION_REGISTRY_ID,
    ],
    [
      B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_2_ID,
      B2A3_W4_EXPLICIT_DECISION_REGISTRY_2_ID,
    ],
  ],
  registrySchema:
    "b2a3-wave4-writing-education-local-explicit-decision-registry/v1",
}

export function topicWavePolicyFor(
  waveId: string
): ServiceVocabularyTopicWavePolicy {
  if (waveId === B2A3_W1_WAVE_ID) return B2A3_W1_TOPIC_WAVE_POLICY
  if (waveId === B2A3_W3_WAVE_ID) return B2A3_W3_TOPIC_WAVE_POLICY
  if (waveId === B2A3_W2_WAVE_ID) return B2A3_W2_TOPIC_WAVE_POLICY
  if (waveId === B2A3_W4_WAVE_ID) return B2A3_W4_TOPIC_WAVE_POLICY
  throw new Error(`Unsupported topic-wave policy: ${waveId}`)
}
