import "server-only"

import type { ServiceMediaGovernanceRuntimeConfig } from "@/lib/config/service-media-governance-runtime"
import type { InternalUserId } from "@/lib/db/object-id"
import type {
  RepositoryContext,
  TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type {
  UploadCleanupOutcome,
  UploadDecisionCandidate,
  UploadDecisionSource,
  UploadDeletionObjectOutcome,
  UploadDeliveryMode,
  UploadHoldType,
  UploadObjectManifest,
  UploadParentReference,
  UploadParentType,
  UploadPurpose,
  UploadRecord,
  UploadReferenceType,
  UploadResolvedParent,
  UploadStorageProvider,
  UploadTargetSet,
} from "@/lib/uploads/contracts"
import type { UploadPurposePolicy } from "@/lib/uploads/policy"
import type { ServiceMediaMalwareAdapter } from "@/lib/uploads/providers/cloudmersive-virus"
import type {
  ServiceMediaImmutableDerivativeStore,
  ServiceMediaPrivateSourceReader,
} from "@/lib/uploads/storage/r2-service-media"
import type {
  UploadEvidenceRetentionPolicy,
  UploadRetentionPolicy,
} from "@/lib/uploads/retention"
import type { GovernanceExecutionAuthority } from "@/lib/uploads/service-media-governance-coordinator"

export type UploadRuntimeBoundary =
  | "INTENT_CREATE"
  | "SOURCE_BIND"
  | "APPROVAL"
  | "FINALIZATION"
  | "REFERENCE_ATTACH"
  | "DELIVERY"
  | "DELETION_ELIGIBILITY"
  | "PURGE_ELIGIBILITY"

export type UploadRuntimeAuthority = Readonly<{
  purposePolicy: UploadPurposePolicy
  retentionPolicy: UploadRetentionPolicy
  evidenceRetentionPolicy: UploadEvidenceRetentionPolicy
  parent: UploadResolvedParent
}>

export type ResolveUploadRuntimeInput = Readonly<{
  purpose: UploadPurpose
  parent: UploadParentReference
  boundOwnerUserId?: InternalUserId
  boundParentVersion?: number
  boundary: UploadRuntimeBoundary
  context: RepositoryContext
}>

export type UploadVerifiedSourceResult = Readonly<{
  bindingOperationId: string
  manifest: UploadObjectManifest
}>

export type UploadScanDirective = Readonly<{
  scanPolicyId: string
  scanPolicyVersion: string
  providerCode: string
  maximumLeaseMs: number
}>

export type UploadDecisionDirective = Readonly<{
  source: UploadDecisionSource
  providerCode: string
  policyId: string
  policyVersion: string
  publicReasonCode: string
  internalReasonCode: string
  evidenceRef: string | null
}>

export type UploadFinalizationResult = Readonly<{
  operationId: string
  targetSet: UploadTargetSet
}>

export type UploadHoldDirective = Readonly<{
  holdId: string
  holdType: UploadHoldType
  reasonCode: string
  sourceType: "SYSTEM" | "ADMIN" | "CASE"
  sourceIdentity: string
  blocksDelivery: boolean
  blocksDeletion: true
}>

export type UploadDeliveryRequesterResolution = Readonly<{
  requesterType: "OWNER" | "PARTICIPANT" | "INTERNAL_REVIEW" | "ANONYMOUS"
  requesterIdentity: string | null
  eligibleReferenceId: string
  eligibleReferenceVersion: number
  mode: UploadDeliveryMode
}>

export type UploadCleanupPlan = Readonly<{
  planDigest: string
  uploadId: string
  rootVersion: number
  sourceManifestDigest: string | null
  targetSetDigest: string
  targets: readonly Readonly<{
    manifestDigest: string
    role: "SOURCE" | UploadDeletionObjectOutcome["role"]
    variant: UploadDeletionObjectOutcome["variant"]
    storageProvider: UploadStorageProvider
    bucketCode: "quarantine" | "private_finalized" | "public_derivative"
    objectKey: string
    objectVersion: string
  }>[]
  cacheTargets: readonly Readonly<{
    manifestDigest: string
    variant: UploadDeletionObjectOutcome["variant"]
    storageProvider: UploadStorageProvider
    bucketCode: "public_derivative"
    objectKey: string
    objectVersion: string
  }>[]
  deliveryReferences: readonly Readonly<{
    referenceId: string
    referenceType: UploadReferenceType
    resourceType: UploadParentType
    resourceId: string
    resourceVersion: number
    state: "ACTIVE" | "DETACHED"
    version: number
  }>[]
  referenceEpoch: number
  activeReferenceCount: 0
  activeReferenceSetDigest: string
  holdEpoch: number
  activeHoldCount: 0
  activeHoldSetDigest: string
  governanceEpoch: number
  retentionPolicyDigest: string
}>

export type UploadCleanupResult = Readonly<{
  planDigest: string
  adapterId: string
  adapterVersion: string
  objectOutcomes: readonly UploadDeletionObjectOutcome[]
  cacheCleanup: Readonly<{
    outcome: UploadCleanupOutcome
    evidenceDigest: string
  }>
  deliveryReferenceCleanup: Readonly<{
    outcome: UploadCleanupOutcome
    evidenceDigest: string
  }>
  completionEvidenceDigest: string
}>

/** Canonical server clock. Tests replace this module rather than inject a clock. */
export function uploadServerNow(): Date {
  return new Date()
}

/**
 * Production is deliberately unavailable until a purpose, retention,
 * evidence-retention, and live parent resolver are all activated together.
 */
export async function resolveUploadRuntime(
  _input: ResolveUploadRuntimeInput
): Promise<UploadRuntimeAuthority | null> {
  void _input
  return null
}

/**
 * Future activation must implement this as a conditional, session-bound write
 * against the exact parent/retention authority rows. A read-only confirmation
 * is not a commit fence. P3A1.3 therefore remains fail-closed.
 */
export async function fenceUploadRuntimeAuthority(
  _runtime: UploadRuntimeAuthority,
  _boundary: UploadRuntimeBoundary,
  _context: TransactionalRepositoryContext
): Promise<boolean> {
  void _runtime
  void _boundary
  void _context
  return false
}

/** P3A2 adapter seam. There is no byte transport or source adapter in P3A1.3. */
export async function resolveVerifiedUploadSource(
  _upload: UploadRecord,
  _bindingOperationId: string,
  _context: RepositoryContext
): Promise<UploadVerifiedSourceResult | null> {
  void _upload
  void _bindingOperationId
  void _context
  return null
}

/** P3A3 scheduler seam. No scanner transport is active in P3A1.3. */
export async function resolveUploadScanDirective(
  _upload: UploadRecord,
  _context: RepositoryContext
): Promise<UploadScanDirective | null> {
  void _upload
  void _context
  return null
}

/** P3A3 decision adapter seam. Provider facts cannot be supplied by callers. */
export async function resolveUploadDecisionDirective(
  _upload: UploadRecord,
  _candidate: UploadDecisionCandidate,
  _context: RepositoryContext
): Promise<UploadDecisionDirective | null> {
  void _upload
  void _candidate
  void _context
  return null
}

/** P3A4/P3A5 target adapter seam. No finalization adapter is active. */
export async function resolveUploadFinalization(
  _upload: UploadRecord,
  _operationId: string,
  _context: RepositoryContext
): Promise<UploadFinalizationResult | null> {
  void _upload
  void _operationId
  void _context
  return null
}

/** Hold facts are resolved from a trusted case/admin source, never the owner. */
export async function resolveUploadHoldDirective(
  _upload: UploadRecord,
  _candidate: Readonly<{
    holdId: string
    holdType: UploadHoldType
    reasonCode: string
  }>,
  _context: RepositoryContext
): Promise<UploadHoldDirective | null> {
  void _upload
  void _candidate
  void _context
  return null
}

export async function authorizeUploadHoldClear(
  _upload: UploadRecord,
  _holdId: string,
  _context: RepositoryContext
): Promise<boolean> {
  void _upload
  void _holdId
  void _context
  return false
}

export async function resolveUploadDeliveryRequester(
  _upload: UploadRecord,
  _candidate: Readonly<{
    referenceId: string
    mode: UploadDeliveryMode
  }>,
  _context: RepositoryContext
): Promise<UploadDeliveryRequesterResolution | null> {
  void _upload
  void _candidate
  void _context
  return null
}

/** No R2 or other cleanup adapter is active in P3A1.3. */
export async function runUploadCleanup(
  _plan: UploadCleanupPlan,
  _context: RepositoryContext
): Promise<UploadCleanupResult | null> {
  void _plan
  void _context
  return null
}

export function isReferenceTypeAllowedForPurpose(
  purpose: UploadPurpose,
  referenceType: UploadReferenceType
): boolean {
  if (["avatar", "listing_media", "service_media"].includes(purpose)) {
    return (
      referenceType === "PARENT_BINDING" || referenceType === "PUBLIC_BINDING"
    )
  }
  if (purpose === "service_delivery")
    return referenceType === "DELIVERY_BINDING"
  if (
    purpose === "message_attachment" ||
    purpose === "client_brief_attachment"
  ) {
    return (
      referenceType === "MESSAGE_BINDING" || referenceType === "PARENT_BINDING"
    )
  }
  return (
    referenceType === "EVIDENCE_BINDING" || referenceType === "PARENT_BINDING"
  )
}

export type ServiceMediaProviderStorageAdapters = Readonly<{
  sourceReader: ServiceMediaPrivateSourceReader
  malwareAdapter: ServiceMediaMalwareAdapter
  derivativeStore: ServiceMediaImmutableDerivativeStore
}>

/** P3.2C runtime bundle remains unavailable regardless of config posture. */
export function resolveServiceMediaProviderStorageAdapters(
  _config: ServiceMediaGovernanceRuntimeConfig
): ServiceMediaProviderStorageAdapters | null {
  void _config
  return null
}

/**
 * P3.2D composes the complete execution bundle internally, but production
 * activation remains deliberately unavailable. In particular, this boundary
 * never substitutes TEST_FAKE image-safety or moderation authority.
 */
export function resolveServiceMediaGovernanceExecutionAuthority(
  _config: ServiceMediaGovernanceRuntimeConfig
): GovernanceExecutionAuthority | null {
  void _config
  return null
}
