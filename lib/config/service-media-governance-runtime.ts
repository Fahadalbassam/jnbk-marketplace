import "server-only"

import { z } from "zod"

import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"

export const CLOUDMERSIVE_VIRUS_ORIGIN = "https://api.cloudmersive.com" as const
export const CLOUDMERSIVE_VIRUS_SCAN_PATH = "/virus/scan/file" as const

export const SERVICE_MEDIA_SOURCE_MAX_BYTES = 15_728_640 as const
export const SERVICE_MEDIA_DERIVATIVE_MAX_BYTES = 16_777_216 as const
export const CLOUDMERSIVE_MAX_RESPONSE_BYTES = 65_536 as const
export const CLOUDMERSIVE_REQUEST_TIMEOUT_MS = 60_000 as const

export const LEGACY_P3_2_FORBIDDEN_ENV_KEYS = Object.freeze([
  "R2_ENABLED",
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET_PRIVATE",
  "R2_BUCKET_PUBLIC",
  "R2_ENDPOINT",
  "R2_PUBLIC_BASE_URL",
  "CLOUDMERSIVE_ENABLED",
  "CLOUDMERSIVE_VIRUS_API_KEY",
  "CLOUDMERSIVE_IMAGE_API_KEY",
] as const)

export type SecretHandlePurpose =
  | "cloudmersive-malware"
  | "r2-source-read"
  | "r2-derivative-write"
  | "derivative-key-hmac"

export type SecretHandle<TPurpose extends SecretHandlePurpose> = Readonly<{
  purpose: TPurpose
  toJSON: () => string
}>

export type ServerOnlyToken = Readonly<{
  kind: "server-only-token"
  toJSON: () => string
}>

export type DerivedAccountScopedR2Origin = Readonly<{
  kind: "derived-r2-origin"
  origin: string
  toJSON: () => string
}>

export type R2Jurisdiction = "default" | "eu" | "fedramp" | "us"

export type ServiceMediaGovernanceRuntimeConfig = Readonly<{
  requested: Readonly<{
    governance: boolean
    r2: boolean
    malware: boolean
    imageSafety: boolean
    contentModeration: boolean
  }>
  effective: Readonly<{
    governance: false
    r2: false
    malware: false
    imageSafety: false
    contentModeration: false
  }>

  cloudmersiveOrigin: typeof CLOUDMERSIVE_VIRUS_ORIGIN
  cloudmersiveMalwareCredential: SecretHandle<"cloudmersive-malware"> | null
  cloudmersiveRequestTimeoutMs: typeof CLOUDMERSIVE_REQUEST_TIMEOUT_MS
  cloudmersiveMaximumResponseBytes: typeof CLOUDMERSIVE_MAX_RESPONSE_BYTES
  cloudmersiveMaximumConcurrency: 1

  r2AccountId: ServerOnlyToken | null
  r2Jurisdiction: R2Jurisdiction | null
  r2Endpoint: DerivedAccountScopedR2Origin | null
  r2SourceBucket: ServerOnlyToken | null
  r2DerivativeBucket: ServerOnlyToken | null
  r2SourceReadCredential: SecretHandle<"r2-source-read"> | null
  r2DerivativeWriteCredential: SecretHandle<"r2-derivative-write"> | null
  r2ConnectTimeoutMs: 5_000
  r2SocketIdleTimeoutMs: 10_000
  r2HeadTotalTimeoutMs: 10_000
  r2GetPutTotalTimeoutMs: 45_000
  r2SdkMaximumAttempts: 1
  r2MaximumConcurrency: 1
  r2RequestChecksumCalculation: "WHEN_REQUIRED"
  r2ResponseChecksumValidation: "WHEN_REQUIRED"

  derivativeObjectKeyVersion: "v1"
  derivativeObjectKeyHmacCredential: SecretHandle<"derivative-key-hmac"> | null

  malwareContractProofReceiptDigest: string | null
  malwareAccountProofReceiptDigest: string | null
  cloudmersivePrivacyProofReceiptDigest: string | null
  imageSafetyContractProofReceiptDigest: string | null
  contentModerationContractProofReceiptDigest: string | null
  storageProofReceiptDigest: string | null
  imageEngineProofReceiptDigest: string | null
  derivativePolicyProofReceiptDigest: string | null
  indexProofReceiptDigest: string | null
  workerPrincipalProofReceiptDigest: string | null
}>

const secretMaterialByHandle = new WeakMap<
  SecretHandle<SecretHandlePurpose>,
  Readonly<{ purpose: SecretHandlePurpose; material: string }>
>()
const r2CredentialMaterialByHandle = new WeakMap<
  SecretHandle<"r2-source-read"> | SecretHandle<"r2-derivative-write">,
  Readonly<{
    purpose: "r2-source-read" | "r2-derivative-write"
    accessKeyId: string
    secretAccessKey: string
  }>
>()

const REDACTED_SECRET = "[redacted-secret]"
const REDACTED_TOKEN = "[redacted-token]"
const REDACTED_ORIGIN = "[redacted-origin]"

function createSecretHandle<TPurpose extends SecretHandlePurpose>(
  purpose: TPurpose,
  material: string
): SecretHandle<TPurpose> {
  const handle = Object.freeze({
    purpose,
    toJSON: () => REDACTED_SECRET,
  }) as SecretHandle<TPurpose>
  secretMaterialByHandle.set(handle, Object.freeze({ purpose, material }))
  return handle
}

const tokenValueByToken = new WeakMap<ServerOnlyToken, string>()

function createServerOnlyToken(value: string): ServerOnlyToken {
  const token = Object.freeze({
    kind: "server-only-token" as const,
    toJSON: () => REDACTED_TOKEN,
  })
  tokenValueByToken.set(token, value)
  return token
}

export function openServerOnlyTokenValue(token: ServerOnlyToken): string {
  const value = tokenValueByToken.get(token)
  if (!value) {
    throw new TypeError("Server-only token value is unavailable")
  }
  return value
}

function createDerivedR2Origin(origin: string): DerivedAccountScopedR2Origin {
  return Object.freeze({
    kind: "derived-r2-origin" as const,
    origin,
    toJSON: () => REDACTED_ORIGIN,
  })
}
function openPurposeBoundSecretHandleMaterial<
  TPurpose extends SecretHandlePurpose,
>(handle: SecretHandle<TPurpose>, expectedPurpose: TPurpose): string {
  const record = secretMaterialByHandle.get(
    handle as SecretHandle<SecretHandlePurpose>
  )
  if (
    !record ||
    record.purpose !== expectedPurpose ||
    handle.purpose !== expectedPurpose
  ) {
    throw new TypeError("Secret handle material is unavailable")
  }
  return record.material
}

export function openCloudmersiveMalwareCredential(
  handle: SecretHandle<"cloudmersive-malware">
): string {
  return openPurposeBoundSecretHandleMaterial(handle, "cloudmersive-malware")
}

export function openDerivativeObjectKeyHmacCredential(
  handle: SecretHandle<"derivative-key-hmac">
): string {
  return openPurposeBoundSecretHandleMaterial(handle, "derivative-key-hmac")
}

function openPurposeBoundR2Credential(
  handle: SecretHandle<"r2-source-read"> | SecretHandle<"r2-derivative-write">,
  expectedPurpose: "r2-source-read" | "r2-derivative-write"
): Readonly<{ accessKeyId: string; secretAccessKey: string }> {
  const material = r2CredentialMaterialByHandle.get(handle)
  if (
    !material ||
    material.purpose !== expectedPurpose ||
    handle.purpose !== expectedPurpose
  ) {
    throw new TypeError("R2 credential handle material is unavailable")
  }
  return Object.freeze({
    accessKeyId: material.accessKeyId,
    secretAccessKey: material.secretAccessKey,
  })
}

export function openR2ReadCredential(
  handle: SecretHandle<"r2-source-read">
): Readonly<{ accessKeyId: string; secretAccessKey: string }> {
  return openPurposeBoundR2Credential(handle, "r2-source-read")
}

export function openR2DerivativeWriteCredential(
  handle: SecretHandle<"r2-derivative-write">
): Readonly<{ accessKeyId: string; secretAccessKey: string }> {
  return openPurposeBoundR2Credential(handle, "r2-derivative-write")
}

function createR2CredentialHandle(
  purpose: "r2-source-read" | "r2-derivative-write",
  accessKeyId: string,
  secretAccessKey: string
): SecretHandle<"r2-source-read"> | SecretHandle<"r2-derivative-write"> {
  const handle = Object.freeze({
    purpose,
    toJSON: () => REDACTED_SECRET,
  }) as SecretHandle<"r2-source-read"> | SecretHandle<"r2-derivative-write">
  r2CredentialMaterialByHandle.set(
    handle,
    Object.freeze({ purpose, accessKeyId, secretAccessKey })
  )
  return handle
}

const booleanString = z
  .enum(["true", "false"])
  .transform((value) => value === "true")

const accountIdPattern = /^[a-z0-9]{16,64}$/u
const bucketNamePattern = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/u
const printableAsciiNoWhitespace = /^[\x21-\x7E]+$/u
const proofReceiptPattern = /^[0-9a-f]{64}$/u
const base64Url32Pattern = /^[A-Za-z0-9_-]{43}$/u

const runtimeEnvSchema = z.object({
  SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED: booleanString.default(false),
  SERVICE_MEDIA_R2_RUNTIME_ENABLED: booleanString.default(false),
  SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED: booleanString.default(false),
  SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED: booleanString.default(false),
  SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED:
    booleanString.default(false),
  SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_KEY: z.string().default(""),
  SERVICE_MEDIA_R2_ACCOUNT_ID: z.string().default(""),
  SERVICE_MEDIA_R2_JURISDICTION: z
    .enum(["default", "eu", "fedramp", "us"])
    .default("default"),
  SERVICE_MEDIA_R2_SOURCE_BUCKET: z.string().default(""),
  SERVICE_MEDIA_R2_DERIVATIVE_BUCKET: z.string().default(""),
  SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID: z.string().default(""),
  SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY: z.string().default(""),
  SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID: z.string().default(""),
  SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY: z.string().default(""),
  SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET: z.string().default(""),
  SERVICE_MEDIA_MALWARE_CONTRACT_PROOF_RECEIPT_DIGEST: z.string().default(""),
  SERVICE_MEDIA_MALWARE_ACCOUNT_PROOF_RECEIPT_DIGEST: z.string().default(""),
  SERVICE_MEDIA_CLOUDMERSIVE_PRIVACY_PROOF_RECEIPT_DIGEST: z
    .string()
    .default(""),
  SERVICE_MEDIA_IMAGE_SAFETY_CONTRACT_PROOF_RECEIPT_DIGEST: z
    .string()
    .default(""),
  SERVICE_MEDIA_CONTENT_MODERATION_CONTRACT_PROOF_RECEIPT_DIGEST: z
    .string()
    .default(""),
  SERVICE_MEDIA_STORAGE_PROOF_RECEIPT_DIGEST: z.string().default(""),
  SERVICE_MEDIA_IMAGE_ENGINE_PROOF_RECEIPT_DIGEST: z.string().default(""),
  SERVICE_MEDIA_DERIVATIVE_POLICY_PROOF_RECEIPT_DIGEST: z.string().default(""),
  SERVICE_MEDIA_INDEX_PROOF_RECEIPT_DIGEST: z.string().default(""),
  SERVICE_MEDIA_WORKER_PRINCIPAL_PROOF_RECEIPT_DIGEST: z.string().default(""),
})

function validateOptionalSecret(value: string, field: string): string | null {
  if (value.length === 0) {
    return null
  }
  if (value.length > 256 || !printableAsciiNoWhitespace.test(value)) {
    throw new ConfigValidationError(formatValidationError([field]))
  }
  return value
}

function validateProofReceipt(value: string, field: string): string | null {
  if (value.length === 0) {
    return null
  }
  if (!proofReceiptPattern.test(value)) {
    throw new ConfigValidationError(formatValidationError([field]))
  }
  return value
}

function validateBucketName(value: string, field: string): string | null {
  if (value.length === 0) {
    return null
  }
  if (value.length < 3 || value.length > 63 || !bucketNamePattern.test(value)) {
    throw new ConfigValidationError(formatValidationError([field]))
  }
  return value
}

function validateAccountId(value: string): string | null {
  if (value.length === 0) {
    return null
  }
  if (!accountIdPattern.test(value)) {
    throw new ConfigValidationError(
      formatValidationError(["SERVICE_MEDIA_R2_ACCOUNT_ID"])
    )
  }
  return value
}

function validateHmacSecret(value: string): string | null {
  if (value.length === 0) {
    return null
  }
  if (!base64Url32Pattern.test(value)) {
    throw new ConfigValidationError(
      formatValidationError(["SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET"])
    )
  }
  const decoded = Buffer.from(value, "base64url")
  if (decoded.length !== 32) {
    throw new ConfigValidationError(
      formatValidationError(["SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET"])
    )
  }
  return value
}

function validateCredentialPair(
  accessKeyId: string,
  secretAccessKey: string,
  accessField: string,
  secretField: string
): Readonly<{ accessKeyId: string; secretAccessKey: string }> | null {
  const hasAccess = accessKeyId.length > 0
  const hasSecret = secretAccessKey.length > 0
  if (!hasAccess && !hasSecret) {
    return null
  }
  if (!hasAccess || !hasSecret) {
    throw new ConfigValidationError(
      formatValidationError([accessField, secretField])
    )
  }
  if (
    accessKeyId.length > 128 ||
    secretAccessKey.length > 128 ||
    !printableAsciiNoWhitespace.test(accessKeyId) ||
    !printableAsciiNoWhitespace.test(secretAccessKey)
  ) {
    throw new ConfigValidationError(
      formatValidationError([accessField, secretField])
    )
  }
  return Object.freeze({ accessKeyId, secretAccessKey })
}

export function deriveCanonicalR2Origin(
  accountId: string,
  jurisdiction: R2Jurisdiction
): string {
  const hostLabel = accountId.toLowerCase()
  if (!accountIdPattern.test(hostLabel)) {
    throw new TypeError("Invalid R2 account identifier")
  }
  const jurisdictionLabel = jurisdiction === "default" ? "" : `${jurisdiction}.`
  const origin = `https://${hostLabel}.${jurisdictionLabel}r2.cloudflarestorage.com`
  const parsed = new URL(origin)
  if (
    parsed.protocol !== "https:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    parsed.host !== `${hostLabel}.${jurisdictionLabel}r2.cloudflarestorage.com`
  ) {
    throw new TypeError("Derived R2 origin is invalid")
  }
  return origin
}

export function rejectLegacyP32EnvKeys(
  source: Record<string, string | undefined>
): void {
  for (const key of LEGACY_P3_2_FORBIDDEN_ENV_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key)) {
      throw new ConfigValidationError(formatValidationError([key]))
    }
  }
}

export function loadServiceMediaGovernanceRuntimeConfig(
  source: Record<string, string | undefined> = process.env
): ServiceMediaGovernanceRuntimeConfig {
  rejectLegacyP32EnvKeys(source)
  const parsed = runtimeEnvSchema.safeParse(source)
  if (!parsed.success) {
    const keys = parsed.error.issues.map((issue) => issue.path.join("."))
    throw new ConfigValidationError(formatValidationError(keys))
  }
  const env = parsed.data

  const requestedRuntimeFlags = [
    [
      "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
      env.SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED,
    ],
    ["SERVICE_MEDIA_R2_RUNTIME_ENABLED", env.SERVICE_MEDIA_R2_RUNTIME_ENABLED],
    [
      "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
      env.SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED,
    ],
    [
      "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
      env.SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED,
    ],
    [
      "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED",
      env.SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED,
    ],
  ] as const
  const enabledRuntimeFlags = requestedRuntimeFlags
    .filter(([, enabled]) => enabled)
    .map(([field]) => field)
  if (enabledRuntimeFlags.length > 0) {
    throw new ConfigValidationError(formatValidationError(enabledRuntimeFlags))
  }

  const malwareKey = validateOptionalSecret(
    env.SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_KEY,
    "SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_KEY"
  )
  const accountId = validateAccountId(env.SERVICE_MEDIA_R2_ACCOUNT_ID)
  const sourceBucket = validateBucketName(
    env.SERVICE_MEDIA_R2_SOURCE_BUCKET,
    "SERVICE_MEDIA_R2_SOURCE_BUCKET"
  )
  const derivativeBucket = validateBucketName(
    env.SERVICE_MEDIA_R2_DERIVATIVE_BUCKET,
    "SERVICE_MEDIA_R2_DERIVATIVE_BUCKET"
  )
  const sourceReadPair = validateCredentialPair(
    env.SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID,
    env.SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY,
    "SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID",
    "SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY"
  )
  const derivativeWritePair = validateCredentialPair(
    env.SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID,
    env.SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY,
    "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID",
    "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY"
  )
  const hmacSecret = validateHmacSecret(
    env.SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET
  )

  if (sourceBucket && derivativeBucket && sourceBucket === derivativeBucket) {
    throw new ConfigValidationError(
      formatValidationError([
        "SERVICE_MEDIA_R2_SOURCE_BUCKET",
        "SERVICE_MEDIA_R2_DERIVATIVE_BUCKET",
      ])
    )
  }

  const jurisdiction = accountId ? env.SERVICE_MEDIA_R2_JURISDICTION : null
  const endpoint =
    accountId && jurisdiction
      ? createDerivedR2Origin(deriveCanonicalR2Origin(accountId, jurisdiction))
      : null

  return Object.freeze({
    requested: Object.freeze({
      governance: env.SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED,
      r2: env.SERVICE_MEDIA_R2_RUNTIME_ENABLED,
      malware: env.SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED,
      imageSafety: env.SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED,
      contentModeration: env.SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED,
    }),
    effective: Object.freeze({
      governance: false,
      r2: false,
      malware: false,
      imageSafety: false,
      contentModeration: false,
    }),
    cloudmersiveOrigin: CLOUDMERSIVE_VIRUS_ORIGIN,
    cloudmersiveMalwareCredential: malwareKey
      ? createSecretHandle("cloudmersive-malware", malwareKey)
      : null,
    cloudmersiveRequestTimeoutMs: CLOUDMERSIVE_REQUEST_TIMEOUT_MS,
    cloudmersiveMaximumResponseBytes: CLOUDMERSIVE_MAX_RESPONSE_BYTES,
    cloudmersiveMaximumConcurrency: 1,
    r2AccountId: accountId ? createServerOnlyToken(accountId) : null,
    r2Jurisdiction: jurisdiction,
    r2Endpoint: endpoint,
    r2SourceBucket: sourceBucket ? createServerOnlyToken(sourceBucket) : null,
    r2DerivativeBucket: derivativeBucket
      ? createServerOnlyToken(derivativeBucket)
      : null,
    r2SourceReadCredential: sourceReadPair
      ? (createR2CredentialHandle(
          "r2-source-read",
          sourceReadPair.accessKeyId,
          sourceReadPair.secretAccessKey
        ) as SecretHandle<"r2-source-read">)
      : null,
    r2DerivativeWriteCredential: derivativeWritePair
      ? (createR2CredentialHandle(
          "r2-derivative-write",
          derivativeWritePair.accessKeyId,
          derivativeWritePair.secretAccessKey
        ) as SecretHandle<"r2-derivative-write">)
      : null,
    r2ConnectTimeoutMs: 5_000,
    r2SocketIdleTimeoutMs: 10_000,
    r2HeadTotalTimeoutMs: 10_000,
    r2GetPutTotalTimeoutMs: 45_000,
    r2SdkMaximumAttempts: 1,
    r2MaximumConcurrency: 1,
    r2RequestChecksumCalculation: "WHEN_REQUIRED",
    r2ResponseChecksumValidation: "WHEN_REQUIRED",
    derivativeObjectKeyVersion: "v1",
    derivativeObjectKeyHmacCredential: hmacSecret
      ? createSecretHandle("derivative-key-hmac", hmacSecret)
      : null,
    malwareContractProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_MALWARE_CONTRACT_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_MALWARE_CONTRACT_PROOF_RECEIPT_DIGEST"
    ),
    malwareAccountProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_MALWARE_ACCOUNT_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_MALWARE_ACCOUNT_PROOF_RECEIPT_DIGEST"
    ),
    cloudmersivePrivacyProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_CLOUDMERSIVE_PRIVACY_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_CLOUDMERSIVE_PRIVACY_PROOF_RECEIPT_DIGEST"
    ),
    imageSafetyContractProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_IMAGE_SAFETY_CONTRACT_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_IMAGE_SAFETY_CONTRACT_PROOF_RECEIPT_DIGEST"
    ),
    contentModerationContractProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_CONTENT_MODERATION_CONTRACT_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_CONTENT_MODERATION_CONTRACT_PROOF_RECEIPT_DIGEST"
    ),
    storageProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_STORAGE_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_STORAGE_PROOF_RECEIPT_DIGEST"
    ),
    imageEngineProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_IMAGE_ENGINE_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_IMAGE_ENGINE_PROOF_RECEIPT_DIGEST"
    ),
    derivativePolicyProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_DERIVATIVE_POLICY_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_DERIVATIVE_POLICY_PROOF_RECEIPT_DIGEST"
    ),
    indexProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_INDEX_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_INDEX_PROOF_RECEIPT_DIGEST"
    ),
    workerPrincipalProofReceiptDigest: validateProofReceipt(
      env.SERVICE_MEDIA_WORKER_PRINCIPAL_PROOF_RECEIPT_DIGEST,
      "SERVICE_MEDIA_WORKER_PRINCIPAL_PROOF_RECEIPT_DIGEST"
    ),
  })
}
