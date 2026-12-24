import "server-only"

import { z } from "zod"

import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"
import type { ServiceRetentionConfig } from "@/lib/config/service-retention-schema"
import {
  findServiceContactContentPolicy,
  type ContactContentPolicy,
} from "@/lib/domain/services/gigs/contact-policy"
import {
  findServicePublicationPolicy,
  type ServicePublicationPolicy,
} from "@/lib/domain/services/gigs/publication-policy"
import type { ServiceRetentionPolicySet } from "@/lib/domain/services/gigs/retention-policy"
import {
  getApprovedUploadPurposePolicy,
  getUploadPurposePolicy,
  isApprovedUploadPurposePolicy,
  isExactUploadPurposePolicy,
} from "@/lib/uploads/policy"
import {
  getApprovedUploadEvidenceRetentionPolicy,
  getApprovedUploadRetentionPolicy,
  getUploadRetentionPolicy,
  isApprovedUploadRetentionPolicy,
  isExactUploadEvidenceRetentionPolicy,
  UPLOAD_EVIDENCE_RETENTION_ACTIVE,
} from "@/lib/uploads/retention"

export const SERVICE_PUBLICATION_POLICY_VERSION_KEY =
  "JNBK_SERVICE_PUBLICATION_POLICY_VERSION" as const
export const SERVICE_CONTACT_POLICY_VERSION_KEY =
  "JNBK_SERVICE_CONTACT_POLICY_VERSION" as const

export const servicePublicationPolicyEnvFields = {
  JNBK_SERVICE_PUBLICATION_POLICY_VERSION: z.string().optional(),
  JNBK_SERVICE_CONTACT_POLICY_VERSION: z.string().optional(),
} as const

export type ServicePublicationRegistryAuthority = Readonly<{
  definitionVersion: string | null
  activeVersion: string | null
}>

export type ServicePublicationPolicyConfig = Readonly<{
  runtimeEnabled: false
  policyAuthorityComplete: boolean
  publicationPolicy: ServicePublicationPolicy | null
  contactPolicy: ContactContentPolicy | null
  publicationRetentionPolicySet: ServiceRetentionPolicySet | null
  serviceMediaAuthority: Readonly<{
    purpose: ServicePublicationRegistryAuthority
    objectRetention: ServicePublicationRegistryAuthority
    evidenceRetention: ServicePublicationRegistryAuthority
  }>
}>

function selectedVersion(value: string | undefined): string | null {
  const requested = value?.trim() ?? ""
  return requested === "" ? null : requested
}

function resolvePublicationPolicy(
  requested: string | null,
  appEnv: "development" | "production" | "test"
): ServicePublicationPolicy | null {
  if (requested === null) return null
  const policy = findServicePublicationPolicy(requested)
  if (
    policy === null ||
    (appEnv === "production" && policy.approvalState !== "APPROVED")
  ) {
    throw new ConfigValidationError(
      formatValidationError([SERVICE_PUBLICATION_POLICY_VERSION_KEY])
    )
  }
  return policy
}

function resolveContactPolicy(
  requested: string | null,
  appEnv: "development" | "production" | "test"
): ContactContentPolicy | null {
  if (requested === null) return null
  const policy = findServiceContactContentPolicy(requested)
  if (
    policy === null ||
    (appEnv === "production" && policy.approval !== "approved")
  ) {
    throw new ConfigValidationError(
      formatValidationError([SERVICE_CONTACT_POLICY_VERSION_KEY])
    )
  }
  return policy
}

function resolveServiceMediaAuthority(): ServicePublicationPolicyConfig["serviceMediaAuthority"] {
  const purposeDefinition = getApprovedUploadPurposePolicy("service_media")
  const purposeActive = getUploadPurposePolicy("service_media")
  const objectRetentionDefinition =
    getApprovedUploadRetentionPolicy("service_media")
  const objectRetentionActive = getUploadRetentionPolicy("service_media")
  const evidenceRetentionDefinition =
    getApprovedUploadEvidenceRetentionPolicy("service_media")

  return Object.freeze({
    purpose: Object.freeze({
      definitionVersion:
        purposeDefinition && isApprovedUploadPurposePolicy(purposeDefinition)
          ? purposeDefinition.policyVersion
          : null,
      activeVersion:
        purposeActive && isExactUploadPurposePolicy(purposeActive)
          ? purposeActive.policyVersion
          : null,
    }),
    objectRetention: Object.freeze({
      definitionVersion:
        objectRetentionDefinition &&
        isApprovedUploadRetentionPolicy(objectRetentionDefinition)
          ? objectRetentionDefinition.policyVersion
          : null,
      activeVersion:
        objectRetentionActive &&
        isApprovedUploadRetentionPolicy(objectRetentionActive)
          ? objectRetentionActive.policyVersion
          : null,
    }),
    evidenceRetention: Object.freeze({
      definitionVersion:
        evidenceRetentionDefinition &&
        isExactUploadEvidenceRetentionPolicy(evidenceRetentionDefinition)
          ? evidenceRetentionDefinition.policyVersion
          : null,
      activeVersion:
        UPLOAD_EVIDENCE_RETENTION_ACTIVE &&
        evidenceRetentionDefinition &&
        isExactUploadEvidenceRetentionPolicy(evidenceRetentionDefinition)
          ? evidenceRetentionDefinition.policyVersion
          : null,
    }),
  })
}

/**
 * P4.0 exposes policy identity and registry readiness only. The coordinator is
 * deliberately hard-off and no selector combination can enable publication.
 */
export function resolveServicePublicationPolicyConfig(
  env: Readonly<{
    JNBK_SERVICE_PUBLICATION_POLICY_VERSION?: string
    JNBK_SERVICE_CONTACT_POLICY_VERSION?: string
  }>,
  appEnv: "development" | "production" | "test",
  retention: ServiceRetentionConfig
): ServicePublicationPolicyConfig {
  const publicationPolicy = resolvePublicationPolicy(
    selectedVersion(env.JNBK_SERVICE_PUBLICATION_POLICY_VERSION),
    appEnv
  )
  const contactPolicy = resolveContactPolicy(
    selectedVersion(env.JNBK_SERVICE_CONTACT_POLICY_VERSION),
    appEnv
  )
  const publicationRetentionPolicySet = retention.publicationPolicySet

  return Object.freeze({
    runtimeEnabled: false,
    policyAuthorityComplete:
      publicationPolicy !== null &&
      contactPolicy !== null &&
      publicationRetentionPolicySet !== null,
    publicationPolicy,
    contactPolicy,
    publicationRetentionPolicySet,
    serviceMediaAuthority: resolveServiceMediaAuthority(),
  })
}
