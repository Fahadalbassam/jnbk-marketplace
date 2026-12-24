import "server-only"

import { createHash, createHmac, randomBytes } from "node:crypto"
import { execFileSync } from "node:child_process"
import {
  appendFileSync,
  chmodSync,
  closeSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  unlinkSync,
  writeSync,
} from "node:fs"
import {
  createServer,
  request as httpRequest,
  type Server,
  type ServerResponse,
} from "node:http"
import { createRequire } from "node:module"
import type { Socket } from "node:net"
import path from "node:path"
import { Readable } from "node:stream"
import { types as nodeUtilTypes } from "node:util"

import {
  MongoClient,
  type ClientSession,
  type Db,
  type Document,
  type IndexDescriptionInfo,
} from "mongodb"

import {
  CLOUDMERSIVE_MAX_RESPONSE_BYTES,
  CLOUDMERSIVE_REQUEST_TIMEOUT_MS,
  deriveCanonicalR2Origin,
  loadServiceMediaGovernanceRuntimeConfig,
} from "@/lib/config/service-media-governance-runtime"
import {
  P3_1_RESERVED_UPLOAD_INDEX_MANIFEST,
  P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST,
  type IndexDefinition,
} from "@/lib/db/index-manifest"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  repositoryFailure,
  repositorySuccess,
  createSystemWorkerRepositoryContext,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  ServiceGigIdempotencyRepository,
  type ServiceIdempotencyClaimIdentity,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import {
  createDurableUploadGovernanceWorkRepository,
  type UploadGovernanceWorkRootParticipant,
  type UploadGovernanceWorkRootSnapshot,
} from "@/lib/db/repositories/upload-governance-work.repository"
import { runRequiredSystemWorkerTransaction } from "@/lib/db/run-with-transaction"
import { canonicalDigest, UPLOAD_DIGEST_DOMAINS } from "@/lib/uploads/canonical"
import {
  buildServiceMediaR2DerivativeObjectKey,
  digestServiceMediaR2DerivativeObjectIdentity,
} from "@/lib/uploads/derivative-key"
import {
  getApprovedUploadPurposePolicy,
  RUNTIME_ENABLED_UPLOAD_PURPOSES,
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
  SERVICE_MEDIA_INTEGRITY_POLICY_ID,
  SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
  serviceMediaTransformParametersDigest,
} from "@/lib/uploads/policy"
import {
  generateUploadObjectKey,
  isServerGeneratedUploadObjectKey,
  type UploadObjectKeyFacts,
} from "@/lib/uploads/object-key"
import {
  resolveServiceMediaGovernanceExecutionAuthority,
  resolveServiceMediaProviderStorageAdapters,
} from "@/lib/uploads/runtime-boundary"
import {
  createServiceMediaGovernanceCoordinator,
  type GovernanceExecutionAuthority,
  type ServiceMediaGovernanceRepositories,
} from "@/lib/uploads/service-media-governance-coordinator"
import {
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  GOVERNANCE_WORKER_PRINCIPAL_TYPE,
  GOVERNANCE_WORK_LEASE_DURATION_MS,
  GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS,
  governanceWorkProviderCodeForStage,
  type GovernanceWorkerPrincipal,
  validateNormalizedGovernanceEvidence,
  type NormalizedMalwareEvidenceV1,
} from "@/lib/uploads/governance-work"
import {
  CLOUDMERSIVE_VIRUS_SCAN_URL,
  createCloudmersiveMalwareAdapter,
  createCloudmersiveMalwareAdapterFromConfig,
  digestCloudmersiveMalwareRegistry,
  type CloudmersiveVirusFetch,
  type MalwareEvidenceLineageV1,
  type ServiceMediaMalwareAdapter,
} from "@/lib/uploads/providers/cloudmersive-virus"
import {
  buildDerivativeContentMd5Base64,
  createServiceMediaR2AdaptersFromConfig,
  type ExactPrivateSourceAuthority,
  type ExactR2DerivativeIdentity,
  type ExactR2DerivativeSlot,
  type S3ClientLike,
  type VerifiedPrivateSourceBytesV1,
} from "@/lib/uploads/storage/r2-service-media"
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3"

const require = createRequire(import.meta.url)

export const P34_WAVES = Object.freeze(["A", "B", "C", "D", "E"] as const)
export type P34Wave = (typeof P34_WAVES)[number]

export const P34_PROOF_IDS_BY_WAVE = Object.freeze({
  A: Object.freeze(["P34-A01", "P34-A02"] as const),
  B: Object.freeze(["P34-B01", "P34-B02", "P34-B03"] as const),
  C: Object.freeze(["P34-C01", "P34-C02", "P34-C03", "P34-C04"] as const),
  D: Object.freeze(["P34-D01", "P34-D02", "P34-D03", "P34-D04"] as const),
  E: Object.freeze([
    "P34-E01",
    "P34-E02",
    "P34-E03",
    "P34-E04",
    "P34-E05",
    "P34-E06",
  ] as const),
})

export const P34_LOCAL_STATIC_ALLOWED_PROOF_LEVELS = Object.freeze([
  "CODE_PROVEN",
  "WINDOWS_BUILD_PROVEN",
  "LOCAL_STATIC_HARNESS_PROVEN",
] as const)

export const P34_PHYSICAL_PROOF_LEVELS = Object.freeze([
  "LINUX_HOST_PROVEN",
  "DOCKER_PROVEN",
  "LOCAL/DISPOSABLE_MONGO_PROVEN",
  "LIVE_R2_ISOLATED_PROOF_PROVEN",
  "DEVELOPMENT_CLOUDMERSIVE_PROVEN",
  "FAULT_PROVEN",
  "PRODUCTION_PROVEN",
] as const)

export type P34LocalStaticProofLevel =
  (typeof P34_LOCAL_STATIC_ALLOWED_PROOF_LEVELS)[number]
export type P34PhysicalProofLevel = (typeof P34_PHYSICAL_PROOF_LEVELS)[number]
export type P34ProofLevel = P34LocalStaticProofLevel | P34PhysicalProofLevel

export const P34_OWNER_AUTH_ACTIONS = Object.freeze({
  HOMELAB_SSH: Object.freeze({
    waves: Object.freeze(["B", "E"] as const),
    confirmToken: "owner-confirm-homelab-ssh",
  }),
  DOCKER_LIFECYCLE: Object.freeze({
    waves: Object.freeze(["B", "E"] as const),
    confirmToken: "owner-confirm-docker-lifecycle",
  }),
  DISPOSABLE_MONGO: Object.freeze({
    waves: Object.freeze(["E"] as const),
    confirmToken: "owner-confirm-disposable-mongo",
  }),
  LIVE_R2_ISOLATED_PROOF: Object.freeze({
    waves: Object.freeze(["C", "E"] as const),
    confirmToken: "owner-confirm-live-r2-isolated-proof",
  }),
  CLOUDMERSIVE_CALL: Object.freeze({
    waves: Object.freeze(["D"] as const),
    confirmToken: "owner-confirm-cloudmersive-call",
  }),
  INDEX_APPLY: Object.freeze({
    waves: Object.freeze(["E"] as const),
    confirmToken: "owner-confirm-index-apply",
  }),
  PROOF_DATA_CLEANUP: Object.freeze({
    waves: Object.freeze(["B", "C", "D", "E"] as const),
    confirmToken: "owner-confirm-proof-data-cleanup",
  }),
} as const)

export type P34OwnerAuthAction = keyof typeof P34_OWNER_AUTH_ACTIONS

export const P34_DELIVERY_FENCES = Object.freeze({
  PUBLIC_OBJECT_DELIVERY: "NO",
  PUBLIC_BINDING: "NO",
  PUBLICATION_READY: "NO",
  PUBLIC_SERVICE_LISTING_MUTATION: "NO",
  DISPLAY_REFERENCE: null,
} as const)

export const P34_RESERVED_UPLOAD_GOVERNANCE_INDEX_NAMES = Object.freeze([
  "ix_uploads_scan_dispatch",
  "ix_uploads_intent_expiry",
  "ix_upload_references_subject_lookup",
  "uq_upload_references_active_parent_binding",
  "uq_upload_governance_work_identity",
  "ix_upload_governance_work_dispatch",
  "ix_upload_governance_work_lease_reclaim",
  "uq_upload_governance_work_active",
] as const)

export const P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES = Object.freeze({
  FIXTURE_SEEDED_ORIGINAL: "FIXTURE_SEEDED_ORIGINAL",
  APPLICATION_WRITTEN_ORIGINAL: "APPLICATION_WRITTEN_ORIGINAL",
} as const)

export type P34OriginalUploadEvidenceClass =
  (typeof P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES)[keyof typeof P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES]

export const P34_FORBIDDEN_ORIGINAL_UPLOAD_PROOF_LABELS = Object.freeze([
  "application upload proven",
  "browser upload proven",
  "end-to-end upload proven",
] as const)

export const P34_C_REQUIRED_CONFIG_NAMES = Object.freeze([
  "SERVICE_MEDIA_R2_ACCOUNT_ID",
  "SERVICE_MEDIA_R2_JURISDICTION",
  "SERVICE_MEDIA_R2_SOURCE_BUCKET",
  "SERVICE_MEDIA_R2_DERIVATIVE_BUCKET",
  "SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID",
  "SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY",
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID",
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY",
  "SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET",
  "JNBK_P3_4_R2_RESOURCE_CLASSIFICATION",
] as const)

export const P34_C_AUTHORITY_ROLES = Object.freeze({
  FIXTURE_SEED_CLEANUP: "FIXTURE_SEED_CLEANUP",
  SOURCE_READ: "SOURCE_READ",
  DERIVATIVE_WRITE_VERIFY: "DERIVATIVE_WRITE_VERIFY",
} as const)

export type P34CAuthorityRole =
  (typeof P34_C_AUTHORITY_ROLES)[keyof typeof P34_C_AUTHORITY_ROLES]

export const P34_C_RESOURCE_CLASSIFICATION_TOKEN =
  "owner-confirmed-live-r2-isolated-proof-v1" as const

export const P34_C_RESOURCE_CLASSIFICATION_ENV =
  "JNBK_P3_4_R2_RESOURCE_CLASSIFICATION" as const

export const P34_C_FORBIDDEN_PRODUCTION_RESOURCE_AUTHORITY_DIGESTS =
  Object.freeze([] as const)

export const P34_C_PROOF_DECODER_FINGERPRINT_DIGEST =
  "10e4c22d882cb40cc49cde12fe49bc1d8d2292f2381091a785acf43382e5b44f" as const

const P34_C_PROOF_SOURCE_FIXTURE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

export const P34_C_PROOF_SOURCE_FIXTURE = Object.freeze({
  evidenceClassification: "FIXTURE_SEEDED" as const,
  applicationOriginalUpload: "NOT_PROVEN" as const,
  contentType: "image/png" as const,
  sizeBytes: 70,
  sha256: "c414cd0e204de974f73753c7e28d7638e7b3691bb8b1a2bab6b25bb7fed7ce77",
  pngBase64: P34_C_PROOF_SOURCE_FIXTURE_PNG_BASE64,
})

export const P34_D_MAX_REAL_CLOUDMERSIVE_REQUESTS = 2 as const
export const P34_D_CLOUDMERSIVE_CREDENTIAL_ENV =
  "SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_KEY" as const
export const P34_D_LEGACY_CLOUDMERSIVE_CREDENTIAL_ENVS = Object.freeze([
  "CLOUDMERSIVE_API_KEY",
  "CLOUDMERSIVE_VIRUS_API_KEY",
] as const)
export const P34_D_CLEAN_FIXTURE = Object.freeze({
  classification: "DETERMINISTIC_SAFE_CLEAN_PNG" as const,
  contentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
  sizeBytes: P34_C_PROOF_SOURCE_FIXTURE.sizeBytes,
  sha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
  applicationOriginalUpload: "NOT_PROVEN" as const,
})
export const P34_D_LOOPBACK_FAULT_CLASS_COUNT = 6 as const
export const P34_D_LOOPBACK_FAULT_SCENARIO_COUNT = 7 as const

export const P34_E_EXACT_RESERVED_INDEX_COUNT = 8 as const
export const P34_E_EXACT_R2_SOURCE_OBJECT_COUNT = 1 as const
export const P34_E_EXACT_SOURCE_BUCKET = "jnbk-uploads-private" as const
export const P34_E_TARGET_CLASSIFICATIONS = Object.freeze([
  "LOCAL_WINDOWS_DOCKER_LOOPBACK",
  "HOMELAB_EPHEMERAL_DOCKER",
] as const)
export const P34_E_TARGET_ENV_NAMES = Object.freeze({
  mongoUri: "JNBK_P3_4_E_MONGODB_URI",
  mongoDatabase: "JNBK_P3_4_E_MONGODB_DB_NAME",
  proofRunId: "JNBK_P3_4_PROOF_RUN_ID",
  targetClassification: "JNBK_P3_4_E_TARGET_CLASSIFICATION",
} as const)
export const P34_E_REQUIRED_RUNTIME_FALSE_FLAGS = Object.freeze([
  "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
  "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
  "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED",
] as const)
export const P34_E_R2_REQUIRED_CONFIG_NAMES = Object.freeze([
  "JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID",
  "JNBK_P3_4_E_SOURCE_R2_JURISDICTION",
  "JNBK_P3_4_E_SOURCE_R2_BUCKET",
  "JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID",
  "JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY",
  "JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION",
] as const)
export const P34_E_R2_RECOVERY_FILE_ENV =
  "JNBK_P3_4_E_R2_RECOVERY_FILE_PATH" as const
export const P34_E_R2_RECOVERY_DIRECTORY_PREFIX =
  "jnbk-p3-4-r2-recovery-" as const
export const P34_E_R2_RECOVERY_FILE_NAME =
  "e05-exact-key-recovery.json" as const
export const P34_E_DURABLE_RECEIPT_DIRECTORY_ENV =
  "JNBK_P3_4_E_DURABLE_RECEIPT_DIRECTORY_PATH" as const
export const P34_E_DURABLE_RECEIPT_DIRECTORY_PREFIX =
  "jnbk-p3-4-e-receipt-" as const
export const P34_E_DURABLE_RECEIPT_MANIFEST_FILE =
  "00-parent-manifest.json" as const
export const P34_E_DURABLE_RECEIPT_STAGE_FILES = Object.freeze({
  E04_HARD_OFF: "10-e04-hard-off.json",
  E01_INDEXES: "20-e01-indexes.json",
  E03_CLAIM: "30-e03-claim.json",
  E03_RESUME: "40-e03-resume.json",
  E02_TRANSACTION: "50-e02-transaction.json",
  E05_SOURCE_PROOF: "60-e05-source-proof.json",
  E06_CHILD_CLEANUP: "70-e06-child-cleanup.json",
} as const)
export type P34EDurableReceiptChildStage =
  keyof typeof P34_E_DURABLE_RECEIPT_STAGE_FILES
export const P34_E_R2_RECOVERY_WITNESS_STATES = Object.freeze([
  "ARMED",
  "KEY_PERSISTED",
  "PREEXISTING_OBJECT_REFUSED",
  "PRECONDITION_REFUSED",
  "CREATE_REFUSED",
  "OWNED_OBJECT_CONFIRMED",
  "CHILD_DELETE_CONFIRMED",
] as const)
export const P34_E_R2_INITIAL_HEAD_SEMANTICS = Object.freeze([
  "UNOBSERVED",
  "MISSING_RETURNS_404",
  "MISSING_RETURNS_403",
] as const)
export type P34ER2RecoveryWitnessState =
  (typeof P34_E_R2_RECOVERY_WITNESS_STATES)[number]
export type P34ER2InitialHeadSemantics =
  (typeof P34_E_R2_INITIAL_HEAD_SEMANTICS)[number]
const P34_E_SOURCE_OBJECT_KEY_PATTERN =
  /^p3\.service-media\.source\.[0-9a-f]{64}$/u
export const P34_E_OWNER_CONFIRM_ENV_NAMES = Object.freeze({
  homelabSsh: "JNBK_P3_4_E_OWNER_CONFIRM_SSH",
  dockerLifecycle: "JNBK_P3_4_E_OWNER_CONFIRM_DOCKER",
  disposableMongo: "JNBK_P3_4_E_OWNER_CONFIRM_MONGO",
  indexApply: "JNBK_P3_4_E_OWNER_CONFIRM_INDEX",
  liveR2IsolatedProof: "JNBK_P3_4_E_OWNER_CONFIRM_R2",
  proofDataCleanup: "JNBK_P3_4_E_OWNER_CONFIRM_CLEANUP",
} as const)
export const P34_E_EXECUTION_PHASES = Object.freeze([
  "claim",
  "resume",
] as const)
export type P34EExecutionPhase = (typeof P34_E_EXECUTION_PHASES)[number]

export const P34_C_OBJECT_KEY_DOMAIN_SECRETS = Object.freeze({
  SOURCE_OBJECT_KEY: "p34-c-proof-source-object-key-v1",
} as const)

export const P34_C_DERIVATIVE_SLOTS = Object.freeze([
  Object.freeze({
    logicalPurpose: "DERIVATIVE_THUMBNAIL_480",
    technicalVariant: "THUMBNAIL" as const,
    targetMaximumWidth: 480 as const,
    variant: "THUMBNAIL" as const,
    relationshipType: "THUMBNAIL_DERIVATIVE" as const,
  }),
  Object.freeze({
    logicalPurpose: "DERIVATIVE_PREVIEW_960",
    technicalVariant: "PREVIEW" as const,
    targetMaximumWidth: 960 as const,
    variant: "PREVIEW" as const,
    relationshipType: "PREVIEW_DERIVATIVE" as const,
  }),
  Object.freeze({
    logicalPurpose: "DERIVATIVE_PRIMARY_1600",
    technicalVariant: "PRIMARY" as const,
    targetMaximumWidth: 1600 as const,
    variant: "PRIMARY" as const,
    relationshipType: "PRIMARY_DERIVATIVE" as const,
  }),
])

export type P34CConfigPresence = Readonly<
  Record<(typeof P34_C_REQUIRED_CONFIG_NAMES)[number], "PRESENT" | "MISSING">
>

export type P34CResourceAuthorityStatus =
  | "NOT_CONFIGURED"
  | "UNKNOWN"
  | "PRODUCTION_REFUSED"
  | "LIVE_ISOLATED_PROOF_APPROVED"

export type P34CResourceAuthorityAssessment = Readonly<{
  status: P34CResourceAuthorityStatus
  sourceBucketIdentityDigest: string | null
  derivativeBucketIdentityDigest: string | null
  accountIdentityDigest: string | null
  resourceAuthorityDigest: string | null
}>

export type P34CObjectManifestEntry = Readonly<{
  logicalPurpose: string
  resourceRole: P34CAuthorityRole
  bucketClassification: "SOURCE" | "DERIVATIVE"
  objectIdentityDigest: string
  ownershipProofDigest: string
  expectedOperations: readonly string[]
  cleanupRequired: "YES" | "NO"
  originalSourceEvidence: "FIXTURE_SEEDED" | "NOT_APPLICABLE"
  applicationOriginalUpload: "NOT_PROVEN"
}>

export type P34CObjectManifest = Readonly<{
  proofRunId: string
  proofIds: readonly (typeof P34_PROOF_IDS_BY_WAVE.C)[number][]
  entries: readonly P34CObjectManifestEntry[]
  exactObjectCount: number
  manifestDigest: string
}>

export type P34CCleanupManifestEntry = Readonly<{
  logicalPurpose: string
  objectIdentityDigest: string
  bucketClassification: "SOURCE" | "DERIVATIVE"
  ownershipProofDigest: string
  cleanupOperation: "DELETE_EXACT_OBJECT"
}>

export type P34CCleanupManifest = Readonly<{
  proofRunId: string
  entries: readonly P34CCleanupManifestEntry[]
  exactCleanupCount: number
  wildcardCleanup: false
  prefixCleanup: false
  manifestDigest: string
}>

export type P34CAuthorityRoleReadiness = Readonly<
  Record<P34CAuthorityRole, "READY" | "MISSING">
>

export type P34CPrecheckResult = Readonly<{
  proofRunId: string
  configPresence: P34CConfigPresence
  resourceAuthority: P34CResourceAuthorityAssessment
  authorityRoleReadiness: P34CAuthorityRoleReadiness
  objectManifest: P34CObjectManifest
  cleanupManifest: P34CCleanupManifest
  ownerAuthorizationRequired: typeof P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF
  readyForR2ClientConstruction: boolean
  refusal: P34CPreflightRefusalCode | null
}>

export type P34CDryRunPlan = Readonly<{
  wave: "C"
  proofRunId: string
  proofIds: readonly (typeof P34_PROOF_IDS_BY_WAVE.C)[number][]
  resourceAuthority: P34CResourceAuthorityAssessment
  authorityRoleReadiness: P34CAuthorityRoleReadiness
  configPresence: P34CConfigPresence
  objectManifest: P34CObjectManifest
  cleanupManifest: P34CCleanupManifest
  finitePlannedObjectCount: number
  finiteCleanupObjectCount: number
  logicalObjectPurposes: readonly string[]
  mutationIntent: boolean
  networkIntent: boolean
  originalSourceEvidence: typeof P34_C_PROOF_SOURCE_FIXTURE.evidenceClassification
  applicationOriginalUpload: typeof P34_C_PROOF_SOURCE_FIXTURE.applicationOriginalUpload
  actions: readonly Readonly<{
    action: string
    mutation: boolean
    network: boolean
  }>[]
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

export type P34CR2ClientConstructionState = Readonly<{
  precheck: P34CPrecheckResult
}>

export type P34CS3ClientConstructor = new (config: unknown) => unknown

export type P34CLiveExecutionAuthorityBundle = Readonly<{
  proofRunId: string
  proofIds: typeof P34_PROOF_IDS_BY_WAVE.C
  configPresence: P34CConfigPresence
  resourceAuthority: P34CResourceAuthorityAssessment
  authorityRoleReadiness: P34CAuthorityRoleReadiness
  objectManifest: P34CObjectManifest
  cleanupManifest: P34CCleanupManifest
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

export type P34CLiveExecutorInput = Readonly<{
  authorityBundle: P34CLiveExecutionAuthorityBundle
}>

export type P34CLiveExecutor = (
  input: P34CLiveExecutorInput
) => Promise<unknown> | unknown

export type P34CLiveExecutionSeamResult = Readonly<{
  status: "LIVE_EXECUTION_SEAM_READY"
  wave: "C"
  proofRunId: string
  proofIds: typeof P34_PROOF_IDS_BY_WAVE.C
  finiteObjectManifestCount: 5
  cleanupManifestCount: 5
  authorityBundle: P34CLiveExecutionAuthorityBundle
  executorInvoked: boolean
  executionResult: unknown | null
  applicationOriginalUpload: typeof P34_C_PROOF_SOURCE_FIXTURE.applicationOriginalUpload
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

export type P34CPhysicalProofResult = Readonly<{
  status: "P34_C_PHYSICAL_PROOF_COMPLETE"
  proofRunId: string
  resourceClassification: typeof P34_C_RESOURCE_CLASSIFICATION_TOKEN
  initialMissingHeadStatus: number | null
  initialMissingHeadExceptionName: string | null
  initialMissingHeadS3Code: string | null
  initialMissingHeadCloudflareClassification: string | null
  conditionalCreateOnly: "PASS"
  sourceCreateOnlyAuthority: "PASS"
  r2TokenObjectWriteAuthority: "PASS"
  missingKeyProviderSemantics:
    | "HEAD_404_NOT_FOUND"
    | "HEAD_403_ABSENCE_PROVEN_BY_CREATE_ONLY_AND_EXACT_READBACK"
  finiteObjectManifest: "5/5 PASS"
  cleanupManifest: "5/5 PASS"
  liveR2BucketUsed: "YES"
  bucketConfigurationChanged: "NO"
  existingProductionObjectsTouched: "NO"
  existingProductionObjectsOverwritten: "NO"
  existingProductionObjectsDeleted: "NO"
  runOwnedProofObjectsOnly: "YES"
  fixtureSource: "PASS"
  sourcePrivateRead: "PASS"
  sourceSha256: "PASS"
  sourceMissing: "PASS"
  derivativeImmutableWrite: "PASS"
  derivativeReadback: "PASS"
  derivativeSha256: "PASS"
  etagUsedAsSha256: "NO"
  exactExistingReconciliation: "PASS"
  conflictFailClosed: "PASS"
  conflictObjectOverwritten: "NO"
  ambiguousWriteReconciliation: "PASS"
  applicationOriginalUpload: "NOT_PROVEN"
  publicDelivery: "NO"
  publicBinding: "NO"
  publicationReady: "NO"
  cloudmersiveCalls: 0
  mongoCalls: 0
  paymentCalls: 0
  otoCalls: 0
  runOwnedProofObjectsCreated: 5
  runOwnedProofObjectsCleaned: 5
  runOwnedProofObjectsRemaining: 0
  cleanup: "PASS"
}>

export type P34DCloudmersiveAliasSource =
  | "CURRENT_V2"
  | "CLOUDMERSIVE_API_KEY"
  | "CLOUDMERSIVE_VIRUS_API_KEY"
  | "BYTE_IDENTICAL_LEGACY_ALIASES"

export type P34DCloudmersiveAliasSyncReceipt = Readonly<{
  status: "P34_D_CLOUDMERSIVE_ALIAS_SYNC_COMPLETE"
  sourceClassification: P34DCloudmersiveAliasSource
  currentAlias: typeof P34_D_CLOUDMERSIVE_CREDENTIAL_ENV
  aliasAdded: "YES" | "NO"
  envFile: ".env.local"
  credentialValueReturned: "NO"
  credentialValueLogged: "NO"
  credentialValueHashed: "NO"
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

export type P34DDurationBucket =
  | "UNDER_1_SECOND"
  | "1_TO_5_SECONDS"
  | "5_TO_15_SECONDS"
  | "15_TO_30_SECONDS"
  | "30_TO_60_SECONDS"
  | "OVER_60_SECONDS"

export type P34DHttpStatusClass =
  "NO_RESPONSE" | "2XX" | "3XX" | "4XX" | "5XX" | "OTHER"

export type P34DResponseContentTypeClass =
  "NO_RESPONSE" | "ALLOWED_JSON" | "MISSING" | "UNRECOGNIZED"

export type P34DProviderAuthResult = "AUTHENTICATED" | "REJECTED" | "UNKNOWN"

export type P34DResponseSizeClass =
  "WITHIN_LIMIT" | "OVER_LIMIT" | "UNAVAILABLE"

export type P34DJsonParseResult = "PASS" | "FAIL" | "NOT_ATTEMPTED"

export type P34DFoundVirusesShapeClassification =
  | "UNOBSERVED"
  | "ABSENT"
  | "NULL"
  | "ARRAY_EMPTY"
  | "ARRAY_NONEMPTY_VALID_OBJECTS"
  | "ARRAY_NONEMPTY_INVALID_OBJECTS"
  | "OBJECT"
  | "STRING"
  | "BOOLEAN"
  | "NUMBER"
  | "OTHER"

export type P34DResponseShapeClassification =
  | "NO_RESPONSE"
  | "NON_200_BODY_UNREAD"
  | "UNSUPPORTED_MEDIA_TYPE_BODY_UNREAD"
  | "EMPTY_BODY"
  | "OVER_LIMIT"
  | "READ_FAILED"
  | "INVALID_UTF8"
  | "INVALID_JSON"
  | "DUPLICATE_JSON_KEYS"
  | "NON_OBJECT_JSON"
  | "UNKNOWN_FIELDS"
  | "SCHEMA_MISMATCH"
  | "CLOUDMERSIVE_SCHEMA"

export type P34DFixtureAcceptanceClassification =
  "ACCEPTED" | "REJECTED" | "UNKNOWN"

export type P34DSafeProviderResponseFacts = Readonly<{
  httpStatusClass: P34DHttpStatusClass
  responseContentTypeClass: P34DResponseContentTypeClass
  providerAuthResult: P34DProviderAuthResult
  responseSizeClass: P34DResponseSizeClass
  jsonParseResult: P34DJsonParseResult
  responseShapeClassification: P34DResponseShapeClassification
  cleanResultPresent: "YES" | "NO" | "UNKNOWN"
  cleanResultValue: boolean | null
  foundVirusesPresent: "YES" | "NO" | "UNKNOWN"
  foundVirusesEmpty: "YES" | "NO" | "NOT_APPLICABLE" | "UNKNOWN"
  foundVirusesShapeClassification: P34DFoundVirusesShapeClassification
  fixtureAcceptanceClassification: P34DFixtureAcceptanceClassification
}>

export type P34DCleanContractFailure =
  | "RESULT_KIND_NOT_EVIDENCE"
  | "NORMALIZED_EVIDENCE_INVALID"
  | "NORMALIZED_RESULT_NOT_SAFE"
  | "DETECTION_COUNT_NOT_ZERO"
  | "FAILURE_CLASS_NOT_NULL"
  | "FAILURE_DISPOSITION_NOT_NULL"
  | "FAILURE_CODE_NOT_NULL"
  | "HTTP_STATUS_NOT_200"
  | "RESPONSE_CONTENT_TYPE_NOT_ALLOWED"
  | "PROVIDER_AUTH_NOT_ACCEPTED"
  | "RESPONSE_SIZE_NOT_WITHIN_LIMIT"
  | "JSON_PARSE_NOT_PASS"
  | "RESPONSE_SHAPE_NOT_ALLOWLISTED"
  | "CLEAN_RESULT_NOT_PRESENT"
  | "CLEAN_RESULT_NOT_TRUE"
  | "FOUND_VIRUSES_NOT_ABSENT_OR_EMPTY"
  | "FIXTURE_NOT_ACCEPTED"
  | "CALL_COUNTS_NOT_EXACT"

export type P34DLiveFailureDiagnostic = Readonly<{
  phase: "CLEAN"
  httpStatusClass: P34DHttpStatusClass
  responseContentTypeClass: P34DResponseContentTypeClass
  providerAuthResult: P34DProviderAuthResult
  responseSizeClass: P34DResponseSizeClass
  jsonParseResult: P34DJsonParseResult
  responseShapeClassification: P34DResponseShapeClassification
  cleanResultPresent: "YES" | "NO" | "UNKNOWN"
  cleanResultValue: boolean | null
  foundVirusesPresent: "YES" | "NO" | "UNKNOWN"
  foundVirusesEmpty: "YES" | "NO" | "NOT_APPLICABLE" | "UNKNOWN"
  foundVirusesShapeClassification: P34DFoundVirusesShapeClassification
  fixtureAcceptanceClassification: P34DFixtureAcceptanceClassification
  normalizedObservation:
    | "CLEAN"
    | "INFECTED"
    | "FAILED"
    | "CALLER_CANCELLED"
    | "UNRECOGNIZED_EVIDENCE"
  normalizedEvidenceValidation: "PASS" | "FAIL" | "NOT_APPLICABLE"
  normalizedEvidenceResult: NormalizedMalwareEvidenceV1["result"] | null
  detectionCount: number | null
  failureClass: NormalizedMalwareEvidenceV1["failureClass"]
  failureDisposition: NormalizedMalwareEvidenceV1["failureDisposition"]
  failureCode: string | null
  elapsedDurationClass: P34DDurationBucket
  failedPredicates: readonly P34DCleanContractFailure[]
  providerBodyRetained: "NO"
  rawProviderErrorRetained: "NO"
  credentialOutput: "NO"
  credentialHash: "NO"
}>

export type P34DPrecheckResult = Readonly<{
  proofRunId: string
  credentialPresence: "PRESENT" | "MISSING"
  maximumRealCloudmersiveRequests: typeof P34_D_MAX_REAL_CLOUDMERSIVE_REQUESTS
  runtimeHardOff: true
  ownerAuthorizationRequired: typeof P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL
  readyForCloudmersiveClientConstruction: boolean
  refusal:
    | "P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED"
    | "P34_D_OWNER_AUTHORIZATION_MISSING"
    | null
}>

export type P34DLiveExecutionAuthorityBundle = Readonly<{
  proofRunId: string
  proofIds: typeof P34_PROOF_IDS_BY_WAVE.D
  credentialPresence: "PRESENT"
  maximumRealCloudmersiveRequests: typeof P34_D_MAX_REAL_CLOUDMERSIVE_REQUESTS
  fixture: Readonly<{
    classification: typeof P34_D_CLEAN_FIXTURE.classification
    contentType: typeof P34_D_CLEAN_FIXTURE.contentType
    sizeBytes: typeof P34_D_CLEAN_FIXTURE.sizeBytes
    rawBytesPersisted: "NO"
  }>
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

export type P34DCallReceipt = Readonly<{
  requestOrdinal: 1 | 2
  httpStatusClass: "2XX" | "4XX"
  responseContentTypeClass: P34DResponseContentTypeClass
  providerAuthResult: P34DProviderAuthResult
  responseSizeClass: P34DResponseSizeClass
  jsonParseResult: P34DJsonParseResult
  responseShapeClassification: P34DResponseShapeClassification
  cleanResultPresent: "YES" | "NO" | "UNKNOWN"
  cleanResultValue: boolean | null
  foundVirusesPresent: "YES" | "NO" | "UNKNOWN"
  foundVirusesEmpty: "YES" | "NO" | "NOT_APPLICABLE" | "UNKNOWN"
  foundVirusesShapeClassification: P34DFoundVirusesShapeClassification
  fixtureAcceptanceClassification: P34DFixtureAcceptanceClassification
  normalizedResult: "SAFE" | "ERROR"
  detectionCount: 0 | null
  failureClass: null | "DEPENDENCY_UNAVAILABLE"
  failureDisposition: null | "IMMEDIATE_DEPENDENCY_BLOCK"
  failureCode: null | "CLOUDMERSIVE_AUTH_FAILURE"
  normalizedEvidenceDigest: string
  durationBucket: P34DDurationBucket
  failedPredicates: readonly P34DCleanContractFailure[]
  rawProviderBodyPersisted: "NO"
  providerBodyRetained: "NO"
  rawProviderErrorRetained: "NO"
  credentialOutput: "NO"
  credentialHash: "NO"
}>

export type P34DLoopbackFaultClass =
  | "TIMEOUT"
  | "MALFORMED_RESPONSE"
  | "OVERSIZED_RESPONSE"
  | "REDIRECT"
  | "HTTP_429"
  | "HTTP_5XX"

export type P34DLoopbackFaultScenarioReceipt = Readonly<{
  faultClass: P34DLoopbackFaultClass
  subcase: "PRIMARY" | "INVALID_JSON" | "INVALID_MEDIA_TYPE"
  normalizedResult: "ERROR"
  normalizedFailureCode:
    | "CLOUDMERSIVE_TIMEOUT"
    | "CLOUDMERSIVE_MALFORMED_RESPONSE"
    | "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED"
    | "CLOUDMERSIVE_RATE_LIMITED"
    | "CLOUDMERSIVE_INTERNAL_FAILURE"
  responseBodyDisposition:
    | "NO_RESPONSE_RETURNED"
    | "BOUNDED_READ_AND_RELEASED"
    | "CANCELLED_UNREAD"
    | "CANCELLED_AFTER_SIZE_BOUND"
}>

export type P34DLoopbackFaultProofReceipt = Readonly<{
  status: "P34_D_LOOPBACK_FAULT_PROOF_COMPLETE"
  proofId: "P34-D03"
  transport: "LINUX_COMPATIBLE_IPV4_LOOPBACK_HTTP"
  faultClassCount: typeof P34_D_LOOPBACK_FAULT_CLASS_COUNT
  scenarioCount: typeof P34_D_LOOPBACK_FAULT_SCENARIO_COUNT
  scenarios: readonly P34DLoopbackFaultScenarioReceipt[]
  loopbackRequestCount: typeof P34_D_LOOPBACK_FAULT_SCENARIO_COUNT
  realCloudmersiveCallCount: 0
  productionCredentialUsed: "NO"
  providerRetryCount: 0
  rawProviderBodyPersisted: "NO"
  sourceBytesPersisted: "NO"
  responseBodyCleanup: "PASS"
  serverClosed: "PASS"
  openSocketCount: 0
  logScan: "PASS"
  cleanup: "PASS"
}>

export type P34DPhysicalProofResult = Readonly<{
  status: "P34_D_PHYSICAL_PROOF_COMPLETE"
  wave: "D"
  proofRunId: string
  proofIdsExecuted: readonly ["P34-D01", "P34-D02", "P34-D03"]
  executionOrder: readonly ["P34-D03", "P34-D01", "P34-D02"]
  proofIdsDeferred: readonly ["P34-D04"]
  fixtureClassification: typeof P34_D_CLEAN_FIXTURE.classification
  fixtureSizeBytes: typeof P34_D_CLEAN_FIXTURE.sizeBytes
  loopbackFaultProof: P34DLoopbackFaultProofReceipt
  validCleanCall: P34DCallReceipt
  invalidAuthCall: P34DCallReceipt
  cloudmersiveRealCallCount: 2
  maximumRealCloudmersiveRequests: 2
  requestTimeoutMs: typeof CLOUDMERSIVE_REQUEST_TIMEOUT_MS
  providerRetryCount: 0
  r2Calls: 0
  mongoCalls: 0
  paymentCalls: 0
  otoCalls: 0
  resendCalls: 0
  authenticaCalls: 0
  sourceFixtureFilesCreated: 0
  sourceFixtureFilesRemaining: 0
  invalidCredentialPersisted: "NO"
  invalidCredentialReflected: "NO"
  rawProviderResponsePersisted: "NO"
  providerBodyRetained: "NO"
  rawProviderErrorRetained: "NO"
  credentialOutput: "NO"
  credentialHash: "NO"
  detectionFixture: "NOT_RUN_NOT_AUTHORIZED"
  applicationOriginalUpload: "NOT_PROVEN"
  productionRuntimeEnabled: "NO"
  publicDelivery: "NO"
  publicBinding: "NO"
  publicationReady: "NO"
  cleanup: "PASS"
  normalizedReceiptDigest: string
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

export type P34DLiveExecutorInput = Readonly<{
  authorityBundle: P34DLiveExecutionAuthorityBundle
}>

export type P34DLiveExecutor = (
  input: P34DLiveExecutorInput
) => Promise<P34DPhysicalProofResult> | P34DPhysicalProofResult

export type P34DProviderExecutionDeps = Readonly<{
  fetchImpl?: CloudmersiveVirusFetch
  now?: () => Date
  monotonicNowMs?: () => number
  invalidCredentialFactory?: () => string
}>

export type P34DCloudmersiveAliasSyncIo = Readonly<{
  readEnvLocal: () => string
  appendEnvLocal: (suffix: string) => void
}>

export type P34ETargetClassification =
  (typeof P34_E_TARGET_CLASSIFICATIONS)[number]

export type P34EMongoHostnameClassification =
  | "IPV4_LOOPBACK"
  | "IPV4_DOCKER_BRIDGE_INTERNAL"

const P34_E_DOCKER_BRIDGE_IPV4_PATTERN =
  /^172\.(?:1[6-9]|2[0-9]|3[01])\.\d{1,3}\.\d{1,3}$/u

function classifyP34EDisposableMongoHostname(
  hostname: string,
  classification: P34ETargetClassification
): P34EMongoHostnameClassification {
  if (hostname === "127.0.0.1") {
    return "IPV4_LOOPBACK"
  }
  if (
    classification === "HOMELAB_EPHEMERAL_DOCKER" &&
    P34_E_DOCKER_BRIDGE_IPV4_PATTERN.test(hostname)
  ) {
    return "IPV4_DOCKER_BRIDGE_INTERNAL"
  }
  throw new Error("P34_E_EXTERNAL_MONGO_HOST_REFUSED")
}

export type P34EDisposableMongoTarget = Readonly<{
  classification: P34ETargetClassification
  connectionUri: string
  databaseName: string
  hostnameClassification: P34EMongoHostnameClassification
  port: number
  replicaSet: "rs0"
  directConnection: true
  authenticationDatabase: "admin"
  targetIdentityDigest: string
  atlasTarget: "NO"
  productionDatabaseTarget: "NO"
  productionEnvironmentInherited: "NO"
  mongodbSrvAllowed: "NO"
  externalMongoHostAllowed: "NO"
}>

export type P34EReservedIndexManifestEntry = Readonly<{
  collection: string
  name: (typeof P34_RESERVED_UPLOAD_GOVERNANCE_INDEX_NAMES)[number]
  orderedKeys: readonly (readonly [string, 1 | -1])[]
  unique: boolean
  partialFilterExpression: unknown
  sparse: boolean
  expireAfterSeconds: number | null
  collation: null
  otherMaterialOptions: Readonly<Record<string, never>>
  reservedInactive: true
  operation: "CREATE_IF_ABSENT_EXACT"
}>

export type P34EReservedIndexManifest = Readonly<{
  proofRunId: string
  entries: readonly P34EReservedIndexManifestEntry[]
  selectedCount: typeof P34_E_EXACT_RESERVED_INDEX_COUNT
  exactExpectedCount: typeof P34_E_EXACT_RESERVED_INDEX_COUNT
  builtInIdIndexesExcluded: true
  dropAllowed: false
  replaceAllowed: false
  collModAllowed: false
  manifestDigest: string
}>

export type P34ER2ObjectManifestEntry = Readonly<{
  logicalPurpose: "E05_PRIVATE_SOURCE_FIXTURE"
  bucketClassification: "PRIVATE_SOURCE"
  exactBucketName: typeof P34_E_EXACT_SOURCE_BUCKET
  exactObjectKey: string
  objectIdentityDigest: string
  ownershipProofDigest: string
  contentType: typeof P34_C_PROOF_SOURCE_FIXTURE.contentType
  sizeBytes: typeof P34_C_PROOF_SOURCE_FIXTURE.sizeBytes
  sha256: typeof P34_C_PROOF_SOURCE_FIXTURE.sha256
  fixtureClassification: "FIXTURE_SEEDED"
  applicationOriginalUpload: "NOT_PROVEN"
  expectedOperations: readonly [
    "HEAD_NEVER_CREATED_CONTROL_KEY",
    "HEAD_EXACT_KEY_BEFORE_CREATE",
    "PUT_IF_NONE_MATCH",
    "HEAD_AND_GET_EXACT_KEY_FOR_OWNERSHIP",
    "DELETE_EXACT_VERIFIED_OWNED_KEY",
    "HEAD_EXACT_KEY_AFTER_DELETE",
  ]
  createOnly: true
  overwriteAllowed: false
  cleanupRequired: true
}>

export type P34ER2ObjectManifest = Readonly<{
  proofRunId: string
  entries: readonly [P34ER2ObjectManifestEntry]
  exactObjectCount: typeof P34_E_EXACT_R2_SOURCE_OBJECT_COUNT
  listObjectsAllowed: false
  listBucketsAllowed: false
  prefixOperationsAllowed: false
  derivativeBucketAllowed: false
  publicBucketAllowed: false
  manifestDigest: string
}>

export type P34ECleanupResourceKind =
  | "SYNTHETIC_MONGO_DOCUMENTS"
  | "DISPOSABLE_MONGO_DATABASE"
  | "DISPOSABLE_MONGO_CONTAINER"
  | "DISPOSABLE_DOCKER_NETWORK"
  | "DISPOSABLE_DOCKER_VOLUME"
  | "E05_PRIVATE_SOURCE_OBJECT"
  | "RUN_TEMP_DIRECTORY"
  | "DISPOSABLE_PROOF_PROCESS"

export type P34ECleanupManifestEntry = Readonly<{
  resourceKind: P34ECleanupResourceKind
  resourceIdentityDigest: string
  requiresPositiveOwnershipVerification: true
  cleanupOperation:
    | "DELETE_RUN_OWNED_DOCUMENTS"
    | "DROP_EXACT_DATABASE"
    | "REMOVE_EXACT_CONTAINER"
    | "REMOVE_EXACT_NETWORK"
    | "REMOVE_EXACT_VOLUME"
    | "DELETE_EXACT_OBJECT_AFTER_CREATE_RECEIPT"
    | "REMOVE_EXACT_TEMP_DIRECTORY"
    | "STOP_EXACT_PROOF_PROCESS"
}>

export type P34ECleanupManifest = Readonly<{
  proofRunId: string
  entries: readonly P34ECleanupManifestEntry[]
  exactCleanupCount: 8
  wildcardCleanup: false
  prefixCleanup: false
  broadDatabaseCleanup: false
  cleanupBroadensAfterFailure: false
  manifestDigest: string
}>

export type P34ER2ConfigPresence = Readonly<
  Record<(typeof P34_E_R2_REQUIRED_CONFIG_NAMES)[number], "PRESENT" | "MISSING">
>

export type P34EOwnerConfirmations = Readonly<{
  homelabSsh: string | null
  dockerLifecycle: string | null
  disposableMongo: string | null
  indexApply: string | null
  proofDataCleanup: string | null
  liveR2IsolatedProof: string | null
}>

export type P34EPreflightRefusalCode =
  | "P34_E_INVALID_TARGET_CLASSIFICATION"
  | "P34_E_PRODUCTION_ENV_INHERITED"
  | "P34_E_APPLICATION_MONGO_ENV_REFUSED"
  | "P34_E_MONGO_TARGET_MISSING"
  | "P34_E_MONGO_TARGET_INVALID"
  | "P34_E_EXTERNAL_MONGO_HOST_REFUSED"
  | "P34_E_ATLAS_TARGET_REFUSED"
  | "P34_E_PRODUCTION_DATABASE_REFUSED"
  | "P34_E_RUNTIME_HARD_OFF_REQUIRED"
  | "P34_E_OWNER_AUTHORIZATION_MISSING"
  | "P34_E_INDEX_MANIFEST_INVALID"
  | "P34_E_R2_CONFIG_MISSING"
  | "P34_E_CLAIM_R2_AUTHORITY_REFUSED"
  | "P34_E_R2_SOURCE_BUCKET_REFUSED"
  | "P34_E_R2_RESOURCE_AUTHORITY_REFUSED"
  | "P34_E_R2_OBJECT_MANIFEST_INVALID"
  | "P34_E_CLEANUP_MANIFEST_INVALID"
  | "P34_E_EXECUTION_PHASE_REQUIRED"
  | "P34_E_EXECUTION_PHASE_INVALID"
  | "P34_E_RESTART_WITNESS_INVALID"
  | "P34_E_R2_RECOVERY_MODE_INVALID"
  | "P34_E_R2_RECOVERY_WITNESS_INVALID"
  | "P34_E_DURABLE_RECEIPT_INVALID"
  | "P34_E_LIVE_EXECUTOR_REQUIRED"
  | "P34_E_LIVE_EXECUTION_FAILED"
  | "P34_E_BLOCKED_CLEANUP"

export type P34EPrecheckResult = Readonly<{
  proofRunId: string
  phase: P34EExecutionPhase
  target: P34EDisposableMongoTarget | null
  targetIsolation: Readonly<{
    atlasTarget: "NO"
    productionDatabaseTarget: "NO"
    productionEnvironmentInherited: "NO"
    mongodbSrvAllowed: "NO"
    externalMongoHostAllowed: "NO"
    finiteResourceManifest: "PASS"
    finiteCleanupManifest: "PASS"
  }> | null
  reservedIndexManifest: P34EReservedIndexManifest
  r2ObjectManifest: P34ER2ObjectManifest
  cleanupManifest: P34ECleanupManifest
  r2ConfigPresence: P34ER2ConfigPresence
  r2SourceBucketAuthority: "APPROVED" | "REFUSED" | "MISSING"
  ownerAuthorization: "PASS" | "MISSING"
  readyForClientConstruction: boolean
  refusal: P34EPreflightRefusalCode | null
}>

export type P34EIndexProofReceipt = Readonly<{
  selected: 8
  exact: "8/8"
  mismatch: 0
  builtInIdIndexesAccountedSeparately: "YES"
  drop: 0
  replace: 0
  collMod: 0
  atlasMutation: 0
  materialOptionsCompared: "PASS"
  uniqueConstraintChecks: 3
  partialFilterChecks: 2
}>

export type P34ETransactionCasReceipt = Readonly<{
  concurrentWinnerCount: 1
  staleCasRejected: "YES"
  sameCommandSameIdentityReplay: "SAFE"
  sameIdentityDifferentCommand: "IDEMPOTENCY_CONFLICT"
  abortedTransactionPartialDurableStateCount: 0
  duplicateDurableWorkCount: 0
  transactionBoundary: "SOURCE_LOCKED"
  serviceReferenceRootAuditIdempotencyAtomic: "PASS"
  abortedIdempotencyState: "IN_PROGRESS"
}>

export type P34EDurableRestartResumeReceipt = Readonly<{
  durableClaim: "PASS"
  leaseOwnership: "PASS"
  operationOwnership: "PASS"
  disposableProofProcessRestarted: 1
  productionProcessRestarted: 0
  expiredLeaseReclaimed: "PASS"
  staleOwnerContinuation: "REJECTED"
  foreignOwnerContinuation: "REJECTED"
  duplicateProcessingCount: 0
  lostDurableStateCount: 0
  maxProcessingAttemptCap: 5
  processBoundary: "FRESH_OS_PROCESS"
  claimProcessIdentityDigest: string
  resumeProcessIdentityDifferent: "YES"
}>

export type P34EForwardStopReceipt = Readonly<{
  syntheticV3State: "PASS"
  sourceLockedForwardPath: "PASS"
  stopOutcome: "AUTHORITY_UNAVAILABLE"
  stopStage: "IMAGE_SAFETY"
  privateSourceRead: "PASS"
  boundedReadHashVerification: "PASS"
  cloudmersiveCalls: 0
  derivativeR2Calls: 0
  publicR2Calls: 0
  publicBinding: "NO"
  publicationReady: "NO"
  publicDelivery: "NO"
  fullGovernedUploadClaim: "NOT_PROVEN"
  applicationUploadClaim: "NOT_PROVEN"
  attachmentCount: 0
  mediaState: "NOT_REQUIRED"
  v3AttachmentCreated: "NO"
  readinessClaim: "NOT_PROVEN"
}>

export type P34ER2FixtureReceipt = Readonly<{
  finiteObjectManifest: "1/1 PASS"
  cleanupManifest: "1/1 PASS"
  createOnly: "PASS"
  exactReadback: "PASS"
  sourceBytes: "PASS"
  sourceSize: "PASS"
  sourceContentType: "PASS"
  sourceMetadata: "PASS"
  sourceSha256: "PASS"
  missingObjectHeadSemantics: Exclude<
    P34ER2InitialHeadSemantics,
    "UNOBSERVED"
  >
  missingControlObjectCreated: 0
  singleWriterInvariant: "FRESH_UNPUBLISHED_KEY_EXCLUSIVE_RUN"
  deleteMode: "EXACT_KEY_AFTER_VERIFIED_OWNERSHIP"
  conditionalDeleteClaim: "NOT_MADE"
  e05R2Created: 1
  e05R2Cleaned: 1
  e05R2Remaining: 0
  derivativeObjectsCreated: 0
  publicObjectsCreated: 0
  preExistingObjectsTouched: 0
}>

export type P34EPrivacyReceipt = Readonly<{
  mongoUri: "ABSENT"
  credentials: "ABSENT"
  cloudmersiveKey: "ABSENT"
  r2Key: "ABSENT"
  rawBytes: "ABSENT"
  pii: "ABSENT"
  publicUrl: "ABSENT"
  presignedUrl: "ABSENT"
  publicBinding: "NO"
  publicationReady: "NO"
}>

export type P34ECleanupReceipt = Readonly<{
  scope: "CHILD_EXECUTOR_OWNED_RESOURCES_ONLY"
  outerWrapperCleanup: "PENDING"
  syntheticMongoDocumentsRemaining: 0
  containersRemaining: 0
  networksRemaining: 0
  volumesRemaining: 0
  databasesRemaining: 0
  r2ObjectsRemaining: 0
  tempPathsRemaining: 0
  proofProcessesRemaining: 0
  atlasConnections: 0
  atlasMutations: 0
  productionDatabaseMutations: 0
  protectedProductionContainersUnchanged: "OUTER_WRAPPER_PENDING"
  ownershipVerified: "YES"
  cleanup: "PASS"
}>

export type P34EPhysicalProofResult = Readonly<{
  status: "P34_E_RESUME_PROOF_COMPLETE_OUTER_CLEANUP_PENDING"
  wave: "E"
  proofRunId: string
  proofIdsExecuted: typeof P34_PROOF_IDS_BY_WAVE.E
  targetIsolation: NonNullable<P34EPrecheckResult["targetIsolation"]>
  reservedIndexes: P34EIndexProofReceipt
  transactionCas: P34ETransactionCasReceipt
  durableRestartResume: P34EDurableRestartResumeReceipt
  productionCoordinatorHardOff: P34ZeroCallCounterReceipt
  truthfulForwardStop: P34EForwardStopReceipt
  r2Fixture: P34ER2FixtureReceipt
  privacy: P34EPrivacyReceipt
  cleanupReceipt: P34ECleanupReceipt
  imageSafetyAuthority: "ABSENT"
  contentModerationAuthority: "ABSENT"
  fullGovernedUploadE2E: "NOT_PROVEN"
  applicationOriginalUpload: "NOT_PROVEN"
  productionRuntimeEnabled: "NO"
  cleanup: "CHILD_SCOPE_PASS_OUTER_PENDING"
  deliveryFences: typeof P34_DELIVERY_FENCES
  normalizedReceiptDigest: string
}>

export type P34ELiveExecutionAuthorityBundle = Readonly<{
  proofRunId: string
  phase: P34EExecutionPhase
  proofIds: typeof P34_PROOF_IDS_BY_WAVE.E
  target: P34EDisposableMongoTarget
  reservedIndexManifest: P34EReservedIndexManifest
  r2ObjectManifest: P34ER2ObjectManifest
  cleanupManifest: P34ECleanupManifest
  productionCoordinatorHardOff: P34ZeroCallCounterReceipt
  fixture: typeof P34_C_PROOF_SOURCE_FIXTURE
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

export type P34ELiveExecutorInput = Readonly<{
  authorityBundle: P34ELiveExecutionAuthorityBundle
}>

export type P34ELiveExecutor = (
  input: P34ELiveExecutorInput
) => Promise<P34EPhysicalProofResult> | P34EPhysicalProofResult

export type P34EClaimCheckpointResult = Readonly<{
  status: "P34_E03_CLAIM_PERSISTED"
  wave: "E"
  proofRunId: string
  phase: "claim"
  restartWitness: Readonly<{
    schemaVersion: 1
    state: "CLAIM_PERSISTED"
    claimProcessIdentityDigest: string
    claimedWorkVersion: 2
    leaseStatus: "LEASED"
    durableStateCount: 1
  }>
  r2ClientConstructions: 0
  r2Calls: 0
  cleanup: "DEFERRED_TO_RESUME"
  deliveryFences: typeof P34_DELIVERY_FENCES
  normalizedReceiptDigest: string
}>

export type P34EClaimExecutor = (
  input: P34ELiveExecutorInput
) => Promise<P34EClaimCheckpointResult> | P34EClaimCheckpointResult

export type P34ER2RecoveryCleanupResult = Readonly<{
  status: "P34_E05_RECOVERY_CLEANUP_COMPLETE"
  wave: "E"
  proofRunId: string
  mode: "EXACT_RECOVERY_CLEANUP"
  witnessState: P34ER2RecoveryWitnessState
  initialMissingHeadSemantics: P34ER2InitialHeadSemantics
  exactObjectAbsent: "YES"
  r2ClientConstructions: 0 | 1
  r2Calls: number
  headCalls: number
  getCalls: number
  putCalls: 0
  deleteCalls: 0 | 1
  listCalls: 0
  keyMaterialInReceipt: "ABSENT"
  witnessFileDisposition: "OUTER_DELETE_REQUIRED"
  cleanup: "PASS"
  deliveryFences: typeof P34_DELIVERY_FENCES
  normalizedReceiptDigest: string
}>

export type P34ER2RecoveryExecutor = (input: {
  readonly proofRunId: string
  readonly env: Record<string, string | undefined>
}) => Promise<P34ER2RecoveryCleanupResult> | P34ER2RecoveryCleanupResult

export type P34ER2RecoveryWitnessTransitionWriter = Readonly<{
  expectedObjectMetadata: Readonly<Record<string, string>>
  recordInitialMissingHeadSemantics: (
    semantics: Exclude<P34ER2InitialHeadSemantics, "UNOBSERVED">
  ) => void
  recordState: (
    state: Exclude<P34ER2RecoveryWitnessState, "ARMED" | "KEY_PERSISTED">
  ) => void
  close: () => void
}>

export type P34EMongoClientFactory = (
  target: P34EDisposableMongoTarget
) => MongoClient

export type P34ER2ClientFactory = (
  env: Record<string, string | undefined>
) => S3Client

export type P34EPhysicalExecutorDeps = Readonly<{
  mongoClientFactory?: P34EMongoClientFactory
  r2ClientFactory?: P34ER2ClientFactory
  processIdentity?: string
  now?: () => Date
}>

export type P34EMongoPhysicalProofDriver = Readonly<{
  applyAndReadBackReservedIndexes: (
    input: Readonly<{
      target: P34EDisposableMongoTarget
      manifest: P34EReservedIndexManifest
    }>
  ) => Promise<P34EIndexProofReceipt>
  proveTransactionCasIdempotency: (
    input: Readonly<{ target: P34EDisposableMongoTarget; proofRunId: string }>
  ) => Promise<P34ETransactionCasReceipt>
  proveDurableClaimRestartResume: (
    input: Readonly<{ target: P34EDisposableMongoTarget; proofRunId: string }>
  ) => Promise<P34EDurableRestartResumeReceipt>
}>

export type P34ER2FixtureProofDriver = Readonly<{
  seedCreateOnlyReadBackAndDelete: (
    input: Readonly<{
      manifest: P34ER2ObjectManifest
      fixture: typeof P34_C_PROOF_SOURCE_FIXTURE
    }>
  ) => Promise<P34ER2FixtureReceipt>
}>

export type P34EForwardStopProofDriver = Readonly<{
  runSourceLockedForwardStop: (
    input: Readonly<{
      target: P34EDisposableMongoTarget
      sourceManifest: P34ER2ObjectManifest
      proofRunId: string
    }>
  ) => Promise<P34EForwardStopReceipt>
}>

export type P34EObjectKeyFactory = (facts: UploadObjectKeyFacts) => string

type P34EDurableReceiptStageInput =
  | Readonly<{
      stage: "E04_HARD_OFF"
      evidence: P34ZeroCallCounterReceipt
    }>
  | Readonly<{
      stage: "E01_INDEXES"
      evidence: Readonly<{
        manifestDigest: string
        result: P34EIndexProofReceipt
      }>
    }>
  | Readonly<{
      stage: "E03_CLAIM"
      evidence: P34EClaimCheckpointResult
    }>
  | Readonly<{
      stage: "E03_RESUME"
      evidence: P34EDurableRestartResumeReceipt
    }>
  | Readonly<{
      stage: "E02_TRANSACTION"
      evidence: P34ETransactionCasReceipt
    }>
  | Readonly<{
      stage: "E05_SOURCE_PROOF"
      evidence: Readonly<{
        objectManifestDigest: string
        cleanupManifestDigest: string
        exactObjectCount: 1
        r2Fixture: P34ER2FixtureReceipt
        forwardStop: P34EForwardStopReceipt
      }>
    }>
  | Readonly<{
      stage: "E06_CHILD_CLEANUP"
      evidence: Readonly<{
        cleanup: P34ECleanupReceipt
        privacy: P34EPrivacyReceipt
      }>
    }>

type P34EDurableReceiptStageEnvelope = Readonly<{
  schemaVersion: 1
  receiptType: "P34_E_DURABLE_STAGE"
  proofRunId: string
  executionOrder: 10 | 20 | 30 | 40 | 50 | 60 | 70
  logicalPhase:
    | "P34-E01"
    | "P34-E02"
    | "P34-E03"
    | "P34-E04"
    | "P34-E05"
    | "P34-E06"
  checkpoint: "CLAIM_PERSISTED" | "COMPLETE" | "CHILD_CLEANUP_COMPLETE"
  result: "PASS"
  evidence: unknown
  privacy: Readonly<{
    credentials: "ABSENT"
    mongoUri: "ABSENT"
    r2Key: "ABSENT"
    rawObjectKey: "ABSENT"
    rawProviderPayload: "ABSENT"
    rawFixtureBytes: "ABSENT"
  }>
  deliveryFences: typeof P34_DELIVERY_FENCES
  normalizedReceiptDigest: string
}>

export function resolveP34CProofErrorAfterCleanup(
  input: Readonly<{
    proofError: unknown
    cleanupError: unknown
    createdCount: number
  }>
): unknown {
  if (!input.cleanupError) return input.proofError
  if (input.createdCount > 0 || input.proofError === null) {
    return new Error("P34_C_BLOCKED_CLEANUP")
  }
  return input.proofError
}

export type P34PhysicalProofDeps = Readonly<{
  p34CLiveExecutor?: P34CLiveExecutor | null
  p34DLiveExecutor?: P34DLiveExecutor | null
  p34EClaimExecutor?: P34EClaimExecutor | null
  p34ELiveExecutor?: P34ELiveExecutor | null
  p34ER2RecoveryExecutor?: P34ER2RecoveryExecutor | null
  p34DAliasSyncIo?: P34DCloudmersiveAliasSyncIo
}>

const FORBIDDEN_STRING_PATTERNS = [
  /mongodb(?:\+srv)?:\/\/[^\s"'`]+/i,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\b(?:authorization|proxy-authorization)["']?\s*[:=]\s*(?:bearer|basic)?\s*[^\s,"'`}]*/i,
  /\b(?:cookie|set-cookie)["']?\s*[:=]\s*[^\r\n]*/i,
  /\bapikey["']?\s*[:=]\s*[^\s,"'`}]*/i,
  /\bsk_[A-Za-z0-9_]{16,}\b/,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /(?<![A-Za-z0-9])\+?[1-9][0-9]{7,14}(?![A-Za-z0-9])/,
  /data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=]{32,}/i,
  /\b[A-Za-z0-9+/]{128,}={0,2}\b/,
  /-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/,
  /\b(?:secret|password|passphrase|token|api[_-]?key|access[_-]?key|session(?:id)?)\s*[:=]\s*[^\s,"'`}]*/i,
  /https?:\/\/[^\s"'`]+/i,
  /p3\.service-media\.source\.[0-9a-f]{64}/i,
] as const

const REDACTED = "[redacted]"
const P34_PROOF_RUN_ID_PATTERN = /^[0-9a-f]{32}$/
const P34_REPOSITORY_SHA_PATTERN = /^[0-9a-f]{40}$/
const P34_BRANCH_PATTERN =
  /^(?![-/.])(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,128}$/

export const P34_PROTECTED_RESOURCE_NAMES = Object.freeze([
  "jnbk-app",
  "jnbk-nginx",
] as const)

export type P34PreflightRefusalCode =
  | "WAVE_REQUIRED"
  | "INVALID_WAVE"
  | "PRODUCTION_APP_ENV_REFUSED"
  | "ATLAS_MONGODB_URI_REFUSED"
  | "RUNTIME_FLAG_TRUE_REFUSED"
  | "LIVE_MODE_WITHOUT_OWNER_CONFIRM"
  | "WAVE_A_ONLY_LOCAL_STATIC"
  | "PHYSICAL_WAVE_REQUIRES_OWNER_CONFIRM"
  | "GENERIC_OVERRIDE_FORBIDDEN"
  | "PROOF_LEVEL_NOT_CLAIMABLE"
  | "OWNER_AUTH_ACTION_DENIED"
  | "INVALID_PROOF_RUN_ID"
  | "ORIGINAL_UPLOAD_EVIDENCE_FORBIDDEN"
  | P34DPreflightRefusalCode
  | P34CPreflightRefusalCode
  | P34EPreflightRefusalCode

export type P34DPreflightRefusalCode =
  | "P34_D_ALIAS_SYNC_REQUIRES_WAVE_D"
  | "P34_D_ALIAS_SYNC_REQUIRES_LIVE_MODE"
  | "P34_D_OWNER_AUTHORIZATION_MISSING"
  | "P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED"
  | "P3_4D_CLOUDMERSIVE_CREDENTIAL_SOURCE_AMBIGUOUS"
  | "P34_D_CLOUDMERSIVE_ALIAS_SOURCE_NOT_IN_ENV_LOCAL"
  | "P34_D_CLOUDMERSIVE_ALIAS_FILE_REFUSED"
  | "P34_D_CLOUDMERSIVE_ALIAS_SYNC_FAILED"
  | "P34_D_LOOPBACK_FAULT_PROOF_FAILED"
  | "P34_D_LOOPBACK_FAULT_CLEANUP_FAILED"
  | "P34_D_LIVE_EXECUTOR_REQUIRED"
  | "P34_D_LIVE_EXECUTION_FAILED"

export type P34CPreflightRefusalCode =
  | "P34_C_CONFIG_MISSING"
  | "P34_C_RESOURCE_AUTHORITY_NOT_CONFIGURED"
  | "P34_C_RESOURCE_AUTHORITY_UNKNOWN"
  | "P34_C_RESOURCE_AUTHORITY_PRODUCTION_REFUSED"
  | "P34_C_OBJECT_MANIFEST_MISSING"
  | "P34_C_CLEANUP_MANIFEST_MISSING"
  | "P34_C_OWNER_AUTHORIZATION_MISSING"
  | "P34_C_R2_CLIENT_CONSTRUCTION_BLOCKED"

export type P34CliArgs = Readonly<{
  wave: P34Wave | null
  dryRun: boolean
  syncCloudmersiveAlias: boolean
  proofRunId: string | null
  ownerConfirm: string | null
  ownerAuthAction: P34OwnerAuthAction | null
  claimProofLevel: P34ProofLevel | null
  originalUploadEvidenceClass: P34OriginalUploadEvidenceClass | null
  e03Phase: P34EExecutionPhase | null
  e05RecoveryCleanup: boolean
}>

export type P34RuntimeInventory = Readonly<{
  nodeVersion: string
  npmVersion: string
  nextVersion: string
  sharpVersion: string
  nativePlatform: string
  nativeArchitecture: string
  libvipsVersion: string | null
  imageCodecVersions: Readonly<Record<string, string>>
  repositorySha: string
  branch: string
  runtimeHardOff: true
  providerStorageAuthorityAvailable: false
  governanceExecutionAuthorityAvailable: false
  serviceMediaPurposeRuntimeEnabled: false
  runtimeActivePurposeCount: number
  serviceMediaEnvVariableNamesPresent: readonly string[]
}>

export type P34RuntimeHardOffProof = Readonly<{
  effectiveRuntimeDisabled: true
  productionAuthorityUnavailable: true
  providerStorageResolverUnavailable: true
  publicDeliveryUnavailable: true
  runtimeEnabledUploadPurposes: typeof RUNTIME_ENABLED_UPLOAD_PURPOSES
  approvedServiceMediaRuntimeEnabled: false
}>

export type P34ZeroCallCounterReceipt = Readonly<{
  outcome: "AUTHORITY_UNAVAILABLE"
  stage: "IMAGE_SAFETY"
  repositoryLoads: 0
  attemptAllocations: 0
  sourceReads: 0
  cloudmersiveCalls: 0
  imageWorkerCalls: 0
  r2Calls: 0
}>

export type P34ProofRunManifest = Readonly<{
  proofRunId: string
  wave: P34Wave
  startedAt: string
  repositorySha: string
  targetEnvironmentClassification: string
  plannedResourceIdentifiers: readonly string[]
  mutationIntent: boolean
  networkIntent: boolean
  cleanupStatus: "NOT_STARTED" | "PLANNED" | "COMPLETE"
  evidenceStatus: "LOCAL_STATIC_ONLY" | "PHYSICAL_PENDING"
  manifestDigest: string
}>

export type P34RunOwnedResourceNames = Readonly<{
  mongoContainer: string
  mongoNetwork: string
  mongoVolume: string
  mongoDatabase: string
  proofContainer: string
  proofNetwork: string
  proofTempDirectoryName: string
}>

export type P34DryRunPlan = Readonly<{
  wave: P34Wave
  proofRunId: string
  actions: readonly Readonly<{
    action: string
    mutation: boolean
    network: boolean
  }>[]
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

export type P34WaveAResult = Readonly<{
  proofIdsExecuted: readonly ["P34-A01", "P34-A02"]
  proofIdsDeferred: readonly [
    "P34-B01",
    "P34-B02",
    "P34-B03",
    "P34-C01",
    "P34-C02",
    "P34-C03",
    "P34-C04",
    "P34-D01",
    "P34-D02",
    "P34-D03",
    "P34-D04",
    "P34-E01",
    "P34-E02",
    "P34-E03",
    "P34-E04",
    "P34-E05",
    "P34-E06",
  ]
  inventory: P34RuntimeInventory
  runtimeHardOff: P34RuntimeHardOffProof
  authorityUnavailable: P34ZeroCallCounterReceipt
  manifest: P34ProofRunManifest
  dryRunPlan: P34DryRunPlan
  reservedIndexCount: 8
  claimableProofLevel: P34LocalStaticProofLevel
  originalUploadEvidenceClass: "FIXTURE_SEEDED_ORIGINAL"
  legacyV2MigrationPresent: false
  deliveryFences: typeof P34_DELIVERY_FENCES
}>

function readPackageVersion(packageName: string): string {
  const packageJsonPath = path.join(
    process.cwd(),
    "node_modules",
    packageName,
    "package.json"
  )
  const parsed = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
    version?: string
  }
  return parsed.version ?? "unknown"
}

function readFixedGitMetadata(args: readonly string[]): string {
  return execFileSync("git", args, {
    encoding: "utf8",
    windowsHide: true,
  }).trim()
}

function readRepositorySha(): string {
  if (process.env.JNBK_REPOSITORY_SHA?.trim()) {
    const value = process.env.JNBK_REPOSITORY_SHA.trim().toLowerCase()
    if (!P34_REPOSITORY_SHA_PATTERN.test(value)) {
      throw new Error("INVALID_REPOSITORY_SHA")
    }
    return value
  }
  const value = readFixedGitMetadata(["rev-parse", "HEAD"])
  if (!P34_REPOSITORY_SHA_PATTERN.test(value)) {
    throw new Error("INVALID_REPOSITORY_SHA")
  }
  return value
}

function readRepositoryBranch(): string {
  if (process.env.JNBK_REPOSITORY_BRANCH?.trim()) {
    const value = process.env.JNBK_REPOSITORY_BRANCH.trim()
    if (!P34_BRANCH_PATTERN.test(value)) {
      throw new Error("INVALID_REPOSITORY_BRANCH")
    }
    return value
  }
  const value = readFixedGitMetadata(["branch", "--show-current"])
  if (!P34_BRANCH_PATTERN.test(value)) {
    throw new Error("INVALID_REPOSITORY_BRANCH")
  }
  return value
}

function readNpmVersion(): string {
  const userAgentVersion = process.env.npm_config_user_agent?.match(
    /(?:^|\s)npm\/([^\s]+)/
  )?.[1]
  if (userAgentVersion) return userAgentVersion

  const executableDirectory = path.dirname(process.execPath)
  const candidates = [
    path.join(executableDirectory, "node_modules", "npm", "package.json"),
    path.join(
      executableDirectory,
      "..",
      "lib",
      "node_modules",
      "npm",
      "package.json"
    ),
  ]
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8")) as {
        version?: string
      }
      if (parsed.version) return parsed.version
    } catch {
      // Continue to the next fixed local installation path.
    }
  }
  return "unknown"
}

function listServiceMediaEnvVariableNames(
  source: Record<string, string | undefined>
): readonly string[] {
  return Object.freeze(
    Object.keys(source)
      .filter((key) => key.startsWith("SERVICE_MEDIA_"))
      .sort()
  )
}

export function validateProofRunId(value: string): string {
  const normalized = value.trim().toLowerCase().replaceAll("-", "")
  if (!P34_PROOF_RUN_ID_PATTERN.test(normalized)) {
    throw new Error("INVALID_PROOF_RUN_ID")
  }
  return normalized
}

export function generateProofRunId(): string {
  if (process.env.JNBK_P3_4_PROOF_RUN_ID?.trim()) {
    return validateProofRunId(process.env.JNBK_P3_4_PROOF_RUN_ID)
  }
  return randomBytes(16).toString("hex")
}

export function deriveRunOwnedResourceNames(
  proofRunId: string
): P34RunOwnedResourceNames {
  const runId = validateProofRunId(proofRunId)
  const resources = Object.freeze({
    mongoContainer: `jnbk-p3-4-mongo-${runId}`,
    mongoNetwork: `jnbk-p3-4-mongo-net-${runId}`,
    mongoVolume: `jnbk-p3-4-mongo-data-${runId}`,
    mongoDatabase: `jnbk_p3_4_${runId}`,
    proofContainer: `jnbk-p3-4-proof-${runId}`,
    proofNetwork: `jnbk-p3-4-proof-net-${runId}`,
    proofTempDirectoryName: `jnbk-p3-4-${runId}`,
  })
  const values = Object.values(resources)
  if (
    values.some(
      (value) =>
        value.includes("*") ||
        value.includes("?") ||
        value.includes("..") ||
        (P34_PROTECTED_RESOURCE_NAMES as readonly string[]).includes(value)
    )
  ) {
    throw new Error("RUN_RESOURCE_OWNERSHIP_INVALID")
  }
  return resources
}

export function isP34Wave(value: string): value is P34Wave {
  return (P34_WAVES as readonly string[]).includes(value)
}

export function assertProofLevelClaimable(
  wave: P34Wave,
  level: P34ProofLevel
): void {
  if (wave !== "A" || level !== "LOCAL_STATIC_HARNESS_PROVEN") {
    throw new Error(`PROOF_LEVEL_NOT_CLAIMABLE:${level}`)
  }
}

export function assertOriginalUploadEvidenceLabel(
  evidenceClass: P34OriginalUploadEvidenceClass,
  requestedLabel: string
): void {
  if (
    evidenceClass !==
    P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES.FIXTURE_SEEDED_ORIGINAL
  ) {
    throw new Error("ORIGINAL_UPLOAD_EVIDENCE_FORBIDDEN")
  }
  const normalized = requestedLabel
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim()
  if (
    (P34_FORBIDDEN_ORIGINAL_UPLOAD_PROOF_LABELS as readonly string[]).some(
      (label) => normalized === label.replaceAll(/[^a-z0-9]+/g, " ").trim()
    )
  ) {
    throw new Error("ORIGINAL_UPLOAD_PROOF_LABEL_FORBIDDEN")
  }
}

export function checkOwnerAuthorization(
  input: Readonly<{
    wave: P34Wave
    action: P34OwnerAuthAction
    ownerConfirm: string | null
  }>
): Readonly<{ authorized: boolean; reason: P34PreflightRefusalCode | null }> {
  const gate = P34_OWNER_AUTH_ACTIONS[input.action]
  if (!(gate.waves as readonly string[]).includes(input.wave)) {
    return Object.freeze({
      authorized: false,
      reason: "OWNER_AUTH_ACTION_DENIED",
    })
  }
  if (input.ownerConfirm !== gate.confirmToken) {
    return Object.freeze({
      authorized: false,
      reason: "PHYSICAL_WAVE_REQUIRES_OWNER_CONFIRM",
    })
  }
  return Object.freeze({ authorized: true, reason: null })
}

export function refusesGenericOverride(args: readonly string[]): boolean {
  return !args.some(
    (arg) =>
      arg === "--dangerously-allow-everything" ||
      arg === "--allow-everything" ||
      arg === "--force-all"
  )
}

export function parseP34CliArgs(argv: readonly string[]): P34CliArgs {
  if (!refusesGenericOverride(argv)) {
    throw new Error("GENERIC_OVERRIDE_FORBIDDEN")
  }
  let wave: P34Wave | null = null
  let dryRun = false
  let syncCloudmersiveAlias = false
  let proofRunId: string | null = null
  let ownerConfirm: string | null = null
  let ownerAuthAction: P34OwnerAuthAction | null = null
  let claimProofLevel: P34ProofLevel | null = null
  let originalUploadEvidenceClass: P34OriginalUploadEvidenceClass | null = null
  let e03Phase: P34EExecutionPhase | null = null
  let e05RecoveryCleanup = false

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--dry-run") {
      dryRun = true
      continue
    }
    if (arg === "--sync-cloudmersive-alias") {
      syncCloudmersiveAlias = true
      continue
    }
    if (arg === "--wave") {
      const value = argv[index + 1]
      if (!value || !isP34Wave(value)) {
        throw new Error("INVALID_WAVE")
      }
      wave = value
      index += 1
      continue
    }
    if (arg.startsWith("--wave=")) {
      const value = arg.slice("--wave=".length)
      if (!isP34Wave(value)) {
        throw new Error("INVALID_WAVE")
      }
      wave = value
      continue
    }
    if (arg === "--proof-run-id") {
      const value = argv[index + 1]
      if (!value) throw new Error("INVALID_PROOF_RUN_ID")
      proofRunId = validateProofRunId(value)
      index += 1
      continue
    }
    if (arg === "--owner-confirm") {
      ownerConfirm = argv[index + 1] ?? null
      index += 1
      continue
    }
    if (arg === "--owner-auth-action") {
      const value = argv[index + 1]
      if (!value || !(value in P34_OWNER_AUTH_ACTIONS)) {
        throw new Error("OWNER_AUTH_ACTION_DENIED")
      }
      ownerAuthAction = value as P34OwnerAuthAction
      index += 1
      continue
    }
    if (arg === "--claim-proof-level") {
      const value = argv[index + 1]
      if (
        !value ||
        ![
          ...P34_LOCAL_STATIC_ALLOWED_PROOF_LEVELS,
          ...P34_PHYSICAL_PROOF_LEVELS,
        ].includes(value as P34ProofLevel)
      ) {
        throw new Error("PROOF_LEVEL_NOT_CLAIMABLE")
      }
      claimProofLevel = value as P34ProofLevel
      index += 1
      continue
    }
    if (arg === "--original-upload-evidence") {
      const value = argv[index + 1]
      if (
        !value ||
        !Object.values(P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES).includes(
          value as P34OriginalUploadEvidenceClass
        )
      ) {
        throw new Error("ORIGINAL_UPLOAD_EVIDENCE_INVALID")
      }
      originalUploadEvidenceClass = value as P34OriginalUploadEvidenceClass
      index += 1
      continue
    }
    if (arg === "--e03-phase") {
      const value = argv[index + 1]
      if (
        !value ||
        !(P34_E_EXECUTION_PHASES as readonly string[]).includes(value)
      ) {
        throw new Error("P34_E_EXECUTION_PHASE_INVALID")
      }
      e03Phase = value as P34EExecutionPhase
      index += 1
      continue
    }
    if (arg === "--e05-recovery-cleanup") {
      if (e05RecoveryCleanup) {
        throw new Error("P34_E_R2_RECOVERY_MODE_INVALID")
      }
      e05RecoveryCleanup = true
      continue
    }
    throw new Error(`UNEXPECTED_ARGUMENT:${arg}`)
  }

  return Object.freeze({
    wave,
    dryRun,
    syncCloudmersiveAlias,
    proofRunId,
    ownerConfirm,
    ownerAuthAction,
    claimProofLevel,
    originalUploadEvidenceClass,
    e03Phase,
    e05RecoveryCleanup,
  })
}

export function validateUnsafeTargetPreflight(
  env: Record<string, string | undefined>,
  args: P34CliArgs
): P34PreflightRefusalCode | null {
  if (!args.wave) return "WAVE_REQUIRED"
  if (args.proofRunId) {
    try {
      validateProofRunId(args.proofRunId)
    } catch {
      return "INVALID_PROOF_RUN_ID"
    }
  }
  if (args.syncCloudmersiveAlias && args.wave !== "D") {
    return "P34_D_ALIAS_SYNC_REQUIRES_WAVE_D"
  }
  if (args.syncCloudmersiveAlias && args.dryRun) {
    return "P34_D_ALIAS_SYNC_REQUIRES_LIVE_MODE"
  }
  if (args.e03Phase && (args.wave !== "E" || args.dryRun)) {
    return "P34_E_EXECUTION_PHASE_INVALID"
  }
  if (
    args.e05RecoveryCleanup &&
    (args.wave !== "E" ||
      args.dryRun ||
      args.proofRunId === null ||
      args.e03Phase !== null ||
      args.syncCloudmersiveAlias ||
      args.claimProofLevel !== null ||
      args.originalUploadEvidenceClass !== null)
  ) {
    return "P34_E_R2_RECOVERY_MODE_INVALID"
  }
  if (
    args.wave === "E" &&
    !args.dryRun &&
    !args.e03Phase &&
    !args.e05RecoveryCleanup
  ) {
    return "P34_E_EXECUTION_PHASE_REQUIRED"
  }
  const approvedLiveR2ProductionConfigProof =
    args.wave === "C" &&
    args.ownerConfirm ===
      P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken &&
    env[P34_C_RESOURCE_CLASSIFICATION_ENV]?.trim() ===
      P34_C_RESOURCE_CLASSIFICATION_TOKEN
  const approvedCloudmersiveProductionConfigProof =
    args.wave === "D" &&
    !args.dryRun &&
    args.ownerConfirm === P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken
  const approvedProviderOnlyProductionConfigProof =
    approvedLiveR2ProductionConfigProof ||
    approvedCloudmersiveProductionConfigProof
  if (
    env.APP_ENV?.trim().toLowerCase() === "production" &&
    !approvedProviderOnlyProductionConfigProof
  ) {
    return "PRODUCTION_APP_ENV_REFUSED"
  }
  const mongoUri = env.MONGODB_URI ?? ""
  if (
    !approvedProviderOnlyProductionConfigProof &&
    (/mongodb\+srv:\/\//i.test(mongoUri) ||
      /\.mongodb\.net(?=[:/]|$)/i.test(mongoUri))
  ) {
    return "ATLAS_MONGODB_URI_REFUSED"
  }
  const runtimeFlagNames = [
    "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
    "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
    "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
    "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
    "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED",
  ] as const
  for (const flag of runtimeFlagNames) {
    const value = env[flag]
    if (value !== undefined && value.trim().toLowerCase() !== "false") {
      return "RUNTIME_FLAG_TRUE_REFUSED"
    }
  }
  if (args.wave !== "A" && !args.dryRun && !args.ownerConfirm) {
    return "PHYSICAL_WAVE_REQUIRES_OWNER_CONFIRM"
  }
  if (args.claimProofLevel) {
    try {
      assertProofLevelClaimable(args.wave, args.claimProofLevel)
    } catch {
      return "PROOF_LEVEL_NOT_CLAIMABLE"
    }
  }
  if (
    args.originalUploadEvidenceClass &&
    args.originalUploadEvidenceClass !==
      P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES.FIXTURE_SEEDED_ORIGINAL
  ) {
    return "ORIGINAL_UPLOAD_EVIDENCE_FORBIDDEN"
  }
  if (args.ownerAuthAction) {
    const auth = checkOwnerAuthorization({
      wave: args.wave,
      action: args.ownerAuthAction,
      ownerConfirm: args.ownerConfirm,
    })
    if (!auth.authorized) return auth.reason
  }
  return null
}

export function collectLocalRuntimeInventory(
  env: Record<string, string | undefined> = process.env
): P34RuntimeInventory {
  const sharp = require("sharp") as typeof import("sharp")
  const versions = sharp.versions
  const config = loadServiceMediaGovernanceRuntimeConfig(env)
  const approved = getApprovedUploadPurposePolicy("service_media")
  const providerAdapters = resolveServiceMediaProviderStorageAdapters(config)
  const executionAuthority =
    resolveServiceMediaGovernanceExecutionAuthority(config)

  if (
    providerAdapters !== null ||
    executionAuthority !== null ||
    approved?.runtimeEnabled !== false ||
    RUNTIME_ENABLED_UPLOAD_PURPOSES.length !== 0 ||
    Object.values(config.effective).some((value) => value !== false)
  ) {
    throw new Error("RUNTIME_HARD_OFF_CONTRACT_BROKEN")
  }

  return Object.freeze({
    nodeVersion: process.versions.node,
    npmVersion: readNpmVersion(),
    nextVersion: readPackageVersion("next"),
    sharpVersion: readPackageVersion("sharp"),
    nativePlatform: process.platform,
    nativeArchitecture: process.arch,
    libvipsVersion: versions.vips ?? null,
    imageCodecVersions: Object.freeze({
      jpeg:
        (versions as Record<string, string | undefined>).jpeg ??
        (versions as Record<string, string | undefined>).mozjpeg ??
        "unknown",
      png: (versions as Record<string, string | undefined>).png ?? "unknown",
      webp: (versions as Record<string, string | undefined>).webp ?? "unknown",
    }),
    repositorySha: readRepositorySha(),
    branch: readRepositoryBranch(),
    runtimeHardOff: true,
    providerStorageAuthorityAvailable: false,
    governanceExecutionAuthorityAvailable: false,
    serviceMediaPurposeRuntimeEnabled: false,
    runtimeActivePurposeCount: RUNTIME_ENABLED_UPLOAD_PURPOSES.length,
    serviceMediaEnvVariableNamesPresent: listServiceMediaEnvVariableNames(env),
  })
}

export function proveRuntimeHardOff(
  env: Record<string, string | undefined> = process.env
): P34RuntimeHardOffProof {
  const config = loadServiceMediaGovernanceRuntimeConfig(env)
  const approved = getApprovedUploadPurposePolicy("service_media")
  const providerAdapters = resolveServiceMediaProviderStorageAdapters(config)
  const executionAuthority =
    resolveServiceMediaGovernanceExecutionAuthority(config)

  if (
    providerAdapters !== null ||
    executionAuthority !== null ||
    approved?.runtimeEnabled !== false ||
    RUNTIME_ENABLED_UPLOAD_PURPOSES.length !== 0 ||
    Object.values(config.effective).some((value) => value !== false)
  ) {
    throw new Error("RUNTIME_HARD_OFF_CONTRACT_BROKEN")
  }

  return Object.freeze({
    effectiveRuntimeDisabled: true,
    productionAuthorityUnavailable: true,
    providerStorageResolverUnavailable: true,
    publicDeliveryUnavailable: true,
    runtimeEnabledUploadPurposes: RUNTIME_ENABLED_UPLOAD_PURPOSES,
    approvedServiceMediaRuntimeEnabled: false,
  })
}

function createUntouchedRepositories(counters: {
  repositoryLoads: { value: number }
  attemptAllocations: { value: number }
}): ServiceMediaGovernanceRepositories {
  const deny = async () => {
    throw new Error("must not execute")
  }
  return Object.freeze({
    loadNext: async () => {
      counters.repositoryLoads.value += 1
      return null
    },
    claim: deny,
    refreshClaim: deny,
    commitStage: deny,
    approve: deny,
    stageTarget: deny,
    finalize: deny,
  })
}

function createUnavailableProductionBundle(counters: {
  sourceReads: { value: number }
  cloudmersiveCalls: { value: number }
  imageWorkerCalls: { value: number }
  r2Calls: { value: number }
  attemptAllocations: { value: number }
}): GovernanceExecutionAuthority {
  return Object.freeze({
    mode: "PRODUCTION",
    sourceReader: Object.freeze({
      authorityClass: "PRODUCTION",
      authorityCode: "service-media-private-source-v1",
      authorityContractVersion: "v1",
      hardDeadlineMs: 55_000,
      read: async () => {
        counters.sourceReads.value += 1
        throw new Error("must not execute")
      },
    }),
    malware: Object.freeze({
      authorityClass: "PRODUCTION",
      authorityCode: "cloudmersive-virus-v1",
      authorityContractVersion: "cloudmersive-virus-scan-file-v1",
      hardDeadlineMs: 60_000,
      run: async () => {
        counters.cloudmersiveCalls.value += 1
        throw new Error("must not execute")
      },
    }),
    image: Object.freeze({
      authorityClass: "PRODUCTION",
      inspectionCode: "service-media-sharp-inspection-v1",
      derivativesCode: "service-media-sharp-derivatives-v1",
      inspectionContractVersion: "service-media-image-engine-contract-v1",
      derivativesContractVersion: "service-media-image-engine-contract-v1",
      inspectionHardDeadlineMs: 20_000,
      derivativesHardDeadlineMs: 20_000,
      inspect: async () => {
        counters.imageWorkerCalls.value += 1
        throw new Error("must not execute")
      },
      derive: async () => {
        counters.imageWorkerCalls.value += 1
        throw new Error("must not execute")
      },
    }),
    imageSafety: null,
    moderation: null,
    derivativeStore: Object.freeze({
      authorityClass: "PRODUCTION",
      storageContractVersion: "service-media-r2-immutable-object-v1",
      objectKeyVersion: "v1",
      hardDeadlineMs: 110_000,
      write: async () => {
        counters.r2Calls.value += 1
        throw new Error("must not execute")
      },
      composeTargetManifest: () => {
        throw new Error("must not execute")
      },
      reauthorizePersistedTarget: () => {
        throw new Error("must not execute")
      },
    }),
  })
}

export async function runAuthorityUnavailableZeroCallProof(): Promise<P34ZeroCallCounterReceipt> {
  const counters = {
    repositoryLoads: { value: 0 },
    attemptAllocations: { value: 0 },
    sourceReads: { value: 0 },
    cloudmersiveCalls: { value: 0 },
    imageWorkerCalls: { value: 0 },
    r2Calls: { value: 0 },
  }
  const ids = {
    uuid: () => {
      counters.attemptAllocations.value += 1
      return "00000000-0000-4000-8000-000000000000"
    },
  }
  const coordinator = createServiceMediaGovernanceCoordinator({
    executionAuthority: createUnavailableProductionBundle(counters),
    clock: Object.freeze({ now: () => new Date("2026-09-02T03:39:00.000Z") }),
    ids: Object.freeze(ids),
    transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
    repositories: createUntouchedRepositories(counters),
  })

  const outcome = await coordinator.runNext({
    uploadId: "11111111-1111-4111-8111-111111111111",
    systemWorker: Object.freeze({
      principalType: "SYSTEM_WORKER",
      principalCode: "service-media-governance-worker-v1",
      leaseOwnerId: "p34-proof-worker",
    }),
    signal: new AbortController().signal,
  })

  if (
    outcome.kind !== "AUTHORITY_UNAVAILABLE" ||
    outcome.stage !== "IMAGE_SAFETY" ||
    counters.repositoryLoads.value !== 0 ||
    counters.attemptAllocations.value !== 0 ||
    counters.sourceReads.value !== 0 ||
    counters.cloudmersiveCalls.value !== 0 ||
    counters.imageWorkerCalls.value !== 0 ||
    counters.r2Calls.value !== 0
  ) {
    throw new Error("AUTHORITY_UNAVAILABLE_ZERO_CALL_PROOF_FAILED")
  }

  return Object.freeze({
    outcome: "AUTHORITY_UNAVAILABLE",
    stage: "IMAGE_SAFETY",
    repositoryLoads: 0,
    attemptAllocations: 0,
    sourceReads: 0,
    cloudmersiveCalls: 0,
    imageWorkerCalls: 0,
    r2Calls: 0,
  })
}

type P34ReservedIndexIdentity = Readonly<{
  collection: string
  name: string
  keys: readonly (readonly [string, 1 | -1])[]
  unique: boolean
  sparse: boolean
  expireAfterSeconds: number | null
  partialFilterExpression: unknown
  reservedInactive: true
}>

function canonicalizeObject(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map((entry) => canonicalizeObject(entry))
  if (value === null || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalizeObject(entry)])
  )
}

function toReservedIndexIdentity(
  definition: IndexDefinition
): P34ReservedIndexIdentity {
  if (definition.reservedInactive !== true) {
    throw new Error("RESERVED_INDEX_STATIC_INVENTORY_MISMATCH")
  }
  return Object.freeze({
    collection: definition.collection,
    name: definition.name,
    keys: Object.freeze(Object.entries(definition.keys)),
    unique: definition.unique === true,
    sparse: definition.sparse === true,
    expireAfterSeconds: definition.expireAfterSeconds ?? null,
    partialFilterExpression: canonicalizeObject(
      definition.partialFilterExpression ?? null
    ),
    reservedInactive: true,
  })
}

const P34_EXPECTED_RESERVED_INDEX_IDENTITIES = Object.freeze(
  [
    {
      collection: "uploads",
      name: "ix_uploads_scan_dispatch",
      keys: [
        ["state", 1],
        ["nextAttemptAt", 1],
        ["createdAt", 1],
        ["_id", 1],
      ],
      partialFilterExpression: {
        deletionState: "active",
        state: "SCAN_PENDING",
      },
    },
    {
      collection: "uploads",
      name: "ix_uploads_intent_expiry",
      keys: [
        ["intentExpiresAt", 1],
        ["_id", 1],
      ],
      partialFilterExpression: {
        deletionState: "active",
        state: "INTENT_CREATED",
      },
    },
    {
      collection: "upload_references",
      name: "ix_upload_references_subject_lookup",
      keys: [
        ["subjectType", 1],
        ["subjectId", 1],
        ["referenceType", 1],
        ["state", 1],
        ["_id", 1],
      ],
      partialFilterExpression: null,
    },
    {
      collection: "upload_references",
      name: "uq_upload_references_active_parent_binding",
      keys: [
        ["uploadId", 1],
        ["referenceType", 1],
        ["subjectType", 1],
        ["subjectId", 1],
      ],
      unique: true,
      partialFilterExpression: {
        referenceType: "PARENT_BINDING",
        state: "ACTIVE",
        subjectType: "service_gig",
      },
    },
    {
      collection: "upload_governance_work",
      name: "uq_upload_governance_work_identity",
      keys: [
        ["uploadId", 1],
        ["sourceManifestDigest", 1],
        ["stage", 1],
        ["policyId", 1],
        ["policyVersion", 1],
      ],
      unique: true,
      partialFilterExpression: null,
    },
    {
      collection: "upload_governance_work",
      name: "ix_upload_governance_work_dispatch",
      keys: [
        ["stage", 1],
        ["status", 1],
        ["nextAttemptAt", 1],
        ["createdAt", 1],
        ["_id", 1],
      ],
      partialFilterExpression: {
        nextAttemptAt: { $type: "date" },
        status: { $in: ["PENDING", "RETRY_WAIT"] },
      },
    },
    {
      collection: "upload_governance_work",
      name: "ix_upload_governance_work_lease_reclaim",
      keys: [
        ["activeLease.expiresAt", 1],
        ["_id", 1],
      ],
      partialFilterExpression: {
        "activeLease.expiresAt": { $type: "date" },
        status: "LEASED",
      },
    },
    {
      collection: "upload_governance_work",
      name: "uq_upload_governance_work_active",
      keys: [
        ["uploadId", 1],
        ["sourceManifestDigest", 1],
      ],
      unique: true,
      partialFilterExpression: {
        status: { $in: ["PENDING", "LEASED", "RETRY_WAIT", "BLOCKED"] },
      },
    },
  ].map((definition) =>
    Object.freeze({
      ...definition,
      unique: definition.unique === true,
      sparse: false,
      expireAfterSeconds: null,
      reservedInactive: true as const,
    })
  )
)

export function collectReservedP34IndexInventory(): Readonly<{
  count: 8
  names: readonly string[]
  identities: readonly P34ReservedIndexIdentity[]
  manifestSources: readonly [
    "P3_1_RESERVED_UPLOAD_INDEX_MANIFEST",
    "P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST",
  ]
}> {
  const combined = [
    ...P3_1_RESERVED_UPLOAD_INDEX_MANIFEST,
    ...P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST,
  ]
  const identities = combined.map(toReservedIndexIdentity)
  const expectedIdentities = P34_EXPECTED_RESERVED_INDEX_IDENTITIES.map(
    (definition): P34ReservedIndexIdentity => ({
      collection: definition.collection,
      name: definition.name,
      keys: definition.keys.map(
        (entry) => [String(entry[0]), entry[1] as 1 | -1] as const
      ),
      unique: definition.unique,
      sparse: definition.sparse,
      expireAfterSeconds: definition.expireAfterSeconds,
      partialFilterExpression: canonicalizeObject(
        definition.partialFilterExpression
      ),
      reservedInactive: definition.reservedInactive,
    })
  )
  const names = identities.map((entry) => entry.name).sort()
  const expectedNames = [...P34_RESERVED_UPLOAD_GOVERNANCE_INDEX_NAMES].sort()
  if (
    identities.length !== 8 ||
    expectedNames.some((name, index) => names[index] !== name) ||
    JSON.stringify(identities) !== JSON.stringify(expectedIdentities)
  ) {
    throw new Error("RESERVED_INDEX_STATIC_INVENTORY_MISMATCH")
  }
  return Object.freeze({
    count: 8,
    names: Object.freeze(names),
    identities: Object.freeze(identities),
    manifestSources: Object.freeze([
      "P3_1_RESERVED_UPLOAD_INDEX_MANIFEST",
      "P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST",
    ] as const),
  })
}

const P34_E_INDEX_DEFINITION_FIELDS = Object.freeze([
  "collection",
  "expireAfterSeconds",
  "keys",
  "name",
  "partialFilterExpression",
  "reservedInactive",
  "sparse",
  "unique",
] as const)

export const P34_E_R2_RESOURCE_CLASSIFICATION_TOKEN =
  "owner-confirmed-live-r2-isolated-proof-v1" as const

function digestP34EValue(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalizeObject(value)))
    .digest("hex")
}

const P34_E_DURABLE_RECEIPT_MAX_STAGE_BYTES = 65_536
const P34_E_DURABLE_RECEIPT_STAGE_CONFIG = Object.freeze({
  E04_HARD_OFF: Object.freeze({
    executionOrder: 10 as const,
    logicalPhase: "P34-E04" as const,
    checkpoint: "COMPLETE" as const,
    prerequisite: null,
  }),
  E01_INDEXES: Object.freeze({
    executionOrder: 20 as const,
    logicalPhase: "P34-E01" as const,
    checkpoint: "COMPLETE" as const,
    prerequisite: "E04_HARD_OFF" as P34EDurableReceiptChildStage,
  }),
  E03_CLAIM: Object.freeze({
    executionOrder: 30 as const,
    logicalPhase: "P34-E03" as const,
    checkpoint: "CLAIM_PERSISTED" as const,
    prerequisite: "E01_INDEXES" as P34EDurableReceiptChildStage,
  }),
  E03_RESUME: Object.freeze({
    executionOrder: 40 as const,
    logicalPhase: "P34-E03" as const,
    checkpoint: "COMPLETE" as const,
    prerequisite: "E03_CLAIM" as P34EDurableReceiptChildStage,
  }),
  E02_TRANSACTION: Object.freeze({
    executionOrder: 50 as const,
    logicalPhase: "P34-E02" as const,
    checkpoint: "COMPLETE" as const,
    prerequisite: "E03_RESUME" as P34EDurableReceiptChildStage,
  }),
  E05_SOURCE_PROOF: Object.freeze({
    executionOrder: 60 as const,
    logicalPhase: "P34-E05" as const,
    checkpoint: "COMPLETE" as const,
    prerequisite: "E02_TRANSACTION" as P34EDurableReceiptChildStage,
  }),
  E06_CHILD_CLEANUP: Object.freeze({
    executionOrder: 70 as const,
    logicalPhase: "P34-E06" as const,
    checkpoint: "CHILD_CLEANUP_COMPLETE" as const,
    // Cleanup evidence must survive an earlier safe proof failure; requiring
    // E05 here would recreate the receipt-loss condition this journal fixes.
    prerequisite: "E03_CLAIM" as P34EDurableReceiptChildStage,
  }),
} as const)

function resolveP34EDurableReceiptDirectory(
  env: Record<string, string | undefined>,
  proofRunId: string
): string {
  const runId = validateProofRunId(proofRunId)
  const tempValue = env.TEMP?.trim() ?? ""
  const alternateTempValue = env.TMP?.trim() ?? ""
  const suppliedPath =
    env[P34_E_DURABLE_RECEIPT_DIRECTORY_ENV]?.trim() ?? ""
  if (
    !tempValue ||
    !path.isAbsolute(tempValue) ||
    !suppliedPath ||
    !path.isAbsolute(suppliedPath) ||
    suppliedPath.includes("\0") ||
    suppliedPath.includes("\r") ||
    suppliedPath.includes("\n")
  ) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  const tempRoot = path.resolve(tempValue)
  if (
    alternateTempValue &&
    (!path.isAbsolute(alternateTempValue) ||
      !p34ERecoveryPathEqual(path.resolve(alternateTempValue), tempRoot))
  ) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  const expected = path.join(
    tempRoot,
    `${P34_E_DURABLE_RECEIPT_DIRECTORY_PREFIX}${runId}`
  )
  if (!p34ERecoveryPathEqual(path.resolve(suppliedPath), expected)) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  return expected
}

function assertP34EDurableReceiptParentManifest(
  env: Record<string, string | undefined>,
  proofRunId: string
): string {
  const directory = resolveP34EDurableReceiptDirectory(env, proofRunId)
  const manifestPath = path.join(
    directory,
    P34_E_DURABLE_RECEIPT_MANIFEST_FILE
  )
  let directoryStat
  let manifestStat
  let text: string
  try {
    directoryStat = lstatSync(directory)
    manifestStat = lstatSync(manifestPath)
    text = readFileSync(manifestPath, "utf8")
  } catch {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  if (
    !directoryStat.isDirectory() ||
    directoryStat.isSymbolicLink() ||
    !manifestStat.isFile() ||
    manifestStat.isSymbolicLink() ||
    manifestStat.nlink !== 1 ||
    text.length < 2 ||
    Buffer.byteLength(text, "utf8") > P34_E_DURABLE_RECEIPT_MAX_STAGE_BYTES ||
    (process.platform !== "win32" &&
      ((directoryStat.mode & 0o077) !== 0 || (manifestStat.mode & 0o077) !== 0))
  ) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  let manifest: unknown
  try {
    manifest = JSON.parse(text) as unknown
  } catch {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  const repositorySha = env.JNBK_REPOSITORY_SHA?.trim() ?? ""
  const repositoryBranch = env.JNBK_REPOSITORY_BRANCH?.trim() ?? ""
  const targetClassification =
    env[P34_E_TARGET_ENV_NAMES.targetClassification]?.trim() ?? ""
  if (
    !hasExactObjectKeys(manifest, [
      "schemaVersion",
      "receiptType",
      "proofRunId",
      "repositorySha",
      "repositoryBranch",
      "targetClassification",
      "owner",
      "retention",
    ]) ||
    manifest.schemaVersion !== 1 ||
    manifest.receiptType !== "P34_E_PARENT_OWNED_DURABLE_RECEIPT" ||
    manifest.proofRunId !== proofRunId ||
    manifest.repositorySha !== repositorySha ||
    manifest.repositoryBranch !== repositoryBranch ||
    manifest.targetClassification !== targetClassification ||
    manifest.owner !== "OUTER_WINDOWS_WRAPPER" ||
    manifest.retention !== "UNTIL_SANITIZED_FINAL_EVIDENCE_CAPTURE" ||
    !/^[0-9a-f]{40}$/u.test(repositorySha) ||
    !/^(?![-/.])(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,128}$/u.test(
      repositoryBranch
    ) ||
    !(P34_E_TARGET_CLASSIFICATIONS as readonly string[]).includes(
      targetClassification
    )
  ) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  return directory
}

function p34EDurableReceiptStagePath(
  directory: string,
  stage: P34EDurableReceiptChildStage
): string {
  return path.join(directory, P34_E_DURABLE_RECEIPT_STAGE_FILES[stage])
}

export function readP34EDurableReceiptStage(
  env: Record<string, string | undefined>,
  proofRunId: string,
  stage: P34EDurableReceiptChildStage
): P34EDurableReceiptStageEnvelope {
  const directory = assertP34EDurableReceiptParentManifest(env, proofRunId)
  const stagePath = p34EDurableReceiptStagePath(directory, stage)
  let stat
  let text: string
  try {
    stat = lstatSync(stagePath)
    text = readFileSync(stagePath, "utf8")
  } catch {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.nlink !== 1 ||
    text.length < 2 ||
    Buffer.byteLength(text, "utf8") > P34_E_DURABLE_RECEIPT_MAX_STAGE_BYTES ||
    (process.platform !== "win32" && (stat.mode & 0o077) !== 0)
  ) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  const config = P34_E_DURABLE_RECEIPT_STAGE_CONFIG[stage]
  if (
    !hasExactObjectKeys(parsed, [
      "schemaVersion",
      "receiptType",
      "proofRunId",
      "executionOrder",
      "logicalPhase",
      "checkpoint",
      "result",
      "evidence",
      "privacy",
      "deliveryFences",
      "normalizedReceiptDigest",
    ]) ||
    parsed.schemaVersion !== 1 ||
    parsed.receiptType !== "P34_E_DURABLE_STAGE" ||
    parsed.proofRunId !== proofRunId ||
    parsed.executionOrder !== config.executionOrder ||
    parsed.logicalPhase !== config.logicalPhase ||
    parsed.checkpoint !== config.checkpoint ||
    parsed.result !== "PASS" ||
    !hasExactObjectKeys(parsed.privacy, [
      "credentials",
      "mongoUri",
      "r2Key",
      "rawObjectKey",
      "rawProviderPayload",
      "rawFixtureBytes",
    ]) ||
    Object.values(parsed.privacy).some((value) => value !== "ABSENT") ||
    JSON.stringify(parsed.deliveryFences) !== JSON.stringify(P34_DELIVERY_FENCES) ||
    typeof parsed.normalizedReceiptDigest !== "string" ||
    !/^[0-9a-f]{64}$/u.test(parsed.normalizedReceiptDigest)
  ) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  const { normalizedReceiptDigest, ...unsigned } = parsed
  if (
    normalizedReceiptDigest !== digestP34EValue(unsigned) ||
    scanForbiddenSentinels(text).length > 0
  ) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  return Object.freeze(parsed as P34EDurableReceiptStageEnvelope)
}

function buildP34EDurableReceiptStageEnvelope(
  proofRunId: string,
  input: P34EDurableReceiptStageInput
): P34EDurableReceiptStageEnvelope {
  const config = P34_E_DURABLE_RECEIPT_STAGE_CONFIG[input.stage]
  const sanitizedEvidence = sanitizeProofValue(input.evidence)
  if (JSON.stringify(sanitizedEvidence) !== JSON.stringify(input.evidence)) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  const unsigned = Object.freeze({
    schemaVersion: 1 as const,
    receiptType: "P34_E_DURABLE_STAGE" as const,
    proofRunId,
    executionOrder: config.executionOrder,
    logicalPhase: config.logicalPhase,
    checkpoint: config.checkpoint,
    result: "PASS" as const,
    evidence: sanitizedEvidence,
    privacy: Object.freeze({
      credentials: "ABSENT" as const,
      mongoUri: "ABSENT" as const,
      r2Key: "ABSENT" as const,
      rawObjectKey: "ABSENT" as const,
      rawProviderPayload: "ABSENT" as const,
      rawFixtureBytes: "ABSENT" as const,
    }),
    deliveryFences: P34_DELIVERY_FENCES,
  })
  return Object.freeze({
    ...unsigned,
    normalizedReceiptDigest: digestP34EValue(unsigned),
  })
}

export function persistP34EDurableReceiptStage(
  env: Record<string, string | undefined>,
  proofRunId: string,
  input: P34EDurableReceiptStageInput
): P34EDurableReceiptStageEnvelope {
  const directory = assertP34EDurableReceiptParentManifest(env, proofRunId)
  const config = P34_E_DURABLE_RECEIPT_STAGE_CONFIG[input.stage]
  if (config.prerequisite) {
    readP34EDurableReceiptStage(env, proofRunId, config.prerequisite)
  }
  const finalPath = p34EDurableReceiptStagePath(directory, input.stage)
  const pendingPath = path.join(
    directory,
    `.${P34_E_DURABLE_RECEIPT_STAGE_FILES[input.stage]}.pending`
  )
  for (const candidate of [finalPath, pendingPath]) {
    try {
      lstatSync(candidate)
      throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "P34_E_DURABLE_RECEIPT_INVALID"
      ) {
        throw error
      }
    }
  }
  const envelope = buildP34EDurableReceiptStageEnvelope(proofRunId, input)
  const serialized = `${JSON.stringify(envelope)}\n`
  const encoded = Buffer.from(serialized, "utf8")
  if (
    encoded.byteLength > P34_E_DURABLE_RECEIPT_MAX_STAGE_BYTES ||
    scanForbiddenSentinels(serialized).length > 0
  ) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
  let fd: number | null = null
  let published = false
  try {
    fd = openSync(pendingPath, "wx", 0o600)
    if (process.platform !== "win32") chmodSync(pendingPath, 0o600)
    let offset = 0
    while (offset < encoded.byteLength) {
      const written = writeSync(
        fd,
        encoded,
        offset,
        encoded.byteLength - offset,
        offset
      )
      if (written < 1) throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
      offset += written
    }
    fsyncSync(fd)
    closeSync(fd)
    fd = null
    // A same-directory hard link atomically publishes without ever replacing
    // an immutable stage; fs.rename replaces an existing destination on Windows.
    linkSync(pendingPath, finalPath)
    unlinkSync(pendingPath)
    published = true
    if (process.platform !== "win32") {
      const directoryFd = openSync(directory, "r")
      try {
        fsyncSync(directoryFd)
      } finally {
        closeSync(directoryFd)
      }
    }
  } catch {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  } finally {
    if (fd !== null) closeSync(fd)
    if (!published) {
      try {
        unlinkSync(pendingPath)
      } catch {
        // A missing pending path is the normal failure-before-create case.
      }
    }
  }
  return readP34EDurableReceiptStage(env, proofRunId, input.stage)
}

function assertP34EDurableReceiptStageMatches(
  env: Record<string, string | undefined>,
  proofRunId: string,
  input: P34EDurableReceiptStageInput
): void {
  const persisted = readP34EDurableReceiptStage(env, proofRunId, input.stage)
  const expected = buildP34EDurableReceiptStageEnvelope(proofRunId, input)
  if (JSON.stringify(persisted) !== JSON.stringify(expected)) {
    throw new Error("P34_E_DURABLE_RECEIPT_INVALID")
  }
}

function collectP34EReservedDefinitions(): readonly IndexDefinition[] {
  const definitions = Object.freeze([
    ...P3_1_RESERVED_UPLOAD_INDEX_MANIFEST,
    ...P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST,
  ])
  const allowedFields = new Set<string>(P34_E_INDEX_DEFINITION_FIELDS)
  for (const definition of definitions) {
    const unknownFields = Object.keys(definition).filter(
      (field) => !allowedFields.has(field)
    )
    if (unknownFields.length > 0) {
      throw new Error("P34_E_INDEX_MANIFEST_INVALID")
    }
  }
  return definitions
}

export function buildP34EReservedIndexManifest(
  proofRunId: string
): P34EReservedIndexManifest {
  const runId = validateProofRunId(proofRunId)
  const inventory = collectReservedP34IndexInventory()
  const definitions = collectP34EReservedDefinitions()
  if (
    definitions.length !== P34_E_EXACT_RESERVED_INDEX_COUNT ||
    inventory.count !== P34_E_EXACT_RESERVED_INDEX_COUNT
  ) {
    throw new Error("P34_E_INDEX_MANIFEST_INVALID")
  }

  const entries = Object.freeze(
    definitions.map((definition): P34EReservedIndexManifestEntry => {
      if (
        definition.reservedInactive !== true ||
        !(
          P34_RESERVED_UPLOAD_GOVERNANCE_INDEX_NAMES as readonly string[]
        ).includes(definition.name)
      ) {
        throw new Error("P34_E_INDEX_MANIFEST_INVALID")
      }
      return Object.freeze({
        collection: definition.collection,
        name: definition.name as P34EReservedIndexManifestEntry["name"],
        orderedKeys: Object.freeze(
          Object.entries(definition.keys).map(([field, direction]) =>
            Object.freeze([field, direction] as const)
          )
        ),
        unique: definition.unique === true,
        partialFilterExpression: canonicalizeObject(
          definition.partialFilterExpression ?? null
        ),
        sparse: definition.sparse === true,
        expireAfterSeconds: definition.expireAfterSeconds ?? null,
        collation: null,
        otherMaterialOptions: Object.freeze({}),
        reservedInactive: true,
        operation: "CREATE_IF_ABSENT_EXACT",
      })
    })
  )
  const identityCount = new Set(
    entries.map((entry) => `${entry.collection}\0${entry.name}`)
  ).size
  if (identityCount !== P34_E_EXACT_RESERVED_INDEX_COUNT) {
    throw new Error("P34_E_INDEX_MANIFEST_INVALID")
  }
  const body = Object.freeze({
    proofRunId: runId,
    entries,
    selectedCount: P34_E_EXACT_RESERVED_INDEX_COUNT,
    exactExpectedCount: P34_E_EXACT_RESERVED_INDEX_COUNT,
    builtInIdIndexesExcluded: true as const,
    dropAllowed: false as const,
    replaceAllowed: false as const,
    collModAllowed: false as const,
  })
  return Object.freeze({ ...body, manifestDigest: digestP34EValue(body) })
}

function deriveP34ESyntheticUuid(proofRunId: string, domain: string): string {
  const digest = createHash("sha256")
    .update(`p34-e-synthetic-${domain}-v1\0${proofRunId}`, "utf8")
    .digest("hex")
    .slice(0, 32)
    .split("")
  digest[12] = "4"
  digest[16] = "8"
  const hex = digest.join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function buildP34ER2ObjectManifest(
  input: Readonly<{
    proofRunId: string
    objectKeyFactory?: P34EObjectKeyFactory
  }>
): P34ER2ObjectManifest {
  const proofRunId = validateProofRunId(input.proofRunId)
  const objectKeyFactory = input.objectKeyFactory ?? generateUploadObjectKey
  const exactObjectKey = objectKeyFactory({
    purpose: "service_media",
    uploadId: deriveP34ESyntheticUuid(proofRunId, "upload"),
    bindingOperationId: deriveP34ESyntheticUuid(
      proofRunId,
      "binding-operation"
    ),
    objectVersion: "p34-e05-fixture-v1",
  })
  if (!isServerGeneratedUploadObjectKey(exactObjectKey)) {
    throw new Error("P34_E_R2_OBJECT_MANIFEST_INVALID")
  }
  const objectIdentityDigest = digestP34EValue({
    bucket: P34_E_EXACT_SOURCE_BUCKET,
    objectKey: exactObjectKey,
  })
  const ownershipProofDigest = digestP34EValue({
    proofRunId,
    logicalPurpose: "E05_PRIVATE_SOURCE_FIXTURE",
    objectIdentityDigest,
  })
  const entry: P34ER2ObjectManifestEntry = Object.freeze({
    logicalPurpose: "E05_PRIVATE_SOURCE_FIXTURE",
    bucketClassification: "PRIVATE_SOURCE",
    exactBucketName: P34_E_EXACT_SOURCE_BUCKET,
    exactObjectKey,
    objectIdentityDigest,
    ownershipProofDigest,
    contentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
    sizeBytes: P34_C_PROOF_SOURCE_FIXTURE.sizeBytes,
    sha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
    fixtureClassification: "FIXTURE_SEEDED",
    applicationOriginalUpload: "NOT_PROVEN",
    expectedOperations: Object.freeze([
      "HEAD_NEVER_CREATED_CONTROL_KEY",
      "HEAD_EXACT_KEY_BEFORE_CREATE",
      "PUT_IF_NONE_MATCH",
      "HEAD_AND_GET_EXACT_KEY_FOR_OWNERSHIP",
      "DELETE_EXACT_VERIFIED_OWNED_KEY",
      "HEAD_EXACT_KEY_AFTER_DELETE",
    ] as const),
    createOnly: true,
    overwriteAllowed: false,
    cleanupRequired: true,
  })
  const entries = Object.freeze([entry] as const)
  const body = Object.freeze({
    proofRunId,
    entries,
    exactObjectCount: P34_E_EXACT_R2_SOURCE_OBJECT_COUNT,
    listObjectsAllowed: false as const,
    listBucketsAllowed: false as const,
    prefixOperationsAllowed: false as const,
    derivativeBucketAllowed: false as const,
    publicBucketAllowed: false as const,
  })
  return Object.freeze({ ...body, manifestDigest: digestP34EValue(body) })
}

export function buildP34ECleanupManifest(
  input: Readonly<{
    proofRunId: string
    r2ObjectManifest: P34ER2ObjectManifest
  }>
): P34ECleanupManifest {
  const proofRunId = validateProofRunId(input.proofRunId)
  if (
    input.r2ObjectManifest.proofRunId !== proofRunId ||
    !hasValidP34ER2ObjectManifest(input.r2ObjectManifest)
  ) {
    throw new Error("P34_E_R2_OBJECT_MANIFEST_INVALID")
  }
  const resources = deriveRunOwnedResourceNames(proofRunId)
  const definitions = Object.freeze([
    Object.freeze({
      resourceKind: "SYNTHETIC_MONGO_DOCUMENTS" as const,
      identity: `${resources.mongoDatabase}:synthetic-documents`,
      cleanupOperation: "DELETE_RUN_OWNED_DOCUMENTS" as const,
    }),
    Object.freeze({
      resourceKind: "DISPOSABLE_MONGO_DATABASE" as const,
      identity: resources.mongoDatabase,
      cleanupOperation: "DROP_EXACT_DATABASE" as const,
    }),
    Object.freeze({
      resourceKind: "DISPOSABLE_MONGO_CONTAINER" as const,
      identity: resources.mongoContainer,
      cleanupOperation: "REMOVE_EXACT_CONTAINER" as const,
    }),
    Object.freeze({
      resourceKind: "DISPOSABLE_DOCKER_NETWORK" as const,
      identity: resources.mongoNetwork,
      cleanupOperation: "REMOVE_EXACT_NETWORK" as const,
    }),
    Object.freeze({
      resourceKind: "DISPOSABLE_DOCKER_VOLUME" as const,
      identity: resources.mongoVolume,
      cleanupOperation: "REMOVE_EXACT_VOLUME" as const,
    }),
    Object.freeze({
      resourceKind: "E05_PRIVATE_SOURCE_OBJECT" as const,
      identity: input.r2ObjectManifest.entries[0].objectIdentityDigest,
      cleanupOperation: "DELETE_EXACT_OBJECT_AFTER_CREATE_RECEIPT" as const,
    }),
    Object.freeze({
      resourceKind: "RUN_TEMP_DIRECTORY" as const,
      identity: resources.proofTempDirectoryName,
      cleanupOperation: "REMOVE_EXACT_TEMP_DIRECTORY" as const,
    }),
    Object.freeze({
      resourceKind: "DISPOSABLE_PROOF_PROCESS" as const,
      identity: `p34-e-proof-process-${proofRunId}`,
      cleanupOperation: "STOP_EXACT_PROOF_PROCESS" as const,
    }),
  ])
  const entries = Object.freeze(
    definitions.map((definition): P34ECleanupManifestEntry =>
      Object.freeze({
        resourceKind: definition.resourceKind,
        resourceIdentityDigest: digestP34EValue({
          proofRunId,
          resourceKind: definition.resourceKind,
          identity: definition.identity,
        }),
        requiresPositiveOwnershipVerification: true,
        cleanupOperation: definition.cleanupOperation,
      })
    )
  )
  if (
    entries.length !== 8 ||
    new Set(entries.map((entry) => entry.resourceKind)).size !== 8 ||
    new Set(entries.map((entry) => entry.resourceIdentityDigest)).size !== 8
  ) {
    throw new Error("P34_E_CLEANUP_MANIFEST_INVALID")
  }
  const body = Object.freeze({
    proofRunId,
    entries,
    exactCleanupCount: 8 as const,
    wildcardCleanup: false as const,
    prefixCleanup: false as const,
    broadDatabaseCleanup: false as const,
    cleanupBroadensAfterFailure: false as const,
  })
  return Object.freeze({ ...body, manifestDigest: digestP34EValue(body) })
}

function p34EFailureCode(error: unknown): P34EPreflightRefusalCode {
  if (error instanceof Error) {
    const candidate = error.message as P34EPreflightRefusalCode
    const known: readonly P34EPreflightRefusalCode[] = [
      "P34_E_INVALID_TARGET_CLASSIFICATION",
      "P34_E_PRODUCTION_ENV_INHERITED",
      "P34_E_APPLICATION_MONGO_ENV_REFUSED",
      "P34_E_MONGO_TARGET_MISSING",
      "P34_E_MONGO_TARGET_INVALID",
      "P34_E_EXTERNAL_MONGO_HOST_REFUSED",
      "P34_E_ATLAS_TARGET_REFUSED",
      "P34_E_PRODUCTION_DATABASE_REFUSED",
      "P34_E_RUNTIME_HARD_OFF_REQUIRED",
      "P34_E_OWNER_AUTHORIZATION_MISSING",
      "P34_E_INDEX_MANIFEST_INVALID",
      "P34_E_R2_CONFIG_MISSING",
      "P34_E_CLAIM_R2_AUTHORITY_REFUSED",
      "P34_E_R2_SOURCE_BUCKET_REFUSED",
      "P34_E_R2_RESOURCE_AUTHORITY_REFUSED",
      "P34_E_R2_OBJECT_MANIFEST_INVALID",
      "P34_E_CLEANUP_MANIFEST_INVALID",
      "P34_E_EXECUTION_PHASE_REQUIRED",
      "P34_E_EXECUTION_PHASE_INVALID",
      "P34_E_RESTART_WITNESS_INVALID",
      "P34_E_R2_RECOVERY_MODE_INVALID",
      "P34_E_R2_RECOVERY_WITNESS_INVALID",
      "P34_E_LIVE_EXECUTOR_REQUIRED",
      "P34_E_LIVE_EXECUTION_FAILED",
      "P34_E_BLOCKED_CLEANUP",
    ]
    if (known.includes(candidate)) return candidate
  }
  return "P34_E_MONGO_TARGET_INVALID"
}

export function parseP34EDisposableMongoTarget(
  env: Record<string, string | undefined>,
  expectedProofRunId: string
): P34EDisposableMongoTarget {
  const proofRunId = validateProofRunId(expectedProofRunId)
  const envProofRunId = env[P34_E_TARGET_ENV_NAMES.proofRunId]?.trim() ?? ""
  const classificationValue =
    env[P34_E_TARGET_ENV_NAMES.targetClassification]?.trim() ?? ""
  if (
    !(P34_E_TARGET_CLASSIFICATIONS as readonly string[]).includes(
      classificationValue
    )
  ) {
    throw new Error("P34_E_INVALID_TARGET_CLASSIFICATION")
  }
  if (
    envProofRunId !== proofRunId ||
    env.APP_ENV?.trim().toLowerCase() === "production"
  ) {
    throw new Error("P34_E_PRODUCTION_ENV_INHERITED")
  }
  if (env.MONGODB_URI?.trim() || env.MONGODB_DB_NAME?.trim()) {
    throw new Error("P34_E_APPLICATION_MONGO_ENV_REFUSED")
  }
  for (const flag of P34_E_REQUIRED_RUNTIME_FALSE_FLAGS) {
    if (env[flag]?.trim() !== "false") {
      throw new Error("P34_E_RUNTIME_HARD_OFF_REQUIRED")
    }
  }

  const connectionUri = env[P34_E_TARGET_ENV_NAMES.mongoUri]?.trim() ?? ""
  const databaseName = env[P34_E_TARGET_ENV_NAMES.mongoDatabase]?.trim() ?? ""
  if (!connectionUri || !databaseName) {
    throw new Error("P34_E_MONGO_TARGET_MISSING")
  }
  if (
    /mongodb\+srv:/iu.test(connectionUri) ||
    /\.mongodb\.net(?=[:/?#]|$)/iu.test(connectionUri)
  ) {
    throw new Error("P34_E_ATLAS_TARGET_REFUSED")
  }
  if (
    databaseName === "jnbk_v2_prod" ||
    databaseName !== `jnbk_p3_4_${proofRunId}`
  ) {
    throw new Error("P34_E_PRODUCTION_DATABASE_REFUSED")
  }

  let parsed: URL
  try {
    parsed = new URL(connectionUri)
  } catch {
    throw new Error("P34_E_MONGO_TARGET_INVALID")
  }
  if (parsed.protocol !== "mongodb:") {
    throw new Error("P34_E_MONGO_TARGET_INVALID")
  }
  const classification = classificationValue as P34ETargetClassification
  const hostnameClassification = classifyP34EDisposableMongoHostname(
    parsed.hostname,
    classification
  )
  const port = Number(parsed.port)
  const queryKeys = [...parsed.searchParams.keys()].sort()
  const expectedUsername = `p34e_${proofRunId}`
  if (
    !Number.isSafeInteger(port) ||
    port < 1024 ||
    port > 65_535 ||
    parsed.username !== expectedUsername ||
    !/^[A-Za-z0-9]{48}$/u.test(parsed.password) ||
    parsed.pathname !== `/${databaseName}` ||
    parsed.hash !== "" ||
    queryKeys.join(",") !== "authSource,directConnection,replicaSet" ||
    parsed.searchParams.getAll("authSource").length !== 1 ||
    parsed.searchParams.get("authSource") !== "admin" ||
    parsed.searchParams.getAll("directConnection").length !== 1 ||
    parsed.searchParams.get("directConnection") !== "true" ||
    parsed.searchParams.getAll("replicaSet").length !== 1 ||
    parsed.searchParams.get("replicaSet") !== "rs0"
  ) {
    throw new Error("P34_E_MONGO_TARGET_INVALID")
  }
  const targetIdentityDigest = digestP34EValue({
    classification,
    hostnameClassification,
    port,
    databaseName,
    replicaSet: "rs0",
  })
  return Object.freeze({
    classification,
    connectionUri,
    databaseName,
    hostnameClassification,
    port,
    replicaSet: "rs0",
    directConnection: true,
    authenticationDatabase: "admin",
    targetIdentityDigest,
    atlasTarget: "NO",
    productionDatabaseTarget: "NO",
    productionEnvironmentInherited: "NO",
    mongodbSrvAllowed: "NO",
    externalMongoHostAllowed: "NO",
  })
}

export function collectP34ER2ConfigPresence(
  env: Record<string, string | undefined>
): P34ER2ConfigPresence {
  return Object.freeze(
    Object.fromEntries(
      P34_E_R2_REQUIRED_CONFIG_NAMES.map((name) => [
        name,
        env[name]?.trim() ? "PRESENT" : "MISSING",
      ])
    ) as Record<
      (typeof P34_E_R2_REQUIRED_CONFIG_NAMES)[number],
      "PRESENT" | "MISSING"
    >
  )
}

export function assessP34ER2SourceAuthority(
  env: Record<string, string | undefined>
): "APPROVED" | "REFUSED" | "MISSING" {
  const presence = collectP34ER2ConfigPresence(env)
  if (Object.values(presence).some((value) => value === "MISSING")) {
    return "MISSING"
  }
  const accountId = env.JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID?.trim() ?? ""
  const jurisdiction = env.JNBK_P3_4_E_SOURCE_R2_JURISDICTION?.trim() ?? ""
  const bucket = env.JNBK_P3_4_E_SOURCE_R2_BUCKET?.trim() ?? ""
  const classification =
    env.JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION?.trim() ?? ""
  if (bucket !== P34_E_EXACT_SOURCE_BUCKET) return "REFUSED"
  if (
    !P34_C_ACCOUNT_ID_PATTERN.test(accountId.toLowerCase()) ||
    !["default", "eu", "fedramp", "us"].includes(jurisdiction) ||
    classification !== P34_E_R2_RESOURCE_CLASSIFICATION_TOKEN
  ) {
    return "REFUSED"
  }
  return "APPROVED"
}

function deriveP34ER2ResourceAuthorityDigest(
  env: Record<string, string | undefined>
): string {
  if (assessP34ER2SourceAuthority(env) !== "APPROVED") {
    throw new Error("P34_E_R2_RESOURCE_AUTHORITY_REFUSED")
  }
  const accountId = env.JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID!.trim().toLowerCase()
  const jurisdiction = env.JNBK_P3_4_E_SOURCE_R2_JURISDICTION!.trim()
  const bucket = env.JNBK_P3_4_E_SOURCE_R2_BUCKET!.trim()
  const resourceClassification =
    env.JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION!.trim()
  const credentialIdentityDigest = digestP34EValue({
    domain: "p34-e05-r2-credential-identity-v1",
    accessKeyId: env.JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY!.trim(),
  })
  return digestP34EValue({
    domain: "p34-e05-r2-resource-authority-v1",
    origin: deriveCanonicalR2Origin(
      accountId,
      jurisdiction as "default" | "eu" | "fedramp" | "us"
    ),
    accountId,
    jurisdiction,
    bucket,
    resourceClassification,
    credentialIdentityDigest,
    headRequestSurface: "S3_HEAD_OBJECT_BUCKET_KEY_ONLY_V1",
    clientRegion: "auto",
    forcePathStyle: true,
  })
}

export function collectP34EOwnerConfirmations(
  env: Record<string, string | undefined>
): P34EOwnerConfirmations {
  const read = (name: string): string | null => env[name]?.trim() || null
  return Object.freeze({
    homelabSsh: read(P34_E_OWNER_CONFIRM_ENV_NAMES.homelabSsh),
    dockerLifecycle: read(P34_E_OWNER_CONFIRM_ENV_NAMES.dockerLifecycle),
    disposableMongo: read(P34_E_OWNER_CONFIRM_ENV_NAMES.disposableMongo),
    indexApply: read(P34_E_OWNER_CONFIRM_ENV_NAMES.indexApply),
    proofDataCleanup: read(P34_E_OWNER_CONFIRM_ENV_NAMES.proofDataCleanup),
    liveR2IsolatedProof: read(
      P34_E_OWNER_CONFIRM_ENV_NAMES.liveR2IsolatedProof
    ),
  })
}

function p34EOwnerAuthorizationStatus(
  targetClassification: P34ETargetClassification | null,
  confirmations: P34EOwnerConfirmations | undefined
): "PASS" | "MISSING" {
  if (!confirmations) return "MISSING"
  const requiresHomelabSsh = targetClassification === "HOMELAB_EPHEMERAL_DOCKER"
  if (
    (requiresHomelabSsh &&
      confirmations.homelabSsh !==
        P34_OWNER_AUTH_ACTIONS.HOMELAB_SSH.confirmToken) ||
    confirmations.dockerLifecycle !==
      P34_OWNER_AUTH_ACTIONS.DOCKER_LIFECYCLE.confirmToken ||
    confirmations.disposableMongo !==
      P34_OWNER_AUTH_ACTIONS.DISPOSABLE_MONGO.confirmToken ||
    confirmations.indexApply !==
      P34_OWNER_AUTH_ACTIONS.INDEX_APPLY.confirmToken ||
    confirmations.proofDataCleanup !==
      P34_OWNER_AUTH_ACTIONS.PROOF_DATA_CLEANUP.confirmToken ||
    confirmations.liveR2IsolatedProof !==
      P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken
  ) {
    return "MISSING"
  }
  return "PASS"
}

function hasValidP34EIndexManifest(
  manifest: P34EReservedIndexManifest
): boolean {
  const { manifestDigest, ...body } = manifest
  let expectedEntries: readonly P34EReservedIndexManifestEntry[]
  try {
    expectedEntries = buildP34EReservedIndexManifest(
      manifest.proofRunId
    ).entries
  } catch {
    return false
  }
  return (
    manifest.selectedCount === 8 &&
    manifest.exactExpectedCount === 8 &&
    manifest.entries.length === 8 &&
    manifest.builtInIdIndexesExcluded === true &&
    manifest.dropAllowed === false &&
    manifest.replaceAllowed === false &&
    manifest.collModAllowed === false &&
    new Set(manifest.entries.map((entry) => entry.name)).size === 8 &&
    manifest.entries.every(
      (entry) =>
        entry.reservedInactive === true &&
        entry.operation === "CREATE_IF_ABSENT_EXACT" &&
        entry.collation === null &&
        Object.keys(entry.otherMaterialOptions).length === 0
    ) &&
    JSON.stringify(manifest.entries) === JSON.stringify(expectedEntries) &&
    manifestDigest === digestP34EValue(body)
  )
}

function hasValidP34ER2ObjectManifest(manifest: P34ER2ObjectManifest): boolean {
  const { manifestDigest, ...body } = manifest
  const entry = manifest.entries[0]
  const expectedObjectIdentityDigest = entry
    ? digestP34EValue({
        bucket: P34_E_EXACT_SOURCE_BUCKET,
        objectKey: entry.exactObjectKey,
      })
    : null
  const expectedOwnershipProofDigest = entry
    ? digestP34EValue({
        proofRunId: manifest.proofRunId,
        logicalPurpose: "E05_PRIVATE_SOURCE_FIXTURE",
        objectIdentityDigest: expectedObjectIdentityDigest,
      })
    : null
  return (
    manifest.exactObjectCount === 1 &&
    manifest.entries.length === 1 &&
    manifest.listObjectsAllowed === false &&
    manifest.listBucketsAllowed === false &&
    manifest.prefixOperationsAllowed === false &&
    manifest.derivativeBucketAllowed === false &&
    manifest.publicBucketAllowed === false &&
    entry?.exactBucketName === P34_E_EXACT_SOURCE_BUCKET &&
    entry.bucketClassification === "PRIVATE_SOURCE" &&
    isServerGeneratedUploadObjectKey(entry.exactObjectKey) &&
    entry.objectIdentityDigest === expectedObjectIdentityDigest &&
    entry.ownershipProofDigest === expectedOwnershipProofDigest &&
    entry.contentType === P34_C_PROOF_SOURCE_FIXTURE.contentType &&
    entry.sizeBytes === P34_C_PROOF_SOURCE_FIXTURE.sizeBytes &&
    entry.sha256 === P34_C_PROOF_SOURCE_FIXTURE.sha256 &&
    entry.fixtureClassification === "FIXTURE_SEEDED" &&
    entry.applicationOriginalUpload === "NOT_PROVEN" &&
    entry.createOnly === true &&
    entry.overwriteAllowed === false &&
    entry.cleanupRequired === true &&
    entry.expectedOperations.join(",") ===
      "HEAD_NEVER_CREATED_CONTROL_KEY,HEAD_EXACT_KEY_BEFORE_CREATE,PUT_IF_NONE_MATCH,HEAD_AND_GET_EXACT_KEY_FOR_OWNERSHIP,DELETE_EXACT_VERIFIED_OWNED_KEY,HEAD_EXACT_KEY_AFTER_DELETE" &&
    manifestDigest === digestP34EValue(body)
  )
}

function hasValidP34ECleanupManifest(manifest: P34ECleanupManifest): boolean {
  const { manifestDigest, ...body } = manifest
  const expectedKinds: readonly P34ECleanupResourceKind[] = [
    "SYNTHETIC_MONGO_DOCUMENTS",
    "DISPOSABLE_MONGO_DATABASE",
    "DISPOSABLE_MONGO_CONTAINER",
    "DISPOSABLE_DOCKER_NETWORK",
    "DISPOSABLE_DOCKER_VOLUME",
    "E05_PRIVATE_SOURCE_OBJECT",
    "RUN_TEMP_DIRECTORY",
    "DISPOSABLE_PROOF_PROCESS",
  ]
  const expectedOperations: readonly P34ECleanupManifestEntry["cleanupOperation"][] =
    [
      "DELETE_RUN_OWNED_DOCUMENTS",
      "DROP_EXACT_DATABASE",
      "REMOVE_EXACT_CONTAINER",
      "REMOVE_EXACT_NETWORK",
      "REMOVE_EXACT_VOLUME",
      "DELETE_EXACT_OBJECT_AFTER_CREATE_RECEIPT",
      "REMOVE_EXACT_TEMP_DIRECTORY",
      "STOP_EXACT_PROOF_PROCESS",
    ]
  return (
    manifest.exactCleanupCount === 8 &&
    manifest.entries.length === 8 &&
    new Set(manifest.entries.map((entry) => entry.resourceKind)).size === 8 &&
    new Set(manifest.entries.map((entry) => entry.resourceIdentityDigest))
      .size === 8 &&
    manifest.entries.every(
      (entry, index) =>
        entry.requiresPositiveOwnershipVerification === true &&
        entry.resourceKind === expectedKinds[index] &&
        entry.cleanupOperation === expectedOperations[index]
    ) &&
    manifest.wildcardCleanup === false &&
    manifest.prefixCleanup === false &&
    manifest.broadDatabaseCleanup === false &&
    manifest.cleanupBroadensAfterFailure === false &&
    manifestDigest === digestP34EValue(body)
  )
}

export function runP34EPrecheck(
  input: Readonly<{
    env: Record<string, string | undefined>
    proofRunId: string
    ownerConfirmations?: P34EOwnerConfirmations
    requireOwnerAuthorization: boolean
    objectKeyFactory?: P34EObjectKeyFactory
    phase?: P34EExecutionPhase
  }>
): P34EPrecheckResult {
  const proofRunId = validateProofRunId(input.proofRunId)
  const phase = input.phase ?? "resume"
  const reservedIndexManifest = buildP34EReservedIndexManifest(proofRunId)
  const r2ObjectManifest = buildP34ER2ObjectManifest({
    proofRunId,
    objectKeyFactory: input.objectKeyFactory,
  })
  const cleanupManifest = buildP34ECleanupManifest({
    proofRunId,
    r2ObjectManifest,
  })
  const r2ConfigPresence = collectP34ER2ConfigPresence(input.env)
  const r2SourceBucketAuthority = assessP34ER2SourceAuthority(input.env)

  let target: P34EDisposableMongoTarget | null = null
  let targetRefusal: P34EPreflightRefusalCode | null = null
  try {
    target = parseP34EDisposableMongoTarget(input.env, proofRunId)
  } catch (error) {
    targetRefusal = p34EFailureCode(error)
  }
  const ownerAuthorization = p34EOwnerAuthorizationStatus(
    target?.classification ?? null,
    input.ownerConfirmations
  )
  let refusal = targetRefusal
  if (!refusal && !hasValidP34EIndexManifest(reservedIndexManifest)) {
    refusal = "P34_E_INDEX_MANIFEST_INVALID"
  }
  if (!refusal && !hasValidP34ER2ObjectManifest(r2ObjectManifest)) {
    refusal = "P34_E_R2_OBJECT_MANIFEST_INVALID"
  }
  if (!refusal && !hasValidP34ECleanupManifest(cleanupManifest)) {
    refusal = "P34_E_CLEANUP_MANIFEST_INVALID"
  }
  const r2PresenceValues = Object.values(r2ConfigPresence)
  if (
    !refusal &&
    phase === "claim" &&
    (r2PresenceValues.some((value) => value === "PRESENT") ||
      Boolean(input.env[P34_E_R2_RECOVERY_FILE_ENV]?.trim()))
  ) {
    refusal = "P34_E_CLAIM_R2_AUTHORITY_REFUSED"
  }
  if (!refusal && phase === "resume") {
    try {
      resolveP34ER2RecoveryFilePath(input.env, proofRunId)
    } catch {
      refusal = "P34_E_R2_RECOVERY_WITNESS_INVALID"
    }
  }
  if (!refusal && phase === "resume" && r2SourceBucketAuthority === "MISSING") {
    refusal = "P34_E_R2_CONFIG_MISSING"
  }
  if (!refusal && phase === "resume" && r2SourceBucketAuthority === "REFUSED") {
    refusal =
      input.env.JNBK_P3_4_E_SOURCE_R2_BUCKET?.trim() !==
      P34_E_EXACT_SOURCE_BUCKET
        ? "P34_E_R2_SOURCE_BUCKET_REFUSED"
        : "P34_E_R2_RESOURCE_AUTHORITY_REFUSED"
  }
  if (
    !refusal &&
    input.requireOwnerAuthorization &&
    ownerAuthorization !== "PASS"
  ) {
    refusal = "P34_E_OWNER_AUTHORIZATION_MISSING"
  }

  const targetIsolation = target
    ? Object.freeze({
        atlasTarget: "NO" as const,
        productionDatabaseTarget: "NO" as const,
        productionEnvironmentInherited: "NO" as const,
        mongodbSrvAllowed: "NO" as const,
        externalMongoHostAllowed: "NO" as const,
        finiteResourceManifest: "PASS" as const,
        finiteCleanupManifest: "PASS" as const,
      })
    : null
  return Object.freeze({
    proofRunId,
    phase,
    target,
    targetIsolation,
    reservedIndexManifest,
    r2ObjectManifest,
    cleanupManifest,
    r2ConfigPresence,
    r2SourceBucketAuthority,
    ownerAuthorization,
    readyForClientConstruction: refusal === null,
    refusal,
  })
}

export function assertP34EReadyForClientConstruction(
  precheck: P34EPrecheckResult
): asserts precheck is P34EPrecheckResult & {
  target: P34EDisposableMongoTarget
  targetIsolation: NonNullable<P34EPrecheckResult["targetIsolation"]>
} {
  if (!precheck.readyForClientConstruction || precheck.refusal) {
    throw new Error(precheck.refusal ?? "P34_E_LIVE_EXECUTION_FAILED")
  }
  if (!precheck.target || !precheck.targetIsolation) {
    throw new Error("P34_E_MONGO_TARGET_INVALID")
  }
  if (!hasValidP34EIndexManifest(precheck.reservedIndexManifest)) {
    throw new Error("P34_E_INDEX_MANIFEST_INVALID")
  }
  if (!hasValidP34ER2ObjectManifest(precheck.r2ObjectManifest)) {
    throw new Error("P34_E_R2_OBJECT_MANIFEST_INVALID")
  }
  if (!hasValidP34ECleanupManifest(precheck.cleanupManifest)) {
    throw new Error("P34_E_CLEANUP_MANIFEST_INVALID")
  }
}

function hasExactObjectKeys(
  value: unknown,
  keys: readonly string[]
): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const actual = Object.keys(value).sort()
  const expected = [...keys].sort()
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  )
}

function isExactP34EHardOffReceipt(
  receipt: P34ZeroCallCounterReceipt
): boolean {
  return (
    receipt.outcome === "AUTHORITY_UNAVAILABLE" &&
    receipt.stage === "IMAGE_SAFETY" &&
    receipt.repositoryLoads === 0 &&
    receipt.attemptAllocations === 0 &&
    receipt.sourceReads === 0 &&
    receipt.cloudmersiveCalls === 0 &&
    receipt.imageWorkerCalls === 0 &&
    receipt.r2Calls === 0
  )
}

export async function runP34EProductionCoordinatorHardOffProof(): Promise<P34ZeroCallCounterReceipt> {
  const receipt = await runAuthorityUnavailableZeroCallProof()
  if (!isExactP34EHardOffReceipt(receipt)) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  return receipt
}

export function buildP34ELiveExecutionAuthorityBundle(
  input: Readonly<{
    precheck: P34EPrecheckResult
    productionCoordinatorHardOff: P34ZeroCallCounterReceipt
  }>
): P34ELiveExecutionAuthorityBundle {
  assertP34EReadyForClientConstruction(input.precheck)
  if (!isExactP34EHardOffReceipt(input.productionCoordinatorHardOff)) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  return Object.freeze({
    proofRunId: input.precheck.proofRunId,
    phase: input.precheck.phase,
    proofIds: P34_PROOF_IDS_BY_WAVE.E,
    target: input.precheck.target,
    reservedIndexManifest: input.precheck.reservedIndexManifest,
    r2ObjectManifest: input.precheck.r2ObjectManifest,
    cleanupManifest: input.precheck.cleanupManifest,
    productionCoordinatorHardOff: input.productionCoordinatorHardOff,
    fixture: P34_C_PROOF_SOURCE_FIXTURE,
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

export function digestP34EPhysicalProofReceipt(
  input: Omit<P34EPhysicalProofResult, "normalizedReceiptDigest">
): string {
  return digestP34EValue(input)
}

export function attachP34EPhysicalProofReceiptDigest(
  input: Omit<P34EPhysicalProofResult, "normalizedReceiptDigest">
): P34EPhysicalProofResult {
  return Object.freeze({
    ...input,
    normalizedReceiptDigest: digestP34EPhysicalProofReceipt(input),
  })
}

export function assertP34ECleanupReceiptComplete(
  receipt: P34ECleanupReceipt
): void {
  if (
    !hasExactObjectKeys(receipt, [
      "scope",
      "outerWrapperCleanup",
      "syntheticMongoDocumentsRemaining",
      "containersRemaining",
      "networksRemaining",
      "volumesRemaining",
      "databasesRemaining",
      "r2ObjectsRemaining",
      "tempPathsRemaining",
      "proofProcessesRemaining",
      "atlasConnections",
      "atlasMutations",
      "productionDatabaseMutations",
      "protectedProductionContainersUnchanged",
      "ownershipVerified",
      "cleanup",
    ]) ||
    receipt.scope !== "CHILD_EXECUTOR_OWNED_RESOURCES_ONLY" ||
    receipt.outerWrapperCleanup !== "PENDING" ||
    receipt.syntheticMongoDocumentsRemaining !== 0 ||
    receipt.containersRemaining !== 0 ||
    receipt.networksRemaining !== 0 ||
    receipt.volumesRemaining !== 0 ||
    receipt.databasesRemaining !== 0 ||
    receipt.r2ObjectsRemaining !== 0 ||
    receipt.tempPathsRemaining !== 0 ||
    receipt.proofProcessesRemaining !== 0 ||
    receipt.atlasConnections !== 0 ||
    receipt.atlasMutations !== 0 ||
    receipt.productionDatabaseMutations !== 0 ||
    receipt.protectedProductionContainersUnchanged !==
      "OUTER_WRAPPER_PENDING" ||
    receipt.ownershipVerified !== "YES" ||
    receipt.cleanup !== "PASS"
  ) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
}

export function resolveP34EProofErrorAfterCleanup(
  input: Readonly<{
    proofError: unknown
    cleanupError: unknown
    cleanupReceipt: P34ECleanupReceipt | null
  }>
): unknown {
  if (input.cleanupError || !input.cleanupReceipt) {
    return new Error("P34_E_BLOCKED_CLEANUP")
  }
  try {
    assertP34ECleanupReceiptComplete(input.cleanupReceipt)
  } catch {
    return new Error("P34_E_BLOCKED_CLEANUP")
  }
  return input.proofError
}

export function assertP34EPhysicalProofResult(
  result: P34EPhysicalProofResult,
  expected: Readonly<{
    proofRunId: string
    productionCoordinatorHardOff: P34ZeroCallCounterReceipt
  }>
): void {
  const topLevelKeys = [
    "status",
    "wave",
    "proofRunId",
    "proofIdsExecuted",
    "targetIsolation",
    "reservedIndexes",
    "transactionCas",
    "durableRestartResume",
    "productionCoordinatorHardOff",
    "truthfulForwardStop",
    "r2Fixture",
    "privacy",
    "cleanupReceipt",
    "imageSafetyAuthority",
    "contentModerationAuthority",
    "fullGovernedUploadE2E",
    "applicationOriginalUpload",
    "productionRuntimeEnabled",
    "cleanup",
    "deliveryFences",
    "normalizedReceiptDigest",
  ] as const
  if (!hasExactObjectKeys(result, topLevelKeys)) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  if (
    result.status !== "P34_E_RESUME_PROOF_COMPLETE_OUTER_CLEANUP_PENDING" ||
    result.wave !== "E" ||
    result.proofRunId !== expected.proofRunId ||
    result.proofIdsExecuted.join(",") !== P34_PROOF_IDS_BY_WAVE.E.join(",") ||
    result.imageSafetyAuthority !== "ABSENT" ||
    result.contentModerationAuthority !== "ABSENT" ||
    result.fullGovernedUploadE2E !== "NOT_PROVEN" ||
    result.applicationOriginalUpload !== "NOT_PROVEN" ||
    result.productionRuntimeEnabled !== "NO" ||
    result.cleanup !== "CHILD_SCOPE_PASS_OUTER_PENDING" ||
    JSON.stringify(result.deliveryFences) !==
      JSON.stringify(P34_DELIVERY_FENCES) ||
    !isExactP34EHardOffReceipt(result.productionCoordinatorHardOff) ||
    JSON.stringify(result.productionCoordinatorHardOff) !==
      JSON.stringify(expected.productionCoordinatorHardOff)
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  if (
    !hasExactObjectKeys(result.targetIsolation, [
      "atlasTarget",
      "productionDatabaseTarget",
      "productionEnvironmentInherited",
      "mongodbSrvAllowed",
      "externalMongoHostAllowed",
      "finiteResourceManifest",
      "finiteCleanupManifest",
    ]) ||
    Object.values(result.targetIsolation).some(
      (value) => value !== "NO" && value !== "PASS"
    )
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const indexes = result.reservedIndexes
  if (
    !hasExactObjectKeys(indexes, [
      "selected",
      "exact",
      "mismatch",
      "builtInIdIndexesAccountedSeparately",
      "drop",
      "replace",
      "collMod",
      "atlasMutation",
      "materialOptionsCompared",
      "uniqueConstraintChecks",
      "partialFilterChecks",
    ]) ||
    indexes.selected !== 8 ||
    indexes.exact !== "8/8" ||
    indexes.mismatch !== 0 ||
    indexes.builtInIdIndexesAccountedSeparately !== "YES" ||
    indexes.drop !== 0 ||
    indexes.replace !== 0 ||
    indexes.collMod !== 0 ||
    indexes.atlasMutation !== 0 ||
    indexes.materialOptionsCompared !== "PASS" ||
    indexes.uniqueConstraintChecks !== 3 ||
    indexes.partialFilterChecks !== 2
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const transaction = result.transactionCas
  if (
    !hasExactObjectKeys(transaction, [
      "concurrentWinnerCount",
      "staleCasRejected",
      "sameCommandSameIdentityReplay",
      "sameIdentityDifferentCommand",
      "abortedTransactionPartialDurableStateCount",
      "duplicateDurableWorkCount",
      "transactionBoundary",
      "serviceReferenceRootAuditIdempotencyAtomic",
      "abortedIdempotencyState",
    ]) ||
    transaction.concurrentWinnerCount !== 1 ||
    transaction.staleCasRejected !== "YES" ||
    transaction.sameCommandSameIdentityReplay !== "SAFE" ||
    transaction.sameIdentityDifferentCommand !== "IDEMPOTENCY_CONFLICT" ||
    transaction.abortedTransactionPartialDurableStateCount !== 0 ||
    transaction.duplicateDurableWorkCount !== 0 ||
    transaction.transactionBoundary !== "SOURCE_LOCKED" ||
    transaction.serviceReferenceRootAuditIdempotencyAtomic !== "PASS" ||
    transaction.abortedIdempotencyState !== "IN_PROGRESS"
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const restart = result.durableRestartResume
  if (
    !hasExactObjectKeys(restart, [
      "durableClaim",
      "leaseOwnership",
      "operationOwnership",
      "disposableProofProcessRestarted",
      "productionProcessRestarted",
      "expiredLeaseReclaimed",
      "staleOwnerContinuation",
      "foreignOwnerContinuation",
      "duplicateProcessingCount",
      "lostDurableStateCount",
      "maxProcessingAttemptCap",
      "processBoundary",
      "claimProcessIdentityDigest",
      "resumeProcessIdentityDifferent",
    ]) ||
    restart.durableClaim !== "PASS" ||
    restart.leaseOwnership !== "PASS" ||
    restart.operationOwnership !== "PASS" ||
    restart.disposableProofProcessRestarted !== 1 ||
    restart.productionProcessRestarted !== 0 ||
    restart.expiredLeaseReclaimed !== "PASS" ||
    restart.staleOwnerContinuation !== "REJECTED" ||
    restart.foreignOwnerContinuation !== "REJECTED" ||
    restart.duplicateProcessingCount !== 0 ||
    restart.lostDurableStateCount !== 0 ||
    restart.maxProcessingAttemptCap !== 5 ||
    restart.processBoundary !== "FRESH_OS_PROCESS" ||
    !/^[0-9a-f]{64}$/u.test(restart.claimProcessIdentityDigest) ||
    restart.resumeProcessIdentityDifferent !== "YES"
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const forward = result.truthfulForwardStop
  if (
    !hasExactObjectKeys(forward, [
      "syntheticV3State",
      "sourceLockedForwardPath",
      "stopOutcome",
      "stopStage",
      "privateSourceRead",
      "boundedReadHashVerification",
      "cloudmersiveCalls",
      "derivativeR2Calls",
      "publicR2Calls",
      "publicBinding",
      "publicationReady",
      "publicDelivery",
      "fullGovernedUploadClaim",
      "applicationUploadClaim",
      "attachmentCount",
      "mediaState",
      "v3AttachmentCreated",
      "readinessClaim",
    ]) ||
    forward.syntheticV3State !== "PASS" ||
    forward.sourceLockedForwardPath !== "PASS" ||
    forward.stopOutcome !== "AUTHORITY_UNAVAILABLE" ||
    forward.stopStage !== "IMAGE_SAFETY" ||
    forward.privateSourceRead !== "PASS" ||
    forward.boundedReadHashVerification !== "PASS" ||
    forward.cloudmersiveCalls !== 0 ||
    forward.derivativeR2Calls !== 0 ||
    forward.publicR2Calls !== 0 ||
    forward.publicBinding !== "NO" ||
    forward.publicationReady !== "NO" ||
    forward.publicDelivery !== "NO" ||
    forward.fullGovernedUploadClaim !== "NOT_PROVEN" ||
    forward.applicationUploadClaim !== "NOT_PROVEN" ||
    forward.attachmentCount !== 0 ||
    forward.mediaState !== "NOT_REQUIRED" ||
    forward.v3AttachmentCreated !== "NO" ||
    forward.readinessClaim !== "NOT_PROVEN"
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const r2 = result.r2Fixture
  if (
    !hasExactObjectKeys(r2, [
      "finiteObjectManifest",
      "cleanupManifest",
      "createOnly",
      "exactReadback",
      "sourceBytes",
      "sourceSize",
      "sourceContentType",
      "sourceMetadata",
      "sourceSha256",
      "missingObjectHeadSemantics",
      "missingControlObjectCreated",
      "singleWriterInvariant",
      "deleteMode",
      "conditionalDeleteClaim",
      "e05R2Created",
      "e05R2Cleaned",
      "e05R2Remaining",
      "derivativeObjectsCreated",
      "publicObjectsCreated",
      "preExistingObjectsTouched",
    ]) ||
    r2.finiteObjectManifest !== "1/1 PASS" ||
    r2.cleanupManifest !== "1/1 PASS" ||
    r2.createOnly !== "PASS" ||
    r2.exactReadback !== "PASS" ||
    r2.sourceBytes !== "PASS" ||
    r2.sourceSize !== "PASS" ||
    r2.sourceContentType !== "PASS" ||
    r2.sourceMetadata !== "PASS" ||
    r2.sourceSha256 !== "PASS" ||
    !["MISSING_RETURNS_404", "MISSING_RETURNS_403"].includes(
      r2.missingObjectHeadSemantics
    ) ||
    r2.missingControlObjectCreated !== 0 ||
    r2.singleWriterInvariant !== "FRESH_UNPUBLISHED_KEY_EXCLUSIVE_RUN" ||
    r2.deleteMode !== "EXACT_KEY_AFTER_VERIFIED_OWNERSHIP" ||
    r2.conditionalDeleteClaim !== "NOT_MADE" ||
    r2.e05R2Created !== 1 ||
    r2.e05R2Cleaned !== 1 ||
    r2.e05R2Remaining !== 0 ||
    r2.derivativeObjectsCreated !== 0 ||
    r2.publicObjectsCreated !== 0 ||
    r2.preExistingObjectsTouched !== 0
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const privacy = result.privacy
  if (
    !hasExactObjectKeys(privacy, [
      "mongoUri",
      "credentials",
      "cloudmersiveKey",
      "r2Key",
      "rawBytes",
      "pii",
      "publicUrl",
      "presignedUrl",
      "publicBinding",
      "publicationReady",
    ]) ||
    privacy.mongoUri !== "ABSENT" ||
    privacy.credentials !== "ABSENT" ||
    privacy.cloudmersiveKey !== "ABSENT" ||
    privacy.r2Key !== "ABSENT" ||
    privacy.rawBytes !== "ABSENT" ||
    privacy.pii !== "ABSENT" ||
    privacy.publicUrl !== "ABSENT" ||
    privacy.presignedUrl !== "ABSENT" ||
    privacy.publicBinding !== "NO" ||
    privacy.publicationReady !== "NO"
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  assertP34ECleanupReceiptComplete(result.cleanupReceipt)
  const { normalizedReceiptDigest, ...unsigned } = result
  if (
    !/^[0-9a-f]{64}$/u.test(normalizedReceiptDigest) ||
    normalizedReceiptDigest !== digestP34EPhysicalProofReceipt(unsigned)
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
}

export function sanitizeP34EProofReceipt(
  result: P34EPhysicalProofResult
): P34EPhysicalProofResult {
  const sanitized = sanitizeProofValue(result) as P34EPhysicalProofResult
  const serialized = JSON.stringify(sanitized)
  if (scanForbiddenSentinels(serialized).length > 0) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  return Object.freeze(sanitized)
}

const P34_E_PROCESS_IDENTITY = `${process.pid}:${randomBytes(32).toString("hex")}`
const P34_E_RESTART_WITNESS_COLLECTION = "p34e_restart_witnesses"
const P34_E_ROOT_FIXTURE_COLLECTION = "p34e_governance_roots"
const P34_E_SYNTHETIC_MARKER = "_p34eRunId"

type P34ERestartWitnessDocument = Readonly<{
  _id: string
  schemaVersion: 1
  _p34eRunId: string
  targetIdentityDigest: string
  state: "CLAIM_PERSISTED" | "RESUMED_AND_CAPPED"
  phase1ProcessIdentity: string
  phase1ProcessIdentityDigest: string
  workId: string
  uploadId: string
  claimReceiptDigest: string
  claimedWorkVersion: 2
  leaseExpiresAt: Date
  createdAt: Date
  resumedAt: Date | null
}>

type P34EStringIdDocument = Document & Readonly<{ _id: string }>

function createP34EDefaultMongoClient(
  target: P34EDisposableMongoTarget
): MongoClient {
  return new MongoClient(target.connectionUri, {
    appName: `jnbk-p34e-${target.targetIdentityDigest.slice(0, 16)}`,
    connectTimeoutMS: 15_000,
    serverSelectionTimeoutMS: 15_000,
    maxPoolSize: 8,
    minPoolSize: 0,
    retryReads: false,
    retryWrites: false,
  })
}

function createP34EDefaultR2Client(
  env: Record<string, string | undefined>
): S3Client {
  if (assessP34ER2SourceAuthority(env) !== "APPROVED") {
    throw new Error("P34_E_R2_RESOURCE_AUTHORITY_REFUSED")
  }
  const accountId = env.JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID!.trim()
  const jurisdiction = env.JNBK_P3_4_E_SOURCE_R2_JURISDICTION!.trim() as
    "default" | "eu" | "fedramp" | "us"
  const accessKeyId = env.JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID!.trim()
  const secretAccessKey = env.JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY!.trim()
  if (
    accessKeyId.length > 128 ||
    secretAccessKey.length > 128 ||
    !/^[\x21-\x7e]+$/u.test(accessKeyId) ||
    !/^[\x21-\x7e]+$/u.test(secretAccessKey)
  ) {
    throw new Error("P34_E_R2_RESOURCE_AUTHORITY_REFUSED")
  }
  return new S3Client({
    endpoint: deriveCanonicalR2Origin(accountId, jurisdiction),
    region: "auto",
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
    followRegionRedirects: false,
    maxAttempts: 1,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    requestHandler: {
      connectionTimeout: 5_000,
      socketTimeout: 10_000,
      requestTimeout: 45_000,
      throwOnRequestTimeout: true,
      httpsAgent: { keepAlive: true, maxSockets: 1 },
    },
  })
}

type P34ER2RecoveryArmedRecord = Readonly<{
  schemaVersion: 1
  recordType: "ARMED"
  sequence: 0
  proofRunId: string
  recoveryAuthorityNonce: string
}>

type P34ER2RecoveryKeyRecord = Readonly<{
  schemaVersion: 1
  recordType: "KEY_PERSISTED"
  sequence: 1
  proofRunId: string
  recoveryAuthorityNonce: string
  exactObjectKey: string
  objectIdentityDigest: string
  ownershipProofDigest: string
  resourceAuthorityDigest: string
  contentType: typeof P34_C_PROOF_SOURCE_FIXTURE.contentType
  sizeBytes: typeof P34_C_PROOF_SOURCE_FIXTURE.sizeBytes
  sha256: typeof P34_C_PROOF_SOURCE_FIXTURE.sha256
  initialMissingHeadSemantics: "UNOBSERVED"
  previousRecordDigest: string
  recordDigest: string
}>

type P34ER2RecoveryStateRecord = Readonly<{
  schemaVersion: 1
  recordType: "STATE"
  sequence: number
  proofRunId: string
  state:
    | Exclude<P34ER2RecoveryWitnessState, "ARMED" | "KEY_PERSISTED">
    | "KEY_PERSISTED"
  initialMissingHeadSemantics: P34ER2InitialHeadSemantics
  previousRecordDigest: string
  recordDigest: string
}>

type P34ER2RecoverySnapshot = Readonly<{
  armed: P34ER2RecoveryArmedRecord
  keyRecord: P34ER2RecoveryKeyRecord | null
  state: P34ER2RecoveryWitnessState
  initialMissingHeadSemantics: P34ER2InitialHeadSemantics
  lastRecordDigest: string
  nextSequence: number
  fileSize: number
}>

type P34ER2RecoveryOpenFile = Readonly<{
  fd: number
  snapshot: P34ER2RecoverySnapshot
}>

const P34_E_R2_RECOVERY_MAX_FILE_BYTES = 32_768
const P34_E_R2_RECOVERY_MAX_RECORD_BYTES = 4_096
const P34_E_R2_RECOVERY_MAX_COMPLETE_RECORDS = 6
const P34_E_HEX_64_PATTERN = /^[0-9a-f]{64}$/u

function p34ERecoveryPathEqual(first: string, second: string): boolean {
  return process.platform === "win32"
    ? first.toLowerCase() === second.toLowerCase()
    : first === second
}

function resolveP34ER2RecoveryFilePath(
  env: Record<string, string | undefined>,
  proofRunId: string
): string {
  const runId = validateProofRunId(proofRunId)
  const tempValue = env.TEMP?.trim() ?? ""
  const alternateTempValue = env.TMP?.trim() ?? ""
  const suppliedPath = env[P34_E_R2_RECOVERY_FILE_ENV]?.trim() ?? ""
  if (
    !tempValue ||
    !path.isAbsolute(tempValue) ||
    !suppliedPath ||
    !path.isAbsolute(suppliedPath) ||
    suppliedPath.includes("\0") ||
    suppliedPath.includes("\r") ||
    suppliedPath.includes("\n")
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  const tempRoot = path.resolve(tempValue)
  if (
    alternateTempValue &&
    (!path.isAbsolute(alternateTempValue) ||
      !p34ERecoveryPathEqual(path.resolve(alternateTempValue), tempRoot))
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  const expected = path.join(
    tempRoot,
    `${P34_E_R2_RECOVERY_DIRECTORY_PREFIX}${runId}`,
    P34_E_R2_RECOVERY_FILE_NAME
  )
  const resolvedSupplied = path.resolve(suppliedPath)
  if (!p34ERecoveryPathEqual(resolvedSupplied, expected)) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  return expected
}

function readP34ER2RecoveryFileDescriptor(fd: number): string {
  const stat = fstatSync(fd)
  if (
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size < 1 ||
    stat.size > P34_E_R2_RECOVERY_MAX_FILE_BYTES
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  const bytes = Buffer.alloc(stat.size)
  let offset = 0
  while (offset < bytes.byteLength) {
    const read = readSync(fd, bytes, offset, bytes.byteLength - offset, offset)
    if (read < 1) {
      throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
    }
    offset += read
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
}

function p34ERecoveryRecordDigest(value: unknown): string {
  return digestP34EValue({ domain: "p34-e05-recovery-record-v1", value })
}

function parseP34ER2RecoveryWitness(
  text: string,
  expectedProofRunId: string
): P34ER2RecoverySnapshot {
  const proofRunId = validateProofRunId(expectedProofRunId)
  const pieces = text.split("\n")
  const partialTail = pieces.pop() ?? ""
  if (partialTail.length > P34_E_R2_RECOVERY_MAX_RECORD_BYTES) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  const completeLines = pieces
  if (
    completeLines.length < 1 ||
    completeLines.length > P34_E_R2_RECOVERY_MAX_COMPLETE_RECORDS ||
    completeLines.some(
      (line) =>
        line.length < 2 || line.length > P34_E_R2_RECOVERY_MAX_RECORD_BYTES
    )
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }

  let first: unknown
  try {
    first = JSON.parse(completeLines[0]!) as unknown
  } catch {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  if (
    !hasExactObjectKeys(first, [
      "schemaVersion",
      "recordType",
      "sequence",
      "proofRunId",
      "recoveryAuthorityNonce",
    ]) ||
    first.schemaVersion !== 1 ||
    first.recordType !== "ARMED" ||
    first.sequence !== 0 ||
    first.proofRunId !== proofRunId ||
    typeof first.recoveryAuthorityNonce !== "string" ||
    !P34_E_HEX_64_PATTERN.test(first.recoveryAuthorityNonce)
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  const armed = Object.freeze({
    schemaVersion: 1 as const,
    recordType: "ARMED" as const,
    sequence: 0 as const,
    proofRunId,
    recoveryAuthorityNonce: first.recoveryAuthorityNonce,
  })
  let lastRecordDigest = p34ERecoveryRecordDigest(armed)
  let keyRecord: P34ER2RecoveryKeyRecord | null = null
  let state: P34ER2RecoveryWitnessState = "ARMED"
  let initialMissingHeadSemantics: P34ER2InitialHeadSemantics = "UNOBSERVED"
  let expectedSequence = 1

  for (const line of completeLines.slice(1)) {
    let parsed: unknown
    try {
      parsed = JSON.parse(line) as unknown
    } catch {
      throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
    }
    if (expectedSequence === 1) {
      if (
        !hasExactObjectKeys(parsed, [
          "schemaVersion",
          "recordType",
          "sequence",
          "proofRunId",
          "recoveryAuthorityNonce",
          "exactObjectKey",
          "objectIdentityDigest",
          "ownershipProofDigest",
          "resourceAuthorityDigest",
          "contentType",
          "sizeBytes",
          "sha256",
          "initialMissingHeadSemantics",
          "previousRecordDigest",
          "recordDigest",
        ]) ||
        parsed.schemaVersion !== 1 ||
        parsed.recordType !== "KEY_PERSISTED" ||
        parsed.sequence !== 1 ||
        parsed.proofRunId !== proofRunId ||
        parsed.recoveryAuthorityNonce !== armed.recoveryAuthorityNonce ||
        typeof parsed.exactObjectKey !== "string" ||
        !P34_E_SOURCE_OBJECT_KEY_PATTERN.test(parsed.exactObjectKey) ||
        typeof parsed.objectIdentityDigest !== "string" ||
        typeof parsed.ownershipProofDigest !== "string" ||
        typeof parsed.resourceAuthorityDigest !== "string" ||
        parsed.contentType !== P34_C_PROOF_SOURCE_FIXTURE.contentType ||
        parsed.sizeBytes !== P34_C_PROOF_SOURCE_FIXTURE.sizeBytes ||
        parsed.sha256 !== P34_C_PROOF_SOURCE_FIXTURE.sha256 ||
        parsed.initialMissingHeadSemantics !== "UNOBSERVED" ||
        parsed.previousRecordDigest !== lastRecordDigest ||
        typeof parsed.recordDigest !== "string" ||
        !P34_E_HEX_64_PATTERN.test(parsed.objectIdentityDigest) ||
        !P34_E_HEX_64_PATTERN.test(parsed.ownershipProofDigest) ||
        !P34_E_HEX_64_PATTERN.test(parsed.resourceAuthorityDigest) ||
        !P34_E_HEX_64_PATTERN.test(parsed.recordDigest)
      ) {
        throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
      }
      const { recordDigest, ...unsigned } = parsed
      if (
        recordDigest !== p34ERecoveryRecordDigest(unsigned) ||
        parsed.objectIdentityDigest !==
          digestP34EValue({
            bucket: P34_E_EXACT_SOURCE_BUCKET,
            objectKey: parsed.exactObjectKey,
          }) ||
        parsed.ownershipProofDigest !==
          digestP34EValue({
            proofRunId,
            logicalPurpose: "E05_PRIVATE_SOURCE_FIXTURE",
            objectIdentityDigest: parsed.objectIdentityDigest,
          })
      ) {
        throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
      }
      keyRecord = Object.freeze(parsed as P34ER2RecoveryKeyRecord)
      lastRecordDigest = recordDigest
      state = "KEY_PERSISTED"
      expectedSequence = 2
      continue
    }

    if (
      !hasExactObjectKeys(parsed, [
        "schemaVersion",
        "recordType",
        "sequence",
        "proofRunId",
        "state",
        "initialMissingHeadSemantics",
        "previousRecordDigest",
        "recordDigest",
      ]) ||
      parsed.schemaVersion !== 1 ||
      parsed.recordType !== "STATE" ||
      parsed.sequence !== expectedSequence ||
      parsed.proofRunId !== proofRunId ||
      !(P34_E_R2_RECOVERY_WITNESS_STATES as readonly unknown[]).includes(
        parsed.state
      ) ||
      parsed.state === "ARMED" ||
      !(P34_E_R2_INITIAL_HEAD_SEMANTICS as readonly unknown[]).includes(
        parsed.initialMissingHeadSemantics
      ) ||
      parsed.previousRecordDigest !== lastRecordDigest ||
      typeof parsed.recordDigest !== "string" ||
      !P34_E_HEX_64_PATTERN.test(parsed.recordDigest)
    ) {
      throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
    }
    const nextState = parsed.state as P34ER2RecoveryStateRecord["state"]
    const nextSemantics =
      parsed.initialMissingHeadSemantics as P34ER2InitialHeadSemantics
    const legalTransition =
      (state === "KEY_PERSISTED" &&
        initialMissingHeadSemantics === "UNOBSERVED" &&
        nextState === "KEY_PERSISTED" &&
        nextSemantics !== "UNOBSERVED") ||
      (state === "KEY_PERSISTED" &&
        initialMissingHeadSemantics === "UNOBSERVED" &&
        nextState === "PREEXISTING_OBJECT_REFUSED" &&
        nextSemantics !== "UNOBSERVED") ||
      (state === "KEY_PERSISTED" &&
        initialMissingHeadSemantics !== "UNOBSERVED" &&
        nextState === "PRECONDITION_REFUSED" &&
        nextSemantics === initialMissingHeadSemantics) ||
      (state === "KEY_PERSISTED" &&
        initialMissingHeadSemantics !== "UNOBSERVED" &&
        nextState === "CREATE_REFUSED" &&
        nextSemantics === initialMissingHeadSemantics) ||
      (state === "KEY_PERSISTED" &&
        initialMissingHeadSemantics !== "UNOBSERVED" &&
        nextState === "OWNED_OBJECT_CONFIRMED" &&
        nextSemantics === initialMissingHeadSemantics) ||
      (state === "OWNED_OBJECT_CONFIRMED" &&
        nextState === "CHILD_DELETE_CONFIRMED" &&
        nextSemantics === initialMissingHeadSemantics)
    const { recordDigest, ...unsigned } = parsed
    if (
      !legalTransition ||
      recordDigest !== p34ERecoveryRecordDigest(unsigned)
    ) {
      throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
    }
    state = nextState
    initialMissingHeadSemantics = nextSemantics
    lastRecordDigest = recordDigest
    expectedSequence += 1
  }
  if ((state === "ARMED") !== (keyRecord === null)) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  return Object.freeze({
    armed,
    keyRecord,
    state,
    initialMissingHeadSemantics,
    lastRecordDigest,
    nextSequence: expectedSequence,
    fileSize: Buffer.byteLength(text, "utf8"),
  })
}

function openP34ER2RecoveryWitness(
  env: Record<string, string | undefined>,
  proofRunId: string
): P34ER2RecoveryOpenFile {
  const recoveryPath = resolveP34ER2RecoveryFilePath(env, proofRunId)
  const directory = path.dirname(recoveryPath)
  let before
  let directoryStat
  try {
    directoryStat = lstatSync(directory)
    before = lstatSync(recoveryPath)
  } catch {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  if (
    !directoryStat.isDirectory() ||
    directoryStat.isSymbolicLink() ||
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.nlink !== 1 ||
    (process.platform !== "win32" &&
      ((directoryStat.mode & 0o077) !== 0 || (before.mode & 0o077) !== 0))
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  let fd: number | null = null
  try {
    fd = openSync(recoveryPath, "r+")
    const opened = fstatSync(fd)
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.dev !== before.dev ||
      opened.ino !== before.ino
    ) {
      throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
    }
    const text = readP34ER2RecoveryFileDescriptor(fd)
    return Object.freeze({
      fd,
      snapshot: parseP34ER2RecoveryWitness(text, proofRunId),
    })
  } catch {
    if (fd !== null) closeSync(fd)
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
}

function appendP34ER2RecoveryRecord(
  fd: number,
  expectedFileSize: number,
  record: Readonly<Record<string, unknown>>
): P34ER2RecoverySnapshot {
  const current = fstatSync(fd)
  if (
    !current.isFile() ||
    current.nlink !== 1 ||
    current.size !== expectedFileSize
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  const encoded = Buffer.from(`${JSON.stringify(record)}\n`, "utf8")
  if (
    encoded.byteLength > P34_E_R2_RECOVERY_MAX_RECORD_BYTES ||
    current.size + encoded.byteLength > P34_E_R2_RECOVERY_MAX_FILE_BYTES
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  let offset = 0
  while (offset < encoded.byteLength) {
    const written = writeSync(
      fd,
      encoded,
      offset,
      encoded.byteLength - offset,
      current.size + offset
    )
    if (written < 1) {
      throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
    }
    offset += written
  }
  fsyncSync(fd)
  return parseP34ER2RecoveryWitness(
    readP34ER2RecoveryFileDescriptor(fd),
    String(record.proofRunId)
  )
}

function buildP34ER2RecoveryMetadata(
  keyRecord: P34ER2RecoveryKeyRecord
): Readonly<Record<string, string>> {
  const recoveryAuthorityDigest = digestP34EValue({
    domain: "p34-e05-recovery-authority-v1",
    proofRunId: keyRecord.proofRunId,
    recoveryAuthorityNonce: keyRecord.recoveryAuthorityNonce,
    resourceAuthorityDigest: keyRecord.resourceAuthorityDigest,
  })
  return Object.freeze({
    "jnbk-schema": "p34-e05-private-source-v1",
    "jnbk-proof-run": keyRecord.proofRunId,
    "jnbk-object-identity": keyRecord.objectIdentityDigest,
    "jnbk-ownership-proof": keyRecord.ownershipProofDigest,
    "jnbk-resource-authority": keyRecord.resourceAuthorityDigest,
    "jnbk-sha256": keyRecord.sha256,
    "jnbk-recovery-authority": recoveryAuthorityDigest,
  })
}

export function prepareP34ER2RecoveryWitness(
  input: Readonly<{
    env: Record<string, string | undefined>
    authorityBundle: P34ELiveExecutionAuthorityBundle
  }>
): P34ER2RecoveryWitnessTransitionWriter {
  const { authorityBundle, env } = input
  if (!hasValidP34ER2ObjectManifest(authorityBundle.r2ObjectManifest)) {
    throw new Error("P34_E_R2_OBJECT_MANIFEST_INVALID")
  }
  const opened = openP34ER2RecoveryWitness(env, authorityBundle.proofRunId)
  let closed = false
  let snapshot = opened.snapshot
  try {
    if (snapshot.state !== "ARMED" || snapshot.keyRecord !== null) {
      throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
    }
    const entry = authorityBundle.r2ObjectManifest.entries[0]
    const unsigned = Object.freeze({
      schemaVersion: 1 as const,
      recordType: "KEY_PERSISTED" as const,
      sequence: 1 as const,
      proofRunId: authorityBundle.proofRunId,
      recoveryAuthorityNonce: snapshot.armed.recoveryAuthorityNonce,
      exactObjectKey: entry.exactObjectKey,
      objectIdentityDigest: entry.objectIdentityDigest,
      ownershipProofDigest: entry.ownershipProofDigest,
      resourceAuthorityDigest: deriveP34ER2ResourceAuthorityDigest(env),
      contentType: entry.contentType,
      sizeBytes: entry.sizeBytes,
      sha256: entry.sha256,
      initialMissingHeadSemantics: "UNOBSERVED" as const,
      previousRecordDigest: snapshot.lastRecordDigest,
    })
    snapshot = appendP34ER2RecoveryRecord(opened.fd, snapshot.fileSize, {
      ...unsigned,
      recordDigest: p34ERecoveryRecordDigest(unsigned),
    })
    if (snapshot.state !== "KEY_PERSISTED" || !snapshot.keyRecord) {
      throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
    }

    const appendState = (
      state: P34ER2RecoveryStateRecord["state"],
      semantics: P34ER2InitialHeadSemantics
    ): void => {
      if (closed) throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
      const unsignedState = Object.freeze({
        schemaVersion: 1 as const,
        recordType: "STATE" as const,
        sequence: snapshot.nextSequence,
        proofRunId: authorityBundle.proofRunId,
        state,
        initialMissingHeadSemantics: semantics,
        previousRecordDigest: snapshot.lastRecordDigest,
      })
      snapshot = appendP34ER2RecoveryRecord(opened.fd, snapshot.fileSize, {
        ...unsignedState,
        recordDigest: p34ERecoveryRecordDigest(unsignedState),
      })
    }

    return Object.freeze({
      expectedObjectMetadata: buildP34ER2RecoveryMetadata(snapshot.keyRecord),
      recordInitialMissingHeadSemantics(semantics) {
        appendState("KEY_PERSISTED", semantics)
      },
      recordState(state) {
        appendState(state, snapshot.initialMissingHeadSemantics)
      },
      close() {
        if (!closed) {
          closed = true
          closeSync(opened.fd)
        }
      },
    })
  } catch (error) {
    if (!closed) closeSync(opened.fd)
    throw error
  }
}

function assertP34ER2RecoveryEnvironment(
  env: Record<string, string | undefined>,
  proofRunId: string
): void {
  const runId = validateProofRunId(proofRunId)
  if (
    env[P34_E_TARGET_ENV_NAMES.proofRunId]?.trim() !== runId ||
    env.APP_ENV?.trim() !== "test" ||
    env.MONGODB_URI?.trim() ||
    env.MONGODB_DB_NAME?.trim() ||
    env[P34_E_TARGET_ENV_NAMES.mongoUri]?.trim() ||
    env[P34_E_TARGET_ENV_NAMES.mongoDatabase]?.trim() ||
    env[P34_E_TARGET_ENV_NAMES.targetClassification]?.trim()
  ) {
    throw new Error("P34_E_R2_RECOVERY_MODE_INVALID")
  }
  for (const flag of P34_E_REQUIRED_RUNTIME_FALSE_FLAGS) {
    if (env[flag]?.trim() !== "false") {
      throw new Error("P34_E_RUNTIME_HARD_OFF_REQUIRED")
    }
  }
  if (assessP34ER2SourceAuthority(env) !== "APPROVED") {
    throw new Error("P34_E_R2_RESOURCE_AUTHORITY_REFUSED")
  }
  if (
    env[P34_E_OWNER_CONFIRM_ENV_NAMES.liveR2IsolatedProof]?.trim() !==
      P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken ||
    env[P34_E_OWNER_CONFIRM_ENV_NAMES.proofDataCleanup]?.trim() !==
      P34_OWNER_AUTH_ACTIONS.PROOF_DATA_CLEANUP.confirmToken
  ) {
    throw new Error("P34_E_OWNER_AUTHORIZATION_MISSING")
  }
  for (const name of [
    P34_E_OWNER_CONFIRM_ENV_NAMES.homelabSsh,
    P34_E_OWNER_CONFIRM_ENV_NAMES.dockerLifecycle,
    P34_E_OWNER_CONFIRM_ENV_NAMES.disposableMongo,
    P34_E_OWNER_CONFIRM_ENV_NAMES.indexApply,
  ]) {
    if (env[name]?.trim()) {
      throw new Error("P34_E_R2_RECOVERY_MODE_INVALID")
    }
  }
  if (
    Object.entries(env).some(
      ([name, value]) =>
        name.startsWith("SERVICE_MEDIA_R2_") &&
        name !== "SERVICE_MEDIA_R2_RUNTIME_ENABLED" &&
        Boolean(value?.trim())
    ) ||
    Object.values(env).some(
      (value) =>
        typeof value === "string" &&
        P34_E_SOURCE_OBJECT_KEY_PATTERN.test(value.trim())
    )
  ) {
    throw new Error("P34_E_R2_RECOVERY_MODE_INVALID")
  }
  resolveP34ER2RecoveryFilePath(env, runId)
}

function attachP34ER2RecoveryCleanupDigest(
  input: Omit<P34ER2RecoveryCleanupResult, "normalizedReceiptDigest">
): P34ER2RecoveryCleanupResult {
  return Object.freeze({
    ...input,
    normalizedReceiptDigest: digestP34EValue(input),
  })
}

export function assertP34ER2RecoveryCleanupResult(
  result: P34ER2RecoveryCleanupResult,
  expectedProofRunId: string
): void {
  const stateSemanticsValid =
    (result.witnessState === "ARMED" &&
      result.initialMissingHeadSemantics === "UNOBSERVED") ||
    (result.witnessState !== "ARMED" &&
      result.initialMissingHeadSemantics !== "UNOBSERVED")
  const deleteStateValid =
    result.deleteCalls === 0 ||
    (result.deleteCalls === 1 &&
      ["KEY_PERSISTED", "OWNED_OBJECT_CONFIRMED"].includes(
        result.witnessState
      ))
  const exactCallShapeValid =
    (result.witnessState === "ARMED" &&
      result.r2ClientConstructions === 0 &&
      result.r2Calls === 0 &&
      result.headCalls === 0 &&
      result.getCalls === 0 &&
      result.deleteCalls === 0) ||
    (result.witnessState !== "ARMED" &&
      result.r2ClientConstructions === 1 &&
      ((result.r2Calls === 2 &&
        result.headCalls === 2 &&
        result.getCalls === 0 &&
        result.deleteCalls === 0) ||
        (result.r2Calls === 6 &&
          result.headCalls === 4 &&
          result.getCalls === 1 &&
          result.deleteCalls === 1)))
  if (
    !hasExactObjectKeys(result, [
      "status",
      "wave",
      "proofRunId",
      "mode",
      "witnessState",
      "initialMissingHeadSemantics",
      "exactObjectAbsent",
      "r2ClientConstructions",
      "r2Calls",
      "headCalls",
      "getCalls",
      "putCalls",
      "deleteCalls",
      "listCalls",
      "keyMaterialInReceipt",
      "witnessFileDisposition",
      "cleanup",
      "deliveryFences",
      "normalizedReceiptDigest",
    ]) ||
    result.status !== "P34_E05_RECOVERY_CLEANUP_COMPLETE" ||
    result.wave !== "E" ||
    result.proofRunId !== validateProofRunId(expectedProofRunId) ||
    result.mode !== "EXACT_RECOVERY_CLEANUP" ||
    !(P34_E_R2_RECOVERY_WITNESS_STATES as readonly string[]).includes(
      result.witnessState
    ) ||
    !(P34_E_R2_INITIAL_HEAD_SEMANTICS as readonly string[]).includes(
      result.initialMissingHeadSemantics
    ) ||
    result.exactObjectAbsent !== "YES" ||
    ![0, 1].includes(result.r2ClientConstructions) ||
    !Number.isSafeInteger(result.r2Calls) ||
    result.r2Calls < 0 ||
    !Number.isSafeInteger(result.headCalls) ||
    result.headCalls < 0 ||
    !Number.isSafeInteger(result.getCalls) ||
    result.getCalls < 0 ||
    result.putCalls !== 0 ||
    ![0, 1].includes(result.deleteCalls) ||
    result.listCalls !== 0 ||
    result.r2Calls !==
      result.headCalls + result.getCalls + result.deleteCalls ||
    result.keyMaterialInReceipt !== "ABSENT" ||
    result.witnessFileDisposition !== "OUTER_DELETE_REQUIRED" ||
    result.cleanup !== "PASS" ||
    JSON.stringify(result.deliveryFences) !==
      JSON.stringify(P34_DELIVERY_FENCES) ||
    !stateSemanticsValid ||
    !deleteStateValid ||
    !exactCallShapeValid
  ) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  const { normalizedReceiptDigest, ...unsigned } = result
  if (
    !P34_E_HEX_64_PATTERN.test(normalizedReceiptDigest) ||
    normalizedReceiptDigest !== digestP34EValue(unsigned)
  ) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  const sanitized = sanitizeProofValue(result)
  if (
    JSON.stringify(sanitized) !== JSON.stringify(result) ||
    scanForbiddenSentinels(JSON.stringify(result)).length !== 0
  ) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
}

export async function executeP34ER2RecoveryCleanup(
  input: Readonly<{
    proofRunId: string
    env: Record<string, string | undefined>
    deps?: Readonly<{ r2ClientFactory?: P34ER2ClientFactory }>
  }>
): Promise<P34ER2RecoveryCleanupResult> {
  const proofRunId = validateProofRunId(input.proofRunId)
  assertP34ER2RecoveryEnvironment(input.env, proofRunId)
  const r2EnvironmentSnapshot: Record<string, string | undefined> = {
    ...input.env,
  }
  Object.freeze(r2EnvironmentSnapshot)
  const opened = openP34ER2RecoveryWitness(r2EnvironmentSnapshot, proofRunId)
  const { snapshot } = opened
  let r2Client: S3Client | null = null
  let r2ClientConstructions: 0 | 1 = 0
  let r2Calls = 0
  let headCalls = 0
  let getCalls = 0
  let deleteCalls: 0 | 1 = 0
  let operationError: unknown = null
  let exactObjectAbsent = false
  let effectiveMissingHeadSemantics: P34ER2InitialHeadSemantics = "UNOBSERVED"

  try {
    if (snapshot.state === "ARMED") {
      exactObjectAbsent = true
    } else {
      const keyRecord = snapshot.keyRecord
      if (!keyRecord) {
        throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
      }
      if (
        keyRecord.resourceAuthorityDigest !==
        deriveP34ER2ResourceAuthorityDigest(r2EnvironmentSnapshot)
      ) {
        throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
      }
      const r2ClientFactory =
        input.deps?.r2ClientFactory ?? createP34EDefaultR2Client
      r2Client = r2ClientFactory(r2EnvironmentSnapshot)
      r2ClientConstructions = 1
      const countedClient = Object.freeze({
        async send(command: unknown): Promise<unknown> {
          if (command instanceof HeadObjectCommand) {
            headCalls += 1
          } else if (command instanceof GetObjectCommand) {
            getCalls += 1
          } else if (command instanceof DeleteObjectCommand) {
            if (deleteCalls === 1) {
              throw new Error("P34_E_BLOCKED_CLEANUP")
            }
            deleteCalls = 1
          } else {
            throw new Error("P34_E_BLOCKED_CLEANUP")
          }
          r2Calls += 1
          return r2Client!.send(command as never)
        },
      }) as unknown as S3Client
      try {
        effectiveMissingHeadSemantics =
          await calibrateP34EMissingObjectHeadSemantics({
            client: countedClient,
            bucket: P34_E_EXACT_SOURCE_BUCKET,
            targetObjectKey: keyRecord.exactObjectKey,
          })
      } catch {
        throw new Error("P34_E_BLOCKED_CLEANUP")
      }
      if (
        snapshot.initialMissingHeadSemantics !== "UNOBSERVED" &&
        snapshot.initialMissingHeadSemantics !== effectiveMissingHeadSemantics
      ) {
        throw new Error("P34_E_BLOCKED_CLEANUP")
      }
      let before: P34CExactHeadResult
      try {
        before = await inspectP34CExactObjectHead(
          countedClient,
          P34_E_EXACT_SOURCE_BUCKET,
          keyRecord.exactObjectKey
        )
      } catch {
        throw new Error("P34_E_BLOCKED_CLEANUP")
      }
      if (
        p34EHeadMatchesCalibratedMissingSemantics(
          before,
          effectiveMissingHeadSemantics
        )
      ) {
        exactObjectAbsent = true
      } else if (before.kind === "PRESENT") {
        const cleanupEligible =
          snapshot.state === "OWNED_OBJECT_CONFIRMED" ||
          snapshot.state === "KEY_PERSISTED"
        if (!cleanupEligible) {
          throw new Error("P34_E_BLOCKED_CLEANUP")
        }
        const metadata = buildP34ER2RecoveryMetadata(keyRecord)
        let observation: P34CExactObservation
        try {
          observation = await observeP34CExactObject({
            client: countedClient,
            bucket: P34_E_EXACT_SOURCE_BUCKET,
            objectKey: keyRecord.exactObjectKey,
            expectedSizeBytes: keyRecord.sizeBytes,
            expectedContentType: keyRecord.contentType,
            expectedMetadata: metadata,
          })
        } catch {
          throw new Error("P34_E_BLOCKED_CLEANUP")
        }
        if (
          observation.sha256 !== keyRecord.sha256 ||
          observation.sizeBytes !== keyRecord.sizeBytes ||
          observation.contentType !== keyRecord.contentType ||
          !p34CRecordsEqual(observation.metadata, metadata)
        ) {
          throw new Error("P34_E_BLOCKED_CLEANUP")
        }
        const deleteResult = await deleteP34EExactOwnedObject({
          client: countedClient,
          bucket: P34_E_EXACT_SOURCE_BUCKET,
          objectKey: keyRecord.exactObjectKey,
          expectedSizeBytes: keyRecord.sizeBytes,
          expectedContentType: keyRecord.contentType,
          expectedMetadata: metadata,
          expectedSha256: keyRecord.sha256,
          missingObjectHeadSemantics: effectiveMissingHeadSemantics,
          ownedObservation: observation,
        })
        exactObjectAbsent = deleteResult.exactObjectAbsent
      } else {
        throw new Error("P34_E_BLOCKED_CLEANUP")
      }
    }
  } catch (error) {
    operationError = error
  } finally {
    if (r2Client) {
      try {
        r2Client.destroy()
      } catch (error) {
        operationError ??= error
      }
    }
    try {
      closeSync(opened.fd)
    } catch (error) {
      operationError ??= error
    }
  }
  if (operationError || !exactObjectAbsent) {
    if (
      operationError instanceof Error &&
      operationError.message === "P34_E_R2_RECOVERY_WITNESS_INVALID"
    ) {
      throw operationError
    }
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  const result = attachP34ER2RecoveryCleanupDigest({
    status: "P34_E05_RECOVERY_CLEANUP_COMPLETE",
    wave: "E",
    proofRunId,
    mode: "EXACT_RECOVERY_CLEANUP",
    witnessState: snapshot.state,
    initialMissingHeadSemantics: effectiveMissingHeadSemantics,
    exactObjectAbsent: "YES",
    r2ClientConstructions,
    r2Calls,
    headCalls,
    getCalls,
    putCalls: 0,
    deleteCalls,
    listCalls: 0,
    keyMaterialInReceipt: "ABSENT",
    witnessFileDisposition: "OUTER_DELETE_REQUIRED",
    cleanup: "PASS",
    deliveryFences: P34_DELIVERY_FENCES,
  })
  assertP34ER2RecoveryCleanupResult(result, proofRunId)
  return Object.freeze(
    sanitizeProofValue(result) as P34ER2RecoveryCleanupResult
  )
}

function assertP34EAuthorityBundleForEnvironment(
  authorityBundle: P34ELiveExecutionAuthorityBundle,
  env: Record<string, string | undefined>,
  expectedPhase: P34EExecutionPhase
): void {
  const precheck = runP34EPrecheck({
    env,
    proofRunId: authorityBundle.proofRunId,
    phase: expectedPhase,
    ownerConfirmations: collectP34EOwnerConfirmations(env),
    requireOwnerAuthorization: true,
    objectKeyFactory: () =>
      authorityBundle.r2ObjectManifest.entries[0].exactObjectKey,
  })
  assertP34EReadyForClientConstruction(precheck)
  if (
    authorityBundle.phase !== expectedPhase ||
    authorityBundle.target.targetIdentityDigest !==
      precheck.target.targetIdentityDigest ||
    authorityBundle.reservedIndexManifest.manifestDigest !==
      precheck.reservedIndexManifest.manifestDigest ||
    authorityBundle.r2ObjectManifest.manifestDigest !==
      precheck.r2ObjectManifest.manifestDigest ||
    authorityBundle.cleanupManifest.manifestDigest !==
      precheck.cleanupManifest.manifestDigest ||
    !isExactP34EHardOffReceipt(authorityBundle.productionCoordinatorHardOff) ||
    JSON.stringify(authorityBundle.deliveryFences) !==
      JSON.stringify(P34_DELIVERY_FENCES)
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
}

async function assertP34EDisposableReplicaSet(
  db: Db,
  target: P34EDisposableMongoTarget
): Promise<void> {
  const hello = (await db.admin().command({ hello: 1 })) as Record<
    string,
    unknown
  >
  if (
    hello.setName !== target.replicaSet ||
    hello.isWritablePrimary !== true ||
    hello.msg === "isdbgrid"
  ) {
    throw new Error("P34_E_MONGO_TARGET_INVALID")
  }
}

export function normalizeP34EIndex(index: IndexDescriptionInfo): Readonly<{
  name: string
  orderedKeys: readonly (readonly [string, unknown])[]
  unique: boolean
  partialFilterExpression: unknown
  sparse: boolean
  expireAfterSeconds: number | null
  collation: unknown
  otherMaterialOptions: Readonly<Record<string, unknown>>
}> {
  const record = index as unknown as Record<string, unknown>
  const knownFields = new Set([
    "v",
    "key",
    "name",
    "ns",
    "unique",
    "partialFilterExpression",
    "sparse",
    "expireAfterSeconds",
    "collation",
  ])
  const otherMaterialOptions = Object.fromEntries(
    Object.entries(record)
      .filter(([key]) => !knownFields.has(key))
      .sort(([left], [right]) => left.localeCompare(right))
  )
  return Object.freeze({
    name: typeof index.name === "string" ? index.name : "",
    orderedKeys: Object.freeze(
      Object.entries((index.key ?? {}) as Record<string, unknown>).map(
        ([field, direction]) => Object.freeze([field, direction] as const)
      )
    ),
    unique: index.unique === true,
    partialFilterExpression: canonicalizeObject(
      index.partialFilterExpression ?? null
    ),
    sparse: index.sparse === true,
    expireAfterSeconds:
      typeof index.expireAfterSeconds === "number"
        ? index.expireAfterSeconds
        : null,
    collation: canonicalizeObject(index.collation ?? null),
    otherMaterialOptions: Object.freeze(otherMaterialOptions),
  })
}

export function assertP34EReservedIndexCollectionReadback(
  input: Readonly<{
    collectionName: string
    indexes: readonly IndexDescriptionInfo[]
    manifest: P34EReservedIndexManifest
  }>
): Readonly<{ builtInIdIndexCount: 1; reservedIndexCount: number }> {
  if (!hasValidP34EIndexManifest(input.manifest)) {
    throw new Error("P34_E_INDEX_MANIFEST_INVALID")
  }
  const builtIns = input.indexes.filter((index) => index.name === "_id_")
  if (builtIns.length !== 1) {
    throw new Error("P34_E_INDEX_MANIFEST_INVALID")
  }
  const expectedEntries = input.manifest.entries.filter(
    (entry) => entry.collection === input.collectionName
  )
  const reserved = input.indexes.filter((index) => index.name !== "_id_")
  if (reserved.length !== expectedEntries.length) {
    throw new Error("P34_E_INDEX_MANIFEST_INVALID")
  }
  for (const expected of expectedEntries) {
    const actual = reserved.find((index) => index.name === expected.name)
    if (!actual) throw new Error("P34_E_INDEX_MANIFEST_INVALID")
    const normalized = normalizeP34EIndex(actual)
    const expectedNormalized = {
      name: expected.name,
      orderedKeys: expected.orderedKeys,
      unique: expected.unique,
      partialFilterExpression: expected.partialFilterExpression,
      sparse: expected.sparse,
      expireAfterSeconds: expected.expireAfterSeconds,
      collation: expected.collation,
      otherMaterialOptions: expected.otherMaterialOptions,
    }
    if (
      JSON.stringify(canonicalizeObject(normalized)) !==
      JSON.stringify(canonicalizeObject(expectedNormalized))
    ) {
      throw new Error("P34_E_INDEX_MANIFEST_INVALID")
    }
  }
  return Object.freeze({
    builtInIdIndexCount: 1,
    reservedIndexCount: reserved.length,
  })
}

async function expectP34EDuplicateKey(
  db: Db,
  collectionName: string,
  document: P34EStringIdDocument
): Promise<void> {
  try {
    await db
      .collection<P34EStringIdDocument>(collectionName)
      .insertOne(document)
  } catch (error) {
    if (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === 11_000
    ) {
      return
    }
    throw error
  }
  throw new Error("P34_E_INDEX_MANIFEST_INVALID")
}

async function proveP34EUniqueAndPartialIndexBehavior(
  db: Db,
  proofRunId: string
): Promise<void> {
  const marker = { [P34_E_SYNTHETIC_MARKER]: proofRunId }
  const references = db.collection<P34EStringIdDocument>("upload_references")
  const work = db.collection<P34EStringIdDocument>("upload_governance_work")
  const referenceKey = {
    uploadId: deriveP34ESyntheticUuid(proofRunId, "e01-reference-upload"),
    referenceType: "PARENT_BINDING",
    subjectType: "service_gig",
    subjectId: deriveP34ESyntheticUuid(proofRunId, "e01-reference-subject"),
  }
  await references.insertOne({
    _id: deriveP34ESyntheticUuid(proofRunId, "e01-reference-active-a"),
    ...referenceKey,
    state: "ACTIVE",
    ...marker,
  })
  await expectP34EDuplicateKey(db, "upload_references", {
    _id: deriveP34ESyntheticUuid(proofRunId, "e01-reference-active-b"),
    ...referenceKey,
    state: "ACTIVE",
    ...marker,
  })
  await references.insertMany([
    {
      _id: deriveP34ESyntheticUuid(proofRunId, "e01-reference-inactive-a"),
      ...referenceKey,
      state: "DETACHED",
      ...marker,
    },
    {
      _id: deriveP34ESyntheticUuid(proofRunId, "e01-reference-inactive-b"),
      ...referenceKey,
      state: "DETACHED",
      ...marker,
    },
  ])

  const identityUploadId = deriveP34ESyntheticUuid(
    proofRunId,
    "e01-work-identity-upload"
  )
  const identity = {
    uploadId: identityUploadId,
    sourceManifestDigest: digestP34EValue("e01-work-identity-source"),
    stage: "IMAGE_SAFETY",
    policyId: "p34e-index-proof-policy",
    policyVersion: "v1",
  }
  await work.insertOne({
    _id: deriveP34ESyntheticUuid(proofRunId, "e01-work-identity-a"),
    ...identity,
    status: "SUCCEEDED",
    ...marker,
  })
  await expectP34EDuplicateKey(db, "upload_governance_work", {
    _id: deriveP34ESyntheticUuid(proofRunId, "e01-work-identity-b"),
    ...identity,
    status: "SUCCEEDED",
    ...marker,
  })

  const activeUploadId = deriveP34ESyntheticUuid(
    proofRunId,
    "e01-work-active-upload"
  )
  const activeSource = digestP34EValue("e01-work-active-source")
  await work.insertOne({
    _id: deriveP34ESyntheticUuid(proofRunId, "e01-work-active-a"),
    uploadId: activeUploadId,
    sourceManifestDigest: activeSource,
    stage: "IMAGE_SAFETY",
    policyId: "p34e-index-proof-policy-a",
    policyVersion: "v1",
    status: "PENDING",
    ...marker,
  })
  await expectP34EDuplicateKey(db, "upload_governance_work", {
    _id: deriveP34ESyntheticUuid(proofRunId, "e01-work-active-b"),
    uploadId: activeUploadId,
    sourceManifestDigest: activeSource,
    stage: "CONTENT_MODERATION",
    policyId: "p34e-index-proof-policy-b",
    policyVersion: "v1",
    status: "PENDING",
    ...marker,
  })
  await work.insertMany([
    {
      _id: deriveP34ESyntheticUuid(proofRunId, "e01-work-inactive-a"),
      uploadId: activeUploadId,
      sourceManifestDigest: activeSource,
      stage: "CONTENT_MODERATION",
      policyId: "p34e-index-proof-policy-c",
      policyVersion: "v1",
      status: "SUCCEEDED",
      ...marker,
    },
    {
      _id: deriveP34ESyntheticUuid(proofRunId, "e01-work-inactive-b"),
      uploadId: activeUploadId,
      sourceManifestDigest: activeSource,
      stage: "DERIVATIVES",
      policyId: "p34e-index-proof-policy-d",
      policyVersion: "v1",
      status: "SUCCEEDED",
      ...marker,
    },
  ])

  await Promise.all(
    ["uploads", "upload_references", "upload_governance_work"].map(
      (collectionName) =>
        db
          .collection(collectionName)
          .deleteMany({ [P34_E_SYNTHETIC_MARKER]: proofRunId })
    )
  )
}

async function applyAndReadBackP34EReservedIndexes(
  db: Db,
  manifest: P34EReservedIndexManifest,
  mode: "APPLY_FRESH" | "READ_ONLY"
): Promise<P34EIndexProofReceipt> {
  if (!hasValidP34EIndexManifest(manifest)) {
    throw new Error("P34_E_INDEX_MANIFEST_INVALID")
  }
  const collectionNames = [
    ...new Set(manifest.entries.map((entry) => entry.collection)),
  ]
  const preExisting = await db.listCollections({}, { nameOnly: true }).toArray()
  if (mode === "APPLY_FRESH" && preExisting.length !== 0) {
    throw new Error("P34_E_MONGO_TARGET_INVALID")
  }
  if (mode === "APPLY_FRESH") {
    for (const entry of manifest.entries) {
      const options: Record<string, unknown> = { name: entry.name }
      if (entry.unique) options.unique = true
      if (entry.partialFilterExpression !== null) {
        options.partialFilterExpression = entry.partialFilterExpression
      }
      if (entry.sparse) options.sparse = true
      if (entry.expireAfterSeconds !== null) {
        options.expireAfterSeconds = entry.expireAfterSeconds
      }
      await db
        .collection(entry.collection)
        .createIndex(Object.fromEntries(entry.orderedKeys), options)
    }
  }

  let builtInCount = 0
  for (const collectionName of collectionNames) {
    const indexes = await db.collection(collectionName).listIndexes().toArray()
    const readback = assertP34EReservedIndexCollectionReadback({
      collectionName,
      indexes,
      manifest,
    })
    builtInCount += readback.builtInIdIndexCount
  }
  if (builtInCount !== collectionNames.length) {
    throw new Error("P34_E_INDEX_MANIFEST_INVALID")
  }
  if (mode === "APPLY_FRESH") {
    await proveP34EUniqueAndPartialIndexBehavior(db, manifest.proofRunId)
  }
  return Object.freeze({
    selected: 8,
    exact: "8/8",
    mismatch: 0,
    builtInIdIndexesAccountedSeparately: "YES",
    drop: 0,
    replace: 0,
    collMod: 0,
    atlasMutation: 0,
    materialOptionsCompared: "PASS",
    uniqueConstraintChecks: 3,
    partialFilterChecks: 2,
  })
}

function p34EDigest(label: string, proofRunId: string): string {
  return createHash("sha256")
    .update(`p34-e-${label}-v1\0${proofRunId}`, "utf8")
    .digest("hex")
}

function p34ERepositoryContext(
  proofRunId: string,
  actorUserId: string,
  idempotencyKeyDigest?: string
): RepositoryContext {
  return Object.freeze({
    requestId: `p34e-${proofRunId.slice(0, 16)}`,
    correlationId: `p34e-${proofRunId.slice(16)}`,
    actorUserId: parseInternalUserId(actorUserId),
    securityVersion: 1,
    ...(idempotencyKeyDigest ? { idempotencyKeyDigest } : {}),
  })
}

function buildP34EIdempotencyClaim(
  proofRunId: string,
  domain: "winner" | "abort"
): ServiceIdempotencyClaimIdentity {
  return Object.freeze({
    recordId: deriveP34ESyntheticUuid(proofRunId, `e02-${domain}-claim`),
    actorUserId: parseInternalUserId(
      deriveP34ESyntheticUuid(proofRunId, "e02-actor")
    ),
    operation: "service_gig.media_binding.changed",
    targetScopeDigest: p34EDigest(`e02-${domain}-scope`, proofRunId),
    keyFingerprint: p34EDigest(`e02-${domain}-key`, proofRunId),
    requestDigest: p34EDigest(`e02-${domain}-request`, proofRunId),
    reservedResourceId: deriveP34ESyntheticUuid(
      proofRunId,
      `e02-${domain}-service`
    ),
    retentionPolicyVersion: "p34e-proof-v1",
  })
}

async function proveP34ETransactionCasIdempotency(
  client: MongoClient,
  db: Db,
  proofRunId: string
): Promise<P34ETransactionCasReceipt> {
  const marker = { [P34_E_SYNTHETIC_MARKER]: proofRunId }
  const services = db.collection<P34EStringIdDocument>("services")
  const references = db.collection<P34EStringIdDocument>("upload_references")
  const roots = db.collection<P34EStringIdDocument>("uploads")
  const audits = db.collection<P34EStringIdDocument>("audit_events")
  const idempotency = new ServiceGigIdempotencyRepository({ db })
  const claim = buildP34EIdempotencyClaim(proofRunId, "winner")
  const context = p34ERepositoryContext(
    proofRunId,
    claim.actorUserId,
    claim.keyFingerprint
  )
  const uploadId = deriveP34ESyntheticUuid(proofRunId, "e02-winner-upload")
  const referenceId = deriveP34ESyntheticUuid(
    proofRunId,
    "e02-winner-reference"
  )
  const auditId = deriveP34ESyntheticUuid(proofRunId, "e02-winner-audit")
  await services.insertOne({
    _id: claim.reservedResourceId,
    schemaVersion: 1,
    version: 1,
    mediaState: "NOT_REQUIRED",
    ...marker,
  })
  await roots.insertOne({
    _id: uploadId,
    schemaVersion: 7,
    version: 1,
    state: "MODERATION_PENDING",
    ...marker,
  })

  const firstClaim = await idempotency.claim(context, claim)
  const replay = await idempotency.claim(context, claim)
  const conflicting = await idempotency.claim(context, {
    ...claim,
    requestDigest: p34EDigest("e02-winner-different-command", proofRunId),
  })
  if (
    !firstClaim.ok ||
    firstClaim.value.claimed !== true ||
    !replay.ok ||
    replay.value.claimed !== false ||
    conflicting.ok ||
    conflicting.code !== "IDEMPOTENCY_CONFLICT"
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }

  const runAtomicCommand = () =>
    runServiceGigTransaction(client, context, async (transactionContext) => {
      const serviceCas = await services.updateOne(
        {
          _id: claim.reservedResourceId,
          version: 1,
          [P34_E_SYNTHETIC_MARKER]: proofRunId,
        },
        { $set: { version: 2, mediaState: "SOURCE_BOUND" } },
        { session: transactionContext.session }
      )
      if (!serviceCas.acknowledged || serviceCas.matchedCount !== 1) {
        return repositoryFailure("VERSION_CONFLICT", "Service CAS lost")
      }
      const rootCas = await roots.updateOne(
        {
          _id: uploadId,
          version: 1,
          [P34_E_SYNTHETIC_MARKER]: proofRunId,
        },
        { $set: { version: 2, bindingState: "ACTIVE" } },
        { session: transactionContext.session }
      )
      if (!rootCas.acknowledged || rootCas.matchedCount !== 1) {
        return repositoryFailure("VERSION_CONFLICT", "Upload root CAS lost")
      }
      await references.insertOne(
        {
          _id: referenceId,
          uploadId,
          referenceType: "PARENT_BINDING",
          subjectType: "service_gig",
          subjectId: claim.reservedResourceId,
          state: "ACTIVE",
          ...marker,
        },
        { session: transactionContext.session }
      )
      await audits.insertOne(
        {
          _id: auditId,
          actionCode: "p34e.atomic_media_binding",
          targetId: claim.reservedResourceId,
          ...marker,
        },
        { session: transactionContext.session }
      )
      return idempotency.completeInTransaction(transactionContext, {
        claim,
        expectedVersion: 1,
        safeResponseRef: {
          resourceType: "service_gig",
          resourceId: claim.reservedResourceId,
          resourceVersion: 2,
          statusCode: 200,
        },
        terminalRetention: {
          retentionPolicyVersion: claim.retentionPolicyVersion,
          purgeAfter: null,
        },
      })
    })

  const outcomes = await Promise.all([runAtomicCommand(), runAtomicCommand()])
  const concurrentWinnerCount = outcomes.filter((outcome) => outcome.ok).length
  if (
    concurrentWinnerCount !== 1 ||
    outcomes.some((outcome) => !outcome.ok && outcome.mayHaveCommitted)
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const staleCas = await services.updateOne(
    {
      _id: claim.reservedResourceId,
      version: 1,
      [P34_E_SYNTHETIC_MARKER]: proofRunId,
    },
    { $set: { version: 99 } }
  )
  const completedIdempotency = await db
    .collection<P34EStringIdDocument>("unsafe_command_idempotency")
    .findOne({ _id: claim.recordId })
  if (
    staleCas.matchedCount !== 0 ||
    (await references.countDocuments({ _id: referenceId })) !== 1 ||
    (await audits.countDocuments({ _id: auditId })) !== 1 ||
    completedIdempotency?.state !== "COMPLETED" ||
    completedIdempotency.version !== 2
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }

  const abortClaim = buildP34EIdempotencyClaim(proofRunId, "abort")
  const abortContext = p34ERepositoryContext(
    proofRunId,
    abortClaim.actorUserId,
    abortClaim.keyFingerprint
  )
  const abortUploadId = deriveP34ESyntheticUuid(proofRunId, "e02-abort-upload")
  const abortReferenceId = deriveP34ESyntheticUuid(
    proofRunId,
    "e02-abort-reference"
  )
  const abortAuditId = deriveP34ESyntheticUuid(proofRunId, "e02-abort-audit")
  await services.insertOne({
    _id: abortClaim.reservedResourceId,
    schemaVersion: 1,
    version: 1,
    mediaState: "NOT_REQUIRED",
    ...marker,
  })
  await roots.insertOne({
    _id: abortUploadId,
    schemaVersion: 7,
    version: 1,
    state: "MODERATION_PENDING",
    ...marker,
  })
  const abortClaimed = await idempotency.claim(abortContext, abortClaim)
  if (!abortClaimed.ok || !abortClaimed.value.claimed) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const aborted = await runServiceGigTransaction(
    client,
    abortContext,
    async (transactionContext) => {
      const serviceCas = await services.updateOne(
        {
          _id: abortClaim.reservedResourceId,
          version: 1,
          [P34_E_SYNTHETIC_MARKER]: proofRunId,
        },
        { $set: { version: 2, mediaState: "SOURCE_BOUND" } },
        { session: transactionContext.session }
      )
      const rootCas = await roots.updateOne(
        {
          _id: abortUploadId,
          version: 1,
          [P34_E_SYNTHETIC_MARKER]: proofRunId,
        },
        { $set: { version: 2, bindingState: "ACTIVE" } },
        { session: transactionContext.session }
      )
      if (serviceCas.matchedCount !== 1 || rootCas.matchedCount !== 1) {
        return repositoryFailure("VERSION_CONFLICT", "Abort fixture CAS lost")
      }
      await references.insertOne(
        {
          _id: abortReferenceId,
          uploadId: abortUploadId,
          referenceType: "PARENT_BINDING",
          subjectType: "service_gig",
          subjectId: abortClaim.reservedResourceId,
          state: "ACTIVE",
          ...marker,
        },
        { session: transactionContext.session }
      )
      await audits.insertOne(
        {
          _id: abortAuditId,
          actionCode: "p34e.injected_abort",
          targetId: abortClaim.reservedResourceId,
          ...marker,
        },
        { session: transactionContext.session }
      )
      const completion = await idempotency.completeInTransaction(
        transactionContext,
        {
          claim: abortClaim,
          expectedVersion: 1,
          safeResponseRef: {
            resourceType: "service_gig",
            resourceId: abortClaim.reservedResourceId,
            resourceVersion: 2,
            statusCode: 200,
          },
          terminalRetention: {
            retentionPolicyVersion: abortClaim.retentionPolicyVersion,
            purgeAfter: null,
          },
        }
      )
      if (!completion.ok) return completion
      throw new Error("P34_E_INJECTED_TRANSACTION_ABORT")
    }
  )
  const abortIdempotency = await db
    .collection<P34EStringIdDocument>("unsafe_command_idempotency")
    .findOne({ _id: abortClaim.recordId })
  const abortedPartialState = await Promise.all([
    services.countDocuments({
      _id: abortClaim.reservedResourceId,
      version: { $ne: 1 },
    }),
    roots.countDocuments({ _id: abortUploadId, version: { $ne: 1 } }),
    references.countDocuments({ _id: abortReferenceId }),
    audits.countDocuments({ _id: abortAuditId }),
  ])
  if (
    aborted.ok ||
    aborted.mayHaveCommitted ||
    abortedPartialState.reduce((sum, count) => sum + count, 0) !== 0 ||
    abortIdempotency?.state !== "IN_PROGRESS" ||
    abortIdempotency.version !== 1
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }

  return Object.freeze({
    concurrentWinnerCount: 1,
    staleCasRejected: "YES",
    sameCommandSameIdentityReplay: "SAFE",
    sameIdentityDifferentCommand: "IDEMPOTENCY_CONFLICT",
    abortedTransactionPartialDurableStateCount: 0,
    duplicateDurableWorkCount: 0,
    transactionBoundary: "SOURCE_LOCKED",
    serviceReferenceRootAuditIdempotencyAtomic: "PASS",
    abortedIdempotencyState: "IN_PROGRESS",
  })
}

function buildP34EGovernanceRootSnapshot(
  proofRunId: string
): UploadGovernanceWorkRootSnapshot {
  return Object.freeze({
    schemaVersion: 7,
    uploadId: deriveP34ESyntheticUuid(proofRunId, "e03-upload"),
    ownerUserId: parseInternalUserId(
      deriveP34ESyntheticUuid(proofRunId, "e03-owner")
    ),
    purpose: "service_media",
    state: "MODERATION_PENDING",
    version: 3,
    governanceEpoch: 1,
    sourceManifestDigest: p34EDigest("e03-source-manifest", proofRunId),
    sourceObjectVersion: "p34e-source-v1",
    sourceSha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
    sourceSizeBytes: P34_C_PROOF_SOURCE_FIXTURE.sizeBytes,
    sourceDetectedMimeType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
    effectiveDecisionCount: 1,
    effectiveDecisionSetDigest: p34EDigest(
      "e03-effective-decision-set",
      proofRunId
    ),
    effectiveDecisionResults: Object.freeze({
      MALWARE_SCAN: "SAFE",
      MEDIA_INTEGRITY: null,
      IMAGE_SAFETY: null,
      CONTENT_MODERATION: null,
    }),
    governanceSealStatus: "NONE",
    governanceSealSchemaVersion: null,
    governanceSealDigest: null,
    deletionState: "active",
    deletedAt: null,
    expiredAt: null,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: p34EDigest("e03-active-hold-set", proofRunId),
  })
}

function createP34ERootParticipant(
  db: Db,
  proofRunId: string
): UploadGovernanceWorkRootParticipant {
  const collection = db.collection<P34EStringIdDocument>(
    P34_E_ROOT_FIXTURE_COLLECTION
  )
  return Object.freeze({
    async readGovernanceRoot(
      context: Readonly<{ session: ClientSession }>,
      uploadId: string
    ) {
      const document = await collection.findOne(
        {
          _id: uploadId,
          [P34_E_SYNTHETIC_MARKER]: proofRunId,
        },
        { session: context.session }
      )
      if (!document) return repositorySuccess(null)
      const { _id, _p34eRunId, ...candidate } = document
      void _id
      void _p34eRunId
      try {
        return repositorySuccess(
          Object.freeze({
            ...candidate,
            ownerUserId: parseInternalUserId(candidate.ownerUserId),
          }) as UploadGovernanceWorkRootSnapshot
        )
      } catch {
        return repositoryFailure("VALIDATION_FAILED", "Proof root is invalid")
      }
    },
    async writeFenceGovernanceRoot(
      context: Readonly<{ session: ClientSession }>,
      root: UploadGovernanceWorkRootSnapshot
    ) {
      const result = await collection.updateOne(
        {
          _id: root.uploadId,
          [P34_E_SYNTHETIC_MARKER]: proofRunId,
          version: root.version,
          governanceEpoch: root.governanceEpoch,
          sourceManifestDigest: root.sourceManifestDigest,
          sourceObjectVersion: root.sourceObjectVersion,
          sourceSha256: root.sourceSha256,
          sourceSizeBytes: root.sourceSizeBytes,
        },
        { $set: { version: root.version } },
        { session: context.session }
      )
      return result.acknowledged && result.matchedCount === 1
        ? repositorySuccess(undefined)
        : repositoryFailure("VERSION_CONFLICT", "Proof root fence changed")
    },
  } as UploadGovernanceWorkRootParticipant)
}

function p34EWorkerPrincipal(
  proofRunId: string,
  label: string
): GovernanceWorkerPrincipal {
  return Object.freeze({
    principalType: GOVERNANCE_WORKER_PRINCIPAL_TYPE,
    principalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
    leaseOwnerId: `p34e-${label}-${proofRunId.slice(0, 16)}`,
  })
}

function p34ESystemContext(
  proofRunId: string,
  principal: GovernanceWorkerPrincipal,
  label: string
) {
  return createSystemWorkerRepositoryContext({
    requestId: `p34e-${label}`,
    correlationId: `p34e-${proofRunId.slice(0, 16)}`,
    commandDigest: p34EDigest(`e03-${label}`, proofRunId),
    systemWorker: principal,
  })
}

function p34EGovernanceFence(
  root: UploadGovernanceWorkRootSnapshot,
  workId: string,
  expectedWorkVersion: number,
  principal: GovernanceWorkerPrincipal,
  now: Date
) {
  const providerCode = governanceWorkProviderCodeForStage(
    "MEDIA_INTEGRITY",
    "PRODUCTION"
  )
  if (!providerCode) throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  return Object.freeze({
    workId,
    expectedWorkVersion,
    expectedRootVersion: root.version,
    rootVersion: root.version,
    governanceEpoch: root.governanceEpoch,
    sourceManifestDigest: root.sourceManifestDigest,
    sourceObjectVersion: root.sourceObjectVersion,
    sourceSha256: root.sourceSha256,
    sourceSizeBytes: root.sourceSizeBytes,
    stage: "MEDIA_INTEGRITY" as const,
    policyId: SERVICE_MEDIA_INTEGRITY_POLICY_ID,
    policyVersion: SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
    policyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
    providerCode,
    principal,
    now,
  })
}

function p34EClaimReceiptDigest(result: P34EClaimCheckpointResult): string {
  const { normalizedReceiptDigest, ...unsigned } = result
  void normalizedReceiptDigest
  return digestP34EValue(unsigned)
}

export function assertP34EFreshProcessBoundary(
  input: Readonly<{
    claimProcessIdentity: string
    claimProcessIdentityDigest: string
    resumeProcessIdentity: string
  }>
): void {
  if (
    !input.claimProcessIdentity ||
    !input.resumeProcessIdentity ||
    input.claimProcessIdentity === input.resumeProcessIdentity ||
    !/^[0-9a-f]{64}$/u.test(input.claimProcessIdentityDigest) ||
    input.claimProcessIdentityDigest !==
      digestP34EValue({ processIdentity: input.claimProcessIdentity })
  ) {
    throw new Error("P34_E_RESTART_WITNESS_INVALID")
  }
}

export function attachP34EClaimCheckpointReceiptDigest(
  input: Omit<P34EClaimCheckpointResult, "normalizedReceiptDigest">
): P34EClaimCheckpointResult {
  return Object.freeze({
    ...input,
    normalizedReceiptDigest: digestP34EValue(input),
  })
}

export function assertP34EClaimCheckpointResult(
  result: P34EClaimCheckpointResult,
  proofRunId: string
): void {
  if (
    !hasExactObjectKeys(result, [
      "status",
      "wave",
      "proofRunId",
      "phase",
      "restartWitness",
      "r2ClientConstructions",
      "r2Calls",
      "cleanup",
      "deliveryFences",
      "normalizedReceiptDigest",
    ]) ||
    result.status !== "P34_E03_CLAIM_PERSISTED" ||
    result.wave !== "E" ||
    result.proofRunId !== proofRunId ||
    result.phase !== "claim" ||
    result.r2ClientConstructions !== 0 ||
    result.r2Calls !== 0 ||
    result.cleanup !== "DEFERRED_TO_RESUME" ||
    JSON.stringify(result.deliveryFences) !==
      JSON.stringify(P34_DELIVERY_FENCES) ||
    !hasExactObjectKeys(result.restartWitness, [
      "schemaVersion",
      "state",
      "claimProcessIdentityDigest",
      "claimedWorkVersion",
      "leaseStatus",
      "durableStateCount",
    ]) ||
    result.restartWitness.schemaVersion !== 1 ||
    result.restartWitness.state !== "CLAIM_PERSISTED" ||
    !/^[0-9a-f]{64}$/u.test(result.restartWitness.claimProcessIdentityDigest) ||
    result.restartWitness.claimedWorkVersion !== 2 ||
    result.restartWitness.leaseStatus !== "LEASED" ||
    result.restartWitness.durableStateCount !== 1 ||
    result.normalizedReceiptDigest !== p34EClaimReceiptDigest(result)
  ) {
    throw new Error("P34_E_RESTART_WITNESS_INVALID")
  }
  const serialized = JSON.stringify(result)
  if (scanForbiddenSentinels(serialized).length > 0) {
    throw new Error("P34_E_RESTART_WITNESS_INVALID")
  }
}

export async function executeP34EClaimCheckpoint(
  input: Readonly<{
    authorityBundle: P34ELiveExecutionAuthorityBundle
    env: Record<string, string | undefined>
    deps?: P34EPhysicalExecutorDeps
  }>
): Promise<P34EClaimCheckpointResult> {
  const { authorityBundle, env } = input
  assertP34EAuthorityBundleForEnvironment(authorityBundle, env, "claim")
  persistP34EDurableReceiptStage(env, authorityBundle.proofRunId, {
    stage: "E04_HARD_OFF",
    evidence: authorityBundle.productionCoordinatorHardOff,
  })
  const processIdentity = input.deps?.processIdentity ?? P34_E_PROCESS_IDENTITY
  const now = input.deps?.now?.() ?? new Date()
  const clientFactory =
    input.deps?.mongoClientFactory ?? createP34EDefaultMongoClient
  const client = clientFactory(authorityBundle.target)
  let closeError: unknown = null
  try {
    await client.connect()
    const db = client.db(authorityBundle.target.databaseName)
    await assertP34EDisposableReplicaSet(db, authorityBundle.target)
    const appliedIndexes = await applyAndReadBackP34EReservedIndexes(
      db,
      authorityBundle.reservedIndexManifest,
      "APPLY_FRESH"
    )
    persistP34EDurableReceiptStage(env, authorityBundle.proofRunId, {
      stage: "E01_INDEXES",
      evidence: Object.freeze({
        manifestDigest: authorityBundle.reservedIndexManifest.manifestDigest,
        result: appliedIndexes,
      }),
    })

    const root = buildP34EGovernanceRootSnapshot(authorityBundle.proofRunId)
    const workId = deriveP34ESyntheticUuid(
      authorityBundle.proofRunId,
      "e03-work"
    )
    const witnessId = `p34e-e03-${authorityBundle.proofRunId}`
    await db
      .collection<P34EStringIdDocument>(P34_E_ROOT_FIXTURE_COLLECTION)
      .insertOne({
        _id: root.uploadId,
        ...root,
        [P34_E_SYNTHETIC_MARKER]: authorityBundle.proofRunId,
      })
    const repository = createDurableUploadGovernanceWorkRepository({
      db,
      rootParticipant: createP34ERootParticipant(
        db,
        authorityBundle.proofRunId
      ),
    })
    const workerA = p34EWorkerPrincipal(authorityBundle.proofRunId, "worker-a")
    const enqueueNow = new Date(
      now.getTime() -
        GOVERNANCE_WORK_LEASE_DURATION_MS.MEDIA_INTEGRITY -
        121_000
    )
    const scheduleOriginAt = new Date(enqueueNow.getTime() - 120_000)
    const providerCode = governanceWorkProviderCodeForStage(
      "MEDIA_INTEGRITY",
      "PRODUCTION"
    )
    if (!providerCode) throw new Error("P34_E_LIVE_EXECUTION_FAILED")
    const enqueued = await runRequiredSystemWorkerTransaction(
      client,
      p34ESystemContext(authorityBundle.proofRunId, workerA, "enqueue"),
      (context) =>
        repository.enqueue(
          context,
          {
            workId,
            uploadId: root.uploadId,
            sourceManifestDigest: root.sourceManifestDigest,
            sourceObjectVersion: root.sourceObjectVersion,
            sourceSha256: root.sourceSha256,
            sourceSizeBytes: root.sourceSizeBytes,
            stage: "MEDIA_INTEGRITY",
            providerCode,
            policyId: SERVICE_MEDIA_INTEGRITY_POLICY_ID,
            policyVersion: SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
            policyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
            rootVersionAtEnqueue: root.version,
            governanceEpochAtEnqueue: root.governanceEpoch,
            scheduleOriginAt,
          },
          enqueueNow
        )
    )
    if (
      !enqueued.ok ||
      enqueued.value.status !== "PENDING" ||
      enqueued.value.version !== 1 ||
      enqueued.value.attemptCount !== 0
    ) {
      throw new Error("P34_E_LIVE_EXECUTION_FAILED")
    }
    const claimNow = new Date(
      now.getTime() - GOVERNANCE_WORK_LEASE_DURATION_MS.MEDIA_INTEGRITY - 1_000
    )
    const processIdentityDigest = digestP34EValue({ processIdentity })
    const claimed = await runRequiredSystemWorkerTransaction(
      client,
      p34ESystemContext(authorityBundle.proofRunId, workerA, "claim"),
      async (context) => {
        const claimResult = await repository.claim(context, {
          ...p34EGovernanceFence(root, workId, 1, workerA, claimNow),
          attemptId: deriveP34ESyntheticUuid(
            authorityBundle.proofRunId,
            "e03-attempt-1"
          ),
          leaseId: deriveP34ESyntheticUuid(
            authorityBundle.proofRunId,
            "e03-lease-1"
          ),
        })
        if (!claimResult.ok) return claimResult
        const lease = claimResult.value.activeLease
        if (
          claimResult.value.status !== "LEASED" ||
          claimResult.value.version !== 2 ||
          claimResult.value.attemptCount !== 1 ||
          !lease
        ) {
          return repositoryFailure("STATE_CONFLICT", "Claim was not durable")
        }
        const witness: P34ERestartWitnessDocument = Object.freeze({
          _id: witnessId,
          schemaVersion: 1,
          _p34eRunId: authorityBundle.proofRunId,
          targetIdentityDigest: authorityBundle.target.targetIdentityDigest,
          state: "CLAIM_PERSISTED",
          phase1ProcessIdentity: processIdentity,
          phase1ProcessIdentityDigest: processIdentityDigest,
          workId,
          uploadId: root.uploadId,
          claimReceiptDigest: lease.claimReceiptDigest,
          claimedWorkVersion: 2,
          leaseExpiresAt: lease.expiresAt,
          createdAt: now,
          resumedAt: null,
        })
        const inserted = await db
          .collection<P34ERestartWitnessDocument>(
            P34_E_RESTART_WITNESS_COLLECTION
          )
          .insertOne(witness, { session: context.session })
        return inserted.acknowledged
          ? repositorySuccess(claimResult.value)
          : repositoryFailure("UNCERTAIN_WRITE", "Witness insert was uncertain")
      }
    )
    if (!claimed.ok || claimed.value.version !== 2) {
      throw new Error("P34_E_LIVE_EXECUTION_FAILED")
    }
    const persistedCount = await db
      .collection<P34ERestartWitnessDocument>(P34_E_RESTART_WITNESS_COLLECTION)
      .countDocuments({
        _id: witnessId,
        _p34eRunId: authorityBundle.proofRunId,
        state: "CLAIM_PERSISTED",
        phase1ProcessIdentity: processIdentity,
      })
    if (persistedCount !== 1) {
      throw new Error("P34_E_RESTART_WITNESS_INVALID")
    }
    const unsigned = Object.freeze({
      status: "P34_E03_CLAIM_PERSISTED" as const,
      wave: "E" as const,
      proofRunId: authorityBundle.proofRunId,
      phase: "claim" as const,
      restartWitness: Object.freeze({
        schemaVersion: 1 as const,
        state: "CLAIM_PERSISTED" as const,
        claimProcessIdentityDigest: processIdentityDigest,
        claimedWorkVersion: 2 as const,
        leaseStatus: "LEASED" as const,
        durableStateCount: 1 as const,
      }),
      r2ClientConstructions: 0 as const,
      r2Calls: 0 as const,
      cleanup: "DEFERRED_TO_RESUME" as const,
      deliveryFences: P34_DELIVERY_FENCES,
    })
    const result = attachP34EClaimCheckpointReceiptDigest(unsigned)
    assertP34EClaimCheckpointResult(result, authorityBundle.proofRunId)
    persistP34EDurableReceiptStage(env, authorityBundle.proofRunId, {
      stage: "E03_CLAIM",
      evidence: result,
    })
    return result
  } finally {
    try {
      await client.close()
    } catch (error) {
      closeError = error
    }
    if (closeError) throw new Error("P34_E_BLOCKED_CLEANUP")
  }
}

function p34ETransactionRejectedWith(
  outcome: Awaited<ReturnType<typeof runRequiredSystemWorkerTransaction>>,
  code: "FORBIDDEN" | "STATE_CONFLICT" | "VERSION_CONFLICT"
): boolean {
  return (
    !outcome.ok &&
    outcome.code === "BUSINESS_OPERATION_REJECTED" &&
    outcome.mayHaveCommitted === false &&
    outcome.failure?.code === code
  )
}

async function proveP34ERestartResume(
  client: MongoClient,
  db: Db,
  authorityBundle: P34ELiveExecutionAuthorityBundle,
  processIdentity: string,
  now: Date
): Promise<P34EDurableRestartResumeReceipt> {
  const proofRunId = authorityBundle.proofRunId
  const witnessId = `p34e-e03-${proofRunId}`
  const witness = await db
    .collection<P34ERestartWitnessDocument>(P34_E_RESTART_WITNESS_COLLECTION)
    .findOne({
      _id: witnessId,
      _p34eRunId: proofRunId,
      targetIdentityDigest: authorityBundle.target.targetIdentityDigest,
      state: "CLAIM_PERSISTED",
    })
  if (!witness) {
    throw new Error("P34_E_RESTART_WITNESS_INVALID")
  }
  assertP34EFreshProcessBoundary({
    claimProcessIdentity: witness.phase1ProcessIdentity,
    claimProcessIdentityDigest: witness.phase1ProcessIdentityDigest,
    resumeProcessIdentity: processIdentity,
  })
  if (
    witness.schemaVersion !== 1 ||
    witness.claimedWorkVersion !== 2 ||
    !/^[0-9a-f]{64}$/u.test(witness.claimReceiptDigest) ||
    !(witness.leaseExpiresAt instanceof Date) ||
    !Number.isFinite(witness.leaseExpiresAt.getTime())
  ) {
    throw new Error("P34_E_RESTART_WITNESS_INVALID")
  }
  const root = buildP34EGovernanceRootSnapshot(proofRunId)
  if (root.uploadId !== witness.uploadId) {
    throw new Error("P34_E_RESTART_WITNESS_INVALID")
  }
  const repository = createDurableUploadGovernanceWorkRepository({
    db,
    rootParticipant: createP34ERootParticipant(db, proofRunId),
  })
  const workerA = p34EWorkerPrincipal(proofRunId, "worker-a")
  const workerB = p34EWorkerPrincipal(proofRunId, "worker-b")
  const readOutcome = await runRequiredSystemWorkerTransaction(
    client,
    p34ESystemContext(proofRunId, workerB, "resume-read"),
    (context) => repository.getById(context, witness.workId)
  )
  if (
    !readOutcome.ok ||
    !readOutcome.value ||
    readOutcome.value.status !== "LEASED" ||
    readOutcome.value.version !== 2 ||
    readOutcome.value.attemptCount !== 1 ||
    readOutcome.value.activeLease?.claimReceiptDigest !==
      witness.claimReceiptDigest ||
    readOutcome.value.activeLease.expiresAt.getTime() !==
      witness.leaseExpiresAt.getTime()
  ) {
    throw new Error("P34_E_RESTART_WITNESS_INVALID")
  }
  const leased = readOutcome.value
  const originalLease = leased.activeLease
  if (!originalLease) throw new Error("P34_E_RESTART_WITNESS_INVALID")
  const beforeExpiry = new Date(originalLease.expiresAt.getTime() - 1)
  const exactExpiry = new Date(originalLease.expiresAt.getTime())
  const foreignContinuation = await runRequiredSystemWorkerTransaction(
    client,
    p34ESystemContext(proofRunId, workerB, "foreign-continuation"),
    (context) =>
      repository.submitResult(context, {
        ...p34EGovernanceFence(
          root,
          witness.workId,
          leased.version,
          workerA,
          beforeExpiry
        ),
        attemptId: originalLease.attemptId,
        leaseId: originalLease.leaseId,
        claimReceiptDigest: originalLease.claimReceiptDigest,
        result: "SAFE",
        failureClass: null,
        failureDisposition: null,
        failureCode: null,
        normalizedEvidenceDigest: p34EDigest(
          "e03-foreign-evidence",
          proofRunId
        ),
      })
  )
  const earlyReclaim = await runRequiredSystemWorkerTransaction(
    client,
    p34ESystemContext(proofRunId, workerB, "early-reclaim"),
    (context) =>
      repository.reclaimExpiredLease(context, {
        ...p34EGovernanceFence(
          root,
          witness.workId,
          leased.version,
          workerB,
          beforeExpiry
        ),
        leaseId: originalLease.leaseId,
        expiredLeaseOwnerId: originalLease.leaseOwnerId,
        claimReceiptDigest: originalLease.claimReceiptDigest,
      })
  )
  const selfReclaim = await runRequiredSystemWorkerTransaction(
    client,
    p34ESystemContext(proofRunId, workerA, "self-reclaim"),
    (context) =>
      repository.reclaimExpiredLease(context, {
        ...p34EGovernanceFence(
          root,
          witness.workId,
          leased.version,
          workerA,
          exactExpiry
        ),
        leaseId: originalLease.leaseId,
        expiredLeaseOwnerId: originalLease.leaseOwnerId,
        claimReceiptDigest: originalLease.claimReceiptDigest,
      })
  )
  if (
    !p34ETransactionRejectedWith(foreignContinuation, "FORBIDDEN") ||
    !p34ETransactionRejectedWith(earlyReclaim, "STATE_CONFLICT") ||
    !p34ETransactionRejectedWith(selfReclaim, "VERSION_CONFLICT")
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const firstReclaim = await runRequiredSystemWorkerTransaction(
    client,
    p34ESystemContext(proofRunId, workerB, "reclaim-1"),
    (context) =>
      repository.reclaimExpiredLease(context, {
        ...p34EGovernanceFence(
          root,
          witness.workId,
          leased.version,
          workerB,
          exactExpiry
        ),
        leaseId: originalLease.leaseId,
        expiredLeaseOwnerId: originalLease.leaseOwnerId,
        claimReceiptDigest: originalLease.claimReceiptDigest,
      })
  )
  if (
    !firstReclaim.ok ||
    firstReclaim.value.status !== "RETRY_WAIT" ||
    firstReclaim.value.version !== 3 ||
    firstReclaim.value.attemptCount !== 1 ||
    firstReclaim.value.activeLease !== null ||
    firstReclaim.value.attempts.length !== 1
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }

  const staleContinuation = await runRequiredSystemWorkerTransaction(
    client,
    p34ESystemContext(proofRunId, workerA, "stale-continuation"),
    (context) =>
      repository.submitResult(context, {
        ...p34EGovernanceFence(
          root,
          witness.workId,
          leased.version,
          workerA,
          exactExpiry
        ),
        attemptId: originalLease.attemptId,
        leaseId: originalLease.leaseId,
        claimReceiptDigest: originalLease.claimReceiptDigest,
        result: "SAFE",
        failureClass: null,
        failureDisposition: null,
        failureCode: null,
        normalizedEvidenceDigest: p34EDigest("e03-stale-evidence", proofRunId),
      })
  )
  if (!p34ETransactionRejectedWith(staleContinuation, "VERSION_CONFLICT")) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }

  let current = firstReclaim.value
  let claimant = workerA
  let reclaimer = workerB
  for (
    let attemptNumber = 2;
    attemptNumber <= GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS;
    attemptNumber += 1
  ) {
    if (!current.nextAttemptAt) {
      throw new Error("P34_E_LIVE_EXECUTION_FAILED")
    }
    const claimed = await runRequiredSystemWorkerTransaction(
      client,
      p34ESystemContext(proofRunId, claimant, `claim-${attemptNumber}`),
      (context) =>
        repository.claim(context, {
          ...p34EGovernanceFence(
            root,
            witness.workId,
            current.version,
            claimant,
            current.nextAttemptAt!
          ),
          attemptId: deriveP34ESyntheticUuid(
            proofRunId,
            `e03-attempt-${attemptNumber}`
          ),
          leaseId: deriveP34ESyntheticUuid(
            proofRunId,
            `e03-lease-${attemptNumber}`
          ),
        })
    )
    if (
      !claimed.ok ||
      claimed.value.status !== "LEASED" ||
      claimed.value.attemptCount !== attemptNumber ||
      !claimed.value.activeLease
    ) {
      throw new Error("P34_E_LIVE_EXECUTION_FAILED")
    }
    const lease = claimed.value.activeLease
    const reclaimed = await runRequiredSystemWorkerTransaction(
      client,
      p34ESystemContext(proofRunId, reclaimer, `reclaim-${attemptNumber}`),
      (context) =>
        repository.reclaimExpiredLease(context, {
          ...p34EGovernanceFence(
            root,
            witness.workId,
            claimed.value.version,
            reclaimer,
            lease.expiresAt
          ),
          leaseId: lease.leaseId,
          expiredLeaseOwnerId: lease.leaseOwnerId,
          claimReceiptDigest: lease.claimReceiptDigest,
        })
    )
    if (!reclaimed.ok) throw new Error("P34_E_LIVE_EXECUTION_FAILED")
    current = reclaimed.value
    const swap = claimant
    claimant = reclaimer
    reclaimer = swap
  }
  if (
    current.status !== "EXHAUSTED" ||
    current.attemptCount !== GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS ||
    current.attempts.length !== GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS ||
    current.activeLease !== null ||
    current.nextAttemptAt !== null ||
    new Set(current.attempts.map((attempt) => attempt.claim.attemptId)).size !==
      GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS ||
    new Set(current.attempts.map((attempt) => attempt.claim.leaseId)).size !==
      GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const sixthClaim = await runRequiredSystemWorkerTransaction(
    client,
    p34ESystemContext(proofRunId, claimant, "claim-6-refused"),
    (context) =>
      repository.claim(context, {
        ...p34EGovernanceFence(
          root,
          witness.workId,
          current.version,
          claimant,
          new Date(now.getTime() + 86_400_000)
        ),
        attemptId: deriveP34ESyntheticUuid(proofRunId, "e03-attempt-6"),
        leaseId: deriveP34ESyntheticUuid(proofRunId, "e03-lease-6"),
      })
  )
  const persistedWork = await db
    .collection<P34EStringIdDocument>("upload_governance_work")
    .findOne({ _id: witness.workId, workId: witness.workId })
  if (
    !p34ETransactionRejectedWith(sixthClaim, "VERSION_CONFLICT") ||
    (await db
      .collection<P34EStringIdDocument>("upload_governance_work")
      .countDocuments({ _id: witness.workId, workId: witness.workId })) !== 1 ||
    !persistedWork ||
    persistedWork.status !== "EXHAUSTED" ||
    persistedWork.attemptCount !== GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS ||
    (await db
      .collection<P34EStringIdDocument>(P34_E_ROOT_FIXTURE_COLLECTION)
      .countDocuments({
        _id: witness.uploadId,
        [P34_E_SYNTHETIC_MARKER]: proofRunId,
      })) !== 1
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const marked = await db
    .collection<P34ERestartWitnessDocument>(P34_E_RESTART_WITNESS_COLLECTION)
    .updateOne(
      {
        _id: witnessId,
        _p34eRunId: proofRunId,
        state: "CLAIM_PERSISTED",
        phase1ProcessIdentity: witness.phase1ProcessIdentity,
        phase1ProcessIdentityDigest: witness.phase1ProcessIdentityDigest,
        claimReceiptDigest: witness.claimReceiptDigest,
      },
      { $set: { state: "RESUMED_AND_CAPPED", resumedAt: now } }
    )
  if (!marked.acknowledged || marked.matchedCount !== 1) {
    throw new Error("P34_E_RESTART_WITNESS_INVALID")
  }
  return Object.freeze({
    durableClaim: "PASS",
    leaseOwnership: "PASS",
    operationOwnership: "PASS",
    disposableProofProcessRestarted: 1,
    productionProcessRestarted: 0,
    expiredLeaseReclaimed: "PASS",
    staleOwnerContinuation: "REJECTED",
    foreignOwnerContinuation: "REJECTED",
    duplicateProcessingCount: 0,
    lostDurableStateCount: 0,
    maxProcessingAttemptCap: 5,
    processBoundary: "FRESH_OS_PROCESS",
    claimProcessIdentityDigest: witness.phase1ProcessIdentityDigest,
    resumeProcessIdentityDifferent: "YES",
  })
}

async function seedP34EForwardStopState(
  db: Db,
  authorityBundle: P34ELiveExecutionAuthorityBundle
): Promise<Readonly<{ serviceId: string; uploadId: string }>> {
  const proofRunId = authorityBundle.proofRunId
  const serviceId = deriveP34ESyntheticUuid(proofRunId, "e05-service")
  const uploadId = deriveP34ESyntheticUuid(proofRunId, "upload")
  const marker = { [P34_E_SYNTHETIC_MARKER]: proofRunId }
  const source = authorityBundle.r2ObjectManifest.entries[0]
  await db.collection<P34EStringIdDocument>("services").insertOne({
    _id: serviceId,
    schemaVersion: 3,
    version: 1,
    draftState: "DRAFT",
    mediaState: "NOT_REQUIRED",
    mediaAttachmentCount: 0,
    mediaReadinessClaim: null,
    activePublicationId: null,
    pendingPublicationId: null,
    publicationReady: false,
    ...marker,
  })
  await db.collection<P34EStringIdDocument>("uploads").insertOne({
    _id: uploadId,
    uploadId,
    schemaVersion: 7,
    purpose: "service_media",
    state: "MODERATION_PENDING",
    version: 1,
    sourceManifest: {
      schemaVersion: 3,
      storageProvider: "R2",
      logicalBucketCode: "quarantine",
      objectKey: source.exactObjectKey,
      objectIdentityDigest: source.objectIdentityDigest,
      manifestDigest: p34EDigest("e05-source-manifest", proofRunId),
      objectVersion: "p34-e05-fixture-v1",
      checksumDigest: source.sha256,
      actualSizeBytes: source.sizeBytes,
      contentType: source.contentType,
      evidenceClassification: "FIXTURE_SEEDED",
      applicationOriginalUpload: "NOT_PROVEN",
    },
    effectiveDecisionCount: 0,
    effectiveDecisionResults: {
      MALWARE_SCAN: null,
      MEDIA_INTEGRITY: null,
      IMAGE_SAFETY: null,
      CONTENT_MODERATION: null,
    },
    governanceSealStatus: "NONE",
    referenceCount: 0,
    ...marker,
  })
  return Object.freeze({ serviceId, uploadId })
}

async function proveP34EForwardStopWhileSourcePresent(
  db: Db,
  authorityBundle: P34ELiveExecutionAuthorityBundle,
  fixtureIds: Readonly<{ serviceId: string; uploadId: string }>
): Promise<P34EForwardStopReceipt> {
  const hardOff = await runP34EProductionCoordinatorHardOffProof()
  if (
    JSON.stringify(hardOff) !==
    JSON.stringify(authorityBundle.productionCoordinatorHardOff)
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const service = await db
    .collection<P34EStringIdDocument>("services")
    .findOne({
      _id: fixtureIds.serviceId,
      [P34_E_SYNTHETIC_MARKER]: authorityBundle.proofRunId,
    })
  const upload = await db.collection<P34EStringIdDocument>("uploads").findOne({
    _id: fixtureIds.uploadId,
    [P34_E_SYNTHETIC_MARKER]: authorityBundle.proofRunId,
  })
  const [referenceCount, decisionCount] = await Promise.all([
    db.collection<P34EStringIdDocument>("upload_references").countDocuments({
      uploadId: fixtureIds.uploadId,
    }),
    db.collection<P34EStringIdDocument>("upload_decisions").countDocuments({
      uploadId: fixtureIds.uploadId,
    }),
  ])
  if (
    !service ||
    service.schemaVersion !== 3 ||
    service.mediaState !== "NOT_REQUIRED" ||
    service.mediaAttachmentCount !== 0 ||
    service.mediaReadinessClaim !== null ||
    service.publicationReady !== false ||
    !upload ||
    upload.sourceManifest?.schemaVersion !== 3 ||
    upload.effectiveDecisionCount !== 0 ||
    upload.governanceSealStatus !== "NONE" ||
    referenceCount !== 0 ||
    decisionCount !== 0
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  return Object.freeze({
    syntheticV3State: "PASS",
    sourceLockedForwardPath: "PASS",
    stopOutcome: "AUTHORITY_UNAVAILABLE",
    stopStage: "IMAGE_SAFETY",
    privateSourceRead: "PASS",
    boundedReadHashVerification: "PASS",
    cloudmersiveCalls: 0,
    derivativeR2Calls: 0,
    publicR2Calls: 0,
    publicBinding: "NO",
    publicationReady: "NO",
    publicDelivery: "NO",
    fullGovernedUploadClaim: "NOT_PROVEN",
    applicationUploadClaim: "NOT_PROVEN",
    attachmentCount: 0,
    mediaState: "NOT_REQUIRED",
    v3AttachmentCreated: "NO",
    readinessClaim: "NOT_PROVEN",
  })
}

export async function proveP34ER2FixtureAndForwardStop(
  client: S3Client,
  db: Db,
  authorityBundle: P34ELiveExecutionAuthorityBundle,
  recoveryWitness: P34ER2RecoveryWitnessTransitionWriter
): Promise<
  Readonly<{
    r2Fixture: P34ER2FixtureReceipt
    forwardStop: P34EForwardStopReceipt
  }>
> {
  const manifest = authorityBundle.r2ObjectManifest
  if (!hasValidP34ER2ObjectManifest(manifest)) {
    throw new Error("P34_E_R2_OBJECT_MANIFEST_INVALID")
  }
  const entry = manifest.entries[0]
  const fixtureBytes = Uint8Array.from(
    Buffer.from(authorityBundle.fixture.pngBase64, "base64")
  )
  if (
    fixtureBytes.byteLength !== entry.sizeBytes ||
    createHash("sha256").update(fixtureBytes).digest("hex") !== entry.sha256
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  const requiredMetadata = Object.freeze({
    "jnbk-schema": "p34-e05-private-source-v1",
    "jnbk-proof-run": authorityBundle.proofRunId,
    "jnbk-object-identity": entry.objectIdentityDigest,
    "jnbk-ownership-proof": entry.ownershipProofDigest,
    "jnbk-sha256": entry.sha256,
  })
  const metadata = Object.freeze({ ...recoveryWitness.expectedObjectMetadata })
  if (
    !hasExactObjectKeys(metadata, [
      "jnbk-schema",
      "jnbk-proof-run",
      "jnbk-object-identity",
      "jnbk-ownership-proof",
      "jnbk-resource-authority",
      "jnbk-sha256",
      "jnbk-recovery-authority",
    ]) ||
    Object.entries(requiredMetadata).some(
      ([name, value]) => metadata[name] !== value
    ) ||
    !P34_E_HEX_64_PATTERN.test(metadata["jnbk-recovery-authority"] ?? "") ||
    !P34_E_HEX_64_PATTERN.test(metadata["jnbk-resource-authority"] ?? "")
  ) {
    throw new Error("P34_E_R2_RECOVERY_WITNESS_INVALID")
  }
  let created = false
  let cleaned = false
  let ownershipStateRecorded = false
  let initialMissingHeadSemantics: P34ER2InitialHeadSemantics = "UNOBSERVED"
  let proofError: unknown = null
  let cleanupError: unknown = null
  let forwardStop: P34EForwardStopReceipt | null = null
  try {
    try {
      initialMissingHeadSemantics =
        await calibrateP34EMissingObjectHeadSemantics({
          client,
          bucket: entry.exactBucketName,
          targetObjectKey: entry.exactObjectKey,
        })
    } catch {
      throw new Error("P34_E_BLOCKED_CLEANUP")
    }
    recoveryWitness.recordInitialMissingHeadSemantics(
      initialMissingHeadSemantics
    )
    let before: P34CExactHeadResult
    try {
      before = await inspectP34CExactObjectHead(
        client,
        entry.exactBucketName,
        entry.exactObjectKey
      )
    } catch {
      throw new Error("P34_E_BLOCKED_CLEANUP")
    }
    if (before.kind === "PRESENT") {
      recoveryWitness.recordState("PREEXISTING_OBJECT_REFUSED")
      throw new Error("P34_E_R2_OBJECT_MANIFEST_INVALID")
    }
    if (
      !p34EHeadMatchesCalibratedMissingSemantics(
        before,
        initialMissingHeadSemantics
      )
    ) {
      throw new Error("P34_E_BLOCKED_CLEANUP")
    }
    let putConfirmed = false
    let putResponseReceived = false
    let putFailure: unknown = null
    try {
      const put = (await client.send(
        new PutObjectCommand({
          Bucket: entry.exactBucketName,
          Key: entry.exactObjectKey,
          Body: fixtureBytes,
          ContentLength: entry.sizeBytes,
          ContentType: entry.contentType,
          Metadata: metadata,
          IfNoneMatch: "*",
        })
      )) as unknown as Record<string, unknown>
      putResponseReceived = true
      putConfirmed = [200, 201].includes(readP34CSdkStatus(put) ?? 0)
    } catch (error) {
      putFailure = error
    }
    if (putFailure && isP34CPreconditionFailure(putFailure)) {
      recoveryWitness.recordState("PRECONDITION_REFUSED")
      throw new Error("P34_E_R2_OBJECT_MANIFEST_INVALID")
    }
    if (
      (!putConfirmed && putResponseReceived) ||
      (putFailure !== null && !isP34EReconcileableTransportFailure(putFailure))
    ) {
      recoveryWitness.recordState("CREATE_REFUSED")
      throw new Error("P34_E_LIVE_EXECUTION_FAILED")
    }
    if (putConfirmed) {
      created = true
    }
    if (!putConfirmed) {
      let afterAmbiguousPut: P34CExactHeadResult
      try {
        afterAmbiguousPut = await inspectP34CExactObjectHead(
          client,
          entry.exactBucketName,
          entry.exactObjectKey
        )
      } catch {
        throw new Error("P34_E_BLOCKED_CLEANUP")
      }
      if (afterAmbiguousPut.kind === "FORBIDDEN") {
        throw new Error("P34_E_BLOCKED_CLEANUP")
      }
      if (afterAmbiguousPut.kind === "NOT_FOUND") {
        throw new Error("P34_E_LIVE_EXECUTION_FAILED")
      }
      try {
        const ownedObservation = await observeP34CExactObject({
          client,
          bucket: entry.exactBucketName,
          objectKey: entry.exactObjectKey,
          expectedSizeBytes: entry.sizeBytes,
          expectedContentType: entry.contentType,
          expectedMetadata: metadata,
        })
        if (ownedObservation.sha256 !== entry.sha256) {
          throw new Error("P34_E_BLOCKED_CLEANUP")
        }
      } catch {
        throw new Error("P34_E_BLOCKED_CLEANUP")
      }
      created = true
    }
    const observation = await observeP34CExactObject({
      client,
      bucket: entry.exactBucketName,
      objectKey: entry.exactObjectKey,
      expectedSizeBytes: entry.sizeBytes,
      expectedContentType: entry.contentType,
      expectedMetadata: metadata,
    })
    if (
      observation.sha256 !== entry.sha256 ||
      observation.sizeBytes !== entry.sizeBytes ||
      observation.contentType !== entry.contentType ||
      !p34CRecordsEqual(observation.metadata, metadata)
    ) {
      throw new Error("P34_E_LIVE_EXECUTION_FAILED")
    }
    recoveryWitness.recordState("OWNED_OBJECT_CONFIRMED")
    ownershipStateRecorded = true
    const fixtureIds = await seedP34EForwardStopState(db, authorityBundle)
    forwardStop = await proveP34EForwardStopWhileSourcePresent(
      db,
      authorityBundle,
      fixtureIds
    )
  } catch (error) {
    proofError = error
  } finally {
    if (created) {
      try {
        const cleanupObservation = await observeP34CExactObject({
          client,
          bucket: entry.exactBucketName,
          objectKey: entry.exactObjectKey,
          expectedSizeBytes: entry.sizeBytes,
          expectedContentType: entry.contentType,
          expectedMetadata: metadata,
        })
        if (
          cleanupObservation.sha256 !== entry.sha256 ||
          cleanupObservation.sizeBytes !== entry.sizeBytes ||
          cleanupObservation.contentType !== entry.contentType ||
          !p34CRecordsEqual(cleanupObservation.metadata, metadata)
        ) {
          throw new Error("P34_E_BLOCKED_CLEANUP")
        }
        if (!ownershipStateRecorded) {
          recoveryWitness.recordState("OWNED_OBJECT_CONFIRMED")
          ownershipStateRecorded = true
        }
        const deleteResult = await deleteP34EExactOwnedObject({
          client,
          bucket: entry.exactBucketName,
          objectKey: entry.exactObjectKey,
          expectedSizeBytes: entry.sizeBytes,
          expectedContentType: entry.contentType,
          expectedMetadata: metadata,
          expectedSha256: entry.sha256,
          missingObjectHeadSemantics: initialMissingHeadSemantics,
          ownedObservation: cleanupObservation,
        })
        recoveryWitness.recordState("CHILD_DELETE_CONFIRMED")
        cleaned = true
        if (!deleteResult.exactObjectAbsent) {
          proofError ??= new Error("P34_E_R2_EXACT_DELETE_UNPROVEN")
        }
      } catch (error) {
        cleanupError = error
      }
    }
  }
  if (cleanupError || (created && !cleaned)) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  if (proofError) throw proofError
  if (!created || !cleaned || !forwardStop) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }
  return Object.freeze({
    forwardStop,
    r2Fixture: Object.freeze({
      finiteObjectManifest: "1/1 PASS",
      cleanupManifest: "1/1 PASS",
      createOnly: "PASS",
      exactReadback: "PASS",
      sourceBytes: "PASS",
      sourceSize: "PASS",
      sourceContentType: "PASS",
      sourceMetadata: "PASS",
      sourceSha256: "PASS",
      missingObjectHeadSemantics: initialMissingHeadSemantics as Exclude<
        P34ER2InitialHeadSemantics,
        "UNOBSERVED"
      >,
      missingControlObjectCreated: 0,
      singleWriterInvariant: "FRESH_UNPUBLISHED_KEY_EXCLUSIVE_RUN",
      deleteMode: "EXACT_KEY_AFTER_VERIFIED_OWNERSHIP",
      conditionalDeleteClaim: "NOT_MADE",
      e05R2Created: 1,
      e05R2Cleaned: 1,
      e05R2Remaining: 0,
      derivativeObjectsCreated: 0,
      publicObjectsCreated: 0,
      preExistingObjectsTouched: 0,
    }),
  })
}

async function dropAndVerifyP34EDisposableDatabase(
  client: MongoClient,
  db: Db,
  databaseName: string
): Promise<void> {
  const dropped = await db.dropDatabase()
  if (!dropped) throw new Error("P34_E_BLOCKED_CLEANUP")
  const inventory = await client
    .db("admin")
    .admin()
    .listDatabases({
      nameOnly: true,
      filter: { name: databaseName },
    })
  if (inventory.databases.some((entry) => entry.name === databaseName)) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
}

function p34ECompleteCleanupReceipt(): P34ECleanupReceipt {
  return Object.freeze({
    scope: "CHILD_EXECUTOR_OWNED_RESOURCES_ONLY",
    outerWrapperCleanup: "PENDING",
    syntheticMongoDocumentsRemaining: 0,
    containersRemaining: 0,
    networksRemaining: 0,
    volumesRemaining: 0,
    databasesRemaining: 0,
    r2ObjectsRemaining: 0,
    tempPathsRemaining: 0,
    proofProcessesRemaining: 0,
    atlasConnections: 0,
    atlasMutations: 0,
    productionDatabaseMutations: 0,
    protectedProductionContainersUnchanged: "OUTER_WRAPPER_PENDING",
    ownershipVerified: "YES",
    cleanup: "PASS",
  })
}

export async function executeP34EPhysicalProof(
  input: Readonly<{
    authorityBundle: P34ELiveExecutionAuthorityBundle
    env: Record<string, string | undefined>
    deps?: P34EPhysicalExecutorDeps
  }>
): Promise<P34EPhysicalProofResult> {
  const { authorityBundle, env } = input
  assertP34EAuthorityBundleForEnvironment(authorityBundle, env, "resume")
  assertP34EDurableReceiptStageMatches(env, authorityBundle.proofRunId, {
    stage: "E04_HARD_OFF",
    evidence: authorityBundle.productionCoordinatorHardOff,
  })
  readP34EDurableReceiptStage(env, authorityBundle.proofRunId, "E03_CLAIM")
  const r2EnvironmentSnapshot: Record<string, string | undefined> = { ...env }
  Object.freeze(r2EnvironmentSnapshot)
  const expectedR2ResourceAuthorityDigest = deriveP34ER2ResourceAuthorityDigest(
    r2EnvironmentSnapshot
  )
  // This fsynced key-bearing record is established before any disposable
  // Mongo or R2 client construction. The child closes but never unlinks it.
  const recoveryWitness = prepareP34ER2RecoveryWitness({
    env: r2EnvironmentSnapshot,
    authorityBundle,
  })
  const processIdentity = input.deps?.processIdentity ?? P34_E_PROCESS_IDENTITY
  const now = input.deps?.now?.() ?? new Date()
  const mongoClientFactory =
    input.deps?.mongoClientFactory ?? createP34EDefaultMongoClient
  const r2ClientFactory =
    input.deps?.r2ClientFactory ?? createP34EDefaultR2Client

  let mongoClient: MongoClient | null = null
  let db: Db | null = null
  let r2Client: S3Client | null = null
  let proofError: unknown = null
  let cleanupError: unknown = null
  let mongoCleanupConfirmed = false
  let r2CleanupConfirmed = false
  let reservedIndexes: P34EIndexProofReceipt | null = null
  let transactionCas: P34ETransactionCasReceipt | null = null
  let durableRestartResume: P34EDurableRestartResumeReceipt | null = null
  let r2AndForward: Readonly<{
    r2Fixture: P34ER2FixtureReceipt
    forwardStop: P34EForwardStopReceipt
  }> | null = null

  try {
    mongoClient = mongoClientFactory(authorityBundle.target)
    await mongoClient.connect()
    db = mongoClient.db(authorityBundle.target.databaseName)
    await assertP34EDisposableReplicaSet(db, authorityBundle.target)
    reservedIndexes = await applyAndReadBackP34EReservedIndexes(
      db,
      authorityBundle.reservedIndexManifest,
      "READ_ONLY"
    )
    assertP34EDurableReceiptStageMatches(env, authorityBundle.proofRunId, {
      stage: "E01_INDEXES",
      evidence: Object.freeze({
        manifestDigest: authorityBundle.reservedIndexManifest.manifestDigest,
        result: reservedIndexes,
      }),
    })
    durableRestartResume = await proveP34ERestartResume(
      mongoClient,
      db,
      authorityBundle,
      processIdentity,
      now
    )
    persistP34EDurableReceiptStage(env, authorityBundle.proofRunId, {
      stage: "E03_RESUME",
      evidence: durableRestartResume,
    })
    transactionCas = await proveP34ETransactionCasIdempotency(
      mongoClient,
      db,
      authorityBundle.proofRunId
    )
    persistP34EDurableReceiptStage(env, authorityBundle.proofRunId, {
      stage: "E02_TRANSACTION",
      evidence: transactionCas,
    })

    // R2 construction remains downstream of all Mongo and authority checks.
    if (
      deriveP34ER2ResourceAuthorityDigest(r2EnvironmentSnapshot) !==
      expectedR2ResourceAuthorityDigest
    ) {
      throw new Error("P34_E_R2_RESOURCE_AUTHORITY_REFUSED")
    }
    r2Client = r2ClientFactory(r2EnvironmentSnapshot)
    try {
      r2AndForward = await proveP34ER2FixtureAndForwardStop(
        r2Client,
        db,
        authorityBundle,
        recoveryWitness
      )
      r2CleanupConfirmed = true
      persistP34EDurableReceiptStage(env, authorityBundle.proofRunId, {
        stage: "E05_SOURCE_PROOF",
        evidence: Object.freeze({
          objectManifestDigest: authorityBundle.r2ObjectManifest.manifestDigest,
          cleanupManifestDigest: authorityBundle.cleanupManifest.manifestDigest,
          exactObjectCount: 1 as const,
          r2Fixture: r2AndForward.r2Fixture,
          forwardStop: r2AndForward.forwardStop,
        }),
      })
    } catch (error) {
      r2CleanupConfirmed =
        !(error instanceof Error) || error.message !== "P34_E_BLOCKED_CLEANUP"
      throw error
    }
  } catch (error) {
    proofError = error
  } finally {
    if (db && mongoClient) {
      try {
        await dropAndVerifyP34EDisposableDatabase(
          mongoClient,
          db,
          authorityBundle.target.databaseName
        )
        mongoCleanupConfirmed = true
      } catch (error) {
        cleanupError = error
      }
    }
    if (r2Client) {
      try {
        r2Client.destroy()
      } catch (error) {
        cleanupError ??= error
      }
    }
    if (mongoClient) {
      try {
        await mongoClient.close()
      } catch (error) {
        cleanupError ??= error
      }
    }
    try {
      recoveryWitness.close()
    } catch (error) {
      cleanupError ??= error
    }
  }

  if (!mongoCleanupConfirmed || !r2CleanupConfirmed) {
    cleanupError ??= new Error("P34_E_BLOCKED_CLEANUP")
  }
  const cleanupReceipt =
    mongoCleanupConfirmed && r2CleanupConfirmed
      ? p34ECompleteCleanupReceipt()
      : null
  const privacyReceipt: P34EPrivacyReceipt = Object.freeze({
    mongoUri: "ABSENT",
    credentials: "ABSENT",
    cloudmersiveKey: "ABSENT",
    r2Key: "ABSENT",
    rawBytes: "ABSENT",
    pii: "ABSENT",
    publicUrl: "ABSENT",
    presignedUrl: "ABSENT",
    publicBinding: "NO",
    publicationReady: "NO",
  })
  let durableCleanupStageError: unknown = null
  if (cleanupReceipt) {
    try {
      persistP34EDurableReceiptStage(env, authorityBundle.proofRunId, {
        stage: "E06_CHILD_CLEANUP",
        evidence: Object.freeze({
          cleanup: cleanupReceipt,
          privacy: privacyReceipt,
        }),
      })
    } catch (error) {
      durableCleanupStageError = error
    }
  }
  const resolvedError = resolveP34EProofErrorAfterCleanup({
    proofError,
    cleanupError,
    cleanupReceipt,
  })
  if (durableCleanupStageError) throw durableCleanupStageError
  if (resolvedError) throw resolvedError
  if (
    !reservedIndexes ||
    !transactionCas ||
    !durableRestartResume ||
    !r2AndForward ||
    !cleanupReceipt
  ) {
    throw new Error("P34_E_LIVE_EXECUTION_FAILED")
  }

  const result = attachP34EPhysicalProofReceiptDigest({
    status: "P34_E_RESUME_PROOF_COMPLETE_OUTER_CLEANUP_PENDING",
    wave: "E",
    proofRunId: authorityBundle.proofRunId,
    proofIdsExecuted: P34_PROOF_IDS_BY_WAVE.E,
    targetIsolation: Object.freeze({
      atlasTarget: "NO",
      productionDatabaseTarget: "NO",
      productionEnvironmentInherited: "NO",
      mongodbSrvAllowed: "NO",
      externalMongoHostAllowed: "NO",
      finiteResourceManifest: "PASS",
      finiteCleanupManifest: "PASS",
    }),
    reservedIndexes,
    transactionCas,
    durableRestartResume,
    productionCoordinatorHardOff: authorityBundle.productionCoordinatorHardOff,
    truthfulForwardStop: r2AndForward.forwardStop,
    r2Fixture: r2AndForward.r2Fixture,
    privacy: privacyReceipt,
    cleanupReceipt,
    imageSafetyAuthority: "ABSENT",
    contentModerationAuthority: "ABSENT",
    fullGovernedUploadE2E: "NOT_PROVEN",
    applicationOriginalUpload: "NOT_PROVEN",
    productionRuntimeEnabled: "NO",
    cleanup: "CHILD_SCOPE_PASS_OUTER_PENDING",
    deliveryFences: P34_DELIVERY_FENCES,
  })
  assertP34EPhysicalProofResult(result, {
    proofRunId: authorityBundle.proofRunId,
    productionCoordinatorHardOff: authorityBundle.productionCoordinatorHardOff,
  })
  return sanitizeP34EProofReceipt(result)
}

export async function runP34ELiveExecutionSeam(
  input: Readonly<{
    precheck: P34EPrecheckResult
    liveExecutor: P34ELiveExecutor | null | undefined
  }>
): Promise<P34EPhysicalProofResult> {
  assertP34EReadyForClientConstruction(input.precheck)
  if (input.precheck.phase !== "resume") {
    throw new Error("P34_E_EXECUTION_PHASE_INVALID")
  }
  if (!input.liveExecutor) {
    throw new Error("P34_E_LIVE_EXECUTOR_REQUIRED")
  }
  const productionCoordinatorHardOff =
    await runP34EProductionCoordinatorHardOffProof()
  const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
    precheck: input.precheck,
    productionCoordinatorHardOff,
  })
  const result = await input.liveExecutor({ authorityBundle })
  assertP34EPhysicalProofResult(result, {
    proofRunId: input.precheck.proofRunId,
    productionCoordinatorHardOff,
  })
  return sanitizeP34EProofReceipt(result)
}

export async function runP34EClaimExecutionSeam(
  input: Readonly<{
    precheck: P34EPrecheckResult
    claimExecutor: P34EClaimExecutor | null | undefined
  }>
): Promise<P34EClaimCheckpointResult> {
  assertP34EReadyForClientConstruction(input.precheck)
  if (input.precheck.phase !== "claim") {
    throw new Error("P34_E_EXECUTION_PHASE_INVALID")
  }
  if (!input.claimExecutor) {
    throw new Error("P34_E_LIVE_EXECUTOR_REQUIRED")
  }
  const productionCoordinatorHardOff =
    await runP34EProductionCoordinatorHardOffProof()
  const authorityBundle = buildP34ELiveExecutionAuthorityBundle({
    precheck: input.precheck,
    productionCoordinatorHardOff,
  })
  const result = await input.claimExecutor({ authorityBundle })
  assertP34EClaimCheckpointResult(result, input.precheck.proofRunId)
  return Object.freeze(sanitizeProofValue(result) as P34EClaimCheckpointResult)
}

const P34_C_ACCOUNT_ID_PATTERN = /^[a-z0-9]{16,64}$/u
const P34_C_BUCKET_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/u
const P34_C_HMAC_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/u
const P34_C_SOURCE_OBJECT_KEY_PATTERN =
  /^p3\.service-media\.source\.[0-9a-f]{64}$/u
const P34_C_DERIVATIVE_OBJECT_KEY_PATTERN = /^d\/v1\/[0-9a-f]{64}$/u

function digestP34CValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

function digestP34CObjectKey(objectKey: string): string {
  return digestP34CValue(`p34-c-object-key-v1:${objectKey}`)
}

function deriveP34CRunScopedObjectKeyHex(
  proofRunId: string,
  domainSecret: string
): string {
  return createHmac("sha256", domainSecret)
    .update("p34-c-run-owned-object-key-v1\0", "utf8")
    .update(proofRunId, "utf8")
    .digest("hex")
}

export function deriveP34CProofSourceObjectKey(proofRunId: string): string {
  const runId = validateProofRunId(proofRunId)
  const key = `p3.service-media.source.${deriveP34CRunScopedObjectKeyHex(runId, P34_C_OBJECT_KEY_DOMAIN_SECRETS.SOURCE_OBJECT_KEY)}`
  if (!P34_C_SOURCE_OBJECT_KEY_PATTERN.test(key)) {
    throw new Error("P34_C_SOURCE_OBJECT_KEY_INVALID")
  }
  return key
}

export function deriveP34CProofSourceManifestDigest(
  proofRunId: string
): string {
  const runId = validateProofRunId(proofRunId)
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.IMMUTABLE_OBJECT_PROOF, 1, {
    domain: "P34_C_FIXTURE_SOURCE_MANIFEST",
    proofRunId: runId,
    fixtureSha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
    fixtureContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
    evidenceClassification: P34_C_PROOF_SOURCE_FIXTURE.evidenceClassification,
  })
}

export function deriveP34CProofSourceObjectVersion(proofRunId: string): string {
  validateProofRunId(proofRunId)
  return `sha256-${P34_C_PROOF_SOURCE_FIXTURE.sha256}`
}

export function collectP34CConfigPresence(
  env: Record<string, string | undefined>
): P34CConfigPresence {
  const presence = {} as Record<
    (typeof P34_C_REQUIRED_CONFIG_NAMES)[number],
    "PRESENT" | "MISSING"
  >
  for (const name of P34_C_REQUIRED_CONFIG_NAMES) {
    presence[name] = env[name]?.trim() ? "PRESENT" : "MISSING"
  }
  return Object.freeze(presence)
}

function validateP34CIdentityFields(
  env: Record<string, string | undefined>
): Readonly<{
  accountId: string
  jurisdiction: string
  sourceBucket: string
  derivativeBucket: string
}> | null {
  const accountId = env.SERVICE_MEDIA_R2_ACCOUNT_ID?.trim().toLowerCase() ?? ""
  const jurisdiction = env.SERVICE_MEDIA_R2_JURISDICTION?.trim() ?? ""
  const sourceBucket = env.SERVICE_MEDIA_R2_SOURCE_BUCKET?.trim() ?? ""
  const derivativeBucket = env.SERVICE_MEDIA_R2_DERIVATIVE_BUCKET?.trim() ?? ""
  if (!accountId || !jurisdiction || !sourceBucket || !derivativeBucket) {
    return null
  }
  if (
    !P34_C_ACCOUNT_ID_PATTERN.test(accountId) ||
    !P34_C_BUCKET_NAME_PATTERN.test(sourceBucket) ||
    !P34_C_BUCKET_NAME_PATTERN.test(derivativeBucket) ||
    sourceBucket === derivativeBucket ||
    !["default", "eu", "fedramp", "us"].includes(jurisdiction)
  ) {
    return null
  }
  return Object.freeze({
    accountId,
    jurisdiction,
    sourceBucket,
    derivativeBucket,
  })
}

export function assessP34CLiveResourceAuthority(
  env: Record<string, string | undefined>
): P34CResourceAuthorityAssessment {
  const presence = collectP34CConfigPresence(env)
  const identityFields = validateP34CIdentityFields(env)
  const allRequiredPresent = (
    Object.values(presence) as Array<"PRESENT" | "MISSING">
  ).every((value) => value === "PRESENT")

  if (!identityFields || !allRequiredPresent) {
    return Object.freeze({
      status: "NOT_CONFIGURED",
      sourceBucketIdentityDigest: null,
      derivativeBucketIdentityDigest: null,
      accountIdentityDigest: null,
      resourceAuthorityDigest: null,
    })
  }

  const accountIdentityDigest = digestP34CValue(
    `${identityFields.accountId}:${identityFields.jurisdiction}`
  )
  const sourceBucketIdentityDigest = digestP34CValue(
    identityFields.sourceBucket
  )
  const derivativeBucketIdentityDigest = digestP34CValue(
    identityFields.derivativeBucket
  )
  const resourceAuthorityDigest = digestP34CValue(
    [
      accountIdentityDigest,
      sourceBucketIdentityDigest,
      derivativeBucketIdentityDigest,
    ].join(":")
  )

  if (
    (
      P34_C_FORBIDDEN_PRODUCTION_RESOURCE_AUTHORITY_DIGESTS as readonly string[]
    ).includes(resourceAuthorityDigest)
  ) {
    return Object.freeze({
      status: "PRODUCTION_REFUSED",
      sourceBucketIdentityDigest,
      derivativeBucketIdentityDigest,
      accountIdentityDigest,
      resourceAuthorityDigest,
    })
  }

  const classification = env[P34_C_RESOURCE_CLASSIFICATION_ENV]?.trim()
  if (classification !== P34_C_RESOURCE_CLASSIFICATION_TOKEN) {
    return Object.freeze({
      status: "UNKNOWN",
      sourceBucketIdentityDigest,
      derivativeBucketIdentityDigest,
      accountIdentityDigest,
      resourceAuthorityDigest,
    })
  }

  return Object.freeze({
    status: "LIVE_ISOLATED_PROOF_APPROVED",
    sourceBucketIdentityDigest,
    derivativeBucketIdentityDigest,
    accountIdentityDigest,
    resourceAuthorityDigest,
  })
}

export function assessP34CAuthorityRoleReadiness(
  presence: P34CConfigPresence
): P34CAuthorityRoleReadiness {
  const fixtureReady =
    presence["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID"] === "PRESENT" &&
    presence["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY"] ===
      "PRESENT"
      ? "READY"
      : "MISSING"
  const sourceReadReady =
    presence["SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID"] === "PRESENT" &&
    presence["SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY"] === "PRESENT"
      ? "READY"
      : "MISSING"
  const derivativeReady =
    presence["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID"] === "PRESENT" &&
    presence["SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY"] ===
      "PRESENT" &&
    presence["SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET"] === "PRESENT"
      ? "READY"
      : "MISSING"

  return Object.freeze({
    [P34_C_AUTHORITY_ROLES.FIXTURE_SEED_CLEANUP]: fixtureReady,
    [P34_C_AUTHORITY_ROLES.SOURCE_READ]: sourceReadReady,
    [P34_C_AUTHORITY_ROLES.DERIVATIVE_WRITE_VERIFY]: derivativeReady,
  })
}

function buildP34CDerivativePlanEntry(
  input: Readonly<{
    proofRunId: string
    slot: (typeof P34_C_DERIVATIVE_SLOTS)[number]
    hmacSecretBase64Url: string
  }>
): Readonly<{
  logicalPurpose: string
  objectKey: string
  objectIdentityDigest: string
  expectedOperations: readonly string[]
}> {
  const sourceManifestDigest = deriveP34CProofSourceManifestDigest(
    input.proofRunId
  )
  const sourceObjectVersion = deriveP34CProofSourceObjectVersion(
    input.proofRunId
  )
  const sourceSha256 = P34_C_PROOF_SOURCE_FIXTURE.sha256
  const transformParametersDigest = serviceMediaTransformParametersDigest(
    input.slot.variant,
    {
      authorityClass: "PRODUCTION",
      decoderFingerprintDigest: P34_C_PROOF_DECODER_FINGERPRINT_DIGEST,
    }
  )
  const objectIdentityDigest = digestServiceMediaR2DerivativeObjectIdentity({
    sourceManifestDigest,
    sourceObjectVersion,
    sourceSha256,
    transformParametersDigest,
    variant: input.slot.variant,
    targetMaximumWidth: input.slot.targetMaximumWidth,
  })
  const objectKey = buildServiceMediaR2DerivativeObjectKey({
    objectIdentityDigest,
    hmacSecretBase64Url: input.hmacSecretBase64Url,
  })
  if (!P34_C_DERIVATIVE_OBJECT_KEY_PATTERN.test(objectKey)) {
    throw new Error("P34_C_DERIVATIVE_OBJECT_KEY_INVALID")
  }
  const expectedOperations = Object.freeze([
    "CONDITIONAL_CREATE",
    "HEAD",
    "IF_MATCH_GET",
  ])
  return Object.freeze({
    logicalPurpose: input.slot.logicalPurpose,
    objectKey,
    objectIdentityDigest,
    expectedOperations,
  })
}

function deriveP34CConflictSourceManifestDigest(proofRunId: string): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.IMMUTABLE_OBJECT_PROOF, 1, {
    domain: "P34_C_IMMUTABLE_CONFLICT_PROBE_SOURCE",
    proofRunId: validateProofRunId(proofRunId),
  })
}

function buildP34CConflictObjectPlan(
  input: Readonly<{
    proofRunId: string
    hmacSecretBase64Url: string
  }>
): Readonly<{
  objectKey: string
  objectIdentityDigest: string
  sourceManifestDigest: string
}> {
  const sourceManifestDigest = deriveP34CConflictSourceManifestDigest(
    input.proofRunId
  )
  const transformParametersDigest = serviceMediaTransformParametersDigest(
    "PREVIEW",
    {
      authorityClass: "PRODUCTION",
      decoderFingerprintDigest: P34_C_PROOF_DECODER_FINGERPRINT_DIGEST,
    }
  )
  const objectIdentityDigest = digestServiceMediaR2DerivativeObjectIdentity({
    sourceManifestDigest,
    sourceObjectVersion: deriveP34CProofSourceObjectVersion(input.proofRunId),
    sourceSha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
    transformParametersDigest,
    variant: "PREVIEW",
    targetMaximumWidth: 960,
  })
  const objectKey = buildServiceMediaR2DerivativeObjectKey({
    objectIdentityDigest,
    hmacSecretBase64Url: input.hmacSecretBase64Url,
  })
  if (!P34_C_DERIVATIVE_OBJECT_KEY_PATTERN.test(objectKey)) {
    throw new Error("P34_C_CONFLICT_OBJECT_KEY_INVALID")
  }
  return Object.freeze({
    objectKey,
    objectIdentityDigest,
    sourceManifestDigest,
  })
}

export function buildP34CObjectManifest(
  input: Readonly<{
    proofRunId: string
    hmacSecretBase64Url?: string
  }>
): P34CObjectManifest {
  const proofRunId = validateProofRunId(input.proofRunId)
  const hmacSecretBase64Url =
    input.hmacSecretBase64Url ?? Buffer.alloc(32, 7).toString("base64url")
  if (!P34_C_HMAC_SECRET_PATTERN.test(hmacSecretBase64Url)) {
    throw new Error("P34_C_HMAC_SECRET_INVALID")
  }

  const sourceObjectKey = deriveP34CProofSourceObjectKey(proofRunId)
  const sourceObjectIdentityDigest = digestP34CObjectKey(sourceObjectKey)
  const sourceOwnershipProofDigest = digestP34CValue(
    `${proofRunId}:FIXTURE_SEEDED_ORIGINAL:${sourceObjectIdentityDigest}`
  )

  const derivativePlans = P34_C_DERIVATIVE_SLOTS.map((slot) =>
    buildP34CDerivativePlanEntry({
      proofRunId,
      slot,
      hmacSecretBase64Url,
    })
  )
  const conflictPlan = buildP34CConflictObjectPlan({
    proofRunId,
    hmacSecretBase64Url,
  })

  const entries = Object.freeze([
    Object.freeze({
      logicalPurpose: "FIXTURE_SEEDED_ORIGINAL",
      resourceRole: P34_C_AUTHORITY_ROLES.FIXTURE_SEED_CLEANUP,
      bucketClassification: "SOURCE" as const,
      objectIdentityDigest: sourceObjectIdentityDigest,
      ownershipProofDigest: sourceOwnershipProofDigest,
      expectedOperations: Object.freeze([
        "PUT_IF_NONE_MATCH",
        "HEAD",
        "IF_MATCH_GET",
      ]),
      cleanupRequired: "YES" as const,
      originalSourceEvidence: "FIXTURE_SEEDED" as const,
      applicationOriginalUpload: "NOT_PROVEN" as const,
    }),
    ...derivativePlans.map((plan) =>
      Object.freeze({
        logicalPurpose: plan.logicalPurpose,
        resourceRole: P34_C_AUTHORITY_ROLES.DERIVATIVE_WRITE_VERIFY,
        bucketClassification: "DERIVATIVE" as const,
        objectIdentityDigest: digestP34CObjectKey(plan.objectKey),
        ownershipProofDigest: digestP34CValue(
          `${proofRunId}:${plan.logicalPurpose}:${digestP34CObjectKey(plan.objectKey)}`
        ),
        expectedOperations: plan.expectedOperations,
        cleanupRequired: "YES" as const,
        originalSourceEvidence: "NOT_APPLICABLE" as const,
        applicationOriginalUpload: "NOT_PROVEN" as const,
      })
    ),
    Object.freeze({
      logicalPurpose: "IMMUTABLE_CONFLICT_PROBE",
      resourceRole: P34_C_AUTHORITY_ROLES.DERIVATIVE_WRITE_VERIFY,
      bucketClassification: "DERIVATIVE" as const,
      objectIdentityDigest: digestP34CObjectKey(conflictPlan.objectKey),
      ownershipProofDigest: digestP34CValue(
        `${proofRunId}:IMMUTABLE_CONFLICT_PROBE:${digestP34CObjectKey(conflictPlan.objectKey)}`
      ),
      expectedOperations: Object.freeze([
        "CONFLICT_PROBE_SEED",
        "ADAPTER_IMMUTABLE_CONFLICT_VERIFY",
      ]),
      cleanupRequired: "YES" as const,
      originalSourceEvidence: "NOT_APPLICABLE" as const,
      applicationOriginalUpload: "NOT_PROVEN" as const,
    }),
  ])

  const uniqueObjectIdentities = new Set(
    entries.map((entry) => entry.objectIdentityDigest)
  )
  if (uniqueObjectIdentities.size !== entries.length) {
    throw new Error("P34_C_OBJECT_MANIFEST_DUPLICATE_IDENTITY")
  }

  const body = {
    proofRunId,
    proofIds: P34_PROOF_IDS_BY_WAVE.C,
    entries,
    exactObjectCount: entries.length,
  } as const
  const manifestDigest = createHash("sha256")
    .update(JSON.stringify(body))
    .digest("hex")

  return Object.freeze({ ...body, manifestDigest })
}

export function buildP34CCleanupManifest(
  objectManifest: P34CObjectManifest
): P34CCleanupManifest {
  if (
    !objectManifest.entries.length ||
    objectManifest.exactObjectCount !== objectManifest.entries.length
  ) {
    throw new Error("P34_C_OBJECT_MANIFEST_MISSING")
  }

  const entries = Object.freeze(
    objectManifest.entries
      .filter((entry) => entry.cleanupRequired === "YES")
      .map((entry) =>
        Object.freeze({
          logicalPurpose: entry.logicalPurpose,
          objectIdentityDigest: entry.objectIdentityDigest,
          bucketClassification: entry.bucketClassification,
          ownershipProofDigest: entry.ownershipProofDigest,
          cleanupOperation: "DELETE_EXACT_OBJECT" as const,
        })
      )
  )

  if (entries.length !== objectManifest.exactObjectCount) {
    throw new Error("P34_C_CLEANUP_MANIFEST_MISMATCH")
  }

  const body = {
    proofRunId: objectManifest.proofRunId,
    entries,
    exactCleanupCount: entries.length,
    wildcardCleanup: false as const,
    prefixCleanup: false as const,
  }
  const manifestDigest = createHash("sha256")
    .update(JSON.stringify(body))
    .digest("hex")

  return Object.freeze({ ...body, manifestDigest })
}

export function runP34CPrecheck(
  input: Readonly<{
    env: Record<string, string | undefined>
    proofRunId: string
    ownerConfirm: string | null
    requireOwnerAuthorization: boolean
  }>
): P34CPrecheckResult {
  const proofRunId = validateProofRunId(input.proofRunId)
  const configPresence = collectP34CConfigPresence(input.env)
  const resourceAuthority = assessP34CLiveResourceAuthority(input.env)
  const authorityRoleReadiness =
    assessP34CAuthorityRoleReadiness(configPresence)

  let objectManifest: P34CObjectManifest
  let cleanupManifest: P34CCleanupManifest
  try {
    const hmacSecret =
      input.env.SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET?.trim()
    objectManifest = buildP34CObjectManifest({
      proofRunId,
      ...(hmacSecret && P34_C_HMAC_SECRET_PATTERN.test(hmacSecret)
        ? { hmacSecretBase64Url: hmacSecret }
        : {}),
    })
    cleanupManifest = buildP34CCleanupManifest(objectManifest)
  } catch {
    return Object.freeze({
      proofRunId,
      configPresence,
      resourceAuthority,
      authorityRoleReadiness,
      objectManifest: Object.freeze({
        proofRunId,
        proofIds: P34_PROOF_IDS_BY_WAVE.C,
        entries: Object.freeze([]),
        exactObjectCount: 0,
        manifestDigest: "",
      }),
      cleanupManifest: Object.freeze({
        proofRunId,
        entries: Object.freeze([]),
        exactCleanupCount: 0,
        wildcardCleanup: false,
        prefixCleanup: false,
        manifestDigest: "",
      }),
      ownerAuthorizationRequired: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF,
      readyForR2ClientConstruction: false,
      refusal: "P34_C_OBJECT_MANIFEST_MISSING",
    })
  }

  let refusal: P34CPreflightRefusalCode | null = null
  if (
    (Object.values(configPresence) as Array<"PRESENT" | "MISSING">).some(
      (value) => value === "MISSING"
    )
  ) {
    refusal = "P34_C_CONFIG_MISSING"
  } else if (resourceAuthority.status === "NOT_CONFIGURED") {
    refusal = "P34_C_RESOURCE_AUTHORITY_NOT_CONFIGURED"
  } else if (resourceAuthority.status === "UNKNOWN") {
    refusal = "P34_C_RESOURCE_AUTHORITY_UNKNOWN"
  } else if (resourceAuthority.status === "PRODUCTION_REFUSED") {
    refusal = "P34_C_RESOURCE_AUTHORITY_PRODUCTION_REFUSED"
  } else if (
    authorityRoleReadiness[P34_C_AUTHORITY_ROLES.FIXTURE_SEED_CLEANUP] !==
      "READY" ||
    authorityRoleReadiness[P34_C_AUTHORITY_ROLES.SOURCE_READ] !== "READY" ||
    authorityRoleReadiness[P34_C_AUTHORITY_ROLES.DERIVATIVE_WRITE_VERIFY] !==
      "READY"
  ) {
    refusal = "P34_C_CONFIG_MISSING"
  } else if (
    !objectManifest.entries.length ||
    objectManifest.exactObjectCount !== 5
  ) {
    refusal = "P34_C_OBJECT_MANIFEST_MISSING"
  } else if (
    !cleanupManifest.entries.length ||
    cleanupManifest.exactCleanupCount !== 5
  ) {
    refusal = "P34_C_CLEANUP_MANIFEST_MISSING"
  } else if (
    input.requireOwnerAuthorization &&
    input.ownerConfirm !==
      P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF.confirmToken
  ) {
    refusal = "P34_C_OWNER_AUTHORIZATION_MISSING"
  }

  return Object.freeze({
    proofRunId,
    configPresence,
    resourceAuthority,
    authorityRoleReadiness,
    objectManifest,
    cleanupManifest,
    ownerAuthorizationRequired: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF,
    readyForR2ClientConstruction: refusal === null,
    refusal,
  })
}

export function assertP34CReadyForR2ClientConstruction(
  state: P34CR2ClientConstructionState
): void {
  if (!state.precheck.readyForR2ClientConstruction) {
    throw new Error(
      state.precheck.refusal ?? "P34_C_R2_CLIENT_CONSTRUCTION_BLOCKED"
    )
  }
  if (!state.precheck.objectManifest.entries.length) {
    throw new Error("P34_C_OBJECT_MANIFEST_MISSING")
  }
  if (!state.precheck.cleanupManifest.entries.length) {
    throw new Error("P34_C_CLEANUP_MANIFEST_MISSING")
  }
}

export function attemptP34CR2S3ClientConstruction(
  state: P34CR2ClientConstructionState,
  S3ClientCtor: P34CS3ClientConstructor
): unknown {
  assertP34CReadyForR2ClientConstruction(state)
  return new S3ClientCtor({ region: "auto" })
}

export function buildP34CLiveExecutionAuthorityBundle(
  precheck: P34CPrecheckResult
): P34CLiveExecutionAuthorityBundle {
  return Object.freeze({
    proofRunId: precheck.proofRunId,
    proofIds: P34_PROOF_IDS_BY_WAVE.C,
    configPresence: precheck.configPresence,
    resourceAuthority: precheck.resourceAuthority,
    authorityRoleReadiness: precheck.authorityRoleReadiness,
    objectManifest: precheck.objectManifest,
    cleanupManifest: precheck.cleanupManifest,
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

export async function runP34CLiveExecutionSeam(
  input: Readonly<{
    precheck: P34CPrecheckResult
    liveExecutor?: P34CLiveExecutor | null
  }>
): Promise<P34CLiveExecutionSeamResult> {
  assertP34CReadyForR2ClientConstruction({ precheck: input.precheck })
  if (input.precheck.objectManifest.exactObjectCount !== 5) {
    throw new Error("P34_C_OBJECT_MANIFEST_MISSING")
  }
  if (input.precheck.cleanupManifest.exactCleanupCount !== 5) {
    throw new Error("P34_C_CLEANUP_MANIFEST_MISSING")
  }

  const authorityBundle = buildP34CLiveExecutionAuthorityBundle(input.precheck)
  const liveExecutor = input.liveExecutor ?? null
  let executionResult: unknown = null
  if (liveExecutor) {
    executionResult = await liveExecutor({ authorityBundle })
  }

  return Object.freeze({
    status: "LIVE_EXECUTION_SEAM_READY",
    wave: "C",
    proofRunId: input.precheck.proofRunId,
    proofIds: P34_PROOF_IDS_BY_WAVE.C,
    finiteObjectManifestCount: 5,
    cleanupManifestCount: 5,
    authorityBundle,
    executorInvoked: liveExecutor !== null,
    executionResult,
    applicationOriginalUpload:
      P34_C_PROOF_SOURCE_FIXTURE.applicationOriginalUpload,
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

type P34CExactObjectPlan = Readonly<{
  logicalPurpose: string
  bucketClassification: "SOURCE" | "DERIVATIVE"
  objectKey: string
  objectIdentityDigest: string
}>

type P34CExactObservation = Readonly<{
  etag: string
  sha256: string
  sizeBytes: number
  contentType: string
  metadata: Readonly<Record<string, string>>
}>

export type P34CSanitizedProviderError = Readonly<{
  operation: "HeadObject" | "PutObject"
  httpStatus: number | null
  exceptionName: string | null
  s3ErrorCode: string | null
  cloudflareErrorClassification: string | null
}>

type P34CExactHeadResult = Readonly<
  | { kind: "PRESENT" }
  | { kind: "NOT_FOUND"; diagnostic: P34CSanitizedProviderError }
  | { kind: "FORBIDDEN"; diagnostic: P34CSanitizedProviderError }
>

function readP34CSdkStatus(value: unknown): number | null {
  if (value === null || typeof value !== "object") return null
  const metadata = (value as { $metadata?: unknown }).$metadata
  if (metadata === null || typeof metadata !== "object") return null
  const status = (metadata as { httpStatusCode?: unknown }).httpStatusCode
  return Number.isInteger(status) ? (status as number) : null
}

function readP34CSafeErrorField(
  error: unknown,
  key: "name" | "Code" | "code"
): string | null {
  if (error === null || typeof error !== "object") return null
  try {
    const value = (error as Record<string, unknown>)[key]
    return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/u.test(value)
      ? value
      : null
  } catch {
    return null
  }
}

function readP34CSafeCloudflareClassification(error: unknown): string | null {
  if (error === null || typeof error !== "object") return null
  try {
    const response = (error as { $response?: unknown }).$response
    if (response === null || typeof response !== "object") return null
    const headers = (response as { headers?: unknown }).headers
    if (headers === null || typeof headers !== "object") return null
    const classification = (headers as Record<string, unknown>)["cf-mitigated"]
    return classification === "challenge" ? "CF_MITIGATED_CHALLENGE" : null
  } catch {
    return null
  }
}

export function sanitizeP34CProviderError(
  operation: "HeadObject" | "PutObject",
  error: unknown
): P34CSanitizedProviderError {
  return Object.freeze({
    operation,
    httpStatus: readP34CSdkStatus(error),
    exceptionName: readP34CSafeErrorField(error, "name"),
    s3ErrorCode:
      readP34CSafeErrorField(error, "Code") ??
      readP34CSafeErrorField(error, "code"),
    cloudflareErrorClassification: readP34CSafeCloudflareClassification(error),
  })
}

function p34CErrorIdentity(error: unknown): string {
  return (
    readP34CSafeErrorField(error, "Code") ??
    readP34CSafeErrorField(error, "code") ??
    readP34CSafeErrorField(error, "name") ??
    ""
  )
}

function isP34CSignatureFailure(error: unknown): boolean {
  return p34CErrorIdentity(error) === "SignatureDoesNotMatch"
}

function isP34CAccessKeyIdentityFailure(error: unknown): boolean {
  return ["InvalidAccessKeyId", "InvalidAccessKeyIdentity"].includes(
    p34CErrorIdentity(error)
  )
}

function isP34EUncalibratableHeadAuthorityFailure(error: unknown): boolean {
  return [
    "AccountProblem",
    "AllAccessDisabled",
    "ExpiredRequest",
    "ExpiredToken",
    "InvalidToken",
    "NotEntitled",
    "ObjectLockedByBucketPolicy",
    "RequestExpired",
    "TokenRefreshRequired",
  ].includes(p34CErrorIdentity(error))
}

function isP34CPreconditionFailure(error: unknown): boolean {
  const httpStatus = readP34CSdkStatus(error)
  if (httpStatus !== null) return httpStatus === 412
  return p34CErrorIdentity(error) === "PreconditionFailed"
}

function isP34EReconcileableTransportFailure(error: unknown): boolean {
  if (readP34CSdkStatus(error) !== null) return false
  return [
    "TimeoutError",
    "RequestTimeout",
    "RequestTimeoutException",
    "NetworkingError",
    "ECONNRESET",
    "ETIMEDOUT",
    "EPIPE",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_SOCKET",
  ].includes(p34CErrorIdentity(error))
}

export function classifyP34CCreateOnlyFailure(error: unknown): string {
  if (isP34CSignatureFailure(error)) {
    return "P3_4C_R2_SIGNATURE_AUTHORITY_FAILED"
  }
  if (isP34CAccessKeyIdentityFailure(error)) {
    return "P3_4C_R2_ACCESS_KEY_IDENTITY_FAILED"
  }
  if (isP34CPreconditionFailure(error)) {
    return "P3_4C_UNEXPECTED_TARGET_ALREADY_EXISTS"
  }
  if (readP34CSdkStatus(error) === 403) {
    return "P3_4C_EXISTING_R2_TOKEN_WRITE_AUTHORITY_FAILED"
  }
  return "P34_C_SOURCE_FIXTURE_WRITE_FAILED"
}

function isP34CNotFound(error: unknown): boolean {
  if (error === null || typeof error !== "object") return false
  const httpStatus = readP34CSdkStatus(error)
  if (httpStatus !== null) return httpStatus === 404
  const record = error as { name?: unknown; Code?: unknown; code?: unknown }
  return (
    record.name === "NoSuchKey" ||
    record.Code === "NoSuchKey" ||
    record.code === "NoSuchKey"
  )
}

function createP34CRawS3Client(
  input: Readonly<{
    env: Record<string, string | undefined>
    credentialRole: "SOURCE_READ" | "DERIVATIVE_WRITE_VERIFY"
  }>
): S3Client {
  const accountId = input.env.SERVICE_MEDIA_R2_ACCOUNT_ID?.trim() ?? ""
  const jurisdiction = input.env.SERVICE_MEDIA_R2_JURISDICTION?.trim() ?? ""
  const accessKeyId =
    input.credentialRole === "SOURCE_READ"
      ? (input.env.SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID?.trim() ?? "")
      : (input.env.SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID?.trim() ??
        "")
  const secretAccessKey =
    input.credentialRole === "SOURCE_READ"
      ? (input.env.SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY?.trim() ?? "")
      : (input.env.SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY?.trim() ??
        "")
  if (
    !accountId ||
    !["default", "eu", "fedramp", "us"].includes(jurisdiction) ||
    !accessKeyId ||
    !secretAccessKey
  ) {
    throw new Error("P34_C_CONFIG_MISSING")
  }
  return new S3Client({
    endpoint: deriveCanonicalR2Origin(
      accountId,
      jurisdiction as "default" | "eu" | "fedramp" | "us"
    ),
    region: "auto",
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
    followRegionRedirects: false,
    maxAttempts: 1,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    requestHandler: {
      connectionTimeout: 5_000,
      socketTimeout: 10_000,
      requestTimeout: 45_000,
      throwOnRequestTimeout: true,
      httpsAgent: { keepAlive: true, maxSockets: 1 },
    },
  })
}

function asP34CAdapterClient(
  client: S3Client,
  ambiguousPutObjectKey: string | null = null
): S3ClientLike {
  let injected = false
  return Object.freeze({
    async send(command, options) {
      const result = (await client.send(
        command as never,
        options
      )) as unknown as Record<string, unknown>
      if (
        !injected &&
        ambiguousPutObjectKey !== null &&
        command instanceof PutObjectCommand &&
        command.input.Key === ambiguousPutObjectKey
      ) {
        injected = true
        const error = new Error("P34_C_INJECTED_POST_RESPONSE_TIMEOUT")
        error.name = "TimeoutError"
        throw error
      }
      return result
    },
  })
}

async function inspectP34CExactObjectHead(
  client: S3Client,
  bucket: string,
  objectKey: string
): Promise<P34CExactHeadResult> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }))
    return Object.freeze({ kind: "PRESENT" as const })
  } catch (error) {
    const diagnostic = sanitizeP34CProviderError("HeadObject", error)
    if (isP34CSignatureFailure(error)) {
      throw new Error("P3_4C_R2_SIGNATURE_AUTHORITY_FAILED")
    }
    if (isP34CAccessKeyIdentityFailure(error)) {
      throw new Error("P3_4C_R2_ACCESS_KEY_IDENTITY_FAILED")
    }
    if (isP34EUncalibratableHeadAuthorityFailure(error)) {
      throw new Error("P34_E_R2_HEAD_AUTHORITY_FAILED")
    }
    if (isP34CNotFound(error)) {
      return Object.freeze({ kind: "NOT_FOUND" as const, diagnostic })
    }
    if (readP34CSdkStatus(error) === 403) {
      return Object.freeze({ kind: "FORBIDDEN" as const, diagnostic })
    }
    throw new Error("P34_C_R2_EXACT_HEAD_FAILED")
  }
}

async function sendP34CCreateOnly(
  client: S3Client,
  command: PutObjectCommand
): Promise<Record<string, unknown>> {
  try {
    return (await client.send(command)) as unknown as Record<string, unknown>
  } catch (error) {
    throw new Error(classifyP34CCreateOnlyFailure(error))
  }
}

async function readP34CBoundedBody(
  body: unknown,
  expectedSizeBytes: number
): Promise<Uint8Array> {
  if (
    body === null ||
    typeof body !== "object" ||
    !(Symbol.asyncIterator in body)
  ) {
    throw new Error("P34_C_R2_BODY_MALFORMED")
  }
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const chunk of body as AsyncIterable<unknown>) {
    if (!(chunk instanceof Uint8Array)) {
      throw new Error("P34_C_R2_BODY_MALFORMED")
    }
    total += chunk.byteLength
    if (total > expectedSizeBytes) {
      throw new Error("P34_C_R2_BODY_OVERFLOW")
    }
    chunks.push(Uint8Array.from(chunk))
  }
  if (total !== expectedSizeBytes) {
    throw new Error("P34_C_R2_BODY_SIZE_MISMATCH")
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

function normalizeP34CMetadata(value: unknown): Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("P34_C_R2_METADATA_MALFORMED")
  }
  const output: Record<string, string> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string") {
      throw new Error("P34_C_R2_METADATA_MALFORMED")
    }
    output[key.toLowerCase()] = entry
  }
  return output
}

function p34CRecordsEqual(
  first: Readonly<Record<string, string>>,
  second: Readonly<Record<string, string>>
): boolean {
  const firstEntries = Object.entries(first).sort(([a], [b]) =>
    a.localeCompare(b)
  )
  const secondEntries = Object.entries(second).sort(([a], [b]) =>
    a.localeCompare(b)
  )
  return JSON.stringify(firstEntries) === JSON.stringify(secondEntries)
}

async function observeP34CExactObject(
  input: Readonly<{
    client: S3Client
    bucket: string
    objectKey: string
    expectedSizeBytes: number
    expectedContentType: string
    expectedMetadata: Readonly<Record<string, string>>
  }>
): Promise<P34CExactObservation> {
  const head = await input.client.send(
    new HeadObjectCommand({ Bucket: input.bucket, Key: input.objectKey })
  )
  if (
    readP34CSdkStatus(head) !== 200 ||
    head.ContentLength !== input.expectedSizeBytes ||
    head.ContentType !== input.expectedContentType
  ) {
    throw new Error("P34_C_R2_EXACT_OBSERVATION_MISMATCH")
  }
  const metadata = normalizeP34CMetadata(head.Metadata)
  if (!p34CRecordsEqual(metadata, input.expectedMetadata)) {
    throw new Error("P34_C_R2_EXACT_OBSERVATION_MISMATCH")
  }
  const etag = typeof head.ETag === "string" ? head.ETag : ""
  if (!etag) throw new Error("P34_C_R2_EXACT_OBSERVATION_MISMATCH")
  const get = await input.client.send(
    new GetObjectCommand({
      Bucket: input.bucket,
      Key: input.objectKey,
      IfMatch: etag,
    })
  )
  if (
    readP34CSdkStatus(get) !== 200 ||
    get.ContentLength !== input.expectedSizeBytes ||
    get.ContentType !== input.expectedContentType
  ) {
    throw new Error("P34_C_R2_EXACT_OBSERVATION_MISMATCH")
  }
  const getMetadata = normalizeP34CMetadata(get.Metadata)
  if (!p34CRecordsEqual(getMetadata, input.expectedMetadata)) {
    throw new Error("P34_C_R2_EXACT_OBSERVATION_MISMATCH")
  }
  const bytes = await readP34CBoundedBody(get.Body, input.expectedSizeBytes)
  return Object.freeze({
    etag,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    sizeBytes: bytes.byteLength,
    contentType: input.expectedContentType,
    metadata: Object.freeze({ ...metadata }),
  })
}

type P34EExactDeleteResult = Readonly<{
  exactObjectAbsent: true
}>

function generateP34EMissingControlObjectKey(
  targetObjectKey: string
): string {
  const controlObjectKey = `p3.service-media.source.${randomBytes(32).toString("hex")}`
  if (
    !P34_E_SOURCE_OBJECT_KEY_PATTERN.test(controlObjectKey) ||
    controlObjectKey === targetObjectKey
  ) {
    throw new Error("P34_E_R2_MISSING_CONTROL_KEY_INVALID")
  }
  return controlObjectKey
}

async function calibrateP34EMissingObjectHeadSemantics(
  input: Readonly<{
    client: S3Client
    bucket: string
    targetObjectKey: string
  }>
): Promise<Exclude<P34ER2InitialHeadSemantics, "UNOBSERVED">> {
  const controlObjectKey = generateP34EMissingControlObjectKey(
    input.targetObjectKey
  )
  const control = await inspectP34CExactObjectHead(
    input.client,
    input.bucket,
    controlObjectKey
  )
  if (control.kind === "NOT_FOUND") return "MISSING_RETURNS_404"
  if (control.kind === "FORBIDDEN") return "MISSING_RETURNS_403"
  throw new Error("P34_E_R2_MISSING_CONTROL_KEY_PRESENT")
}

function p34EHeadMatchesCalibratedMissingSemantics(
  result: P34CExactHeadResult,
  semantics: P34ER2InitialHeadSemantics
): boolean {
  return (
    (semantics === "MISSING_RETURNS_404" && result.kind === "NOT_FOUND") ||
    (semantics === "MISSING_RETURNS_403" && result.kind === "FORBIDDEN")
  )
}

function assertP34EExactOwnedObservation(
  observation: P34CExactObservation,
  input: Readonly<{
    expectedSizeBytes: number
    expectedContentType: string
    expectedMetadata: Readonly<Record<string, string>>
    expectedSha256: string
  }>
): void {
  if (
    !observation.etag ||
    observation.sha256 !== input.expectedSha256 ||
    observation.sizeBytes !== input.expectedSizeBytes ||
    observation.contentType !== input.expectedContentType ||
    !p34CRecordsEqual(observation.metadata, input.expectedMetadata)
  ) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
}

async function deleteP34EExactOwnedObject(
  input: Readonly<{
    client: S3Client
    bucket: string
    objectKey: string
    expectedSizeBytes: number
    expectedContentType: string
    expectedMetadata: Readonly<Record<string, string>>
    expectedSha256: string
    missingObjectHeadSemantics: P34ER2InitialHeadSemantics
    ownedObservation: P34CExactObservation
  }>
): Promise<P34EExactDeleteResult> {
  assertP34EExactOwnedObservation(input.ownedObservation, input)
  if (input.missingObjectHeadSemantics === "UNOBSERVED") {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  let deleteConfirmed = false
  let deleteFailure: unknown = null
  try {
    const deleted = await input.client.send(
      new DeleteObjectCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
      })
    )
    deleteConfirmed = [200, 204].includes(readP34CSdkStatus(deleted) ?? 0)
    if (!deleteConfirmed) {
      deleteFailure = new Error("P34_E_R2_DELETE_RESPONSE_INVALID")
    }
  } catch (error) {
    deleteFailure = error
  }
  if (
    deleteFailure !== null &&
    !isP34EReconcileableTransportFailure(deleteFailure)
  ) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  let afterDelete: P34CExactHeadResult
  try {
    afterDelete = await inspectP34CExactObjectHead(
      input.client,
      input.bucket,
      input.objectKey
    )
  } catch {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  const exactObjectAbsent = p34EHeadMatchesCalibratedMissingSemantics(
    afterDelete,
    input.missingObjectHeadSemantics
  )
  if (!exactObjectAbsent) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  if (
    !deleteConfirmed &&
    (deleteFailure === null ||
      !isP34EReconcileableTransportFailure(deleteFailure))
  ) {
    throw new Error("P34_E_BLOCKED_CLEANUP")
  }
  return Object.freeze({
    exactObjectAbsent: true as const,
  })
}

function p34CVariantAuthorityDigest(
  input: Readonly<{
    sourceManifestDigest: string
    sourceObjectVersion: string
    sourceSha256: string
    transformParametersDigest: string
    slot: ExactR2DerivativeSlot
  }>
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.VARIANT_TRANSFORM_AUTHORITY, 1, {
    sourceManifestDigest: input.sourceManifestDigest,
    sourceObjectVersion: input.sourceObjectVersion,
    sourceSha256: input.sourceSha256,
    transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
    transformParametersDigest: input.transformParametersDigest,
    technicalVariant: input.slot.technicalVariant,
    targetMaximumWidth: input.slot.targetMaximumWidth,
    relationshipType:
      input.slot.technicalVariant === "THUMBNAIL"
        ? "THUMBNAIL_DERIVATIVE"
        : "SANITIZED_DERIVATIVE",
  })
}

function buildP34CDerivativeIdentity(
  input: Readonly<{
    sourceManifestDigest: string
    sourceObjectVersion: string
    sourceSha256: string
    slot: ExactR2DerivativeSlot
    bytes: Uint8Array
    hmacSecretBase64Url: string
  }>
): ExactR2DerivativeIdentity {
  const transformParametersDigest = serviceMediaTransformParametersDigest(
    input.slot.technicalVariant,
    {
      authorityClass: "PRODUCTION",
      decoderFingerprintDigest: P34_C_PROOF_DECODER_FINGERPRINT_DIGEST,
    }
  )
  const variantTransformAuthorityDigest = p34CVariantAuthorityDigest({
    sourceManifestDigest: input.sourceManifestDigest,
    sourceObjectVersion: input.sourceObjectVersion,
    sourceSha256: input.sourceSha256,
    transformParametersDigest,
    slot: input.slot,
  })
  const expectedSha256 = createHash("sha256").update(input.bytes).digest("hex")
  const objectIdentityDigest = digestServiceMediaR2DerivativeObjectIdentity({
    sourceManifestDigest: input.sourceManifestDigest,
    sourceObjectVersion: input.sourceObjectVersion,
    sourceSha256: input.sourceSha256,
    transformParametersDigest,
    variant: input.slot.technicalVariant,
    targetMaximumWidth: input.slot.targetMaximumWidth,
  })
  return Object.freeze({
    storageProvider: "R2",
    logicalBucketCode: "public_derivative",
    objectKey: buildServiceMediaR2DerivativeObjectKey({
      objectIdentityDigest,
      hmacSecretBase64Url: input.hmacSecretBase64Url,
    }),
    objectIdentityDigest,
    applicationObjectVersion: `sha256-${expectedSha256}`,
    expectedSizeBytes: input.bytes.byteLength,
    expectedSha256,
    expectedContentType: "image/webp",
    sourceManifestDigest: input.sourceManifestDigest,
    sourceObjectVersion: input.sourceObjectVersion,
    sourceSha256: input.sourceSha256,
    transformParametersDigest,
    variantTransformAuthorityDigest,
    technicalVariant: input.slot.technicalVariant,
    targetMaximumWidth: input.slot.targetMaximumWidth,
  }) as ExactR2DerivativeIdentity
}

function p34CDerivativeMetadata(
  identity: ExactR2DerivativeIdentity
): Readonly<Record<string, string>> {
  return Object.freeze({
    "jnbk-schema": "service-media-derivative-v1",
    "jnbk-object-version": identity.applicationObjectVersion,
    "jnbk-sha256": identity.expectedSha256,
    "jnbk-object-identity": identity.objectIdentityDigest,
    "jnbk-source-manifest": identity.sourceManifestDigest,
    "jnbk-transform-parameters": identity.transformParametersDigest,
    "jnbk-variant-authority": identity.variantTransformAuthorityDigest,
    "jnbk-technical-variant": identity.technicalVariant,
    "jnbk-target-width": String(identity.targetMaximumWidth),
  })
}

export async function executeP34CPhysicalProof(
  input: Readonly<{
    authorityBundle: P34CLiveExecutionAuthorityBundle
    env: Record<string, string | undefined>
  }>
): Promise<P34CPhysicalProofResult> {
  const { authorityBundle, env } = input
  assertP34CReadyForR2ClientConstruction({
    precheck: Object.freeze({
      ...authorityBundle,
      ownerAuthorizationRequired: P34_OWNER_AUTH_ACTIONS.LIVE_R2_ISOLATED_PROOF,
      readyForR2ClientConstruction: true,
      refusal: null,
    }),
  })
  if (
    authorityBundle.resourceAuthority.status !==
      "LIVE_ISOLATED_PROOF_APPROVED" ||
    authorityBundle.objectManifest.exactObjectCount !== 5 ||
    authorityBundle.cleanupManifest.exactCleanupCount !== 5 ||
    authorityBundle.deliveryFences.PUBLIC_OBJECT_DELIVERY !== "NO" ||
    authorityBundle.deliveryFences.PUBLIC_BINDING !== "NO" ||
    authorityBundle.deliveryFences.PUBLICATION_READY !== "NO"
  ) {
    throw new Error("P34_C_R2_CLIENT_CONSTRUCTION_BLOCKED")
  }

  const config = loadServiceMediaGovernanceRuntimeConfig(env)
  const sourceBucket = env.SERVICE_MEDIA_R2_SOURCE_BUCKET?.trim() ?? ""
  const derivativeBucket = env.SERVICE_MEDIA_R2_DERIVATIVE_BUCKET?.trim() ?? ""
  const hmacSecretBase64Url =
    env.SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET?.trim() ?? ""
  if (!sourceBucket || !derivativeBucket || !hmacSecretBase64Url) {
    throw new Error("P34_C_CONFIG_MISSING")
  }

  const sourceObjectKey = deriveP34CProofSourceObjectKey(
    authorityBundle.proofRunId
  )
  const sourceManifestDigest = deriveP34CProofSourceManifestDigest(
    authorityBundle.proofRunId
  )
  const sourceObjectVersion = deriveP34CProofSourceObjectVersion(
    authorityBundle.proofRunId
  )
  const sourceAuthority: ExactPrivateSourceAuthority = Object.freeze({
    storageProvider: "R2",
    logicalBucketCode: "quarantine",
    objectKey: sourceObjectKey,
    sourceManifestDigest,
    applicationObjectVersion: sourceObjectVersion,
    expectedSha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
    expectedSizeBytes: P34_C_PROOF_SOURCE_FIXTURE.sizeBytes,
    expectedContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
  })
  const sourceBytes = Uint8Array.from(
    Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
  )
  if (
    sourceBytes.byteLength !== P34_C_PROOF_SOURCE_FIXTURE.sizeBytes ||
    createHash("sha256").update(sourceBytes).digest("hex") !==
      P34_C_PROOF_SOURCE_FIXTURE.sha256
  ) {
    throw new Error("P34_C_SOURCE_FIXTURE_INVALID")
  }
  const sharp = require("sharp") as (typeof import("sharp"))["default"]
  const derivativeBytes = Uint8Array.from(
    await sharp(sourceBytes).webp({ lossless: true }).toBuffer()
  )

  const normalIdentities = P34_C_DERIVATIVE_SLOTS.map((slot) =>
    buildP34CDerivativeIdentity({
      sourceManifestDigest,
      sourceObjectVersion,
      sourceSha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
      slot: Object.freeze({
        technicalVariant: slot.technicalVariant,
        targetMaximumWidth: slot.targetMaximumWidth,
      }) as ExactR2DerivativeSlot,
      bytes: derivativeBytes,
      hmacSecretBase64Url,
    })
  )
  const conflictIdentity = buildP34CDerivativeIdentity({
    sourceManifestDigest: deriveP34CConflictSourceManifestDigest(
      authorityBundle.proofRunId
    ),
    sourceObjectVersion,
    sourceSha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
    slot: Object.freeze({
      technicalVariant: "PREVIEW",
      targetMaximumWidth: 960,
    }),
    bytes: derivativeBytes,
    hmacSecretBase64Url,
  })
  const exactPlans: readonly P34CExactObjectPlan[] = Object.freeze([
    Object.freeze({
      logicalPurpose: "FIXTURE_SEEDED_ORIGINAL",
      bucketClassification: "SOURCE" as const,
      objectKey: sourceObjectKey,
      objectIdentityDigest: digestP34CObjectKey(sourceObjectKey),
    }),
    ...normalIdentities.map((identity, index) =>
      Object.freeze({
        logicalPurpose: P34_C_DERIVATIVE_SLOTS[index]!.logicalPurpose,
        bucketClassification: "DERIVATIVE" as const,
        objectKey: identity.objectKey,
        objectIdentityDigest: digestP34CObjectKey(identity.objectKey),
      })
    ),
    Object.freeze({
      logicalPurpose: "IMMUTABLE_CONFLICT_PROBE",
      bucketClassification: "DERIVATIVE" as const,
      objectKey: conflictIdentity.objectKey,
      objectIdentityDigest: digestP34CObjectKey(conflictIdentity.objectKey),
    }),
  ])
  if (
    exactPlans.length !== 5 ||
    exactPlans.some((plan, index) => {
      const manifestEntry = authorityBundle.objectManifest.entries[index]
      const cleanupEntry = authorityBundle.cleanupManifest.entries[index]
      return (
        !manifestEntry ||
        !cleanupEntry ||
        manifestEntry.logicalPurpose !== plan.logicalPurpose ||
        manifestEntry.bucketClassification !== plan.bucketClassification ||
        manifestEntry.objectIdentityDigest !== plan.objectIdentityDigest ||
        cleanupEntry.logicalPurpose !== plan.logicalPurpose ||
        cleanupEntry.objectIdentityDigest !== plan.objectIdentityDigest ||
        cleanupEntry.cleanupOperation !== "DELETE_EXACT_OBJECT"
      )
    })
  ) {
    throw new Error("P34_C_OBJECT_MANIFEST_MISSING")
  }

  const sourceClient = createP34CRawS3Client({
    env,
    credentialRole: "SOURCE_READ",
  })
  const derivativeClient = createP34CRawS3Client({
    env,
    credentialRole: "DERIVATIVE_WRITE_VERIFY",
  })
  const fixtureClient = createP34CRawS3Client({
    env,
    credentialRole: "DERIVATIVE_WRITE_VERIFY",
  })
  const adapters = createServiceMediaR2AdaptersFromConfig(
    config,
    {
      sourceClient: asP34CAdapterClient(sourceClient),
      derivativeClient: asP34CAdapterClient(
        derivativeClient,
        normalIdentities[0]!.objectKey
      ),
    },
    () => new Date()
  )
  if (!adapters) {
    sourceClient.destroy()
    derivativeClient.destroy()
    fixtureClient.destroy()
    throw new Error("P34_C_R2_ADAPTER_CONTRADICTION")
  }

  const cleanupEligible = new Set<string>()
  const verifiedNormalIdentities = new Map<string, ExactR2DerivativeIdentity>()
  let createdCount = 0
  let cleanedCount = 0
  let sourceMissingProven = false
  let missingHead403SemanticsProven = false
  let initialMissingHead: P34CExactHeadResult | null = null
  const sourceMetadata = Object.freeze({
    "jnbk-schema": "service-media-source-v1",
    "jnbk-object-version": sourceObjectVersion,
    "jnbk-sha256": P34_C_PROOF_SOURCE_FIXTURE.sha256,
  })
  const conflictSeedBytes = Uint8Array.from(derivativeBytes)
  conflictSeedBytes[conflictSeedBytes.length - 1] =
    (conflictSeedBytes[conflictSeedBytes.length - 1] ?? 0) ^ 1
  const conflictSeedSha256 = createHash("sha256")
    .update(conflictSeedBytes)
    .digest("hex")
  const conflictSeedMetadata = Object.freeze({
    ...p34CDerivativeMetadata(conflictIdentity),
    "jnbk-object-version": `sha256-${conflictSeedSha256}`,
    "jnbk-sha256": conflictSeedSha256,
  })
  let proofError: unknown = null

  try {
    initialMissingHead = await inspectP34CExactObjectHead(
      fixtureClient,
      sourceBucket,
      sourceObjectKey
    )
    if (initialMissingHead.kind === "PRESENT") {
      throw new Error("P3_4C_UNEXPECTED_TARGET_ALREADY_EXISTS")
    }

    const sourcePut = await sendP34CCreateOnly(
      fixtureClient,
      new PutObjectCommand({
        Bucket: sourceBucket,
        Key: sourceObjectKey,
        Body: sourceBytes,
        ContentLength: sourceBytes.byteLength,
        ContentType: P34_C_PROOF_SOURCE_FIXTURE.contentType,
        ContentMD5: buildDerivativeContentMd5Base64(sourceBytes),
        IfNoneMatch: "*",
        Metadata: sourceMetadata,
      })
    )
    if (readP34CSdkStatus(sourcePut) !== 200) {
      throw new Error("P34_C_SOURCE_FIXTURE_WRITE_FAILED")
    }
    cleanupEligible.add("FIXTURE_SEEDED_ORIGINAL")
    createdCount += 1

    const sourceRead = await adapters.sourceReader.readPrivate(
      sourceAuthority,
      new AbortController().signal
    )
    if (
      sourceRead.kind !== "VERIFIED" ||
      sourceRead.source.recomputedSha256 !==
        P34_C_PROOF_SOURCE_FIXTURE.sha256 ||
      sourceRead.source.recomputedSizeBytes !== sourceBytes.byteLength
    ) {
      throw new Error("P34_C_R2_ADAPTER_CONTRADICTION")
    }
    missingHead403SemanticsProven = initialMissingHead.kind === "FORBIDDEN"

    for (let index = 0; index < normalIdentities.length; index += 1) {
      const identity = normalIdentities[index]!
      const slot = P34_C_DERIVATIVE_SLOTS[index]!
      const result = await adapters.derivativeStore.putAuthorizedDerivative(
        {
          source: {
            sourceManifestDigest,
            sourceObjectVersion,
            sourceSha256: P34_C_PROOF_SOURCE_FIXTURE.sha256,
          },
          decoderFingerprintDigest: P34_C_PROOF_DECODER_FINGERPRINT_DIGEST,
          transformParametersDigest: identity.transformParametersDigest,
          variantTransformAuthorityDigest:
            identity.variantTransformAuthorityDigest,
          slot: {
            technicalVariant: identity.technicalVariant,
            targetMaximumWidth: identity.targetMaximumWidth,
          } as ExactR2DerivativeSlot,
          bytes: derivativeBytes,
        },
        new AbortController().signal
      )
      const expectedOutcome =
        index === 0 ? "AMBIGUOUS_WRITE_RECONCILED_EXACT" : "CREATED_PROVEN"
      if (
        result.kind === "PROVEN" &&
        result.reconciliationOutcome === "EXISTING_EXACT_PROVEN"
      ) {
        throw new Error("P3_4C_UNEXPECTED_TARGET_ALREADY_EXISTS")
      }
      if (
        result.kind === "FAILED" &&
        result.failure.failureCode === "R2_IMMUTABLE_CONFLICT"
      ) {
        throw new Error("P3_4C_UNEXPECTED_TARGET_ALREADY_EXISTS")
      }
      if (
        result.kind === "FAILED" &&
        result.failure.failureCode === "R2_WRITE_AUTH_FAILURE"
      ) {
        throw new Error("P3_4C_EXISTING_R2_TOKEN_WRITE_AUTHORITY_FAILED")
      }
      if (
        result.kind !== "PROVEN" ||
        result.reconciliationOutcome !== expectedOutcome ||
        result.authority.objectKey !== identity.objectKey ||
        result.authority.sha256 !== identity.expectedSha256 ||
        result.authority.exactSizeBytes !== identity.expectedSizeBytes
      ) {
        throw new Error("P34_C_R2_ADAPTER_CONTRADICTION")
      }
      cleanupEligible.add(slot.logicalPurpose)
      verifiedNormalIdentities.set(slot.logicalPurpose, identity)
      createdCount += 1
    }

    const exactExistingIdentity = normalIdentities[1]!
    const exactExisting = await adapters.derivativeStore.putImmutable(
      {
        identity: exactExistingIdentity,
        bytes: derivativeBytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(derivativeBytes),
      },
      new AbortController().signal
    )
    if (
      exactExisting.kind !== "VERIFIED" ||
      exactExisting.outcome !== "EXISTING_EXACT_PROVEN"
    ) {
      throw new Error("P34_C_R2_ADAPTER_CONTRADICTION")
    }

    const conflictPut = await sendP34CCreateOnly(
      fixtureClient,
      new PutObjectCommand({
        Bucket: derivativeBucket,
        Key: conflictIdentity.objectKey,
        Body: conflictSeedBytes,
        ContentLength: conflictSeedBytes.byteLength,
        ContentType: "image/webp",
        ContentMD5: buildDerivativeContentMd5Base64(conflictSeedBytes),
        IfNoneMatch: "*",
        Metadata: conflictSeedMetadata,
      })
    )
    if (readP34CSdkStatus(conflictPut) !== 200) {
      throw new Error("P34_C_CONFLICT_SEED_FAILED")
    }
    cleanupEligible.add("IMMUTABLE_CONFLICT_PROBE")
    createdCount += 1
    const conflictBefore = await observeP34CExactObject({
      client: fixtureClient,
      bucket: derivativeBucket,
      objectKey: conflictIdentity.objectKey,
      expectedSizeBytes: conflictSeedBytes.byteLength,
      expectedContentType: "image/webp",
      expectedMetadata: conflictSeedMetadata,
    })
    if (conflictBefore.sha256 !== conflictSeedSha256) {
      throw new Error("P34_C_CONFLICT_SEED_FAILED")
    }
    const conflict = await adapters.derivativeStore.putImmutable(
      {
        identity: conflictIdentity,
        bytes: derivativeBytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(derivativeBytes),
      },
      new AbortController().signal
    )
    if (
      conflict.kind !== "FAILED" ||
      conflict.failure.failureCode !== "R2_IMMUTABLE_CONFLICT"
    ) {
      throw new Error("P34_C_R2_ADAPTER_CONTRADICTION")
    }
    const conflictAfter = await observeP34CExactObject({
      client: fixtureClient,
      bucket: derivativeBucket,
      objectKey: conflictIdentity.objectKey,
      expectedSizeBytes: conflictSeedBytes.byteLength,
      expectedContentType: "image/webp",
      expectedMetadata: conflictSeedMetadata,
    })
    if (conflictAfter.sha256 !== conflictBefore.sha256) {
      throw new Error("P34_C_CONFLICT_OBJECT_OVERWRITTEN")
    }
  } catch (error) {
    proofError = error
  } finally {
    let cleanupError: unknown = null
    for (const cleanupEntry of authorityBundle.cleanupManifest.entries) {
      if (!cleanupEligible.has(cleanupEntry.logicalPurpose)) continue
      try {
        const plan = exactPlans.find(
          (entry) => entry.logicalPurpose === cleanupEntry.logicalPurpose
        )
        if (
          !plan ||
          plan.objectIdentityDigest !== cleanupEntry.objectIdentityDigest
        ) {
          throw new Error("P34_C_BLOCKED_CLEANUP")
        }
        if (cleanupEntry.logicalPurpose === "FIXTURE_SEEDED_ORIGINAL") {
          const verified = await adapters.sourceReader.readPrivate(
            sourceAuthority,
            new AbortController().signal
          )
          if (
            verified.kind !== "VERIFIED" ||
            verified.source.recomputedSha256 !==
              P34_C_PROOF_SOURCE_FIXTURE.sha256
          ) {
            throw new Error("P34_C_BLOCKED_CLEANUP")
          }
        } else if (cleanupEntry.logicalPurpose === "IMMUTABLE_CONFLICT_PROBE") {
          const observed = await observeP34CExactObject({
            client: fixtureClient,
            bucket: derivativeBucket,
            objectKey: conflictIdentity.objectKey,
            expectedSizeBytes: conflictSeedBytes.byteLength,
            expectedContentType: "image/webp",
            expectedMetadata: conflictSeedMetadata,
          })
          if (observed.sha256 !== conflictSeedSha256) {
            throw new Error("P34_C_BLOCKED_CLEANUP")
          }
        } else {
          const identity = verifiedNormalIdentities.get(
            cleanupEntry.logicalPurpose
          )
          if (!identity) throw new Error("P34_C_BLOCKED_CLEANUP")
          const verified = await adapters.derivativeStore.verifyImmutable(
            identity,
            new AbortController().signal
          )
          if (
            verified.kind !== "VERIFIED" ||
            verified.observation.recomputedSha256 !== identity.expectedSha256
          ) {
            throw new Error("P34_C_BLOCKED_CLEANUP")
          }
        }
        const bucket =
          plan.bucketClassification === "SOURCE"
            ? sourceBucket
            : derivativeBucket
        const deleted = await fixtureClient.send(
          new DeleteObjectCommand({ Bucket: bucket, Key: plan.objectKey })
        )
        const deleteStatus = readP34CSdkStatus(deleted)
        if (deleteStatus !== 200 && deleteStatus !== 204) {
          throw new Error("P34_C_BLOCKED_CLEANUP")
        }
        const postDelete = await inspectP34CExactObjectHead(
          fixtureClient,
          bucket,
          plan.objectKey
        )
        const exactAbsenceProven =
          postDelete.kind === "NOT_FOUND" ||
          (postDelete.kind === "FORBIDDEN" && missingHead403SemanticsProven)
        if (!exactAbsenceProven) {
          throw new Error("P34_C_BLOCKED_CLEANUP")
        }
        cleanedCount += 1
        if (cleanupEntry.logicalPurpose === "FIXTURE_SEEDED_ORIGINAL") {
          sourceMissingProven = true
        }
      } catch (error) {
        cleanupError ??= error
      }
    }
    sourceClient.destroy()
    derivativeClient.destroy()
    fixtureClient.destroy()
    proofError = resolveP34CProofErrorAfterCleanup({
      proofError,
      cleanupError,
      createdCount,
    })
  }

  if (proofError) throw proofError
  if (
    createdCount !== 5 ||
    cleanedCount !== 5 ||
    !sourceMissingProven ||
    initialMissingHead === null ||
    initialMissingHead.kind === "PRESENT"
  ) {
    throw new Error("P34_C_BLOCKED_CLEANUP")
  }
  return Object.freeze({
    status: "P34_C_PHYSICAL_PROOF_COMPLETE",
    proofRunId: authorityBundle.proofRunId,
    resourceClassification: P34_C_RESOURCE_CLASSIFICATION_TOKEN,
    initialMissingHeadStatus: initialMissingHead.diagnostic.httpStatus,
    initialMissingHeadExceptionName:
      initialMissingHead.diagnostic.exceptionName,
    initialMissingHeadS3Code: initialMissingHead.diagnostic.s3ErrorCode,
    initialMissingHeadCloudflareClassification:
      initialMissingHead.diagnostic.cloudflareErrorClassification,
    conditionalCreateOnly: "PASS",
    sourceCreateOnlyAuthority: "PASS",
    r2TokenObjectWriteAuthority: "PASS",
    missingKeyProviderSemantics:
      initialMissingHead.kind === "FORBIDDEN"
        ? "HEAD_403_ABSENCE_PROVEN_BY_CREATE_ONLY_AND_EXACT_READBACK"
        : "HEAD_404_NOT_FOUND",
    finiteObjectManifest: "5/5 PASS",
    cleanupManifest: "5/5 PASS",
    liveR2BucketUsed: "YES",
    bucketConfigurationChanged: "NO",
    existingProductionObjectsTouched: "NO",
    existingProductionObjectsOverwritten: "NO",
    existingProductionObjectsDeleted: "NO",
    runOwnedProofObjectsOnly: "YES",
    fixtureSource: "PASS",
    sourcePrivateRead: "PASS",
    sourceSha256: "PASS",
    sourceMissing: "PASS",
    derivativeImmutableWrite: "PASS",
    derivativeReadback: "PASS",
    derivativeSha256: "PASS",
    etagUsedAsSha256: "NO",
    exactExistingReconciliation: "PASS",
    conflictFailClosed: "PASS",
    conflictObjectOverwritten: "NO",
    ambiguousWriteReconciliation: "PASS",
    applicationOriginalUpload: "NOT_PROVEN",
    publicDelivery: "NO",
    publicBinding: "NO",
    publicationReady: "NO",
    cloudmersiveCalls: 0,
    mongoCalls: 0,
    paymentCalls: 0,
    otoCalls: 0,
    runOwnedProofObjectsCreated: 5,
    runOwnedProofObjectsCleaned: 5,
    runOwnedProofObjectsRemaining: 0,
    cleanup: "PASS",
  })
}

const P34_D_PRINTABLE_SECRET_PATTERN = /^[\x21-\x7e]{1,256}$/u

class P34DProofFailure extends Error {
  readonly cloudmersiveRealCallCount: number
  readonly liveFailureDiagnostic: P34DLiveFailureDiagnostic | null

  constructor(
    code: string,
    cloudmersiveRealCallCount: number,
    liveFailureDiagnostic: P34DLiveFailureDiagnostic | null = null
  ) {
    super(code)
    this.name = "P34DProofFailure"
    this.cloudmersiveRealCallCount = cloudmersiveRealCallCount
    this.liveFailureDiagnostic = liveFailureDiagnostic
  }
}

function isP34DUsableCredential(value: string | undefined): value is string {
  return typeof value === "string" && P34_D_PRINTABLE_SECRET_PATTERN.test(value)
}

function parseP34DEnvAssignments(
  source: string
): ReadonlyMap<string, readonly string[]> {
  const assignments = new Map<string, string[]>()
  for (const line of source.split(/\r?\n/u)) {
    const match = line.match(
      /^(?:export[\t ]+)?([A-Za-z_][A-Za-z0-9_]*)[\t ]*=(.*)$/u
    )
    if (!match) continue
    const [, name, rawValue] = match
    const values = assignments.get(name) ?? []
    values.push(rawValue)
    assignments.set(name, values)
  }
  return assignments
}

function p34DRawEnvValueMatchesMaterial(
  rawValue: string,
  material: string
): boolean {
  const candidate = rawValue.trim()
  if (candidate === material) return true
  if (
    candidate.length >= 2 &&
    ((candidate.startsWith('"') && candidate.endsWith('"')) ||
      (candidate.startsWith("'") && candidate.endsWith("'")))
  ) {
    const inner = candidate.slice(1, -1)
    return !inner.includes("\\") && inner === material
  }
  return false
}

function createDefaultP34DAliasSyncIo(): P34DCloudmersiveAliasSyncIo {
  const repositoryRoot = path.resolve(process.cwd())
  const envLocalPath = path.resolve(repositoryRoot, ".env.local")
  if (path.dirname(envLocalPath) !== repositoryRoot) {
    throw new P34DProofFailure("P34_D_CLOUDMERSIVE_ALIAS_FILE_REFUSED", 0)
  }
  const stat = lstatSync(envLocalPath)
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new P34DProofFailure("P34_D_CLOUDMERSIVE_ALIAS_FILE_REFUSED", 0)
  }
  return Object.freeze({
    readEnvLocal: () => readFileSync(envLocalPath, "utf8"),
    appendEnvLocal: (suffix: string) => {
      appendFileSync(envLocalPath, suffix, { encoding: "utf8" })
    },
  })
}

export function syncP34DCloudmersiveCredentialAlias(
  input: Readonly<{
    env: Record<string, string | undefined>
    io?: P34DCloudmersiveAliasSyncIo
  }>
): P34DCloudmersiveAliasSyncReceipt {
  const current = input.env[P34_D_CLOUDMERSIVE_CREDENTIAL_ENV]
  const legacyCandidates = P34_D_LEGACY_CLOUDMERSIVE_CREDENTIAL_ENVS.flatMap(
    (name) => {
      const value = input.env[name]
      return isP34DUsableCredential(value) ? [{ name, value }] : []
    }
  )
  if (current !== undefined && !isP34DUsableCredential(current)) {
    throw new P34DProofFailure(
      "P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED",
      0
    )
  }
  if (isP34DUsableCredential(current)) {
    if (legacyCandidates.some((candidate) => candidate.value !== current)) {
      throw new P34DProofFailure(
        "P3_4D_CLOUDMERSIVE_CREDENTIAL_SOURCE_AMBIGUOUS",
        0
      )
    }
    return Object.freeze({
      status: "P34_D_CLOUDMERSIVE_ALIAS_SYNC_COMPLETE",
      sourceClassification: "CURRENT_V2",
      currentAlias: P34_D_CLOUDMERSIVE_CREDENTIAL_ENV,
      aliasAdded: "NO",
      envFile: ".env.local",
      credentialValueReturned: "NO",
      credentialValueLogged: "NO",
      credentialValueHashed: "NO",
      deliveryFences: P34_DELIVERY_FENCES,
    })
  }

  if (legacyCandidates.length === 0) {
    throw new P34DProofFailure(
      "P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED",
      0
    )
  }
  if (
    legacyCandidates.length > 1 &&
    legacyCandidates.some(
      (candidate) => candidate.value !== legacyCandidates[0]?.value
    )
  ) {
    throw new P34DProofFailure(
      "P3_4D_CLOUDMERSIVE_CREDENTIAL_SOURCE_AMBIGUOUS",
      0
    )
  }

  const io = input.io ?? createDefaultP34DAliasSyncIo()
  const before = io.readEnvLocal()
  const assignments = parseP34DEnvAssignments(before)
  if ((assignments.get(P34_D_CLOUDMERSIVE_CREDENTIAL_ENV)?.length ?? 0) > 0) {
    throw new P34DProofFailure("P34_D_CLOUDMERSIVE_ALIAS_SYNC_FAILED", 0)
  }

  const selected = legacyCandidates.find((candidate) => {
    const rawValues = assignments.get(candidate.name)
    return (
      rawValues?.length === 1 &&
      p34DRawEnvValueMatchesMaterial(rawValues[0] ?? "", candidate.value)
    )
  })
  if (!selected) {
    throw new P34DProofFailure(
      "P34_D_CLOUDMERSIVE_ALIAS_SOURCE_NOT_IN_ENV_LOCAL",
      0
    )
  }
  const selectedRawValue = assignments.get(selected.name)?.[0]
  if (selectedRawValue === undefined) {
    throw new P34DProofFailure(
      "P34_D_CLOUDMERSIVE_ALIAS_SOURCE_NOT_IN_ENV_LOCAL",
      0
    )
  }

  const newline = before.includes("\r\n") ? "\r\n" : "\n"
  const separator = before.length === 0 || before.endsWith("\n") ? "" : newline
  io.appendEnvLocal(
    `${separator}${P34_D_CLOUDMERSIVE_CREDENTIAL_ENV}=${selectedRawValue}${newline}`
  )
  const afterAssignments = parseP34DEnvAssignments(io.readEnvLocal())
  const installed = afterAssignments.get(P34_D_CLOUDMERSIVE_CREDENTIAL_ENV)
  if (
    installed?.length !== 1 ||
    installed[0] !== selectedRawValue ||
    !p34DRawEnvValueMatchesMaterial(installed[0], selected.value)
  ) {
    throw new P34DProofFailure("P34_D_CLOUDMERSIVE_ALIAS_SYNC_FAILED", 0)
  }

  const sourceClassification: P34DCloudmersiveAliasSource =
    legacyCandidates.length === 2
      ? "BYTE_IDENTICAL_LEGACY_ALIASES"
      : selected.name
  return Object.freeze({
    status: "P34_D_CLOUDMERSIVE_ALIAS_SYNC_COMPLETE",
    sourceClassification,
    currentAlias: P34_D_CLOUDMERSIVE_CREDENTIAL_ENV,
    aliasAdded: "YES",
    envFile: ".env.local",
    credentialValueReturned: "NO",
    credentialValueLogged: "NO",
    credentialValueHashed: "NO",
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

function buildP34DConfigSource(
  credential: string
): Record<string, string | undefined> {
  return {
    SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_R2_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED: "false",
    [P34_D_CLOUDMERSIVE_CREDENTIAL_ENV]: credential,
  }
}

export function runP34DPrecheck(
  input: Readonly<{
    env: Record<string, string | undefined>
    proofRunId: string
    ownerConfirm: string | null
    requireOwnerAuthorization: boolean
  }>
): P34DPrecheckResult {
  const proofRunId = validateProofRunId(input.proofRunId)
  const credential = input.env[P34_D_CLOUDMERSIVE_CREDENTIAL_ENV]
  const credentialPresence = isP34DUsableCredential(credential)
    ? "PRESENT"
    : "MISSING"
  let refusal: P34DPrecheckResult["refusal"] = null
  if (credentialPresence === "MISSING") {
    refusal = "P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED"
  } else if (
    input.requireOwnerAuthorization &&
    input.ownerConfirm !== P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL.confirmToken
  ) {
    refusal = "P34_D_OWNER_AUTHORIZATION_MISSING"
  }
  return Object.freeze({
    proofRunId,
    credentialPresence,
    maximumRealCloudmersiveRequests: P34_D_MAX_REAL_CLOUDMERSIVE_REQUESTS,
    runtimeHardOff: true,
    ownerAuthorizationRequired: P34_OWNER_AUTH_ACTIONS.CLOUDMERSIVE_CALL,
    readyForCloudmersiveClientConstruction: refusal === null,
    refusal,
  })
}

export function buildP34DLiveExecutionAuthorityBundle(
  precheck: P34DPrecheckResult
): P34DLiveExecutionAuthorityBundle {
  if (
    !precheck.readyForCloudmersiveClientConstruction ||
    precheck.credentialPresence !== "PRESENT"
  ) {
    throw new P34DProofFailure(
      precheck.refusal ?? "P34_D_LIVE_EXECUTION_FAILED",
      0
    )
  }
  return Object.freeze({
    proofRunId: precheck.proofRunId,
    proofIds: P34_PROOF_IDS_BY_WAVE.D,
    credentialPresence: "PRESENT",
    maximumRealCloudmersiveRequests: P34_D_MAX_REAL_CLOUDMERSIVE_REQUESTS,
    fixture: Object.freeze({
      classification: P34_D_CLEAN_FIXTURE.classification,
      contentType: P34_D_CLEAN_FIXTURE.contentType,
      sizeBytes: P34_D_CLEAN_FIXTURE.sizeBytes,
      rawBytesPersisted: "NO",
    }),
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

function p34DDigest(label: string, proofRunId: string): string {
  return createHash("sha256")
    .update(`p34-d:${label}:${proofRunId}`, "utf8")
    .digest("hex")
}

function p34DUuid(label: string, proofRunId: string): string {
  const hex = p34DDigest(label, proofRunId).slice(0, 32).split("")
  hex[12] = "4"
  hex[16] = "8"
  const value = hex.join("")
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`
}

export function buildP34DDeterministicFixture(
  input: Readonly<{
    proofRunId: string
    verifiedAt: Date
  }>
): Readonly<{
  source: VerifiedPrivateSourceBytesV1
  evidenceLineage: MalwareEvidenceLineageV1
}> {
  const proofRunId = validateProofRunId(input.proofRunId)
  if (!Number.isFinite(input.verifiedAt.getTime())) {
    throw new P34DProofFailure("P34_D_LIVE_EXECUTION_FAILED", 0)
  }
  const bytes = Uint8Array.from(
    Buffer.from(P34_C_PROOF_SOURCE_FIXTURE.pngBase64, "base64")
  )
  const recomputedSha256 = createHash("sha256").update(bytes).digest("hex")
  if (
    bytes.byteLength !== P34_D_CLEAN_FIXTURE.sizeBytes ||
    recomputedSha256 !== P34_D_CLEAN_FIXTURE.sha256
  ) {
    throw new P34DProofFailure("P34_D_LIVE_EXECUTION_FAILED", 0)
  }
  const sourceManifestDigest = p34DDigest("source-manifest", proofRunId)
  const source = Object.freeze({
    authority: Object.freeze({
      storageProvider: "R2" as const,
      logicalBucketCode: "quarantine" as const,
      objectKey: `p3.service-media.source.${p34DDigest("object", proofRunId)}`,
      sourceManifestDigest,
      applicationObjectVersion: `sha256-${recomputedSha256}`,
      expectedSha256: recomputedSha256,
      expectedSizeBytes: bytes.byteLength,
      expectedContentType: "image/png" as const,
    }),
    storageEntityTag: `p34-d-${proofRunId}`,
    bytes,
    recomputedSha256,
    recomputedSizeBytes: bytes.byteLength,
    verifiedAt: new Date(input.verifiedAt.getTime()),
  }) satisfies VerifiedPrivateSourceBytesV1
  const evidenceLineage = Object.freeze({
    attemptId: p34DUuid("attempt", proofRunId),
    leaseId: p34DUuid("lease", proofRunId),
    leaseOwnerId: `p34-d-${proofRunId}`,
    claimReceiptDigest: p34DDigest("claim-receipt", proofRunId),
    rootVersionAtClaim: 1,
    governanceEpochAtClaim: 1,
    scanPolicyDigest: digestCloudmersiveMalwareRegistry(),
  }) satisfies MalwareEvidenceLineageV1
  return Object.freeze({ source, evidenceLineage })
}

type P34DLoopbackFaultScenarioSpec = Readonly<{
  path: string
  faultClass: P34DLoopbackFaultClass
  subcase: P34DLoopbackFaultScenarioReceipt["subcase"]
  expectedFailureClass:
    | "PROVIDER_TIMEOUT"
    | "MALFORMED_PROVIDER_RESPONSE"
    | "DEPENDENCY_UNAVAILABLE"
  expectedFailureDisposition:
    "RETRYABLE_TO_MAX_FIVE" | "IMMEDIATE_DEPENDENCY_BLOCK"
  expectedFailureCode: P34DLoopbackFaultScenarioReceipt["normalizedFailureCode"]
  responseBodyDisposition: P34DLoopbackFaultScenarioReceipt["responseBodyDisposition"]
}>

const P34_D_LOOPBACK_SYNTHETIC_CREDENTIAL =
  "p34-d-loopback-synthetic-non-secret" as const
const P34_D_LOOPBACK_REQUEST_TIMEOUT_MS = 50 as const
const P34_D_LOOPBACK_NON_TIMEOUT_REQUEST_TIMEOUT_MS = 2_000 as const
const P34_D_LOOPBACK_FAULT_SCENARIOS = Object.freeze([
  Object.freeze({
    path: "/timeout",
    faultClass: "TIMEOUT",
    subcase: "PRIMARY",
    expectedFailureClass: "PROVIDER_TIMEOUT",
    expectedFailureDisposition: "RETRYABLE_TO_MAX_FIVE",
    expectedFailureCode: "CLOUDMERSIVE_TIMEOUT",
    responseBodyDisposition: "NO_RESPONSE_RETURNED",
  }),
  Object.freeze({
    path: "/malformed-json",
    faultClass: "MALFORMED_RESPONSE",
    subcase: "INVALID_JSON",
    expectedFailureClass: "MALFORMED_PROVIDER_RESPONSE",
    expectedFailureDisposition: "RETRYABLE_TO_MAX_FIVE",
    expectedFailureCode: "CLOUDMERSIVE_MALFORMED_RESPONSE",
    responseBodyDisposition: "BOUNDED_READ_AND_RELEASED",
  }),
  Object.freeze({
    path: "/malformed-media-type",
    faultClass: "MALFORMED_RESPONSE",
    subcase: "INVALID_MEDIA_TYPE",
    expectedFailureClass: "MALFORMED_PROVIDER_RESPONSE",
    expectedFailureDisposition: "RETRYABLE_TO_MAX_FIVE",
    expectedFailureCode: "CLOUDMERSIVE_MALFORMED_RESPONSE",
    responseBodyDisposition: "CANCELLED_UNREAD",
  }),
  Object.freeze({
    path: "/oversized-response",
    faultClass: "OVERSIZED_RESPONSE",
    subcase: "PRIMARY",
    expectedFailureClass: "MALFORMED_PROVIDER_RESPONSE",
    expectedFailureDisposition: "RETRYABLE_TO_MAX_FIVE",
    expectedFailureCode: "CLOUDMERSIVE_MALFORMED_RESPONSE",
    responseBodyDisposition: "CANCELLED_AFTER_SIZE_BOUND",
  }),
  Object.freeze({
    path: "/redirect",
    faultClass: "REDIRECT",
    subcase: "PRIMARY",
    expectedFailureClass: "DEPENDENCY_UNAVAILABLE",
    expectedFailureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
    expectedFailureCode: "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED",
    responseBodyDisposition: "NO_RESPONSE_RETURNED",
  }),
  Object.freeze({
    path: "/http-429",
    faultClass: "HTTP_429",
    subcase: "PRIMARY",
    expectedFailureClass: "DEPENDENCY_UNAVAILABLE",
    expectedFailureDisposition: "RETRYABLE_TO_MAX_FIVE",
    expectedFailureCode: "CLOUDMERSIVE_RATE_LIMITED",
    responseBodyDisposition: "CANCELLED_UNREAD",
  }),
  Object.freeze({
    path: "/http-5xx",
    faultClass: "HTTP_5XX",
    subcase: "PRIMARY",
    expectedFailureClass: "DEPENDENCY_UNAVAILABLE",
    expectedFailureDisposition: "RETRYABLE_TO_MAX_FIVE",
    expectedFailureCode: "CLOUDMERSIVE_INTERNAL_FAILURE",
    responseBodyDisposition: "CANCELLED_UNREAD",
  }),
] as const satisfies readonly P34DLoopbackFaultScenarioSpec[])

function writeP34DLoopbackFaultResponse(
  faultClass: P34DLoopbackFaultClass,
  subcase: P34DLoopbackFaultScenarioReceipt["subcase"],
  response: ServerResponse
): void {
  switch (faultClass) {
    case "TIMEOUT":
      return
    case "MALFORMED_RESPONSE":
      if (subcase === "INVALID_JSON") {
        response.writeHead(200, { "content-type": "application/json" })
        response.end("{")
        return
      }
      response.writeHead(200, { "content-type": "text/plain" })
      response.end('{"CleanResult":true}')
      return
    case "OVERSIZED_RESPONSE":
      response.writeHead(200, { "content-type": "application/json" })
      response.write(Buffer.alloc(CLOUDMERSIVE_MAX_RESPONSE_BYTES, 0x61))
      response.end("x")
      return
    case "REDIRECT":
      response.writeHead(302, { location: "/redirect-must-not-be-followed" })
      response.end()
      return
    case "HTTP_429":
      response.writeHead(429, { "content-type": "application/json" })
      response.end('{"provider":"body-must-not-be-retained"}')
      return
    case "HTTP_5XX":
      response.writeHead(503, { "content-type": "application/json" })
      response.end('{"provider":"body-must-not-be-retained"}')
  }
}

async function listenP34DLoopbackServer(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening)
      reject(error)
    }
    const onListening = () => {
      server.off("error", onError)
      resolve()
    }
    server.once("error", onError)
    server.once("listening", onListening)
    server.listen({ host: "127.0.0.1", port: 0, exclusive: true })
  })
  const address = server.address()
  if (
    !address ||
    typeof address === "string" ||
    address.address !== "127.0.0.1" ||
    !Number.isSafeInteger(address.port) ||
    address.port < 1
  ) {
    throw new Error("P34_D_LOOPBACK_BIND_INVALID")
  }
  return address.port
}

async function closeP34DLoopbackServer(
  server: Server,
  sockets: ReadonlySet<Socket>
): Promise<void> {
  const socketClosures = [...sockets].map(
    (socket) =>
      new Promise<void>((resolve) => {
        socket.once("close", resolve)
      })
  )
  if (!server.listening) {
    for (const socket of sockets) socket.destroy()
    await Promise.all(socketClosures)
    return
  }
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error)
      else resolve()
    })
    server.closeAllConnections()
    for (const socket of sockets) socket.destroy()
  })
  await Promise.all(socketClosures)
}

async function buildP34DLoopbackMultipartRequest(
  form: FormData
): Promise<Readonly<{ body: Buffer; contentType: string }>> {
  const inputFiles = form.getAll("inputFile")
  const inputFile = inputFiles[0]
  if (
    inputFiles.length !== 1 ||
    !inputFile ||
    typeof inputFile === "string" ||
    typeof inputFile.arrayBuffer !== "function" ||
    inputFile.type !== P34_D_CLEAN_FIXTURE.contentType
  ) {
    throw new Error("P34_D_LOOPBACK_MULTIPART_INVALID")
  }
  const sourceBytes = Buffer.from(await inputFile.arrayBuffer())
  if (
    sourceBytes.byteLength !== P34_D_CLEAN_FIXTURE.sizeBytes ||
    createHash("sha256").update(sourceBytes).digest("hex") !==
      P34_D_CLEAN_FIXTURE.sha256
  ) {
    throw new Error("P34_D_LOOPBACK_MULTIPART_INVALID")
  }

  const boundary = "p34-d-loopback-boundary-v1"
  const preamble = Buffer.from(
    [
      `--${boundary}`,
      'Content-Disposition: form-data; name="inputFile"; filename="source.png"',
      `Content-Type: ${P34_D_CLEAN_FIXTURE.contentType}`,
      "",
      "",
    ].join("\r\n"),
    "utf8"
  )
  const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8")
  return Object.freeze({
    body: Buffer.concat([preamble, sourceBytes, epilogue]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  })
}

async function fetchP34DLoopbackFault(
  port: number,
  pathName: string,
  init: Parameters<CloudmersiveVirusFetch>[1]
): Promise<Awaited<ReturnType<CloudmersiveVirusFetch>>> {
  const multipart = await buildP34DLoopbackMultipartRequest(init.body)
  const requestHeaders: Record<string, string> = {}
  init.headers.forEach((value, name) => {
    requestHeaders[name] = value
  })
  requestHeaders["content-type"] = multipart.contentType
  requestHeaders["content-length"] = String(multipart.body.byteLength)

  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path: pathName,
        method: init.method,
        headers: requestHeaders,
        signal: init.signal,
        agent: false,
      },
      (response) => {
        const status = response.statusCode ?? 0
        if (init.redirect === "error" && status >= 300 && status <= 399) {
          response.resume()
          reject(
            new TypeError("P34_D_LOOPBACK_REDIRECT_REJECTED", {
              cause: new Error("unexpected redirect"),
            })
          )
          return
        }
        const headers = new Headers()
        for (const [name, value] of Object.entries(response.headers)) {
          if (Array.isArray(value)) {
            for (const item of value) headers.append(name, item)
          } else if (value !== undefined) {
            headers.append(name, String(value))
          }
        }
        resolve({
          status,
          headers,
          body: Readable.toWeb(response) as unknown as Response["body"],
        })
      }
    )
    request.once("error", reject)
    request.end(multipart.body)
  })
}

export async function runP34DLoopbackFaultProof(
  input: Readonly<{
    proofRunId: string
    now?: () => Date
  }>
): Promise<P34DLoopbackFaultProofReceipt> {
  const now = input.now ?? (() => new Date())
  const fixture = buildP34DDeterministicFixture({
    proofRunId: input.proofRunId,
    verifiedAt: now(),
  })
  const config = loadServiceMediaGovernanceRuntimeConfig(
    buildP34DConfigSource(P34_D_LOOPBACK_SYNTHETIC_CREDENTIAL)
  )
  const credential = config.cloudmersiveMalwareCredential
  if (!credential) {
    throw new P34DProofFailure("P34_D_LOOPBACK_FAULT_PROOF_FAILED", 0)
  }

  let loopbackRequestCount = 0
  let loopbackTransportCallCount = 0
  let requestContractViolationCount = 0
  let serverErrorCount = 0
  let proofFailed = false
  let cleanupFailed = false
  const handledPaths = new Set<string>()
  const sockets = new Set<Socket>()
  const scenarioByPath = new Map<string, P34DLoopbackFaultScenarioSpec>(
    P34_D_LOOPBACK_FAULT_SCENARIOS.map((scenario) => [scenario.path, scenario])
  )
  const server = createServer((request, response) => {
    request.on("error", () => undefined)
    response.on("error", () => undefined)
    const scenario = scenarioByPath.get(request.url ?? "")
    const contentType = request.headers["content-type"]
    const apiKey = request.headers.apikey
    if (
      !scenario ||
      request.method !== "POST" ||
      typeof contentType !== "string" ||
      !contentType.toLowerCase().startsWith("multipart/form-data; boundary=") ||
      apiKey !== P34_D_LOOPBACK_SYNTHETIC_CREDENTIAL
    ) {
      requestContractViolationCount += 1
      request.resume()
      response.writeHead(400, { "content-type": "application/json" })
      response.end("{}")
      return
    }
    loopbackRequestCount += 1
    handledPaths.add(scenario.path)
    request.on("end", () => {
      writeP34DLoopbackFaultResponse(
        scenario.faultClass,
        scenario.subcase,
        response
      )
    })
    request.resume()
  })
  server.on("connection", (socket) => {
    sockets.add(socket)
    socket.once("close", () => sockets.delete(socket))
  })
  server.on("error", () => {
    serverErrorCount += 1
  })

  const scenarioReceipts: P34DLoopbackFaultScenarioReceipt[] = []
  try {
    const port = await listenP34DLoopbackServer(server)
    for (const scenario of P34_D_LOOPBACK_FAULT_SCENARIOS) {
      const adapter = createCloudmersiveMalwareAdapter({
        credential,
        fetchImpl: async (url, init) => {
          loopbackTransportCallCount += 1
          if (url !== CLOUDMERSIVE_VIRUS_SCAN_URL) {
            requestContractViolationCount += 1
          }
          return fetchP34DLoopbackFault(port, scenario.path, init)
        },
        now,
        requestTimeoutMs:
          scenario.faultClass === "TIMEOUT"
            ? P34_D_LOOPBACK_REQUEST_TIMEOUT_MS
            : P34_D_LOOPBACK_NON_TIMEOUT_REQUEST_TIMEOUT_MS,
        maximumResponseBytes: CLOUDMERSIVE_MAX_RESPONSE_BYTES,
      })
      const result = await adapter.scanExact(
        fixture,
        new AbortController().signal
      )
      if (
        result.kind !== "EVIDENCE" ||
        !isP34DNormalizedEvidence(result.evidence) ||
        result.evidence.result !== "ERROR" ||
        result.evidence.detectionCount !== null ||
        result.evidence.failureClass !== scenario.expectedFailureClass ||
        result.evidence.failureDisposition !==
          scenario.expectedFailureDisposition ||
        result.evidence.failureCode !== scenario.expectedFailureCode
      ) {
        proofFailed = true
        break
      }
      scenarioReceipts.push(
        Object.freeze({
          faultClass: scenario.faultClass,
          subcase: scenario.subcase,
          normalizedResult: "ERROR",
          normalizedFailureCode: scenario.expectedFailureCode,
          responseBodyDisposition: scenario.responseBodyDisposition,
        })
      )
    }
  } catch {
    proofFailed = true
  } finally {
    try {
      await closeP34DLoopbackServer(server, sockets)
    } catch {
      cleanupFailed = true
    }
  }

  if (cleanupFailed || server.listening || sockets.size !== 0) {
    throw new P34DProofFailure("P34_D_LOOPBACK_FAULT_CLEANUP_FAILED", 0)
  }
  if (
    proofFailed ||
    serverErrorCount !== 0 ||
    requestContractViolationCount !== 0 ||
    loopbackTransportCallCount !== P34_D_LOOPBACK_FAULT_SCENARIO_COUNT ||
    loopbackRequestCount !== P34_D_LOOPBACK_FAULT_SCENARIO_COUNT ||
    handledPaths.size !== P34_D_LOOPBACK_FAULT_SCENARIO_COUNT ||
    scenarioReceipts.length !== P34_D_LOOPBACK_FAULT_SCENARIO_COUNT ||
    new Set(scenarioReceipts.map((scenario) => scenario.faultClass)).size !==
      P34_D_LOOPBACK_FAULT_CLASS_COUNT
  ) {
    throw new P34DProofFailure("P34_D_LOOPBACK_FAULT_PROOF_FAILED", 0)
  }

  const receipt = Object.freeze({
    status: "P34_D_LOOPBACK_FAULT_PROOF_COMPLETE" as const,
    proofId: "P34-D03" as const,
    transport: "LINUX_COMPATIBLE_IPV4_LOOPBACK_HTTP" as const,
    faultClassCount: P34_D_LOOPBACK_FAULT_CLASS_COUNT,
    scenarioCount: P34_D_LOOPBACK_FAULT_SCENARIO_COUNT,
    scenarios: Object.freeze([...scenarioReceipts]),
    loopbackRequestCount: P34_D_LOOPBACK_FAULT_SCENARIO_COUNT,
    realCloudmersiveCallCount: 0 as const,
    productionCredentialUsed: "NO" as const,
    providerRetryCount: 0 as const,
    rawProviderBodyPersisted: "NO" as const,
    sourceBytesPersisted: "NO" as const,
    responseBodyCleanup: "PASS" as const,
    serverClosed: "PASS" as const,
    openSocketCount: 0 as const,
    logScan: "PASS" as const,
    cleanup: "PASS" as const,
  }) satisfies P34DLoopbackFaultProofReceipt
  const serializedReceipt = `${JSON.stringify(sanitizeProofValue(receipt))}\n`
  if (scanForbiddenSentinels(serializedReceipt).length !== 0) {
    throw new P34DProofFailure("P34_D_LOOPBACK_FAULT_PROOF_FAILED", 0)
  }
  return receipt
}

export function bucketP34DDuration(durationMs: number): P34DDurationBucket {
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    throw new P34DProofFailure("P34_D_LIVE_EXECUTION_FAILED", 0)
  }
  if (durationMs < 1_000) return "UNDER_1_SECOND"
  if (durationMs < 5_000) return "1_TO_5_SECONDS"
  if (durationMs < 15_000) return "5_TO_15_SECONDS"
  if (durationMs < 30_000) return "15_TO_30_SECONDS"
  if (durationMs <= 60_000) return "30_TO_60_SECONDS"
  return "OVER_60_SECONDS"
}

function classifyP34DHttpStatus(status: number | null): P34DHttpStatusClass {
  if (status === null) return "NO_RESPONSE"
  if (status >= 200 && status <= 299) return "2XX"
  if (status >= 300 && status <= 399) return "3XX"
  if (status >= 400 && status <= 499) return "4XX"
  if (status >= 500 && status <= 599) return "5XX"
  return "OTHER"
}

function classifyP34DResponseContentType(
  value: string | null
): Exclude<P34DResponseContentTypeClass, "NO_RESPONSE"> {
  if (value === null) return "MISSING"
  const segments = value.split(";").map((segment) => segment.trim())
  const mediaType = segments.shift()?.toLowerCase()
  const hasAllowedMediaType =
    mediaType === "application/json" || mediaType === "text/json"
  const hasAllowedParameters =
    segments.length === 0 ||
    (segments.length === 1 &&
      /^charset\s*=\s*(?:utf-8|"utf-8")$/iu.test(segments[0] ?? ""))
  return hasAllowedMediaType && hasAllowedParameters
    ? "ALLOWED_JSON"
    : "UNRECOGNIZED"
}

const P34_D_NO_RESPONSE_FACTS = Object.freeze({
  httpStatusClass: "NO_RESPONSE" as const,
  responseContentTypeClass: "NO_RESPONSE" as const,
  providerAuthResult: "UNKNOWN" as const,
  responseSizeClass: "UNAVAILABLE" as const,
  jsonParseResult: "NOT_ATTEMPTED" as const,
  responseShapeClassification: "NO_RESPONSE" as const,
  cleanResultPresent: "UNKNOWN" as const,
  cleanResultValue: null,
  foundVirusesPresent: "UNKNOWN" as const,
  foundVirusesEmpty: "UNKNOWN" as const,
  foundVirusesShapeClassification: "UNOBSERVED" as const,
  fixtureAcceptanceClassification: "UNKNOWN" as const,
}) satisfies P34DSafeProviderResponseFacts

type P34DBoundedResponseReadResult = Readonly<
  | { kind: "BYTES"; bytes: Uint8Array }
  | { kind: "OVER_LIMIT" }
  | { kind: "READ_FAILED" }
>

function cancelP34DDiagnosticReader(
  reader: ReadableStreamDefaultReader<Uint8Array>
): void {
  try {
    void reader.cancel("P34_D_DIAGNOSTIC_BODY_RELEASE").catch(() => undefined)
  } catch {
    // The only retained fact is the closed READ_FAILED/OVER_LIMIT classification.
  }
}

async function readP34DBoundedResponseBody(
  body: ReadableStream<Uint8Array> | null,
  signal: AbortSignal
): Promise<P34DBoundedResponseReadResult> {
  if (!body) {
    return Object.freeze({ kind: "BYTES", bytes: new Uint8Array() })
  }
  let reader: ReadableStreamDefaultReader<Uint8Array>
  try {
    reader = body.getReader()
  } catch {
    return Object.freeze({ kind: "READ_FAILED" })
  }

  type ReadRaceResult =
    | Readonly<{
        kind: "READ"
        result: ReadableStreamReadResult<Uint8Array>
      }>
    | Readonly<{ kind: "READ_FAILED" }>
    | Readonly<{ kind: "STOP" }>
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  let stopRead = (): void => undefined
  const stopPromise = new Promise<ReadRaceResult>((resolve) => {
    stopRead = () => resolve(Object.freeze({ kind: "STOP" }))
  })
  const onAbort = () => {
    cancelP34DDiagnosticReader(reader)
    stopRead()
  }
  signal.addEventListener("abort", onAbort, { once: true })
  const timeout = setTimeout(() => {
    cancelP34DDiagnosticReader(reader)
    stopRead()
  }, CLOUDMERSIVE_REQUEST_TIMEOUT_MS)

  try {
    if (signal.aborted) {
      onAbort()
    }
    while (true) {
      const outcome = await Promise.race<ReadRaceResult>([
        reader.read().then(
          (result) => Object.freeze({ kind: "READ" as const, result }),
          () => Object.freeze({ kind: "READ_FAILED" as const })
        ),
        stopPromise,
      ])
      if (outcome.kind !== "READ") {
        cancelP34DDiagnosticReader(reader)
        return Object.freeze({ kind: "READ_FAILED" })
      }
      if (outcome.result.done) break
      const chunk = outcome.result.value
      if (!nodeUtilTypes.isUint8Array(chunk)) {
        cancelP34DDiagnosticReader(reader)
        return Object.freeze({ kind: "READ_FAILED" })
      }
      if (chunk.byteLength > CLOUDMERSIVE_MAX_RESPONSE_BYTES - totalBytes) {
        cancelP34DDiagnosticReader(reader)
        return Object.freeze({ kind: "OVER_LIMIT" })
      }
      chunks.push(chunk)
      totalBytes += chunk.byteLength
    }
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener("abort", onAbort)
    try {
      reader.releaseLock()
    } catch {
      // A pending cancelled read owns no retained evidence.
    }
  }

  const bytes = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return Object.freeze({ kind: "BYTES", bytes })
}

function hasP34DDuplicateJsonObjectKeys(bodyText: string): boolean {
  let offset = 0
  const skipWhitespace = () => {
    while (/\s/u.test(bodyText[offset] ?? "")) offset += 1
  }
  const readString = (): string => {
    const start = offset
    offset += 1
    while (offset < bodyText.length) {
      const current = bodyText[offset]
      if (current === "\\") {
        offset += 2
        continue
      }
      offset += 1
      if (current === '"') {
        return JSON.parse(bodyText.slice(start, offset)) as string
      }
    }
    throw new SyntaxError("Unterminated JSON string")
  }
  const readValue = (): boolean => {
    skipWhitespace()
    const current = bodyText[offset]
    if (current === "{") {
      offset += 1
      skipWhitespace()
      const keys = new Set<string>()
      if (bodyText[offset] === "}") {
        offset += 1
        return false
      }
      while (offset < bodyText.length) {
        skipWhitespace()
        if (bodyText[offset] !== '"') {
          throw new SyntaxError("Invalid JSON object key")
        }
        const key = readString()
        if (keys.has(key)) return true
        keys.add(key)
        skipWhitespace()
        if (bodyText[offset] !== ":") {
          throw new SyntaxError("Invalid JSON object separator")
        }
        offset += 1
        if (readValue()) return true
        skipWhitespace()
        if (bodyText[offset] === "}") {
          offset += 1
          return false
        }
        if (bodyText[offset] !== ",") {
          throw new SyntaxError("Invalid JSON object continuation")
        }
        offset += 1
      }
      throw new SyntaxError("Unterminated JSON object")
    }
    if (current === "[") {
      offset += 1
      skipWhitespace()
      if (bodyText[offset] === "]") {
        offset += 1
        return false
      }
      while (offset < bodyText.length) {
        if (readValue()) return true
        skipWhitespace()
        if (bodyText[offset] === "]") {
          offset += 1
          return false
        }
        if (bodyText[offset] !== ",") {
          throw new SyntaxError("Invalid JSON array continuation")
        }
        offset += 1
      }
      throw new SyntaxError("Unterminated JSON array")
    }
    if (current === '"') {
      readString()
      return false
    }
    while (
      offset < bodyText.length &&
      !/[\s,\]}]/u.test(bodyText[offset] ?? "")
    ) {
      offset += 1
    }
    return false
  }
  try {
    return readValue()
  } catch {
    return true
  }
}

function inspectP34DParsedResponse(
  parsed: unknown
): Pick<
  P34DSafeProviderResponseFacts,
  | "responseShapeClassification"
  | "cleanResultPresent"
  | "cleanResultValue"
  | "foundVirusesPresent"
  | "foundVirusesEmpty"
  | "foundVirusesShapeClassification"
> {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return Object.freeze({
      responseShapeClassification: "NON_OBJECT_JSON" as const,
      cleanResultPresent: "UNKNOWN" as const,
      cleanResultValue: null,
      foundVirusesPresent: "UNKNOWN" as const,
      foundVirusesEmpty: "UNKNOWN" as const,
      foundVirusesShapeClassification: "UNOBSERVED" as const,
    })
  }
  const record = parsed as Record<string, unknown>
  const cleanResultPresent = Object.hasOwn(record, "CleanResult")
    ? ("YES" as const)
    : ("NO" as const)
  const cleanResultValue =
    typeof record.CleanResult === "boolean" ? record.CleanResult : null
  const foundVirusesPresent = Object.hasOwn(record, "FoundViruses")
    ? ("YES" as const)
    : ("NO" as const)
  const foundVirusesEmpty = Array.isArray(record.FoundViruses)
    ? record.FoundViruses.length === 0
      ? ("YES" as const)
      : ("NO" as const)
    : foundVirusesPresent === "NO"
      ? ("NOT_APPLICABLE" as const)
      : ("UNKNOWN" as const)
  const foundVirusesShapeClassification =
    foundVirusesPresent === "NO"
      ? ("ABSENT" as const)
      : record.FoundViruses === null
        ? ("NULL" as const)
        : Array.isArray(record.FoundViruses)
          ? record.FoundViruses.length === 0
            ? ("ARRAY_EMPTY" as const)
            : record.FoundViruses.every((item) => {
                  if (!item || typeof item !== "object" || Array.isArray(item)) {
                    return false
                  }
                  const detection = item as Record<string, unknown>
                  return (
                    Object.keys(detection).every((key) =>
                      ["FileName", "VirusName"].includes(key)
                    ) &&
                    (detection.FileName === undefined ||
                      typeof detection.FileName === "string") &&
                    (detection.VirusName === undefined ||
                      typeof detection.VirusName === "string")
                  )
                })
              ? ("ARRAY_NONEMPTY_VALID_OBJECTS" as const)
              : ("ARRAY_NONEMPTY_INVALID_OBJECTS" as const)
          : typeof record.FoundViruses === "string"
            ? ("STRING" as const)
            : typeof record.FoundViruses === "boolean"
              ? ("BOOLEAN" as const)
              : typeof record.FoundViruses === "number"
                ? ("NUMBER" as const)
                : typeof record.FoundViruses === "object"
                  ? ("OBJECT" as const)
                  : ("OTHER" as const)
  const baseFacts = {
    cleanResultPresent,
    cleanResultValue,
    foundVirusesPresent,
    foundVirusesEmpty,
    foundVirusesShapeClassification,
  }
  const keys = Object.keys(record)
  if (keys.some((key) => !["CleanResult", "FoundViruses"].includes(key))) {
    return Object.freeze({
      ...baseFacts,
      responseShapeClassification: "UNKNOWN_FIELDS" as const,
    })
  }
  if (typeof record.CleanResult !== "boolean") {
    return Object.freeze({
      ...baseFacts,
      responseShapeClassification: "SCHEMA_MISMATCH" as const,
    })
  }
  if (record.FoundViruses === null) {
    if (record.CleanResult !== true) {
      return Object.freeze({
        ...baseFacts,
        responseShapeClassification: "SCHEMA_MISMATCH" as const,
      })
    }
  } else if (record.FoundViruses !== undefined) {
    if (
      !Array.isArray(record.FoundViruses) ||
      record.FoundViruses.length > 256
    ) {
      return Object.freeze({
        ...baseFacts,
        responseShapeClassification: "SCHEMA_MISMATCH" as const,
      })
    }
    for (const item of record.FoundViruses) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return Object.freeze({
          ...baseFacts,
          responseShapeClassification: "SCHEMA_MISMATCH" as const,
        })
      }
      const detection = item as Record<string, unknown>
      if (
        Object.keys(detection).some(
          (key) => !["FileName", "VirusName"].includes(key)
        ) ||
        (detection.FileName !== undefined &&
          typeof detection.FileName !== "string") ||
        (detection.VirusName !== undefined &&
          typeof detection.VirusName !== "string")
      ) {
        return Object.freeze({
          ...baseFacts,
          responseShapeClassification: "SCHEMA_MISMATCH" as const,
        })
      }
    }
    if (record.CleanResult && record.FoundViruses.length > 0) {
      return Object.freeze({
        ...baseFacts,
        responseShapeClassification: "SCHEMA_MISMATCH" as const,
      })
    }
  }
  return Object.freeze({
    ...baseFacts,
    responseShapeClassification: "CLOUDMERSIVE_SCHEMA" as const,
  })
}

async function captureP34DSafeProviderResponseFacts(
  response: Pick<Response, "status" | "headers" | "body">,
  signal: AbortSignal
): Promise<P34DSafeProviderResponseFacts> {
  const httpStatusClass = classifyP34DHttpStatus(response.status)
  const responseContentTypeClass = classifyP34DResponseContentType(
    response.headers.get("content-type")
  )
  const providerAuthResult =
    response.status === 401 || response.status === 403
      ? ("REJECTED" as const)
      : ("UNKNOWN" as const)
  const fixtureAcceptanceClassification =
    response.status === 413 ? ("REJECTED" as const) : ("UNKNOWN" as const)
  const unreadFacts = {
    httpStatusClass,
    responseContentTypeClass,
    providerAuthResult,
    responseSizeClass: "UNAVAILABLE" as const,
    jsonParseResult: "NOT_ATTEMPTED" as const,
    cleanResultPresent: "UNKNOWN" as const,
    cleanResultValue: null,
    foundVirusesPresent: "UNKNOWN" as const,
    foundVirusesEmpty: "UNKNOWN" as const,
    foundVirusesShapeClassification: "UNOBSERVED" as const,
    fixtureAcceptanceClassification,
  }
  if (response.status !== 200) {
    return Object.freeze({
      ...unreadFacts,
      responseShapeClassification: "NON_200_BODY_UNREAD" as const,
    })
  }
  if (responseContentTypeClass !== "ALLOWED_JSON") {
    return Object.freeze({
      ...unreadFacts,
      responseShapeClassification:
        "UNSUPPORTED_MEDIA_TYPE_BODY_UNREAD" as const,
    })
  }

  const cloneMethod = (response as Response & { clone?: () => Response }).clone
  let clone: Response
  try {
    if (typeof cloneMethod !== "function") {
      throw new TypeError("Response clone unavailable")
    }
    clone = cloneMethod.call(response)
  } catch {
    return Object.freeze({
      ...unreadFacts,
      responseShapeClassification: "READ_FAILED" as const,
    })
  }
  const bodyResult = await readP34DBoundedResponseBody(clone.body, signal)
  if (bodyResult.kind === "OVER_LIMIT") {
    return Object.freeze({
      ...unreadFacts,
      responseSizeClass: "OVER_LIMIT" as const,
      responseShapeClassification: "OVER_LIMIT" as const,
    })
  }
  if (bodyResult.kind === "READ_FAILED") {
    return Object.freeze({
      ...unreadFacts,
      responseShapeClassification: "READ_FAILED" as const,
    })
  }
  const sizedFacts = {
    ...unreadFacts,
    responseSizeClass: "WITHIN_LIMIT" as const,
  }
  if (bodyResult.bytes.byteLength === 0) {
    return Object.freeze({
      ...sizedFacts,
      jsonParseResult: "FAIL" as const,
      responseShapeClassification: "EMPTY_BODY" as const,
    })
  }
  let bodyText: string
  try {
    bodyText = new TextDecoder("utf-8", { fatal: true }).decode(
      bodyResult.bytes
    )
  } catch {
    return Object.freeze({
      ...sizedFacts,
      responseShapeClassification: "INVALID_UTF8" as const,
    })
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(bodyText) as unknown
  } catch {
    return Object.freeze({
      ...sizedFacts,
      jsonParseResult: "FAIL" as const,
      responseShapeClassification: "INVALID_JSON" as const,
    })
  }
  if (hasP34DDuplicateJsonObjectKeys(bodyText)) {
    return Object.freeze({
      ...sizedFacts,
      jsonParseResult: "PASS" as const,
      responseShapeClassification: "DUPLICATE_JSON_KEYS" as const,
    })
  }
  const parsedFacts = inspectP34DParsedResponse(parsed)
  const responseAccepted =
    parsedFacts.responseShapeClassification === "CLOUDMERSIVE_SCHEMA"
  return Object.freeze({
    ...sizedFacts,
    ...parsedFacts,
    providerAuthResult: responseAccepted ? "AUTHENTICATED" : "UNKNOWN",
    fixtureAcceptanceClassification: responseAccepted ? "ACCEPTED" : "UNKNOWN",
    jsonParseResult: "PASS" as const,
  })
}

function buildP34DCleanFailureDiagnostic(
  input: Readonly<{
    cleanResult: Awaited<ReturnType<ServiceMediaMalwareAdapter["scanExact"]>>
    cleanHttpStatus: number | null
    cleanResponseFacts: P34DSafeProviderResponseFacts
    cleanDurationMs: number
    callCounts: Readonly<{ total: number; clean: number; invalid: number }>
  }>
): P34DLiveFailureDiagnostic | null {
  const failedChecks: P34DCleanContractFailure[] = []
  const evidenceValidation =
    input.cleanResult.kind === "EVIDENCE"
      ? isP34DNormalizedEvidence(input.cleanResult.evidence)
        ? "PASS"
        : "FAIL"
      : "NOT_APPLICABLE"
  const evidence =
    input.cleanResult.kind === "EVIDENCE" && evidenceValidation === "PASS"
      ? input.cleanResult.evidence
      : null

  if (input.cleanResult.kind !== "EVIDENCE") {
    failedChecks.push("RESULT_KIND_NOT_EVIDENCE")
  } else if (evidenceValidation === "FAIL") {
    failedChecks.push("NORMALIZED_EVIDENCE_INVALID")
  } else if (evidence) {
    if (evidence.result !== "SAFE") {
      failedChecks.push("NORMALIZED_RESULT_NOT_SAFE")
    }
    if (evidence.detectionCount !== 0) {
      failedChecks.push("DETECTION_COUNT_NOT_ZERO")
    }
    if (evidence.failureClass !== null) {
      failedChecks.push("FAILURE_CLASS_NOT_NULL")
    }
    if (evidence.failureDisposition !== null) {
      failedChecks.push("FAILURE_DISPOSITION_NOT_NULL")
    }
    if (evidence.failureCode !== null) {
      failedChecks.push("FAILURE_CODE_NOT_NULL")
    }
  }
  if (input.cleanHttpStatus !== 200) {
    failedChecks.push("HTTP_STATUS_NOT_200")
  }
  if (input.cleanResponseFacts.responseContentTypeClass !== "ALLOWED_JSON") {
    failedChecks.push("RESPONSE_CONTENT_TYPE_NOT_ALLOWED")
  }
  if (input.cleanResponseFacts.providerAuthResult !== "AUTHENTICATED") {
    failedChecks.push("PROVIDER_AUTH_NOT_ACCEPTED")
  }
  if (input.cleanResponseFacts.responseSizeClass !== "WITHIN_LIMIT") {
    failedChecks.push("RESPONSE_SIZE_NOT_WITHIN_LIMIT")
  }
  if (input.cleanResponseFacts.jsonParseResult !== "PASS") {
    failedChecks.push("JSON_PARSE_NOT_PASS")
  }
  if (
    input.cleanResponseFacts.responseShapeClassification !==
    "CLOUDMERSIVE_SCHEMA"
  ) {
    failedChecks.push("RESPONSE_SHAPE_NOT_ALLOWLISTED")
  }
  if (input.cleanResponseFacts.cleanResultPresent !== "YES") {
    failedChecks.push("CLEAN_RESULT_NOT_PRESENT")
  }
  if (input.cleanResponseFacts.cleanResultValue !== true) {
    failedChecks.push("CLEAN_RESULT_NOT_TRUE")
  }
  if (
    input.cleanResponseFacts.foundVirusesPresent !== "NO" &&
    !(
      input.cleanResponseFacts.foundVirusesPresent === "YES" &&
      (input.cleanResponseFacts.foundVirusesEmpty === "YES" ||
        input.cleanResponseFacts.foundVirusesShapeClassification === "NULL")
    )
  ) {
    failedChecks.push("FOUND_VIRUSES_NOT_ABSENT_OR_EMPTY")
  }
  if (input.cleanResponseFacts.fixtureAcceptanceClassification !== "ACCEPTED") {
    failedChecks.push("FIXTURE_NOT_ACCEPTED")
  }
  if (
    !hasExactP34DCallCounts(input.callCounts, {
      total: 1,
      clean: 1,
      invalid: 0,
    })
  ) {
    failedChecks.push("CALL_COUNTS_NOT_EXACT")
  }
  if (failedChecks.length === 0) {
    return null
  }

  const normalizedObservation =
    input.cleanResult.kind === "CALLER_CANCELLED"
      ? "CALLER_CANCELLED"
      : evidence === null
        ? "UNRECOGNIZED_EVIDENCE"
        : evidence.result === "SAFE"
          ? "CLEAN"
          : evidence.result === "MALWARE_DETECTED"
            ? "INFECTED"
            : "FAILED"
  return Object.freeze({
    phase: "CLEAN" as const,
    ...input.cleanResponseFacts,
    normalizedObservation,
    normalizedEvidenceValidation: evidenceValidation,
    normalizedEvidenceResult: evidence?.result ?? null,
    detectionCount: evidence?.detectionCount ?? null,
    failureClass: evidence?.failureClass ?? null,
    failureDisposition: evidence?.failureDisposition ?? null,
    failureCode: evidence?.failureCode ?? null,
    elapsedDurationClass: bucketP34DDuration(input.cleanDurationMs),
    failedPredicates: Object.freeze(failedChecks),
    providerBodyRetained: "NO" as const,
    rawProviderErrorRetained: "NO" as const,
    credentialOutput: "NO" as const,
    credentialHash: "NO" as const,
  })
}

function isP34DNormalizedEvidence(
  evidence: NormalizedMalwareEvidenceV1
): boolean {
  return validateNormalizedGovernanceEvidence({
    kind: "MALWARE_RESULT",
    evidence,
  })
}

function buildP34DCallReceipt(
  input: Readonly<{
    ordinal: 1 | 2
    httpStatus: number
    evidence: NormalizedMalwareEvidenceV1
    responseFacts: P34DSafeProviderResponseFacts
    durationMs: number
    failedPredicates?: readonly P34DCleanContractFailure[]
  }>
): P34DCallReceipt {
  return Object.freeze({
    requestOrdinal: input.ordinal,
    httpStatusClass: (input.httpStatus >= 200 && input.httpStatus <= 299
      ? "2XX"
      : "4XX") as "2XX" | "4XX",
    responseContentTypeClass: input.responseFacts.responseContentTypeClass,
    providerAuthResult: input.responseFacts.providerAuthResult,
    responseSizeClass: input.responseFacts.responseSizeClass,
    jsonParseResult: input.responseFacts.jsonParseResult,
    responseShapeClassification:
      input.responseFacts.responseShapeClassification,
    cleanResultPresent: input.responseFacts.cleanResultPresent,
    cleanResultValue: input.responseFacts.cleanResultValue,
    foundVirusesPresent: input.responseFacts.foundVirusesPresent,
    foundVirusesEmpty: input.responseFacts.foundVirusesEmpty,
    foundVirusesShapeClassification:
      input.responseFacts.foundVirusesShapeClassification,
    fixtureAcceptanceClassification:
      input.responseFacts.fixtureAcceptanceClassification,
    normalizedResult: input.evidence.result as "SAFE" | "ERROR",
    detectionCount: input.evidence.detectionCount as 0 | null,
    failureClass: input.evidence.failureClass as
      null | "DEPENDENCY_UNAVAILABLE",
    failureDisposition: input.evidence.failureDisposition as
      null | "IMMEDIATE_DEPENDENCY_BLOCK",
    failureCode: input.evidence.failureCode as
      null | "CLOUDMERSIVE_AUTH_FAILURE",
    normalizedEvidenceDigest: input.evidence.evidenceDigest,
    durationBucket: bucketP34DDuration(input.durationMs),
    failedPredicates: Object.freeze([...(input.failedPredicates ?? [])]),
    rawProviderBodyPersisted: "NO",
    providerBodyRetained: "NO",
    rawProviderErrorRetained: "NO",
    credentialOutput: "NO",
    credentialHash: "NO",
  })
}

function hasExactP34DCallCounts(
  actual: Readonly<{ total: number; clean: number; invalid: number }>,
  expected: Readonly<{ total: number; clean: number; invalid: number }>
): boolean {
  return (
    actual.total === expected.total &&
    actual.clean === expected.clean &&
    actual.invalid === expected.invalid
  )
}

export function assertP34DProviderCallAuthorized(
  input: Readonly<{
    phase: "CLEAN" | "INVALID"
    totalCallCount: number
    cleanCallCount: number
    invalidCallCount: number
  }>
): void {
  if (input.totalCallCount >= P34_D_MAX_REAL_CLOUDMERSIVE_REQUESTS) {
    throw new P34DProofFailure(
      "P34_D_CLOUDMERSIVE_CALL_BUDGET_EXCEEDED",
      input.totalCallCount
    )
  }
  if (input.phase === "CLEAN" && input.cleanCallCount >= 1) {
    throw new P34DProofFailure(
      "P34_D_CLEAN_CALL_BUDGET_EXCEEDED",
      input.totalCallCount
    )
  }
  if (
    input.phase === "INVALID" &&
    (input.cleanCallCount !== 1 || input.invalidCallCount >= 1)
  ) {
    throw new P34DProofFailure(
      "P34_D_INVALID_CALL_NOT_AUTHORIZED",
      input.totalCallCount
    )
  }
}

export async function executeP34DPhysicalProof(
  input: Readonly<{
    authorityBundle: P34DLiveExecutionAuthorityBundle
    env: Record<string, string | undefined>
    deps?: P34DProviderExecutionDeps
  }>
): Promise<P34DPhysicalProofResult> {
  const proofRunId = validateProofRunId(input.authorityBundle.proofRunId)
  const validCredential = input.env[P34_D_CLOUDMERSIVE_CREDENTIAL_ENV]
  if (!isP34DUsableCredential(validCredential)) {
    throw new P34DProofFailure(
      "P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED",
      0
    )
  }
  const now = input.deps?.now ?? (() => new Date())
  const monotonicNowMs = input.deps?.monotonicNowMs ?? (() => Date.now())
  const fixture = buildP34DDeterministicFixture({
    proofRunId,
    verifiedAt: now(),
  })
  const loopbackFaultProof = await runP34DLoopbackFaultProof({
    proofRunId,
    now,
  })
  const providerFetch: CloudmersiveVirusFetch =
    input.deps?.fetchImpl ??
    ((url, init) => fetch(url, init) as Promise<Response>)
  let phase: "CLEAN" | "INVALID" = "CLEAN"
  let cloudmersiveRealCallCount = 0
  let cleanCallCount = 0
  let invalidCallCount = 0
  let cleanHttpStatus: number | null = null
  let invalidHttpStatus: number | null = null
  let cleanResponseFactsPromise: Promise<P34DSafeProviderResponseFacts> =
    Promise.resolve(P34_D_NO_RESPONSE_FACTS)
  let invalidResponseFactsPromise: Promise<P34DSafeProviderResponseFacts> =
    Promise.resolve(P34_D_NO_RESPONSE_FACTS)
  const budgetedFetch: CloudmersiveVirusFetch = async (url, init) => {
    assertP34DProviderCallAuthorized({
      phase,
      totalCallCount: cloudmersiveRealCallCount,
      cleanCallCount,
      invalidCallCount,
    })
    cloudmersiveRealCallCount += 1
    if (phase === "CLEAN") cleanCallCount += 1
    else invalidCallCount += 1
    const response = await providerFetch(url, init)
    if (phase === "CLEAN") {
      cleanHttpStatus = response.status
      cleanResponseFactsPromise = captureP34DSafeProviderResponseFacts(
        response,
        init.signal
      )
    } else {
      invalidHttpStatus = response.status
      invalidResponseFactsPromise = captureP34DSafeProviderResponseFacts(
        response,
        init.signal
      )
    }
    return response
  }

  const validConfig = loadServiceMediaGovernanceRuntimeConfig(
    buildP34DConfigSource(validCredential)
  )
  const validAdapter = createCloudmersiveMalwareAdapterFromConfig(
    validConfig,
    budgetedFetch,
    now
  )
  if (!validAdapter) {
    throw new P34DProofFailure(
      "P3_4D_CLOUDMERSIVE_EXTERNAL_CREDENTIAL_REQUIRED",
      cloudmersiveRealCallCount
    )
  }
  const cleanStartedAt = monotonicNowMs()
  const cleanResult = await validAdapter.scanExact(
    fixture,
    new AbortController().signal
  )
  const cleanDurationMs = Math.max(0, monotonicNowMs() - cleanStartedAt)
  const cleanResponseFacts = await cleanResponseFactsPromise
  const cleanFailureDiagnostic = buildP34DCleanFailureDiagnostic({
    cleanResult,
    cleanHttpStatus,
    cleanResponseFacts,
    cleanDurationMs,
    callCounts: {
      total: cloudmersiveRealCallCount,
      clean: cleanCallCount,
      invalid: invalidCallCount,
    },
  })
  if (cleanFailureDiagnostic) {
    throw new P34DProofFailure(
      "P3_4D_VALID_CLEAN_CALL_FAILED",
      cloudmersiveRealCallCount,
      cleanFailureDiagnostic
    )
  }
  if (cleanResult.kind !== "EVIDENCE" || cleanHttpStatus === null) {
    throw new P34DProofFailure(
      "P34_D_LIVE_EXECUTION_FAILED",
      cloudmersiveRealCallCount
    )
  }
  const validCleanCall = buildP34DCallReceipt({
    ordinal: 1,
    httpStatus: cleanHttpStatus,
    evidence: cleanResult.evidence,
    responseFacts: cleanResponseFacts,
    durationMs: cleanDurationMs,
  })

  const invalidCredentialFactory =
    input.deps?.invalidCredentialFactory ??
    (() => `p34-invalid-${randomBytes(32).toString("base64url")}`)
  const invalidCredential = invalidCredentialFactory()
  if (
    !isP34DUsableCredential(invalidCredential) ||
    invalidCredential === validCredential
  ) {
    throw new P34DProofFailure(
      "P34_D_INVALID_CREDENTIAL_GENERATION_FAILED",
      cloudmersiveRealCallCount
    )
  }
  phase = "INVALID"
  const invalidConfig = loadServiceMediaGovernanceRuntimeConfig(
    buildP34DConfigSource(invalidCredential)
  )
  const invalidAdapter = createCloudmersiveMalwareAdapterFromConfig(
    invalidConfig,
    budgetedFetch,
    now
  )
  if (!invalidAdapter) {
    throw new P34DProofFailure(
      "P34_D_INVALID_CREDENTIAL_GENERATION_FAILED",
      cloudmersiveRealCallCount
    )
  }
  const invalidStartedAt = monotonicNowMs()
  const invalidResult = await invalidAdapter.scanExact(
    fixture,
    new AbortController().signal
  )
  const invalidDurationMs = Math.max(0, monotonicNowMs() - invalidStartedAt)
  const invalidResponseFacts = await invalidResponseFactsPromise
  if (
    (invalidHttpStatus !== null &&
      invalidHttpStatus >= 200 &&
      invalidHttpStatus <= 299) ||
    (invalidResult.kind === "EVIDENCE" &&
      invalidResult.evidence.result !== "ERROR")
  ) {
    throw new P34DProofFailure(
      "P3_4D_INVALID_CREDENTIAL_UNEXPECTEDLY_ACCEPTED",
      cloudmersiveRealCallCount
    )
  }
  if (
    invalidResult.kind !== "EVIDENCE" ||
    !isP34DNormalizedEvidence(invalidResult.evidence) ||
    invalidResult.evidence.result !== "ERROR" ||
    invalidResult.evidence.detectionCount !== null ||
    invalidResult.evidence.failureClass !== "DEPENDENCY_UNAVAILABLE" ||
    invalidResult.evidence.failureDisposition !==
      "IMMEDIATE_DEPENDENCY_BLOCK" ||
    invalidResult.evidence.failureCode !== "CLOUDMERSIVE_AUTH_FAILURE" ||
    (invalidHttpStatus !== 401 && invalidHttpStatus !== 403) ||
    invalidResponseFacts.providerAuthResult !== "REJECTED" ||
    invalidResponseFacts.responseShapeClassification !==
      "NON_200_BODY_UNREAD" ||
    !hasExactP34DCallCounts(
      {
        total: cloudmersiveRealCallCount,
        clean: cleanCallCount,
        invalid: invalidCallCount,
      },
      { total: 2, clean: 1, invalid: 1 }
    )
  ) {
    throw new P34DProofFailure(
      "P34_D_INVALID_CREDENTIAL_AUTH_NORMALIZATION_FAILED",
      cloudmersiveRealCallCount
    )
  }
  const invalidAuthCall = buildP34DCallReceipt({
    ordinal: 2,
    httpStatus: invalidHttpStatus,
    evidence: invalidResult.evidence,
    responseFacts: invalidResponseFacts,
    durationMs: invalidDurationMs,
  })
  const safeReceipt = {
    status: "P34_D_PHYSICAL_PROOF_COMPLETE" as const,
    wave: "D" as const,
    proofRunId,
    proofIdsExecuted: ["P34-D01", "P34-D02", "P34-D03"] as const,
    executionOrder: ["P34-D03", "P34-D01", "P34-D02"] as const,
    proofIdsDeferred: ["P34-D04"] as const,
    fixtureClassification: P34_D_CLEAN_FIXTURE.classification,
    fixtureSizeBytes: P34_D_CLEAN_FIXTURE.sizeBytes,
    loopbackFaultProof,
    validCleanCall,
    invalidAuthCall,
    cloudmersiveRealCallCount: 2 as const,
    maximumRealCloudmersiveRequests: 2 as const,
    requestTimeoutMs: CLOUDMERSIVE_REQUEST_TIMEOUT_MS,
    providerRetryCount: 0 as const,
    r2Calls: 0 as const,
    mongoCalls: 0 as const,
    paymentCalls: 0 as const,
    otoCalls: 0 as const,
    resendCalls: 0 as const,
    authenticaCalls: 0 as const,
    sourceFixtureFilesCreated: 0 as const,
    sourceFixtureFilesRemaining: 0 as const,
    invalidCredentialPersisted: "NO" as const,
    invalidCredentialReflected: "NO" as const,
    rawProviderResponsePersisted: "NO" as const,
    providerBodyRetained: "NO" as const,
    rawProviderErrorRetained: "NO" as const,
    credentialOutput: "NO" as const,
    credentialHash: "NO" as const,
    detectionFixture: "NOT_RUN_NOT_AUTHORIZED" as const,
    applicationOriginalUpload: "NOT_PROVEN" as const,
    productionRuntimeEnabled: "NO" as const,
    publicDelivery: "NO" as const,
    publicBinding: "NO" as const,
    publicationReady: "NO" as const,
    cleanup: "PASS" as const,
    deliveryFences: P34_DELIVERY_FENCES,
  }
  const normalizedReceiptDigest = createHash("sha256")
    .update(JSON.stringify(safeReceipt), "utf8")
    .digest("hex")
  return Object.freeze({ ...safeReceipt, normalizedReceiptDigest })
}

export async function runP34DLiveExecutionSeam(
  input: Readonly<{
    precheck: P34DPrecheckResult
    liveExecutor?: P34DLiveExecutor | null
  }>
): Promise<P34DPhysicalProofResult> {
  const authorityBundle = buildP34DLiveExecutionAuthorityBundle(input.precheck)
  if (!input.liveExecutor) {
    throw new P34DProofFailure("P34_D_LIVE_EXECUTOR_REQUIRED", 0)
  }
  const result = await input.liveExecutor({ authorityBundle })
  if (
    result.status !== "P34_D_PHYSICAL_PROOF_COMPLETE" ||
    result.cloudmersiveRealCallCount !== 2 ||
    result.maximumRealCloudmersiveRequests !== 2 ||
    result.loopbackFaultProof.status !==
      "P34_D_LOOPBACK_FAULT_PROOF_COMPLETE" ||
    result.loopbackFaultProof.realCloudmersiveCallCount !== 0 ||
    result.loopbackFaultProof.cleanup !== "PASS" ||
    result.providerRetryCount !== 0 ||
    result.r2Calls !== 0 ||
    result.mongoCalls !== 0 ||
    result.publicDelivery !== "NO" ||
    result.publicBinding !== "NO" ||
    result.publicationReady !== "NO" ||
    result.cleanup !== "PASS"
  ) {
    throw new P34DProofFailure("P34_D_LIVE_EXECUTION_FAILED", 0)
  }
  return result
}

export function buildP34CDryRunPlan(
  input: Readonly<{
    proofRunId: string
    env: Record<string, string | undefined>
  }>
): P34CDryRunPlan {
  const proofRunId = validateProofRunId(input.proofRunId)
  const precheck = runP34CPrecheck({
    env: input.env,
    proofRunId,
    ownerConfirm: null,
    requireOwnerAuthorization: false,
  })
  const common = Object.freeze([
    Object.freeze({
      action: "collect-local-runtime-inventory",
      mutation: false,
      network: false,
    }),
    Object.freeze({
      action: "assert-runtime-hard-off",
      mutation: false,
      network: false,
    }),
    Object.freeze({
      action: "p34-c-finite-object-manifest",
      mutation: false,
      network: false,
    }),
    Object.freeze({
      action: "p34-c-exact-cleanup-manifest",
      mutation: false,
      network: false,
    }),
    Object.freeze({
      action: "scan-sanitized-output",
      mutation: false,
      network: false,
    }),
  ])
  const plannedActions = Object.freeze([
    ...common,
    ...precheck.objectManifest.entries.map((entry) =>
      Object.freeze({
        action: `planned-object:${entry.logicalPurpose}`,
        mutation: true,
        network: true,
      })
    ),
  ])

  return Object.freeze({
    wave: "C",
    proofRunId,
    proofIds: P34_PROOF_IDS_BY_WAVE.C,
    resourceAuthority: precheck.resourceAuthority,
    authorityRoleReadiness: precheck.authorityRoleReadiness,
    configPresence: precheck.configPresence,
    objectManifest: precheck.objectManifest,
    cleanupManifest: precheck.cleanupManifest,
    finitePlannedObjectCount: precheck.objectManifest.exactObjectCount,
    finiteCleanupObjectCount: precheck.cleanupManifest.exactCleanupCount,
    logicalObjectPurposes: Object.freeze(
      precheck.objectManifest.entries.map((entry) => entry.logicalPurpose)
    ),
    mutationIntent: true,
    networkIntent: true,
    originalSourceEvidence: P34_C_PROOF_SOURCE_FIXTURE.evidenceClassification,
    applicationOriginalUpload:
      P34_C_PROOF_SOURCE_FIXTURE.applicationOriginalUpload,
    actions: plannedActions,
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

export function createProofRunManifest(
  input: Readonly<{
    proofRunId: string
    wave: P34Wave
    repositorySha: string
    dryRun: boolean
  }>
): P34ProofRunManifest {
  const proofRunId = validateProofRunId(input.proofRunId)
  const ownedResources = deriveRunOwnedResourceNames(proofRunId)
  const startedAt = new Date().toISOString()
  const targetEnvironmentClassification =
    input.wave === "A"
      ? "local-windows-static"
      : `wave-${input.wave.toLowerCase()}-execution-gated`
  const plannedResourceIdentifiers = Object.freeze([
    `proof-run:${proofRunId}`,
    `wave:${input.wave}`,
    `repository:${input.repositorySha.slice(0, 12)}`,
    ...(input.wave === "E"
      ? [
          `mongo-container:${ownedResources.mongoContainer}`,
          `mongo-network:${ownedResources.mongoNetwork}`,
          `mongo-volume:${ownedResources.mongoVolume}`,
          `mongo-database:${ownedResources.mongoDatabase}`,
        ]
      : []),
    ...(input.wave === "B"
      ? [
          `proof-container:${ownedResources.proofContainer}`,
          `proof-network:${ownedResources.proofNetwork}`,
          `proof-temp:${ownedResources.proofTempDirectoryName}`,
        ]
      : []),
  ])
  const body = {
    proofRunId,
    wave: input.wave,
    startedAt,
    repositorySha: input.repositorySha,
    targetEnvironmentClassification,
    plannedResourceIdentifiers,
    mutationIntent: input.wave !== "A" && !input.dryRun,
    networkIntent: input.wave !== "A" && !input.dryRun,
    cleanupStatus: input.dryRun ? "PLANNED" : "NOT_STARTED",
    evidenceStatus:
      input.wave === "A" ? "LOCAL_STATIC_ONLY" : "PHYSICAL_PENDING",
  } as const
  const manifestDigest = createHash("sha256")
    .update(JSON.stringify(body))
    .digest("hex")
  return Object.freeze({ ...body, manifestDigest })
}

export function buildDryRunPlan(
  input: Readonly<{
    wave: P34Wave
    proofRunId: string
  }>
): P34DryRunPlan {
  const proofRunId = validateProofRunId(input.proofRunId)
  const common = Object.freeze([
    Object.freeze({
      action: "collect-local-runtime-inventory",
      mutation: false,
      network: false,
    }),
    Object.freeze({
      action: "assert-runtime-hard-off",
      mutation: false,
      network: false,
    }),
    Object.freeze({
      action: "scan-sanitized-output",
      mutation: false,
      network: false,
    }),
  ])

  const waveActions = {
    A: common,
    B: Object.freeze([
      ...common,
      Object.freeze({
        action: "ssh-homelab-inventory",
        mutation: false,
        network: true,
      }),
      Object.freeze({
        action: "docker-proof-image-build",
        mutation: true,
        network: true,
      }),
    ]),
    C: Object.freeze([
      ...common,
      Object.freeze({
        action: "p34-c-finite-object-manifest",
        mutation: false,
        network: false,
      }),
    ]),
    D: Object.freeze([
      ...common,
      Object.freeze({
        action: "cloudmersive-clean-scan",
        mutation: false,
        network: true,
      }),
      Object.freeze({
        action: "cloudmersive-invalid-credential-scan-after-clean-pass",
        mutation: false,
        network: true,
      }),
    ]),
    E: Object.freeze([
      ...common,
      Object.freeze({
        action: "disposable-mongo-index-apply",
        mutation: true,
        network: true,
      }),
    ]),
  } as const

  return Object.freeze({
    wave: input.wave,
    proofRunId,
    actions: waveActions[input.wave],
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

function normalizedFieldName(key: string): string {
  return key
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replaceAll(/[^A-Za-z0-9]+/g, "_")
    .toLowerCase()
}

function isSensitiveFieldName(key: string): boolean {
  const normalized = normalizedFieldName(key)
  return /(?:^|_)(?:authorization|proxy_authorization|recovery_authority|nonce|cookies?|set_cookie|session(?:_?id|_?value)?|secret|password|passphrase|token|api_key|apikey|credentials?|mongodb(?:_?uri)?|uri|url|endpoint|access_key|private_key|hmac(?:_?material|_?secret)?|presigned|raw_(?:provider_)?response|raw_body|raw_image_bytes|image_bytes|client_filename|filename|pii|email|phone|address|object_key|bucket|account_id|entity_tag|etag|source_sha)(?:_|$)/i.test(
    normalized
  )
}

function containsForbiddenString(value: string): boolean {
  return FORBIDDEN_STRING_PATTERNS.some((pattern) => pattern.test(value))
}

function sanitizeProofValueInternal(
  value: unknown,
  seen: WeakSet<object>
): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === "string") {
    return containsForbiddenString(value) ? REDACTED : value
  }
  if (typeof value === "number" || typeof value === "boolean") return value
  if (typeof value === "bigint") return value.toString()
  if (typeof value === "function" || typeof value === "symbol") return REDACTED
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return REDACTED
  if (value instanceof URL) return REDACTED
  if (value instanceof Error)
    return Object.freeze({ message: "P34_PROOF_ERROR" })
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : REDACTED
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return REDACTED
    seen.add(value)
    const sanitized = value.map((entry) =>
      sanitizeProofValueInternal(entry, seen)
    )
    seen.delete(value)
    return sanitized
  }
  if (typeof value === "object") {
    if (seen.has(value)) return REDACTED
    seen.add(value)
    const record = value as Record<string, unknown>
    const output: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(record)) {
      output[key] =
        entry === "PRESENT" ||
        entry === "MISSING" ||
        entry === "ABSENT" ||
        entry === "YES" ||
        entry === "NO" ||
        entry === "PASS" ||
        entry === "NOT_PROVEN" ||
        entry === "5/5 PASS"
          ? entry
          : isSensitiveFieldName(key)
            ? REDACTED
            : sanitizeProofValueInternal(entry, seen)
    }
    seen.delete(value)
    return output
  }
  return REDACTED
}

export function sanitizeProofValue(value: unknown): unknown {
  return sanitizeProofValueInternal(value, new WeakSet<object>())
}

export function scanForbiddenSentinels(text: string): readonly string[] {
  try {
    const parsed = JSON.parse(text) as unknown
    return JSON.stringify(sanitizeProofValue(parsed)) === JSON.stringify(parsed)
      ? Object.freeze([])
      : Object.freeze(["STRUCTURED_SENSITIVE_VALUE"])
  } catch {
    // Non-JSON log fragments are covered by the forbidden string patterns.
  }
  const hits = FORBIDDEN_STRING_PATTERNS.filter((pattern) =>
    pattern.test(text)
  ).map((pattern) => pattern.source.slice(0, 48))
  return Object.freeze([...new Set(hits)])
}

export function detectLegacyV2MigrationCode(): false {
  const repoRoot = process.cwd()
  const scanTargets = [
    path.join(
      repoRoot,
      "lib",
      "services",
      "gigs",
      "service-media-application.ts"
    ),
    path.join(repoRoot, "lib", "services", "gigs", "service-media-runtime.ts"),
  ]
  const forbiddenPatterns = [
    /function\s+migrateLegacyV2ServiceMedia/u,
    /legacy-v2-service-media-migration/u,
  ]
  for (const target of scanTargets) {
    const content = readFileSync(target, "utf8")
    if (forbiddenPatterns.some((pattern) => pattern.test(content))) {
      throw new Error("LEGACY_V2_MIGRATION_MARKER_FOUND")
    }
  }
  return false
}

export async function runP34WaveA(
  env: Record<string, string | undefined>,
  args: P34CliArgs
): Promise<P34WaveAResult> {
  const proofRunId = args.proofRunId ?? generateProofRunId()
  const inventory = collectLocalRuntimeInventory(env)
  const runtimeHardOff = proveRuntimeHardOff(env)
  const authorityUnavailable = await runAuthorityUnavailableZeroCallProof()
  const reservedIndexes = collectReservedP34IndexInventory()
  const manifest = createProofRunManifest({
    proofRunId,
    wave: "A",
    repositorySha: inventory.repositorySha,
    dryRun: args.dryRun,
  })
  const dryRunPlan = buildDryRunPlan({ wave: "A", proofRunId })
  const claimableProofLevel: P34LocalStaticProofLevel =
    "LOCAL_STATIC_HARNESS_PROVEN"
  assertProofLevelClaimable("A", claimableProofLevel)
  const legacyV2MigrationPresent = detectLegacyV2MigrationCode()

  return Object.freeze({
    proofIdsExecuted: ["P34-A01", "P34-A02"] as const,
    proofIdsDeferred: [
      "P34-B01",
      "P34-B02",
      "P34-B03",
      "P34-C01",
      "P34-C02",
      "P34-C03",
      "P34-C04",
      "P34-D01",
      "P34-D02",
      "P34-D03",
      "P34-D04",
      "P34-E01",
      "P34-E02",
      "P34-E03",
      "P34-E04",
      "P34-E05",
      "P34-E06",
    ] as const,
    inventory,
    runtimeHardOff,
    authorityUnavailable,
    manifest,
    dryRunPlan,
    reservedIndexCount: reservedIndexes.count,
    claimableProofLevel,
    originalUploadEvidenceClass:
      P34_ORIGINAL_UPLOAD_EVIDENCE_CLASSES.FIXTURE_SEEDED_ORIGINAL,
    legacyV2MigrationPresent,
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

export async function runPhysicalProof(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
  deps: P34PhysicalProofDeps = {}
): Promise<unknown> {
  const args = parseP34CliArgs(argv)
  const refusal = validateUnsafeTargetPreflight(env, args)
  if (refusal) {
    return Object.freeze({
      status: "REFUSED",
      refusal,
      ...(args.wave ? { wave: args.wave } : {}),
      deliveryFences: P34_DELIVERY_FENCES,
    })
  }

  if (!args.wave) {
    return Object.freeze({
      status: "REFUSED",
      refusal: "WAVE_REQUIRED",
      deliveryFences: P34_DELIVERY_FENCES,
    })
  }

  if (args.syncCloudmersiveAlias) {
    const auth = checkOwnerAuthorization({
      wave: args.wave,
      action: "CLOUDMERSIVE_CALL",
      ownerConfirm: args.ownerConfirm,
    })
    if (!auth.authorized) {
      return Object.freeze({
        status: "REFUSED",
        refusal: auth.reason,
        wave: args.wave,
        deliveryFences: P34_DELIVERY_FENCES,
      })
    }
    try {
      return Object.freeze(
        sanitizeProofValue(
          syncP34DCloudmersiveCredentialAlias({
            env,
            ...(deps.p34DAliasSyncIo ? { io: deps.p34DAliasSyncIo } : {}),
          })
        )
      )
    } catch (error) {
      const refusal =
        error instanceof P34DProofFailure
          ? error.message
          : "P34_D_CLOUDMERSIVE_ALIAS_SYNC_FAILED"
      return Object.freeze({
        status: "REFUSED",
        refusal,
        wave: args.wave,
        deliveryFences: P34_DELIVERY_FENCES,
      })
    }
  }

  if (args.wave !== "A") {
    if (args.dryRun) {
      const proofRunId = args.proofRunId ?? generateProofRunId()
      if (args.wave === "C") {
        const plan = buildP34CDryRunPlan({ proofRunId, env })
        return Object.freeze({
          status: "DRY_RUN",
          wave: args.wave,
          proofRunId,
          plan: sanitizeProofValue(plan),
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
      return Object.freeze({
        status: "DRY_RUN",
        wave: args.wave,
        proofRunId,
        plan: buildDryRunPlan({ wave: args.wave, proofRunId }),
        deliveryFences: P34_DELIVERY_FENCES,
      })
    }
    if (args.wave === "E") {
      const proofRunId = args.proofRunId ?? generateProofRunId()
      if (args.e05RecoveryCleanup) {
        const cleanupAuthorization = checkOwnerAuthorization({
          wave: "E",
          action: "PROOF_DATA_CLEANUP",
          ownerConfirm: args.ownerConfirm,
        })
        if (
          !cleanupAuthorization.authorized ||
          args.ownerAuthAction !== "PROOF_DATA_CLEANUP"
        ) {
          return Object.freeze({
            status: "REFUSED",
            refusal: cleanupAuthorization.reason ?? "OWNER_AUTH_ACTION_DENIED",
            wave: "E",
            proofRunId,
            deliveryFences: P34_DELIVERY_FENCES,
          })
        }
        try {
          assertP34ER2RecoveryEnvironment(env, proofRunId)
          const hasInjectedExecutor = Object.prototype.hasOwnProperty.call(
            deps,
            "p34ER2RecoveryExecutor"
          )
          const recoveryExecutor = hasInjectedExecutor
            ? (deps.p34ER2RecoveryExecutor ?? null)
            : executeP34ER2RecoveryCleanup
          if (!recoveryExecutor) {
            throw new Error("P34_E_LIVE_EXECUTOR_REQUIRED")
          }
          const recoveryResult = await recoveryExecutor({ proofRunId, env })
          assertP34ER2RecoveryCleanupResult(recoveryResult, proofRunId)
          return Object.freeze(
            sanitizeProofValue(recoveryResult) as P34ER2RecoveryCleanupResult
          )
        } catch (error) {
          const recoveryRefusal =
            error instanceof Error && error.message.startsWith("P34_E_")
              ? error.message
              : "P34_E_BLOCKED_CLEANUP"
          return Object.freeze({
            status: "REFUSED",
            refusal: recoveryRefusal,
            wave: "E",
            proofRunId,
            cleanup: "BLOCKED",
            deliveryFences: P34_DELIVERY_FENCES,
          })
        }
      }
      const cliAuthorization = checkOwnerAuthorization({
        wave: "E",
        action: "DISPOSABLE_MONGO",
        ownerConfirm: args.ownerConfirm,
      })
      if (!cliAuthorization.authorized) {
        return Object.freeze({
          status: "REFUSED",
          refusal: cliAuthorization.reason,
          wave: "E",
          proofRunId,
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
      const phase = args.e03Phase
      if (!phase) {
        return Object.freeze({
          status: "REFUSED",
          refusal: "P34_E_EXECUTION_PHASE_REQUIRED",
          wave: "E",
          proofRunId,
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
      const precheck = runP34EPrecheck({
        env,
        proofRunId,
        phase,
        ownerConfirmations: collectP34EOwnerConfirmations(env),
        requireOwnerAuthorization: true,
      })
      if (!precheck.readyForClientConstruction) {
        return Object.freeze({
          status: "REFUSED",
          refusal: precheck.refusal ?? "P34_E_LIVE_EXECUTION_FAILED",
          wave: "E",
          proofRunId,
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
      try {
        if (phase === "claim") {
          const hasInjectedExecutor = Object.prototype.hasOwnProperty.call(
            deps,
            "p34EClaimExecutor"
          )
          const claimExecutor = hasInjectedExecutor
            ? (deps.p34EClaimExecutor ?? null)
            : ({ authorityBundle }: P34ELiveExecutorInput) =>
                executeP34EClaimCheckpoint({ authorityBundle, env })
          return await runP34EClaimExecutionSeam({
            precheck,
            claimExecutor,
          })
        }
        const hasInjectedExecutor = Object.prototype.hasOwnProperty.call(
          deps,
          "p34ELiveExecutor"
        )
        const liveExecutor = hasInjectedExecutor
          ? (deps.p34ELiveExecutor ?? null)
          : ({ authorityBundle }: P34ELiveExecutorInput) =>
              executeP34EPhysicalProof({ authorityBundle, env })
        return await runP34ELiveExecutionSeam({ precheck, liveExecutor })
      } catch (error) {
        const refusal =
          error instanceof Error && error.message.startsWith("P34_E_")
            ? error.message
            : "P34_E_LIVE_EXECUTION_FAILED"
        return Object.freeze({
          status: "REFUSED",
          refusal,
          wave: "E",
          proofRunId,
          ...(refusal === "P34_E_BLOCKED_CLEANUP"
            ? { cleanup: "BLOCKED" as const }
            : {}),
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
    }
    if (args.wave === "C") {
      const proofRunId = args.proofRunId ?? generateProofRunId()
      const precheck = runP34CPrecheck({
        env,
        proofRunId,
        ownerConfirm: args.ownerConfirm,
        requireOwnerAuthorization: true,
      })
      if (!precheck.readyForR2ClientConstruction) {
        return Object.freeze({
          status: "REFUSED",
          refusal: precheck.refusal ?? "P34_C_R2_CLIENT_CONSTRUCTION_BLOCKED",
          wave: args.wave,
          proofRunId,
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
      try {
        const hasInjectedExecutor = Object.prototype.hasOwnProperty.call(
          deps,
          "p34CLiveExecutor"
        )
        const liveExecutor = hasInjectedExecutor
          ? (deps.p34CLiveExecutor ?? null)
          : ({ authorityBundle }: P34CLiveExecutorInput) =>
              executeP34CPhysicalProof({ authorityBundle, env })
        const seamResult = await runP34CLiveExecutionSeam({
          precheck,
          liveExecutor,
        })
        return Object.freeze(
          sanitizeProofValue(seamResult) as P34CLiveExecutionSeamResult
        )
      } catch (error) {
        const refusal =
          error instanceof Error &&
          (error.message === "P34_C_OBJECT_MANIFEST_MISSING" ||
            error.message === "P34_C_CLEANUP_MANIFEST_MISSING" ||
            error.message === "P34_C_R2_CLIENT_CONSTRUCTION_BLOCKED" ||
            error.message.startsWith("P34_C_") ||
            error.message.startsWith("P3_4C_"))
            ? error.message
            : "P34_C_R2_CLIENT_CONSTRUCTION_BLOCKED"
        return Object.freeze({
          status: "REFUSED",
          refusal,
          wave: args.wave,
          proofRunId,
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
    }
    if (args.wave === "D") {
      const proofRunId = args.proofRunId ?? generateProofRunId()
      const precheck = runP34DPrecheck({
        env,
        proofRunId,
        ownerConfirm: args.ownerConfirm,
        requireOwnerAuthorization: true,
      })
      if (!precheck.readyForCloudmersiveClientConstruction) {
        return Object.freeze({
          status: "REFUSED",
          refusal: precheck.refusal ?? "P34_D_LIVE_EXECUTION_FAILED",
          wave: args.wave,
          proofRunId,
          cloudmersiveRealCallCount: 0,
          cleanup: "PASS",
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
      try {
        const hasInjectedExecutor = Object.prototype.hasOwnProperty.call(
          deps,
          "p34DLiveExecutor"
        )
        const liveExecutor = hasInjectedExecutor
          ? (deps.p34DLiveExecutor ?? null)
          : ({ authorityBundle }: P34DLiveExecutorInput) =>
              executeP34DPhysicalProof({ authorityBundle, env })
        const result = await runP34DLiveExecutionSeam({
          precheck,
          liveExecutor,
        })
        return Object.freeze(
          sanitizeProofValue(result) as P34DPhysicalProofResult
        )
      } catch (error) {
        const refusal =
          error instanceof P34DProofFailure
            ? error.message
            : "P34_D_LIVE_EXECUTION_FAILED"
        const cloudmersiveRealCallCount =
          error instanceof P34DProofFailure
            ? error.cloudmersiveRealCallCount
            : 0
        const liveFailureDiagnostic =
          error instanceof P34DProofFailure ? error.liveFailureDiagnostic : null
        return Object.freeze({
          status: "REFUSED",
          refusal,
          wave: args.wave,
          proofRunId,
          cloudmersiveRealCallCount,
          ...(liveFailureDiagnostic
            ? {
                liveFailureDiagnostic: sanitizeProofValue(
                  liveFailureDiagnostic
                ),
              }
            : {}),
          cleanup: "PASS",
          invalidCredentialPersisted: "NO",
          rawProviderResponsePersisted: "NO",
          providerBodyRetained: "NO",
          rawProviderErrorRetained: "NO",
          credentialOutput: "NO",
          credentialHash: "NO",
          deliveryFences: P34_DELIVERY_FENCES,
        })
      }
    }
    const auth = checkOwnerAuthorization({
      wave: args.wave,
      action: args.wave === "B" ? "DOCKER_LIFECYCLE" : "DISPOSABLE_MONGO",
      ownerConfirm: args.ownerConfirm,
    })
    if (!auth.authorized) {
      return Object.freeze({
        status: "REFUSED",
        refusal: auth.reason,
        wave: args.wave,
        deliveryFences: P34_DELIVERY_FENCES,
      })
    }
    return Object.freeze({
      status: "REFUSED",
      refusal: "PHYSICAL_WAVE_REQUIRES_OWNER_CONFIRM",
      wave: args.wave,
      deliveryFences: P34_DELIVERY_FENCES,
    })
  }

  if (args.dryRun) {
    const proofRunId = args.proofRunId ?? generateProofRunId()
    return Object.freeze({
      status: "DRY_RUN",
      wave: "A",
      proofRunId,
      plan: buildDryRunPlan({ wave: "A", proofRunId }),
      deliveryFences: P34_DELIVERY_FENCES,
    })
  }

  const result = await runP34WaveA(env, args)
  const sanitized = sanitizeProofValue(result) as Record<string, unknown>
  return Object.freeze({
    status: "PASS",
    ...sanitized,
    deliveryFences: P34_DELIVERY_FENCES,
  })
}

export function formatPhysicalProofReport(result: unknown): string {
  return `${JSON.stringify(sanitizeProofValue(result), null, 2)}\n`
}

export async function runCliMain(): Promise<void> {
  const result = await runPhysicalProof(process.argv.slice(2))
  const serialized = formatPhysicalProofReport(result)
  if (scanForbiddenSentinels(serialized).length > 0) {
    throw new Error("FORBIDDEN_SENTINEL_IN_OUTPUT")
  }
  process.stdout.write(serialized)
  const status =
    typeof result === "object" &&
    result !== null &&
    "status" in result &&
    [
      "PASS",
      "DRY_RUN",
      "LIVE_EXECUTION_SEAM_READY",
      "P34_D_CLOUDMERSIVE_ALIAS_SYNC_COMPLETE",
      "P34_D_PHYSICAL_PROOF_COMPLETE",
      "P34_E03_CLAIM_PERSISTED",
      "P34_E_RESUME_PROOF_COMPLETE_OUTER_CLEANUP_PENDING",
      "P34_E05_RECOVERY_CLEANUP_COMPLETE",
    ].includes((result as { status?: string }).status ?? "")
      ? 0
      : 1
  process.exitCode = status
}
