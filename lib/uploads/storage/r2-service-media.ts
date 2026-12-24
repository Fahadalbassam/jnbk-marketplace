import "server-only"

import { createHash } from "node:crypto"
import { types as nodeUtilTypes } from "node:util"

import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type GetObjectCommandInput,
  type HeadObjectCommandInput,
  type PutObjectCommandInput,
} from "@aws-sdk/client-s3"

import {
  deriveCanonicalR2Origin,
  openDerivativeObjectKeyHmacCredential,
  openR2DerivativeWriteCredential,
  openR2ReadCredential,
  openServerOnlyTokenValue,
  SERVICE_MEDIA_DERIVATIVE_MAX_BYTES,
  SERVICE_MEDIA_SOURCE_MAX_BYTES,
  type ServiceMediaGovernanceRuntimeConfig,
} from "@/lib/config/service-media-governance-runtime"
import {
  buildServiceMediaDerivativeObjectVersion,
  buildServiceMediaR2DerivativeObjectKey,
  digestServiceMediaR2DerivativeObjectIdentity,
} from "@/lib/uploads/derivative-key"
import {
  canonicalDigest,
  digestR2DerivativeTargetAuthority,
  UPLOAD_DIGEST_DOMAINS,
} from "@/lib/uploads/canonical"
import {
  buildImmutableObjectProofFromR2Receipt,
  type ImmutableObjectProofV1,
  type UploadTargetObjectManifestV2,
} from "@/lib/uploads/governance-work"
import { isServerGeneratedUploadObjectKey } from "@/lib/uploads/object-key"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
  serviceMediaTransformParametersDigest,
} from "@/lib/uploads/policy"

export type ExactPrivateSourceAuthority = Readonly<{
  storageProvider: "R2"
  logicalBucketCode: "quarantine"
  objectKey: string
  sourceManifestDigest: string
  applicationObjectVersion: string
  expectedSha256: string
  expectedSizeBytes: number
  expectedContentType: "image/jpeg" | "image/png" | "image/webp"
}>

export type VerifiedPrivateSourceBytesV1 = Readonly<{
  authority: ExactPrivateSourceAuthority
  storageEntityTag: string
  bytes: Uint8Array
  recomputedSha256: string
  recomputedSizeBytes: number
  verifiedAt: Date
}>

export type PrivateSourceHeadReceipt = Readonly<{
  storageEntityTag: string
  exactSizeBytes: number
  contentType: "image/jpeg" | "image/png" | "image/webp"
  applicationObjectVersion: string
  declaredSha256: string
}>

export type ServiceMediaSourceReadFailure = Readonly<
  | {
      normalizedFailure: "SOURCE_READ_FAILURE"
      failureClass: "R2_FAILURE"
      failureDisposition: "RETRYABLE_TO_MAX_FIVE"
      failureCode:
        | "R2_SOURCE_TIMEOUT"
        | "R2_SOURCE_RATE_LIMITED"
        | "R2_SOURCE_NETWORK_UNAVAILABLE"
        | "R2_SOURCE_INTERNAL_FAILURE"
        | "R2_SOURCE_BODY_READ_FAILURE"
        | "R2_SOURCE_PREMATURE_EOF"
        | "R2_SOURCE_INCOMPLETE_BODY"
        | "R2_SOURCE_CLIENT_DISCONNECT"
    }
  | {
      normalizedFailure: "SOURCE_READ_FAILURE"
      failureClass: "R2_FAILURE"
      failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK"
      failureCode:
        | "R2_SOURCE_AUTH_FAILURE"
        | "R2_SOURCE_CONFIGURATION_FAILURE"
        | "R2_SOURCE_NO_SUCH_BUCKET"
        | "R2_SOURCE_MALFORMED_RESPONSE"
    }
  | {
      normalizedFailure: "INTEGRITY_MISMATCH"
      failureClass: "INTEGRITY_MISMATCH"
      failureDisposition: "TERMINAL_SECURITY_FENCE"
      failureCode:
        | "R2_SOURCE_MISSING"
        | "R2_SOURCE_IDENTITY_MISMATCH"
        | "R2_SOURCE_SIZE_MISMATCH"
        | "R2_SOURCE_CONTENT_TYPE_MISMATCH"
        | "R2_SOURCE_METADATA_MISMATCH"
        | "R2_SOURCE_OVERFLOW"
        | "R2_SOURCE_ETAG_RACE"
        | "R2_SOURCE_SHA256_MISMATCH"
    }
>

export type PrivateSourceHeadResult = Readonly<
  | { kind: "EXACT"; receipt: PrivateSourceHeadReceipt }
  | { kind: "FAILED"; failure: ServiceMediaSourceReadFailure }
  | { kind: "CALLER_CANCELLED" }
>

export interface ServiceMediaPrivateSourceReader {
  headPrivate(
    input: ExactPrivateSourceAuthority,
    signal: AbortSignal
  ): Promise<PrivateSourceHeadResult>

  readPrivate(
    input: ExactPrivateSourceAuthority,
    signal: AbortSignal
  ): Promise<
    | { kind: "VERIFIED"; source: VerifiedPrivateSourceBytesV1 }
    | { kind: "FAILED"; failure: ServiceMediaSourceReadFailure }
    | { kind: "CALLER_CANCELLED" }
  >
}

export type ExactR2DerivativeSlot = Readonly<
  | { technicalVariant: "THUMBNAIL"; targetMaximumWidth: 480 }
  | { technicalVariant: "PREVIEW"; targetMaximumWidth: 960 }
  | { technicalVariant: "PRIMARY"; targetMaximumWidth: 1600 }
>

export type ExactR2DerivativeIdentity = Readonly<{
  storageProvider: "R2"
  logicalBucketCode: "public_derivative"
  objectKey: string
  objectIdentityDigest: string
  applicationObjectVersion: string
  expectedSizeBytes: number
  expectedSha256: string
  expectedContentType: "image/webp"
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  transformParametersDigest: string
  variantTransformAuthorityDigest: string
}> &
  ExactR2DerivativeSlot

export type VerifiedR2DerivativeObservationV1 = Readonly<{
  identity: ExactR2DerivativeIdentity
  storageEntityTag: string
  recomputedSizeBytes: number
  recomputedSha256: string
  postWriteReadVerified: true
  proofMethod: "HEAD_IFMATCH_FULL_GET_FINAL_HEAD_V1"
  verifiedAt: Date
}>

export type VerifiedR2DerivativeReceiptV1 = VerifiedR2DerivativeObservationV1 &
  Readonly<{ conditionalCreate: true }>

export type ServiceMediaR2VerificationFailure = Readonly<
  | {
      failureClass: "R2_FAILURE"
      failureDisposition: "RETRYABLE_TO_MAX_FIVE"
      failureCode:
        | "R2_VERIFY_TIMEOUT"
        | "R2_VERIFY_RATE_LIMITED"
        | "R2_VERIFY_NETWORK_UNAVAILABLE"
        | "R2_VERIFY_INTERNAL_FAILURE"
        | "R2_VERIFY_BODY_READ_FAILURE"
        | "R2_VERIFY_PREMATURE_EOF"
        | "R2_VERIFY_INCOMPLETE_BODY"
        | "R2_VERIFY_CLIENT_DISCONNECT"
        | "R2_VERIFY_INDETERMINATE"
    }
  | {
      failureClass: "R2_FAILURE"
      failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK"
      failureCode:
        | "R2_VERIFY_AUTH_FAILURE"
        | "R2_VERIFY_CONFIGURATION_FAILURE"
        | "R2_VERIFY_NO_SUCH_BUCKET"
        | "R2_VERIFY_MALFORMED_RESPONSE"
        | "R2_VERIFY_MALFORMED_ETAG"
    }
  | {
      failureClass: "INTEGRITY_MISMATCH"
      failureDisposition: "TERMINAL_SECURITY_FENCE"
      failureCode:
        | "R2_IMMUTABLE_CONFLICT"
        | "R2_DERIVATIVE_IDENTITY_MISMATCH"
        | "R2_DERIVATIVE_SIZE_MISMATCH"
        | "R2_DERIVATIVE_CONTENT_TYPE_MISMATCH"
        | "R2_DERIVATIVE_METADATA_MISMATCH"
        | "R2_DERIVATIVE_OVERFLOW"
        | "R2_DERIVATIVE_ETAG_RACE"
        | "R2_DERIVATIVE_SHA256_MISMATCH"
    }
>

export type ServiceMediaR2WriteFailure = Readonly<
  | ServiceMediaR2VerificationFailure
  | {
      failureClass: "R2_FAILURE"
      failureDisposition: "RETRYABLE_TO_MAX_FIVE"
      failureCode:
        | "R2_WRITE_TIMEOUT"
        | "R2_WRITE_RATE_LIMITED"
        | "R2_WRITE_NETWORK_UNAVAILABLE"
        | "R2_WRITE_INTERNAL_FAILURE"
        | "R2_WRITE_BAD_DIGEST"
        | "R2_WRITE_INCOMPLETE_BODY"
        | "R2_WRITE_CLIENT_DISCONNECT"
        | "R2_WRITE_NOT_OBSERVED"
        | "R2_WRITE_INDETERMINATE"
    }
  | {
      failureClass: "R2_FAILURE"
      failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK"
      failureCode:
        | "R2_WRITE_AUTH_FAILURE"
        | "R2_WRITE_CONFIGURATION_FAILURE"
        | "R2_WRITE_NO_SUCH_BUCKET"
        | "R2_WRITE_MISSING_CONTENT_LENGTH"
        | "R2_WRITE_INVALID_DIGEST"
        | "R2_WRITE_MALFORMED_RESPONSE"
    }
  | {
      failureClass: "INTEGRITY_MISMATCH"
      failureDisposition: "TERMINAL_SECURITY_FENCE"
      failureCode:
        | "R2_WRITE_INPUT_IDENTITY_MISMATCH"
        | "R2_WRITE_INPUT_SIZE_MISMATCH"
        | "R2_WRITE_INPUT_SHA256_MISMATCH"
        | "R2_WRITE_INPUT_MD5_MISMATCH"
    }
>

export type CanonicalR2DerivativeSourceV1 = Readonly<{
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
}>

export type ServiceMediaR2AuthorizedWriteInputV1 = Readonly<{
  source: CanonicalR2DerivativeSourceV1
  decoderFingerprintDigest: string
  transformParametersDigest: string
  variantTransformAuthorityDigest: string
  slot: ExactR2DerivativeSlot
  bytes: Uint8Array
}>

export type AuthorizedR2DerivativeTargetV1 = Readonly<{
  schemaVersion: 1
  storageProvider: "R2"
  logicalBucketCode: "public_derivative"
  storageContractVersion: "service-media-r2-immutable-object-v1"
  objectKeyVersion: "v1"
  objectKey: string
  objectIdentityDigest: string
  applicationObjectVersion: string
  exactSizeBytes: number
  sha256: string
  contentType: "image/webp"
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  transformParametersDigest: string
  variantTransformAuthorityDigest: string
  technicalVariant: "THUMBNAIL" | "PREVIEW" | "PRIMARY"
  targetMaximumWidth: 480 | 960 | 1600
  immutableObjectProof: ImmutableObjectProofV1
  authorityDigest: string
}>

export type R2DerivativeWriteSuccessV1 = Readonly<{
  kind: "PROVEN"
  authority: AuthorizedR2DerivativeTargetV1
  reconciliationOutcome:
    | "CREATED_PROVEN"
    | "EXISTING_EXACT_PROVEN"
    | "AMBIGUOUS_WRITE_RECONCILED_EXACT"
}>

export type R2DerivativeWriteResultV1 =
  | R2DerivativeWriteSuccessV1
  | Readonly<{ kind: "FAILED"; failure: ServiceMediaR2WriteFailure }>
  | Readonly<{ kind: "CALLER_CANCELLED" }>

export type R2DerivativeTargetReauthorizationResultV1 =
  | Readonly<{
      kind: "AUTHORIZED"
      authority: AuthorizedR2DerivativeTargetV1
    }>
  | Readonly<{ kind: "FAILED"; failure: ServiceMediaR2VerificationFailure }>

export interface ServiceMediaImmutableDerivativeStore {
  putImmutable(
    input: Readonly<{
      identity: ExactR2DerivativeIdentity
      bytes: Uint8Array
      contentMd5Base64: string
    }>,
    signal: AbortSignal
  ): Promise<
    | {
        kind: "VERIFIED"
        outcome:
          | "CREATED_PROVEN"
          | "EXISTING_EXACT_PROVEN"
          | "AMBIGUOUS_WRITE_RECONCILED_EXACT"
        receipt: VerifiedR2DerivativeReceiptV1
      }
    | { kind: "FAILED"; failure: ServiceMediaR2WriteFailure }
    | { kind: "CALLER_CANCELLED" }
  >

  verifyImmutable(
    input: ExactR2DerivativeIdentity,
    signal: AbortSignal
  ): Promise<
    | { kind: "VERIFIED"; observation: VerifiedR2DerivativeObservationV1 }
    | { kind: "ABSENT" }
    | { kind: "FAILED"; failure: ServiceMediaR2VerificationFailure }
    | { kind: "CALLER_CANCELLED" }
  >

  putAuthorizedDerivative(
    input: ServiceMediaR2AuthorizedWriteInputV1,
    signal: AbortSignal
  ): Promise<R2DerivativeWriteResultV1>

  reauthorizePersistedTarget(
    source: CanonicalR2DerivativeSourceV1,
    decoderFingerprintDigest: string,
    slot: ExactR2DerivativeSlot,
    target: UploadTargetObjectManifestV2
  ): R2DerivativeTargetReauthorizationResultV1
}

export type S3CommandInput =
  HeadObjectCommandInput | GetObjectCommandInput | PutObjectCommandInput

export type S3ClientLike = Readonly<{
  send(
    command: HeadObjectCommand | GetObjectCommand | PutObjectCommand,
    options?: { abortSignal?: AbortSignal }
  ): Promise<Record<string, unknown>>
}>

const SOURCE_SCHEMA = "service-media-source-v1"
const DERIVATIVE_SCHEMA = "service-media-derivative-v1"
const ETAG_INNER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const R2_DERIVATIVE_KEY_PATTERN = /^d\/v1\/[0-9a-f]{64}$/u
const SHA256_PATTERN = /^[0-9a-f]{64}$/u
const TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const BUCKET_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/u
const SOURCE_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"])

const SOURCE_AUTHORITY_KEYS = Object.freeze([
  "storageProvider",
  "logicalBucketCode",
  "objectKey",
  "sourceManifestDigest",
  "applicationObjectVersion",
  "expectedSha256",
  "expectedSizeBytes",
  "expectedContentType",
] as const)

const DERIVATIVE_IDENTITY_KEYS = Object.freeze([
  "storageProvider",
  "logicalBucketCode",
  "objectKey",
  "objectIdentityDigest",
  "applicationObjectVersion",
  "expectedSizeBytes",
  "expectedSha256",
  "expectedContentType",
  "sourceManifestDigest",
  "sourceObjectVersion",
  "sourceSha256",
  "transformParametersDigest",
  "variantTransformAuthorityDigest",
  "technicalVariant",
  "targetMaximumWidth",
] as const)

const DERIVATIVE_PUT_INPUT_KEYS = Object.freeze([
  "identity",
  "bytes",
  "contentMd5Base64",
] as const)

const CANONICAL_DERIVATIVE_SOURCE_KEYS = Object.freeze([
  "sourceManifestDigest",
  "sourceObjectVersion",
  "sourceSha256",
] as const)

const AUTHORIZED_WRITE_INPUT_KEYS = Object.freeze([
  "source",
  "decoderFingerprintDigest",
  "transformParametersDigest",
  "variantTransformAuthorityDigest",
  "slot",
  "bytes",
] as const)

const locallyAuthorizedDerivativeTargets = new WeakSet<object>()

type DeadlineResult<T> =
  | Readonly<{ kind: "OK"; value: T }>
  | Readonly<{ kind: "CALLER_CANCELLED" }>
  | Readonly<{ kind: "TIMEOUT" }>
  | Readonly<{ kind: "ERROR"; error: unknown }>

type BoundedReadResult =
  | Readonly<{ ok: true; bytes: Uint8Array }>
  | Readonly<{
      ok: false
      code: "ABORTED" | "BODY_READ_FAILURE" | "PREMATURE_EOF" | "OVERFLOW"
    }>

type S3ErrorCategory =
  | "PRECONDITION"
  | "CONFLICT"
  | "NO_SUCH_KEY"
  | "NO_SUCH_BUCKET"
  | "AUTH_FAILURE"
  | "TIMEOUT"
  | "RATE_LIMITED"
  | "INTERNAL_FAILURE"
  | "TLS_CONFIGURATION_FAILURE"
  | "CONFIGURATION_FAILURE"
  | "INCOMPLETE_BODY"
  | "CLIENT_DISCONNECT"
  | "BAD_DIGEST"
  | "MISSING_CONTENT_LENGTH"
  | "INVALID_DIGEST"
  | "NETWORK_UNAVAILABLE"

type DerivativeVerificationPhase = "INITIAL_HEAD" | "GET" | "FINAL_HEAD"

function isCallerCancelled(signal: AbortSignal): boolean {
  return signal.aborted
}

function readVerifiedAt(now: () => Date): Date | null {
  try {
    const value = now()
    if (
      !(value instanceof Date) ||
      Object.getPrototypeOf(value) !== Date.prototype ||
      !Number.isFinite(value.getTime())
    ) {
      return null
    }
    return new Date(value.getTime())
  } catch {
    return null
  }
}

function isReadableBody(body: unknown): boolean {
  if (body === null || typeof body !== "object") return false
  const candidate = body as {
    getReader?: unknown
    [Symbol.asyncIterator]?: unknown
  }
  return (
    typeof candidate.getReader === "function" ||
    typeof candidate[Symbol.asyncIterator] === "function"
  )
}

function hasExactDataKeys(value: object, expected: readonly string[]): boolean {
  const descriptors = Object.getOwnPropertyDescriptors(value)
  return (
    Object.getOwnPropertySymbols(value).length === 0 &&
    Object.keys(descriptors).sort().join("|") ===
      [...expected].sort().join("|") &&
    Object.values(descriptors).every(
      (descriptor) =>
        descriptor.enumerable &&
        "value" in descriptor &&
        descriptor.get === undefined &&
        descriptor.set === undefined
    )
  )
}

function isPlainExactRecord(
  value: unknown,
  expected: readonly string[]
): value is Record<string, unknown> {
  try {
    return (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.getPrototypeOf(value) === Object.prototype &&
      hasExactDataKeys(value, expected)
    )
  } catch {
    return false
  }
}

/**
 * A structural persisted target is inert until the secret-owning store has
 * re-authorized it in this process. The brand is intentionally not persisted.
 */
export function isLocallyAuthorizedR2DerivativeTargetV1(
  value: unknown
): value is AuthorizedR2DerivativeTargetV1 {
  return (
    value !== null &&
    typeof value === "object" &&
    locallyAuthorizedDerivativeTargets.has(value)
  )
}

function isValidBucketName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 63 &&
    BUCKET_NAME_PATTERN.test(value)
  )
}

function isExactDerivativeSlot(value: Record<string, unknown>): boolean {
  return (
    (value.technicalVariant === "THUMBNAIL" &&
      value.targetMaximumWidth === 480) ||
    (value.technicalVariant === "PREVIEW" &&
      value.targetMaximumWidth === 960) ||
    (value.technicalVariant === "PRIMARY" && value.targetMaximumWidth === 1600)
  )
}

function runWithDeadline<T>(
  callerSignal: AbortSignal,
  timeoutMs: number,
  operation: (operationSignal: AbortSignal) => Promise<T>
): Promise<DeadlineResult<T>> {
  if (callerSignal.aborted) {
    return Promise.resolve({ kind: "CALLER_CANCELLED" })
  }

  const controller = new AbortController()
  return new Promise<DeadlineResult<T>>((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const finish = (result: DeadlineResult<T>) => {
      if (settled) return
      settled = true
      if (timer !== null) clearTimeout(timer)
      callerSignal.removeEventListener("abort", onCallerAbort)
      resolve(result)
    }

    const onCallerAbort = () => {
      controller.abort()
      finish({ kind: "CALLER_CANCELLED" })
    }

    callerSignal.addEventListener("abort", onCallerAbort, { once: true })
    timer = setTimeout(() => {
      controller.abort()
      finish({ kind: "TIMEOUT" })
    }, timeoutMs)

    Promise.resolve()
      .then(() => operation(controller.signal))
      .then(
        (value) => finish({ kind: "OK", value }),
        (error: unknown) => finish({ kind: "ERROR", error })
      )
  })
}

function normalizeEtag(raw: string | undefined): string | null {
  if (!raw || typeof raw !== "string") {
    return null
  }
  let value = raw
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    value = value.slice(1, -1)
  } else if (value.startsWith('"') || value.endsWith('"')) {
    return null
  }
  if (!ETAG_INNER_PATTERN.test(value)) {
    return null
  }
  return value
}

function ifMatchHeader(etag: string): string {
  return `"${etag}"`
}

function normalizeMetadata(metadata: unknown): Record<string, string> | null {
  if (
    metadata === null ||
    typeof metadata !== "object" ||
    Array.isArray(metadata)
  ) {
    return null
  }
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(metadata)) {
    const normalizedKey = key.toLowerCase()
    if (
      typeof value !== "string" ||
      normalizedKey.length === 0 ||
      Object.prototype.hasOwnProperty.call(out, normalizedKey)
    ) {
      return null
    }
    out[normalizedKey] = value
  }
  return out
}

async function cancelBody(body: unknown): Promise<void> {
  if (body === null || typeof body !== "object") return
  const candidate = body as {
    cancel?: (reason?: unknown) => Promise<unknown> | unknown
    destroy?: () => unknown
    getReader?: () => {
      cancel?: (reason?: unknown) => Promise<unknown> | unknown
      releaseLock?: () => void
    }
  }
  try {
    if (typeof candidate.destroy === "function") {
      candidate.destroy()
      return
    }
    if (typeof candidate.cancel === "function") {
      const cancellation = Promise.resolve(candidate.cancel())
      await Promise.race([
        cancellation.catch(() => undefined),
        new Promise<void>((resolve) => queueMicrotask(resolve)),
      ])
      return
    }
    if (typeof candidate.getReader === "function") {
      const reader = candidate.getReader()
      try {
        if (typeof reader.cancel === "function") {
          const cancellation = Promise.resolve(reader.cancel())
          await Promise.race([
            cancellation.catch(() => undefined),
            new Promise<void>((resolve) => queueMicrotask(resolve)),
          ])
        }
      } finally {
        reader.releaseLock?.()
      }
    }
  } catch {
    // Best-effort teardown after a bounded-read or response-contract failure.
  }
}

async function readBoundedStream(
  body: unknown,
  expectedBytes: number,
  signal: AbortSignal
): Promise<BoundedReadResult> {
  if (
    body === null ||
    typeof body !== "object" ||
    !Number.isSafeInteger(expectedBytes) ||
    expectedBytes < 1
  ) {
    await cancelBody(body)
    return { ok: false, code: "BODY_READ_FAILURE" }
  }

  const output = new Uint8Array(expectedBytes)
  let offset = 0
  const append = (chunk: unknown): "OK" | "OVERFLOW" | "INVALID" => {
    if (!nodeUtilTypes.isUint8Array(chunk)) return "INVALID"
    if (chunk.byteLength > expectedBytes - offset) return "OVERFLOW"
    output.set(chunk, offset)
    offset += chunk.byteLength
    return "OK"
  }

  const webStream = body as {
    getReader?: () => {
      read: () => Promise<{ done?: boolean; value?: unknown }>
      cancel?: (reason?: unknown) => Promise<unknown> | unknown
      releaseLock?: () => void
    }
  }
  if (typeof webStream.getReader === "function") {
    let reader: ReturnType<NonNullable<typeof webStream.getReader>>
    try {
      reader = webStream.getReader()
    } catch {
      await cancelBody(body)
      return { ok: false, code: "BODY_READ_FAILURE" }
    }
    const onAbort = () => {
      try {
        void Promise.resolve(reader.cancel?.()).catch(() => undefined)
      } catch {
        // Ignore teardown errors; cancellation classification is signal-owned.
      }
    }
    signal.addEventListener("abort", onAbort, { once: true })
    try {
      while (true) {
        if (signal.aborted) return { ok: false, code: "ABORTED" }
        const { done, value } = await reader.read()
        if (done) {
          return offset === expectedBytes
            ? { ok: true, bytes: output }
            : { ok: false, code: "PREMATURE_EOF" }
        }
        const appended = append(value)
        if (appended !== "OK") {
          try {
            if (typeof reader.cancel === "function") {
              const cancellation = Promise.resolve(reader.cancel())
              await Promise.race([
                cancellation.catch(() => undefined),
                new Promise<void>((resolve) => queueMicrotask(resolve)),
              ])
            }
          } catch {
            // The bounded result does not depend on provider cancellation success.
          }
          return {
            ok: false,
            code: appended === "OVERFLOW" ? "OVERFLOW" : "BODY_READ_FAILURE",
          }
        }
      }
    } catch {
      return {
        ok: false,
        code: signal.aborted ? "ABORTED" : "BODY_READ_FAILURE",
      }
    } finally {
      signal.removeEventListener("abort", onAbort)
      try {
        reader.releaseLock?.()
      } catch {
        // A released or errored reader has no remaining authority.
      }
    }
  }

  const asyncIterable = body as {
    [Symbol.asyncIterator]?: () => AsyncIterator<unknown>
    destroy?: () => unknown
  }
  const createIterator = asyncIterable[Symbol.asyncIterator]
  if (typeof createIterator !== "function") {
    await cancelBody(body)
    return { ok: false, code: "BODY_READ_FAILURE" }
  }

  const iterator = createIterator.call(asyncIterable)
  const stop = () => {
    try {
      void Promise.resolve(iterator.return?.()).catch(() => undefined)
    } catch {
      // Ignore iterator-return failures after the bounded result is fixed.
    }
    try {
      asyncIterable.destroy?.()
    } catch {
      // Ignore stream-destroy failures after the bounded result is fixed.
    }
  }
  const onAbort = () => stop()
  signal.addEventListener("abort", onAbort, { once: true })
  try {
    while (true) {
      if (signal.aborted) {
        stop()
        return { ok: false, code: "ABORTED" }
      }
      const next = await iterator.next()
      if (next.done) {
        return offset === expectedBytes
          ? { ok: true, bytes: output }
          : { ok: false, code: "PREMATURE_EOF" }
      }
      const appended = append(next.value)
      if (appended !== "OK") {
        stop()
        return {
          ok: false,
          code: appended === "OVERFLOW" ? "OVERFLOW" : "BODY_READ_FAILURE",
        }
      }
    }
  } catch {
    return {
      ok: false,
      code: signal.aborted ? "ABORTED" : "BODY_READ_FAILURE",
    }
  } finally {
    signal.removeEventListener("abort", onAbort)
  }
}

function readErrorField(error: unknown, key: "name" | "code" | "Code"): string {
  if (error === null || typeof error !== "object") return ""
  try {
    const value = (error as Record<string, unknown>)[key]
    return typeof value === "string" ? value : ""
  } catch {
    return ""
  }
}

function readErrorStatus(error: unknown): number | undefined {
  if (error === null || typeof error !== "object") return undefined
  try {
    const metadata = (error as { $metadata?: unknown }).$metadata
    if (metadata === null || typeof metadata !== "object") return undefined
    const status = (metadata as { httpStatusCode?: unknown }).httpStatusCode
    return Number.isInteger(status) ? (status as number) : undefined
  } catch {
    return undefined
  }
}

function classifySdkError(error: unknown): S3ErrorCategory {
  const name = readErrorField(error, "name")
  const lowerName = name.toLowerCase()
  const code = readErrorField(error, "Code") || readErrorField(error, "code")
  const upperCode = code.toUpperCase()
  const status = readErrorStatus(error)

  if (
    name === "PreconditionFailed" ||
    code === "PreconditionFailed" ||
    status === 412
  ) {
    return "PRECONDITION"
  }
  if (status === 409) return "CONFLICT"
  if (name === "NoSuchBucket" || code === "NoSuchBucket") {
    return "NO_SUCH_BUCKET"
  }
  if (
    name === "NoSuchKey" ||
    code === "NoSuchKey" ||
    (name === "NotFound" && status === 404) ||
    (status === 404 && code === "")
  ) {
    return "NO_SUCH_KEY"
  }
  if (status === 401 || status === 403) return "AUTH_FAILURE"
  if (
    status === 408 ||
    name === "TimeoutError" ||
    lowerName.includes("timeout") ||
    upperCode === "ETIMEDOUT"
  ) {
    return "TIMEOUT"
  }
  if (status === 429) return "RATE_LIMITED"
  if (status !== undefined && status >= 500 && status <= 599) {
    return "INTERNAL_FAILURE"
  }
  if (name === "IncompleteBody" || code === "IncompleteBody") {
    return "INCOMPLETE_BODY"
  }
  if (
    name === "ClientDisconnect" ||
    code === "ClientDisconnect" ||
    name === "AbortError"
  ) {
    return "CLIENT_DISCONNECT"
  }
  if (name === "BadDigest" || code === "BadDigest") return "BAD_DIGEST"
  if (
    name === "MissingContentLength" ||
    code === "MissingContentLength" ||
    status === 411
  ) {
    return "MISSING_CONTENT_LENGTH"
  }
  if (name === "InvalidDigest" || code === "InvalidDigest") {
    return "INVALID_DIGEST"
  }
  if (
    upperCode.startsWith("CERT_") ||
    upperCode === "ERR_TLS_CERT_ALTNAME_INVALID" ||
    upperCode === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    upperCode === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    upperCode === "SELF_SIGNED_CERT_IN_CHAIN"
  ) {
    return "TLS_CONFIGURATION_FAILURE"
  }
  if (
    status !== undefined &&
    ((status >= 300 && status <= 399) || (status >= 400 && status <= 499))
  ) {
    return "CONFIGURATION_FAILURE"
  }
  return "NETWORK_UNAVAILABLE"
}

function sourceMetadataExpected(
  authority: ExactPrivateSourceAuthority
): Record<string, string> {
  return {
    "jnbk-schema": SOURCE_SCHEMA,
    "jnbk-object-version": authority.applicationObjectVersion,
    "jnbk-sha256": authority.expectedSha256,
  }
}

function derivativeMetadataExpected(
  identity: ExactR2DerivativeIdentity
): Record<string, string> {
  return {
    "jnbk-schema": DERIVATIVE_SCHEMA,
    "jnbk-object-version": identity.applicationObjectVersion,
    "jnbk-sha256": identity.expectedSha256,
    "jnbk-object-identity": identity.objectIdentityDigest,
    "jnbk-source-manifest": identity.sourceManifestDigest,
    "jnbk-transform-parameters": identity.transformParametersDigest,
    "jnbk-variant-authority": identity.variantTransformAuthorityDigest,
    "jnbk-technical-variant": identity.technicalVariant,
    "jnbk-target-width": String(identity.targetMaximumWidth),
  }
}

function metadataMatches(
  actual: Record<string, string> | null,
  expected: Record<string, string>
): boolean {
  if (!actual || Object.keys(actual).length !== Object.keys(expected).length) {
    return false
  }
  for (const [key, value] of Object.entries(expected)) {
    if (actual[key] !== value) {
      return false
    }
  }
  return true
}

function validateSourceAuthorityInput(
  authority: unknown
): authority is ExactPrivateSourceAuthority {
  try {
    return (
      isPlainExactRecord(authority, SOURCE_AUTHORITY_KEYS) &&
      authority.storageProvider === "R2" &&
      authority.logicalBucketCode === "quarantine" &&
      isServerGeneratedUploadObjectKey(authority.objectKey) &&
      typeof authority.sourceManifestDigest === "string" &&
      SHA256_PATTERN.test(authority.sourceManifestDigest) &&
      typeof authority.applicationObjectVersion === "string" &&
      TOKEN_PATTERN.test(authority.applicationObjectVersion) &&
      typeof authority.expectedSha256 === "string" &&
      SHA256_PATTERN.test(authority.expectedSha256) &&
      Number.isSafeInteger(authority.expectedSizeBytes) &&
      (authority.expectedSizeBytes as number) >= 1 &&
      (authority.expectedSizeBytes as number) <=
        SERVICE_MEDIA_SOURCE_MAX_BYTES &&
      typeof authority.expectedContentType === "string" &&
      SOURCE_CONTENT_TYPES.has(authority.expectedContentType)
    )
  } catch {
    return false
  }
}

function validateAndRecomputeR2DerivativeIdentity(
  identity: unknown,
  hmacSecretBase64Url: string
): ExactR2DerivativeIdentity | null {
  if (
    !isPlainExactRecord(identity, DERIVATIVE_IDENTITY_KEYS) ||
    identity.storageProvider !== "R2" ||
    identity.logicalBucketCode !== "public_derivative" ||
    typeof identity.objectKey !== "string" ||
    !R2_DERIVATIVE_KEY_PATTERN.test(identity.objectKey) ||
    typeof identity.objectIdentityDigest !== "string" ||
    !SHA256_PATTERN.test(identity.objectIdentityDigest) ||
    typeof identity.expectedSha256 !== "string" ||
    !SHA256_PATTERN.test(identity.expectedSha256) ||
    identity.applicationObjectVersion !== "sha256-" + identity.expectedSha256 ||
    !Number.isSafeInteger(identity.expectedSizeBytes) ||
    (identity.expectedSizeBytes as number) < 1 ||
    (identity.expectedSizeBytes as number) >
      SERVICE_MEDIA_DERIVATIVE_MAX_BYTES ||
    identity.expectedContentType !== "image/webp" ||
    typeof identity.sourceManifestDigest !== "string" ||
    !SHA256_PATTERN.test(identity.sourceManifestDigest) ||
    typeof identity.sourceObjectVersion !== "string" ||
    !TOKEN_PATTERN.test(identity.sourceObjectVersion) ||
    typeof identity.sourceSha256 !== "string" ||
    !SHA256_PATTERN.test(identity.sourceSha256) ||
    typeof identity.transformParametersDigest !== "string" ||
    !SHA256_PATTERN.test(identity.transformParametersDigest) ||
    typeof identity.variantTransformAuthorityDigest !== "string" ||
    !SHA256_PATTERN.test(identity.variantTransformAuthorityDigest) ||
    !isExactDerivativeSlot(identity)
  ) {
    return null
  }
  try {
    const recomputedIdentityDigest =
      digestServiceMediaR2DerivativeObjectIdentity({
        sourceManifestDigest: identity.sourceManifestDigest,
        sourceObjectVersion: identity.sourceObjectVersion,
        sourceSha256: identity.sourceSha256,
        transformParametersDigest: identity.transformParametersDigest,
        variant:
          identity.technicalVariant as ExactR2DerivativeIdentity["technicalVariant"],
        targetMaximumWidth:
          identity.targetMaximumWidth as ExactR2DerivativeIdentity["targetMaximumWidth"],
      })
    const recomputedVariantAuthorityDigest = canonicalDigest(
      UPLOAD_DIGEST_DOMAINS.VARIANT_TRANSFORM_AUTHORITY,
      1,
      {
        sourceManifestDigest: identity.sourceManifestDigest,
        sourceObjectVersion: identity.sourceObjectVersion,
        sourceSha256: identity.sourceSha256,
        transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
        transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
        transformParametersDigest: identity.transformParametersDigest,
        technicalVariant: identity.technicalVariant,
        targetMaximumWidth: identity.targetMaximumWidth,
        relationshipType:
          identity.technicalVariant === "THUMBNAIL"
            ? "THUMBNAIL_DERIVATIVE"
            : "SANITIZED_DERIVATIVE",
      }
    )
    const recomputedKey = buildServiceMediaR2DerivativeObjectKey({
      objectIdentityDigest: recomputedIdentityDigest,
      hmacSecretBase64Url,
    })
    if (
      recomputedIdentityDigest !== identity.objectIdentityDigest ||
      recomputedKey !== identity.objectKey ||
      recomputedVariantAuthorityDigest !==
        identity.variantTransformAuthorityDigest
    ) {
      return null
    }
    return Object.freeze({ ...(identity as ExactR2DerivativeIdentity) })
  } catch {
    return null
  }
}

type PreparedAuthorizedDerivativeWrite = Readonly<{
  identity: ExactR2DerivativeIdentity
  bytes: Uint8Array
  contentMd5Base64: string
}>

function localDerivativeAuthorityFailure(): ServiceMediaR2VerificationFailure {
  return Object.freeze({
    failureClass: "INTEGRITY_MISMATCH",
    failureDisposition: "TERMINAL_SECURITY_FENCE",
    failureCode: "R2_DERIVATIVE_IDENTITY_MISMATCH",
  })
}

function isCanonicalDerivativeSource(
  source: unknown
): source is CanonicalR2DerivativeSourceV1 {
  return (
    isPlainExactRecord(source, CANONICAL_DERIVATIVE_SOURCE_KEYS) &&
    typeof source.sourceManifestDigest === "string" &&
    SHA256_PATTERN.test(source.sourceManifestDigest) &&
    typeof source.sourceObjectVersion === "string" &&
    TOKEN_PATTERN.test(source.sourceObjectVersion) &&
    typeof source.sourceSha256 === "string" &&
    SHA256_PATTERN.test(source.sourceSha256)
  )
}

function derivativeVariantAuthorityDigest(
  source: CanonicalR2DerivativeSourceV1,
  transformParametersDigest: string,
  slot: ExactR2DerivativeSlot
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.VARIANT_TRANSFORM_AUTHORITY, 1, {
    sourceManifestDigest: source.sourceManifestDigest,
    sourceObjectVersion: source.sourceObjectVersion,
    sourceSha256: source.sourceSha256,
    transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
    transformParametersDigest,
    technicalVariant: slot.technicalVariant,
    targetMaximumWidth: slot.targetMaximumWidth,
    relationshipType:
      slot.technicalVariant === "THUMBNAIL"
        ? "THUMBNAIL_DERIVATIVE"
        : "SANITIZED_DERIVATIVE",
  })
}

function prepareAuthorizedDerivativeWrite(
  input: ServiceMediaR2AuthorizedWriteInputV1,
  hmacSecretBase64Url: string
): PreparedAuthorizedDerivativeWrite | null {
  try {
    if (
      !isPlainExactRecord(input, AUTHORIZED_WRITE_INPUT_KEYS) ||
      !isCanonicalDerivativeSource(input.source) ||
      !isPlainExactRecord(input.slot, [
        "technicalVariant",
        "targetMaximumWidth",
      ]) ||
      !isExactDerivativeSlot(input.slot) ||
      typeof input.decoderFingerprintDigest !== "string" ||
      !SHA256_PATTERN.test(input.decoderFingerprintDigest) ||
      typeof input.transformParametersDigest !== "string" ||
      !SHA256_PATTERN.test(input.transformParametersDigest) ||
      typeof input.variantTransformAuthorityDigest !== "string" ||
      !SHA256_PATTERN.test(input.variantTransformAuthorityDigest) ||
      !nodeUtilTypes.isUint8Array(input.bytes)
    ) {
      return null
    }
    const bytes = Uint8Array.from(input.bytes)
    if (
      bytes.byteLength < 1 ||
      bytes.byteLength > SERVICE_MEDIA_DERIVATIVE_MAX_BYTES
    ) {
      return null
    }
    const expectedTransformParametersDigest =
      serviceMediaTransformParametersDigest(input.slot.technicalVariant, {
        authorityClass: "PRODUCTION",
        decoderFingerprintDigest: input.decoderFingerprintDigest,
      })
    if (
      input.transformParametersDigest !== expectedTransformParametersDigest ||
      input.variantTransformAuthorityDigest !==
        derivativeVariantAuthorityDigest(
          input.source,
          expectedTransformParametersDigest,
          input.slot
        )
    ) {
      return null
    }
    const expectedSha256 = createHash("sha256").update(bytes).digest("hex")
    const objectIdentityDigest = digestServiceMediaR2DerivativeObjectIdentity({
      sourceManifestDigest: input.source.sourceManifestDigest,
      sourceObjectVersion: input.source.sourceObjectVersion,
      sourceSha256: input.source.sourceSha256,
      transformParametersDigest: expectedTransformParametersDigest,
      variant: input.slot.technicalVariant,
      targetMaximumWidth: input.slot.targetMaximumWidth,
    })
    const identity = Object.freeze({
      storageProvider: "R2",
      logicalBucketCode: "public_derivative",
      objectKey: buildServiceMediaR2DerivativeObjectKey({
        objectIdentityDigest,
        hmacSecretBase64Url,
      }),
      objectIdentityDigest,
      applicationObjectVersion: `sha256-${expectedSha256}`,
      expectedSizeBytes: bytes.byteLength,
      expectedSha256,
      expectedContentType: "image/webp",
      sourceManifestDigest: input.source.sourceManifestDigest,
      sourceObjectVersion: input.source.sourceObjectVersion,
      sourceSha256: input.source.sourceSha256,
      transformParametersDigest: expectedTransformParametersDigest,
      variantTransformAuthorityDigest: input.variantTransformAuthorityDigest,
      technicalVariant: input.slot.technicalVariant,
      targetMaximumWidth: input.slot.targetMaximumWidth,
    }) as ExactR2DerivativeIdentity
    return Object.freeze({
      identity,
      bytes,
      contentMd5Base64: createHash("md5").update(bytes).digest("base64"),
    })
  } catch {
    return null
  }
}

function authorizedTargetDigestFacts(
  target: Omit<AuthorizedR2DerivativeTargetV1, "authorityDigest">
): unknown {
  return {
    ...target,
    immutableObjectProof: {
      ...target.immutableObjectProof,
      verifiedAt: target.immutableObjectProof.verifiedAt.toISOString(),
    },
  }
}

function registerAuthorizedTarget(
  target: Omit<AuthorizedR2DerivativeTargetV1, "authorityDigest">
): AuthorizedR2DerivativeTargetV1 {
  const authority = Object.freeze({
    ...target,
    immutableObjectProof: Object.freeze({
      ...target.immutableObjectProof,
      verifiedAt: new Date(target.immutableObjectProof.verifiedAt.getTime()),
    }),
    authorityDigest: digestR2DerivativeTargetAuthority(
      authorizedTargetDigestFacts(target)
    ),
  })
  locallyAuthorizedDerivativeTargets.add(authority)
  return authority
}

function buildAuthorizedTargetFromReceipt(
  receipt: VerifiedR2DerivativeReceiptV1,
  hmacSecretBase64Url: string
): AuthorizedR2DerivativeTargetV1 | null {
  const immutableObjectProof = buildImmutableObjectProofFromR2Receipt(
    receipt,
    hmacSecretBase64Url
  )
  if (!immutableObjectProof) return null
  const identity = receipt.identity
  return registerAuthorizedTarget({
    schemaVersion: 1,
    storageProvider: "R2",
    logicalBucketCode: "public_derivative",
    storageContractVersion: "service-media-r2-immutable-object-v1",
    objectKeyVersion: "v1",
    objectKey: identity.objectKey,
    objectIdentityDigest: identity.objectIdentityDigest,
    applicationObjectVersion: identity.applicationObjectVersion,
    exactSizeBytes: identity.expectedSizeBytes,
    sha256: identity.expectedSha256,
    contentType: "image/webp",
    sourceManifestDigest: identity.sourceManifestDigest,
    sourceObjectVersion: identity.sourceObjectVersion,
    sourceSha256: identity.sourceSha256,
    transformParametersDigest: identity.transformParametersDigest,
    variantTransformAuthorityDigest: identity.variantTransformAuthorityDigest,
    technicalVariant: identity.technicalVariant,
    targetMaximumWidth: identity.targetMaximumWidth,
    immutableObjectProof,
  })
}

function reauthorizeTargetLocally(
  source: CanonicalR2DerivativeSourceV1,
  decoderFingerprintDigest: string,
  slot: ExactR2DerivativeSlot,
  target: UploadTargetObjectManifestV2,
  hmacSecretBase64Url: string
): AuthorizedR2DerivativeTargetV1 | null {
  void source
  void decoderFingerprintDigest
  void slot
  void target
  void hmacSecretBase64Url
  // Persisted proof and manifest digests are public hashes. Only a fresh R2
  // operation may mint the process-local production authority brand.
  return null
}

function responseStatusIs200(response: Record<string, unknown>): boolean {
  const metadata = response.$metadata
  return (
    metadata !== null &&
    typeof metadata === "object" &&
    (metadata as { httpStatusCode?: unknown }).httpStatusCode === 200
  )
}

function sourceTimeoutFailure(): ServiceMediaSourceReadFailure {
  return Object.freeze({
    normalizedFailure: "SOURCE_READ_FAILURE",
    failureClass: "R2_FAILURE",
    failureDisposition: "RETRYABLE_TO_MAX_FIVE",
    failureCode: "R2_SOURCE_TIMEOUT",
  })
}

function sourceTransportFailure(
  category: S3ErrorCategory
): ServiceMediaSourceReadFailure {
  switch (category) {
    case "NO_SUCH_KEY":
    case "PRECONDITION":
      return Object.freeze({
        normalizedFailure: "INTEGRITY_MISMATCH",
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode:
          category === "NO_SUCH_KEY"
            ? "R2_SOURCE_MISSING"
            : "R2_SOURCE_ETAG_RACE",
      })
    case "AUTH_FAILURE":
      return Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_SOURCE_AUTH_FAILURE",
      })
    case "NO_SUCH_BUCKET":
      return Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_SOURCE_NO_SUCH_BUCKET",
      })
    case "TLS_CONFIGURATION_FAILURE":
    case "CONFIGURATION_FAILURE":
    case "CONFLICT":
    case "BAD_DIGEST":
    case "MISSING_CONTENT_LENGTH":
    case "INVALID_DIGEST":
      return Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode:
          category === "TLS_CONFIGURATION_FAILURE" ||
          category === "CONFIGURATION_FAILURE"
            ? "R2_SOURCE_CONFIGURATION_FAILURE"
            : "R2_SOURCE_MALFORMED_RESPONSE",
      })
    case "TIMEOUT":
      return sourceTimeoutFailure()
    case "RATE_LIMITED":
      return Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_SOURCE_RATE_LIMITED",
      })
    case "INTERNAL_FAILURE":
      return Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_SOURCE_INTERNAL_FAILURE",
      })
    case "INCOMPLETE_BODY":
      return Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_SOURCE_INCOMPLETE_BODY",
      })
    case "CLIENT_DISCONNECT":
      return Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_SOURCE_CLIENT_DISCONNECT",
      })
    case "NETWORK_UNAVAILABLE":
      return Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_SOURCE_NETWORK_UNAVAILABLE",
      })
  }
}

function verificationTimeoutFailure(): ServiceMediaR2VerificationFailure {
  return Object.freeze({
    failureClass: "R2_FAILURE",
    failureDisposition: "RETRYABLE_TO_MAX_FIVE",
    failureCode: "R2_VERIFY_TIMEOUT",
  })
}

function verificationTransportFailure(
  category: S3ErrorCategory,
  phase: DerivativeVerificationPhase
): ServiceMediaR2VerificationFailure {
  if (
    phase !== "INITIAL_HEAD" &&
    (category === "PRECONDITION" || category === "NO_SUCH_KEY")
  ) {
    return Object.freeze({
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
      failureCode: "R2_DERIVATIVE_ETAG_RACE",
    })
  }
  switch (category) {
    case "AUTH_FAILURE":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_AUTH_FAILURE",
      })
    case "NO_SUCH_BUCKET":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_NO_SUCH_BUCKET",
      })
    case "TLS_CONFIGURATION_FAILURE":
    case "CONFIGURATION_FAILURE":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_CONFIGURATION_FAILURE",
      })
    case "CONFLICT":
    case "BAD_DIGEST":
    case "MISSING_CONTENT_LENGTH":
    case "INVALID_DIGEST":
    case "NO_SUCH_KEY":
    case "PRECONDITION":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_MALFORMED_RESPONSE",
      })
    case "TIMEOUT":
      return verificationTimeoutFailure()
    case "RATE_LIMITED":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_VERIFY_RATE_LIMITED",
      })
    case "INTERNAL_FAILURE":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_VERIFY_INTERNAL_FAILURE",
      })
    case "INCOMPLETE_BODY":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_VERIFY_INCOMPLETE_BODY",
      })
    case "CLIENT_DISCONNECT":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_VERIFY_CLIENT_DISCONNECT",
      })
    case "NETWORK_UNAVAILABLE":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_VERIFY_NETWORK_UNAVAILABLE",
      })
  }
}

function createSingleFlightRunner(): <T>(
  signal: AbortSignal,
  cancelled: () => T,
  operation: () => Promise<T>
) => Promise<T> {
  let tail: Promise<void> = Promise.resolve()
  return async <T>(
    signal: AbortSignal,
    cancelled: () => T,
    operation: () => Promise<T>
  ): Promise<T> => {
    const predecessor = tail
    let release: () => void = () => undefined
    const current = new Promise<void>((resolve) => {
      release = resolve
    })
    tail = current

    if (signal.aborted) {
      void predecessor.then(release)
      return cancelled()
    }

    let aborted = false
    const onAbort = () => {
      aborted = true
    }
    signal.addEventListener("abort", onAbort, { once: true })
    await predecessor
    signal.removeEventListener("abort", onAbort)
    if (aborted || signal.aborted) {
      release()
      return cancelled()
    }

    try {
      return await operation()
    } finally {
      release()
    }
  }
}

export function createServiceMediaR2SourceReader(
  input: Readonly<{
    bucket: string
    client: S3ClientLike
    now: () => Date
    headTimeoutMs?: number
    getTimeoutMs?: number
  }>
): ServiceMediaPrivateSourceReader {
  const {
    bucket,
    client,
    now,
    headTimeoutMs = 10_000,
    getTimeoutMs = 45_000,
  } = input
  if (
    !isValidBucketName(bucket) ||
    !Number.isSafeInteger(headTimeoutMs) ||
    headTimeoutMs < 1 ||
    !Number.isSafeInteger(getTimeoutMs) ||
    getTimeoutMs < 1
  ) {
    throw new TypeError("Invalid R2 source reader configuration")
  }
  const runSingleFlight = createSingleFlightRunner()

  async function headObject(
    authority: ExactPrivateSourceAuthority,
    signal: AbortSignal
  ): Promise<
    | { ok: true; etag: string; receipt: PrivateSourceHeadReceipt }
    | { ok: false; failure: ServiceMediaSourceReadFailure }
    | { kind: "CALLER_CANCELLED" }
  > {
    const outcome = await runWithDeadline(
      signal,
      headTimeoutMs,
      (operationSignal) =>
        client.send(
          new HeadObjectCommand({
            Bucket: bucket,
            Key: authority.objectKey,
          }),
          { abortSignal: operationSignal }
        )
    )
    if (outcome.kind === "CALLER_CANCELLED") {
      return { kind: "CALLER_CANCELLED" }
    }
    if (outcome.kind === "TIMEOUT") {
      return {
        ok: false,
        failure: sourceTimeoutFailure(),
      }
    }
    if (outcome.kind === "ERROR") {
      return {
        ok: false,
        failure: sourceTransportFailure(classifySdkError(outcome.error)),
      }
    }

    const response = outcome.value
    if (!responseStatusIs200(response)) {
      return {
        ok: false,
        failure: Object.freeze({
          normalizedFailure: "SOURCE_READ_FAILURE",
          failureClass: "R2_FAILURE",
          failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
          failureCode: "R2_SOURCE_MALFORMED_RESPONSE",
        }),
      }
    }
    const etag = normalizeEtag(
      typeof response.ETag === "string" ? response.ETag : undefined
    )
    if (etag === null) {
      return {
        ok: false,
        failure: Object.freeze({
          normalizedFailure: "SOURCE_READ_FAILURE",
          failureClass: "R2_FAILURE",
          failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
          failureCode: "R2_SOURCE_MALFORMED_RESPONSE",
        }),
      }
    }
    const contentLength = response.ContentLength
    if (!Number.isSafeInteger(contentLength) || (contentLength as number) < 0) {
      return {
        ok: false,
        failure: Object.freeze({
          normalizedFailure: "SOURCE_READ_FAILURE",
          failureClass: "R2_FAILURE",
          failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
          failureCode: "R2_SOURCE_MALFORMED_RESPONSE",
        }),
      }
    }
    if (contentLength !== authority.expectedSizeBytes) {
      return {
        ok: false,
        failure: Object.freeze({
          normalizedFailure: "INTEGRITY_MISMATCH",
          failureClass: "INTEGRITY_MISMATCH",
          failureDisposition: "TERMINAL_SECURITY_FENCE",
          failureCode: "R2_SOURCE_SIZE_MISMATCH",
        }),
      }
    }
    if (typeof response.ContentType !== "string") {
      return {
        ok: false,
        failure: Object.freeze({
          normalizedFailure: "SOURCE_READ_FAILURE",
          failureClass: "R2_FAILURE",
          failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
          failureCode: "R2_SOURCE_MALFORMED_RESPONSE",
        }),
      }
    }
    if (response.ContentType !== authority.expectedContentType) {
      return {
        ok: false,
        failure: Object.freeze({
          normalizedFailure: "INTEGRITY_MISMATCH",
          failureClass: "INTEGRITY_MISMATCH",
          failureDisposition: "TERMINAL_SECURITY_FENCE",
          failureCode: "R2_SOURCE_CONTENT_TYPE_MISMATCH",
        }),
      }
    }
    const metadata = normalizeMetadata(response.Metadata)
    if (metadata === null) {
      return {
        ok: false,
        failure: Object.freeze({
          normalizedFailure: "SOURCE_READ_FAILURE",
          failureClass: "R2_FAILURE",
          failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
          failureCode: "R2_SOURCE_MALFORMED_RESPONSE",
        }),
      }
    }
    if (!metadataMatches(metadata, sourceMetadataExpected(authority))) {
      return {
        ok: false,
        failure: Object.freeze({
          normalizedFailure: "INTEGRITY_MISMATCH",
          failureClass: "INTEGRITY_MISMATCH",
          failureDisposition: "TERMINAL_SECURITY_FENCE",
          failureCode: "R2_SOURCE_METADATA_MISMATCH",
        }),
      }
    }
    return {
      ok: true,
      etag,
      receipt: Object.freeze({
        storageEntityTag: etag,
        exactSizeBytes: contentLength,
        contentType: authority.expectedContentType,
        applicationObjectVersion: authority.applicationObjectVersion,
        declaredSha256: authority.expectedSha256,
      }),
    }
  }

  const sourceIdentityFailure = () =>
    Object.freeze({
      kind: "FAILED" as const,
      failure: Object.freeze({
        normalizedFailure: "INTEGRITY_MISMATCH" as const,
        failureClass: "INTEGRITY_MISMATCH" as const,
        failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
        failureCode: "R2_SOURCE_IDENTITY_MISMATCH" as const,
      }),
    })

  return {
    async headPrivate(authority, signal) {
      if (!validateSourceAuthorityInput(authority)) {
        return sourceIdentityFailure()
      }
      const exactAuthority = Object.freeze({ ...authority })
      return runSingleFlight(
        signal,
        () => Object.freeze({ kind: "CALLER_CANCELLED" as const }),
        async () => {
          const result = await headObject(exactAuthority, signal)
          if ("kind" in result) {
            return Object.freeze({ kind: "CALLER_CANCELLED" as const })
          }
          if (!result.ok) {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: result.failure,
            })
          }
          return Object.freeze({
            kind: "EXACT" as const,
            receipt: result.receipt,
          })
        }
      )
    },

    async readPrivate(authority, signal) {
      if (!validateSourceAuthorityInput(authority)) {
        return sourceIdentityFailure()
      }
      const exactAuthority = Object.freeze({ ...authority })
      return runSingleFlight(
        signal,
        () => Object.freeze({ kind: "CALLER_CANCELLED" as const }),
        async () => {
          const head = await headObject(exactAuthority, signal)
          if ("kind" in head) {
            return Object.freeze({ kind: "CALLER_CANCELLED" as const })
          }
          if (!head.ok) {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: head.failure,
            })
          }

          const headEtag = head.etag
          const outcome = await runWithDeadline(
            signal,
            getTimeoutMs,
            async (operationSignal) => {
              const response = await client.send(
                new GetObjectCommand({
                  Bucket: bucket,
                  Key: exactAuthority.objectKey,
                  IfMatch: ifMatchHeader(headEtag),
                }),
                { abortSignal: operationSignal }
              )

              if (!responseStatusIs200(response)) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "SOURCE_READ_FAILURE" as const,
                    failureClass: "R2_FAILURE" as const,
                    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
                    failureCode: "R2_SOURCE_MALFORMED_RESPONSE" as const,
                  }),
                })
              }

              const getEtag = normalizeEtag(
                typeof response.ETag === "string" ? response.ETag : undefined
              )
              if (getEtag === null) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "SOURCE_READ_FAILURE" as const,
                    failureClass: "R2_FAILURE" as const,
                    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
                    failureCode: "R2_SOURCE_MALFORMED_RESPONSE" as const,
                  }),
                })
              }
              if (getEtag !== headEtag) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "INTEGRITY_MISMATCH" as const,
                    failureClass: "INTEGRITY_MISMATCH" as const,
                    failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                    failureCode: "R2_SOURCE_ETAG_RACE" as const,
                  }),
                })
              }

              if (
                !Number.isSafeInteger(response.ContentLength) ||
                (response.ContentLength as number) < 0
              ) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "SOURCE_READ_FAILURE" as const,
                    failureClass: "R2_FAILURE" as const,
                    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
                    failureCode: "R2_SOURCE_MALFORMED_RESPONSE" as const,
                  }),
                })
              }
              if (response.ContentLength !== exactAuthority.expectedSizeBytes) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "INTEGRITY_MISMATCH" as const,
                    failureClass: "INTEGRITY_MISMATCH" as const,
                    failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                    failureCode: "R2_SOURCE_SIZE_MISMATCH" as const,
                  }),
                })
              }
              if (typeof response.ContentType !== "string") {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "SOURCE_READ_FAILURE" as const,
                    failureClass: "R2_FAILURE" as const,
                    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
                    failureCode: "R2_SOURCE_MALFORMED_RESPONSE" as const,
                  }),
                })
              }
              if (response.ContentType !== exactAuthority.expectedContentType) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "INTEGRITY_MISMATCH" as const,
                    failureClass: "INTEGRITY_MISMATCH" as const,
                    failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                    failureCode: "R2_SOURCE_CONTENT_TYPE_MISMATCH" as const,
                  }),
                })
              }

              const metadata = normalizeMetadata(response.Metadata)
              if (metadata === null) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "SOURCE_READ_FAILURE" as const,
                    failureClass: "R2_FAILURE" as const,
                    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
                    failureCode: "R2_SOURCE_MALFORMED_RESPONSE" as const,
                  }),
                })
              }
              if (
                !metadataMatches(
                  metadata,
                  sourceMetadataExpected(exactAuthority)
                )
              ) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "INTEGRITY_MISMATCH" as const,
                    failureClass: "INTEGRITY_MISMATCH" as const,
                    failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                    failureCode: "R2_SOURCE_METADATA_MISMATCH" as const,
                  }),
                })
              }
              if (!isReadableBody(response.Body)) {
                await cancelBody(response.Body)
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "SOURCE_READ_FAILURE" as const,
                    failureClass: "R2_FAILURE" as const,
                    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
                    failureCode: "R2_SOURCE_MALFORMED_RESPONSE" as const,
                  }),
                })
              }

              const read = await readBoundedStream(
                response.Body,
                exactAuthority.expectedSizeBytes,
                operationSignal
              )
              if (!read.ok) {
                if (read.code === "ABORTED") {
                  return Object.freeze({ kind: "CALLER_CANCELLED" as const })
                }
                if (read.code === "OVERFLOW") {
                  return Object.freeze({
                    kind: "FAILED" as const,
                    failure: Object.freeze({
                      normalizedFailure: "INTEGRITY_MISMATCH" as const,
                      failureClass: "INTEGRITY_MISMATCH" as const,
                      failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                      failureCode: "R2_SOURCE_OVERFLOW" as const,
                    }),
                  })
                }
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "SOURCE_READ_FAILURE" as const,
                    failureClass: "R2_FAILURE" as const,
                    failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
                    failureCode:
                      read.code === "PREMATURE_EOF"
                        ? ("R2_SOURCE_PREMATURE_EOF" as const)
                        : ("R2_SOURCE_BODY_READ_FAILURE" as const),
                  }),
                })
              }

              const sha256 = createHash("sha256")
                .update(read.bytes)
                .digest("hex")
              if (sha256 !== exactAuthority.expectedSha256) {
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "INTEGRITY_MISMATCH" as const,
                    failureClass: "INTEGRITY_MISMATCH" as const,
                    failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                    failureCode: "R2_SOURCE_SHA256_MISMATCH" as const,
                  }),
                })
              }
              const verifiedAt = readVerifiedAt(now)
              if (verifiedAt === null) {
                return Object.freeze({
                  kind: "FAILED" as const,
                  failure: Object.freeze({
                    normalizedFailure: "SOURCE_READ_FAILURE" as const,
                    failureClass: "R2_FAILURE" as const,
                    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
                    failureCode: "R2_SOURCE_CONFIGURATION_FAILURE" as const,
                  }),
                })
              }
              return Object.freeze({
                kind: "VERIFIED" as const,
                source: Object.freeze({
                  authority: exactAuthority,
                  storageEntityTag: headEtag,
                  bytes: Uint8Array.from(read.bytes),
                  recomputedSha256: sha256,
                  recomputedSizeBytes: read.bytes.byteLength,
                  verifiedAt,
                }),
              })
            }
          )

          if (outcome.kind === "CALLER_CANCELLED") {
            return Object.freeze({ kind: "CALLER_CANCELLED" as const })
          }
          if (outcome.kind === "TIMEOUT") {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: sourceTimeoutFailure(),
            })
          }
          if (outcome.kind === "ERROR") {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: sourceTransportFailure(classifySdkError(outcome.error)),
            })
          }
          return outcome.value
        }
      )
    },
  }
}

type InternalR2VerificationResult =
  | Readonly<{
      kind: "VERIFIED"
      observation: VerifiedR2DerivativeObservationV1
    }>
  | Readonly<{ kind: "ABSENT" }>
  | Readonly<{ kind: "FAILED"; failure: ServiceMediaR2VerificationFailure }>
  | Readonly<{ kind: "CALLER_CANCELLED" }>

type DerivativeFactResult =
  | Readonly<{ ok: true; etag: string }>
  | Readonly<{ ok: false; failure: ServiceMediaR2VerificationFailure }>

function validateDerivativeResponseFacts(
  response: Record<string, unknown>,
  identity: ExactR2DerivativeIdentity,
  expectedEtag?: string
): DerivativeFactResult {
  if (!responseStatusIs200(response)) {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_MALFORMED_RESPONSE",
      }),
    }
  }
  const etag = normalizeEtag(
    typeof response.ETag === "string" ? response.ETag : undefined
  )
  if (etag === null) {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_MALFORMED_ETAG",
      }),
    }
  }
  if (expectedEtag !== undefined && etag !== expectedEtag) {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode: "R2_DERIVATIVE_ETAG_RACE",
      }),
    }
  }
  if (
    !Number.isSafeInteger(response.ContentLength) ||
    (response.ContentLength as number) < 0
  ) {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_MALFORMED_RESPONSE",
      }),
    }
  }
  if (response.ContentLength !== identity.expectedSizeBytes) {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode: "R2_DERIVATIVE_SIZE_MISMATCH",
      }),
    }
  }
  if (typeof response.ContentType !== "string") {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_MALFORMED_RESPONSE",
      }),
    }
  }
  if (response.ContentType !== identity.expectedContentType) {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode: "R2_DERIVATIVE_CONTENT_TYPE_MISMATCH",
      }),
    }
  }
  const metadata = normalizeMetadata(response.Metadata)
  if (metadata === null) {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_VERIFY_MALFORMED_RESPONSE",
      }),
    }
  }
  if (!metadataMatches(metadata, derivativeMetadataExpected(identity))) {
    return {
      ok: false,
      failure: Object.freeze({
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode: "R2_DERIVATIVE_METADATA_MISMATCH",
      }),
    }
  }
  return { ok: true, etag }
}

function writeTransportFailure(
  category: S3ErrorCategory
): ServiceMediaR2WriteFailure {
  switch (category) {
    case "AUTH_FAILURE":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_WRITE_AUTH_FAILURE",
      })
    case "NO_SUCH_BUCKET":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_WRITE_NO_SUCH_BUCKET",
      })
    case "TLS_CONFIGURATION_FAILURE":
    case "CONFIGURATION_FAILURE":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_WRITE_CONFIGURATION_FAILURE",
      })
    case "MISSING_CONTENT_LENGTH":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_WRITE_MISSING_CONTENT_LENGTH",
      })
    case "INVALID_DIGEST":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_WRITE_INVALID_DIGEST",
      })
    case "BAD_DIGEST":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_WRITE_BAD_DIGEST",
      })
    case "TIMEOUT":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_WRITE_TIMEOUT",
      })
    case "RATE_LIMITED":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_WRITE_RATE_LIMITED",
      })
    case "INTERNAL_FAILURE":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_WRITE_INTERNAL_FAILURE",
      })
    case "INCOMPLETE_BODY":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_WRITE_INCOMPLETE_BODY",
      })
    case "CLIENT_DISCONNECT":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_WRITE_CLIENT_DISCONNECT",
      })
    case "NETWORK_UNAVAILABLE":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_WRITE_NETWORK_UNAVAILABLE",
      })
    case "PRECONDITION":
    case "CONFLICT":
    case "NO_SUCH_KEY":
      return Object.freeze({
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "R2_WRITE_MALFORMED_RESPONSE",
      })
  }
}

function isCompleteImmutableConflict(
  failure: ServiceMediaR2VerificationFailure
): boolean {
  return (
    failure.failureCode === "R2_DERIVATIVE_SIZE_MISMATCH" ||
    failure.failureCode === "R2_DERIVATIVE_CONTENT_TYPE_MISMATCH" ||
    failure.failureCode === "R2_DERIVATIVE_METADATA_MISMATCH" ||
    failure.failureCode === "R2_DERIVATIVE_OVERFLOW" ||
    failure.failureCode === "R2_DERIVATIVE_SHA256_MISMATCH"
  )
}

export function createServiceMediaR2DerivativeStore(
  input: Readonly<{
    bucket: string
    client: S3ClientLike
    hmacSecretBase64Url: string
    now: () => Date
    headTimeoutMs?: number
    getPutTimeoutMs?: number
  }>
): ServiceMediaImmutableDerivativeStore {
  const {
    bucket,
    client,
    hmacSecretBase64Url,
    now,
    headTimeoutMs = 10_000,
    getPutTimeoutMs = 45_000,
  } = input
  if (
    !isValidBucketName(bucket) ||
    !Number.isSafeInteger(headTimeoutMs) ||
    headTimeoutMs < 1 ||
    !Number.isSafeInteger(getPutTimeoutMs) ||
    getPutTimeoutMs < 1
  ) {
    throw new TypeError("Invalid R2 derivative store configuration")
  }
  try {
    buildServiceMediaR2DerivativeObjectKey({
      objectIdentityDigest: "0".repeat(64),
      hmacSecretBase64Url,
    })
  } catch {
    throw new TypeError("Invalid R2 derivative store configuration")
  }
  const runSingleFlight = createSingleFlightRunner()

  async function verifyObservation(
    identity: ExactR2DerivativeIdentity,
    signal: AbortSignal
  ): Promise<InternalR2VerificationResult> {
    if (isCallerCancelled(signal)) {
      return Object.freeze({ kind: "CALLER_CANCELLED" })
    }
    const validated = validateAndRecomputeR2DerivativeIdentity(
      identity,
      hmacSecretBase64Url
    )
    if (!validated) {
      return Object.freeze({
        kind: "FAILED",
        failure: Object.freeze({
          failureClass: "INTEGRITY_MISMATCH",
          failureDisposition: "TERMINAL_SECURITY_FENCE",
          failureCode: "R2_DERIVATIVE_IDENTITY_MISMATCH",
        }),
      })
    }

    const initialHead = await runWithDeadline(
      signal,
      headTimeoutMs,
      (operationSignal) =>
        client.send(
          new HeadObjectCommand({ Bucket: bucket, Key: validated.objectKey }),
          { abortSignal: operationSignal }
        )
    )
    if (initialHead.kind === "CALLER_CANCELLED") {
      return Object.freeze({ kind: "CALLER_CANCELLED" })
    }
    if (initialHead.kind === "TIMEOUT") {
      return Object.freeze({
        kind: "FAILED",
        failure: verificationTimeoutFailure(),
      })
    }
    if (initialHead.kind === "ERROR") {
      const category = classifySdkError(initialHead.error)
      if (category === "NO_SUCH_KEY") {
        return Object.freeze({ kind: "ABSENT" })
      }
      return Object.freeze({
        kind: "FAILED",
        failure: verificationTransportFailure(category, "INITIAL_HEAD"),
      })
    }
    const initialFacts = validateDerivativeResponseFacts(
      initialHead.value,
      validated
    )
    if (!initialFacts.ok) {
      return Object.freeze({ kind: "FAILED", failure: initialFacts.failure })
    }
    const observedEtag = initialFacts.etag

    const getOutcome = await runWithDeadline(
      signal,
      getPutTimeoutMs,
      async (operationSignal) => {
        const response = await client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: validated.objectKey,
            IfMatch: ifMatchHeader(observedEtag),
          }),
          { abortSignal: operationSignal }
        )
        const facts = validateDerivativeResponseFacts(
          response,
          validated,
          observedEtag
        )
        if (!facts.ok) {
          await cancelBody(response.Body)
          return Object.freeze({
            kind: "FAILED" as const,
            failure: facts.failure,
          })
        }
        if (!isReadableBody(response.Body)) {
          await cancelBody(response.Body)
          return Object.freeze({
            kind: "FAILED" as const,
            failure: Object.freeze({
              failureClass: "R2_FAILURE" as const,
              failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
              failureCode: "R2_VERIFY_MALFORMED_RESPONSE" as const,
            }),
          })
        }
        const read = await readBoundedStream(
          response.Body,
          validated.expectedSizeBytes,
          operationSignal
        )
        if (!read.ok) {
          if (read.code === "ABORTED") {
            return Object.freeze({ kind: "CALLER_CANCELLED" as const })
          }
          if (read.code === "OVERFLOW") {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: Object.freeze({
                failureClass: "INTEGRITY_MISMATCH" as const,
                failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                failureCode: "R2_DERIVATIVE_OVERFLOW" as const,
              }),
            })
          }
          return Object.freeze({
            kind: "FAILED" as const,
            failure: Object.freeze({
              failureClass: "R2_FAILURE" as const,
              failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
              failureCode:
                read.code === "PREMATURE_EOF"
                  ? ("R2_VERIFY_PREMATURE_EOF" as const)
                  : ("R2_VERIFY_BODY_READ_FAILURE" as const),
            }),
          })
        }
        const sha256 = createHash("sha256").update(read.bytes).digest("hex")
        if (sha256 !== validated.expectedSha256) {
          return Object.freeze({
            kind: "FAILED" as const,
            failure: Object.freeze({
              failureClass: "INTEGRITY_MISMATCH" as const,
              failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
              failureCode: "R2_DERIVATIVE_SHA256_MISMATCH" as const,
            }),
          })
        }
        return Object.freeze({
          kind: "EXACT_BYTES" as const,
          sha256,
          sizeBytes: read.bytes.byteLength,
        })
      }
    )
    if (getOutcome.kind === "CALLER_CANCELLED") {
      return Object.freeze({ kind: "CALLER_CANCELLED" })
    }
    if (getOutcome.kind === "TIMEOUT") {
      return Object.freeze({
        kind: "FAILED",
        failure: verificationTimeoutFailure(),
      })
    }
    if (getOutcome.kind === "ERROR") {
      return Object.freeze({
        kind: "FAILED",
        failure: verificationTransportFailure(
          classifySdkError(getOutcome.error),
          "GET"
        ),
      })
    }
    if (getOutcome.value.kind === "CALLER_CANCELLED") {
      return Object.freeze({ kind: "CALLER_CANCELLED" })
    }
    if (getOutcome.value.kind === "FAILED") {
      return getOutcome.value
    }

    const finalHead = await runWithDeadline(
      signal,
      headTimeoutMs,
      (operationSignal) =>
        client.send(
          new HeadObjectCommand({
            Bucket: bucket,
            Key: validated.objectKey,
            IfMatch: ifMatchHeader(observedEtag),
          }),
          { abortSignal: operationSignal }
        )
    )
    if (finalHead.kind === "CALLER_CANCELLED") {
      return Object.freeze({ kind: "CALLER_CANCELLED" })
    }
    if (finalHead.kind === "TIMEOUT") {
      return Object.freeze({
        kind: "FAILED",
        failure: verificationTimeoutFailure(),
      })
    }
    if (finalHead.kind === "ERROR") {
      return Object.freeze({
        kind: "FAILED",
        failure: verificationTransportFailure(
          classifySdkError(finalHead.error),
          "FINAL_HEAD"
        ),
      })
    }
    const finalFacts = validateDerivativeResponseFacts(
      finalHead.value,
      validated,
      observedEtag
    )
    if (!finalFacts.ok) {
      return Object.freeze({ kind: "FAILED", failure: finalFacts.failure })
    }
    const verifiedAt = readVerifiedAt(now)
    if (verifiedAt === null) {
      return Object.freeze({
        kind: "FAILED",
        failure: Object.freeze({
          failureClass: "R2_FAILURE",
          failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
          failureCode: "R2_VERIFY_CONFIGURATION_FAILURE",
        }),
      })
    }
    return Object.freeze({
      kind: "VERIFIED",
      observation: Object.freeze({
        identity: validated,
        storageEntityTag: observedEtag,
        recomputedSizeBytes: getOutcome.value.sizeBytes,
        recomputedSha256: getOutcome.value.sha256,
        postWriteReadVerified: true,
        proofMethod: "HEAD_IFMATCH_FULL_GET_FINAL_HEAD_V1",
        verifiedAt,
      }),
    })
  }

  const store: ServiceMediaImmutableDerivativeStore = {
    async verifyImmutable(identity, signal) {
      return runSingleFlight(
        signal,
        () => Object.freeze({ kind: "CALLER_CANCELLED" as const }),
        () => verifyObservation(identity, signal)
      )
    },

    async putImmutable(putInput, signal) {
      if (!isPlainExactRecord(putInput, DERIVATIVE_PUT_INPUT_KEYS)) {
        return Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureClass: "INTEGRITY_MISMATCH",
            failureDisposition: "TERMINAL_SECURITY_FENCE",
            failureCode: "R2_WRITE_INPUT_IDENTITY_MISMATCH",
          }),
        })
      }
      const validated = validateAndRecomputeR2DerivativeIdentity(
        putInput.identity,
        hmacSecretBase64Url
      )
      if (!validated) {
        return Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureClass: "INTEGRITY_MISMATCH",
            failureDisposition: "TERMINAL_SECURITY_FENCE",
            failureCode: "R2_WRITE_INPUT_IDENTITY_MISMATCH",
          }),
        })
      }
      if (!nodeUtilTypes.isUint8Array(putInput.bytes)) {
        return Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureClass: "INTEGRITY_MISMATCH",
            failureDisposition: "TERMINAL_SECURITY_FENCE",
            failureCode: "R2_WRITE_INPUT_SIZE_MISMATCH",
          }),
        })
      }
      const bytes = Uint8Array.from(putInput.bytes)
      if (bytes.byteLength !== validated.expectedSizeBytes) {
        return Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureClass: "INTEGRITY_MISMATCH",
            failureDisposition: "TERMINAL_SECURITY_FENCE",
            failureCode: "R2_WRITE_INPUT_SIZE_MISMATCH",
          }),
        })
      }
      const sha256 = createHash("sha256").update(bytes).digest("hex")
      if (sha256 !== validated.expectedSha256) {
        return Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureClass: "INTEGRITY_MISMATCH",
            failureDisposition: "TERMINAL_SECURITY_FENCE",
            failureCode: "R2_WRITE_INPUT_SHA256_MISMATCH",
          }),
        })
      }
      const contentMd5Base64 = putInput.contentMd5Base64
      const md5 = createHash("md5").update(bytes).digest("base64")
      if (typeof contentMd5Base64 !== "string" || md5 !== contentMd5Base64) {
        return Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureClass: "INTEGRITY_MISMATCH",
            failureDisposition: "TERMINAL_SECURITY_FENCE",
            failureCode: "R2_WRITE_INPUT_MD5_MISMATCH",
          }),
        })
      }

      return runSingleFlight(
        signal,
        () => Object.freeze({ kind: "CALLER_CANCELLED" as const }),
        async () => {
          let putState: "CREATED" | "PRECONDITION" | "AMBIGUOUS" = "CREATED"
          const putOutcome = await runWithDeadline(
            signal,
            getPutTimeoutMs,
            (operationSignal) =>
              client.send(
                new PutObjectCommand({
                  Bucket: bucket,
                  Key: validated.objectKey,
                  Body: bytes,
                  ContentLength: validated.expectedSizeBytes,
                  ContentType: validated.expectedContentType,
                  ContentMD5: contentMd5Base64,
                  IfNoneMatch: "*",
                  Metadata: derivativeMetadataExpected(validated),
                }),
                { abortSignal: operationSignal }
              )
          )
          if (putOutcome.kind === "CALLER_CANCELLED") {
            return Object.freeze({ kind: "CALLER_CANCELLED" as const })
          }
          if (putOutcome.kind === "TIMEOUT") {
            putState = "AMBIGUOUS"
          } else if (putOutcome.kind === "ERROR") {
            const category = classifySdkError(putOutcome.error)
            if (category === "PRECONDITION") {
              putState = "PRECONDITION"
            } else if (
              category === "CONFLICT" ||
              category === "TIMEOUT" ||
              category === "RATE_LIMITED" ||
              category === "INTERNAL_FAILURE" ||
              category === "INCOMPLETE_BODY" ||
              category === "CLIENT_DISCONNECT" ||
              category === "NETWORK_UNAVAILABLE"
            ) {
              putState = "AMBIGUOUS"
            } else {
              return Object.freeze({
                kind: "FAILED" as const,
                failure: writeTransportFailure(category),
              })
            }
          } else if (!responseStatusIs200(putOutcome.value)) {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: Object.freeze({
                failureClass: "R2_FAILURE" as const,
                failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
                failureCode: "R2_WRITE_MALFORMED_RESPONSE" as const,
              }),
            })
          }

          const verified = await verifyObservation(validated, signal)
          if (verified.kind === "CALLER_CANCELLED") {
            return Object.freeze({ kind: "CALLER_CANCELLED" as const })
          }
          if (verified.kind === "VERIFIED") {
            return Object.freeze({
              kind: "VERIFIED" as const,
              outcome:
                putState === "PRECONDITION"
                  ? ("EXISTING_EXACT_PROVEN" as const)
                  : putState === "AMBIGUOUS"
                    ? ("AMBIGUOUS_WRITE_RECONCILED_EXACT" as const)
                    : ("CREATED_PROVEN" as const),
              receipt: Object.freeze({
                ...verified.observation,
                conditionalCreate: true as const,
              }),
            })
          }
          if (verified.kind === "ABSENT") {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: Object.freeze({
                failureClass: "R2_FAILURE" as const,
                failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
                failureCode: "R2_WRITE_NOT_OBSERVED" as const,
              }),
            })
          }
          if (
            putState === "PRECONDITION" &&
            isCompleteImmutableConflict(verified.failure)
          ) {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: Object.freeze({
                failureClass: "INTEGRITY_MISMATCH" as const,
                failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                failureCode: "R2_IMMUTABLE_CONFLICT" as const,
              }),
            })
          }
          if (verified.failure.failureDisposition !== "RETRYABLE_TO_MAX_FIVE") {
            return Object.freeze({
              kind: "FAILED" as const,
              failure: verified.failure,
            })
          }
          return Object.freeze({
            kind: "FAILED" as const,
            failure: Object.freeze({
              failureClass: "R2_FAILURE" as const,
              failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
              failureCode: "R2_WRITE_INDETERMINATE" as const,
            }),
          })
        }
      )
    },

    async putAuthorizedDerivative(input, signal) {
      const prepared = prepareAuthorizedDerivativeWrite(
        input,
        hmacSecretBase64Url
      )
      if (!prepared) {
        return Object.freeze({
          kind: "FAILED" as const,
          failure: Object.freeze({
            failureClass: "INTEGRITY_MISMATCH" as const,
            failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
            failureCode: "R2_WRITE_INPUT_IDENTITY_MISMATCH" as const,
          }),
        })
      }
      const result = await store.putImmutable(prepared, signal)
      if (result.kind !== "VERIFIED") return result
      const authority = buildAuthorizedTargetFromReceipt(
        result.receipt,
        hmacSecretBase64Url
      )
      if (!authority) {
        return Object.freeze({
          kind: "FAILED" as const,
          failure: Object.freeze({
            failureClass: "INTEGRITY_MISMATCH" as const,
            failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
            failureCode: "R2_DERIVATIVE_IDENTITY_MISMATCH" as const,
          }),
        })
      }
      return Object.freeze({
        kind: "PROVEN" as const,
        authority,
        reconciliationOutcome: result.outcome,
      })
    },

    reauthorizePersistedTarget(source, decoderFingerprintDigest, slot, target) {
      const authority = reauthorizeTargetLocally(
        source,
        decoderFingerprintDigest,
        slot,
        target,
        hmacSecretBase64Url
      )
      return authority
        ? Object.freeze({ kind: "AUTHORIZED" as const, authority })
        : Object.freeze({
            kind: "FAILED" as const,
            failure: localDerivativeAuthorityFailure(),
          })
    },
  }
  return Object.freeze(store)
}

type R2FactoryCommon = Readonly<{
  endpoint: string
  connectTimeoutMs: number
  socketTimeoutMs: number
  headTimeoutMs: number
  getPutTimeoutMs: number
  maximumAttempts: number
  maximumConcurrency: number
  requestChecksumCalculation: "WHEN_REQUIRED"
  responseChecksumValidation: "WHEN_REQUIRED"
}>

function resolveR2FactoryCommon(
  config: ServiceMediaGovernanceRuntimeConfig
): R2FactoryCommon | null {
  try {
    if (
      !config.r2AccountId ||
      !config.r2Jurisdiction ||
      !config.r2Endpoint ||
      !Number.isSafeInteger(config.r2ConnectTimeoutMs) ||
      config.r2ConnectTimeoutMs < 1 ||
      !Number.isSafeInteger(config.r2SocketIdleTimeoutMs) ||
      config.r2SocketIdleTimeoutMs < 1 ||
      !Number.isSafeInteger(config.r2HeadTotalTimeoutMs) ||
      config.r2HeadTotalTimeoutMs < 1 ||
      !Number.isSafeInteger(config.r2GetPutTotalTimeoutMs) ||
      config.r2GetPutTotalTimeoutMs < 1 ||
      config.r2SdkMaximumAttempts !== 1 ||
      config.r2MaximumConcurrency !== 1 ||
      config.r2RequestChecksumCalculation !== "WHEN_REQUIRED" ||
      config.r2ResponseChecksumValidation !== "WHEN_REQUIRED"
    ) {
      return null
    }
    const accountId = openServerOnlyTokenValue(config.r2AccountId)
    const endpoint = deriveCanonicalR2Origin(accountId, config.r2Jurisdiction)
    if (
      config.r2Endpoint.kind !== "derived-r2-origin" ||
      config.r2Endpoint.origin !== endpoint
    ) {
      return null
    }
    return Object.freeze({
      endpoint,
      connectTimeoutMs: config.r2ConnectTimeoutMs,
      socketTimeoutMs: config.r2SocketIdleTimeoutMs,
      headTimeoutMs: config.r2HeadTotalTimeoutMs,
      getPutTimeoutMs: config.r2GetPutTotalTimeoutMs,
      maximumAttempts: config.r2SdkMaximumAttempts,
      maximumConcurrency: config.r2MaximumConcurrency,
      requestChecksumCalculation: config.r2RequestChecksumCalculation,
      responseChecksumValidation: config.r2ResponseChecksumValidation,
    })
  } catch {
    return null
  }
}

function createConfiguredR2Client(
  common: R2FactoryCommon,
  credentials: Readonly<{ accessKeyId: string; secretAccessKey: string }>
): S3ClientLike {
  const client = new S3Client({
    endpoint: common.endpoint,
    region: "auto",
    credentials,
    forcePathStyle: true,
    followRegionRedirects: false,
    maxAttempts: common.maximumAttempts,
    requestChecksumCalculation: common.requestChecksumCalculation,
    responseChecksumValidation: common.responseChecksumValidation,
    requestHandler: {
      connectionTimeout: common.connectTimeoutMs,
      socketTimeout: common.socketTimeoutMs,
      requestTimeout: common.getPutTimeoutMs,
      throwOnRequestTimeout: true,
      httpsAgent: {
        keepAlive: true,
        maxSockets: common.maximumConcurrency,
      },
    },
  })
  return Object.freeze({
    async send(command, options) {
      return (await client.send(
        command as never,
        options
      )) as unknown as Record<string, unknown>
    },
  })
}

type R2AdapterPair = Readonly<{
  sourceReader: ServiceMediaPrivateSourceReader
  derivativeStore: ServiceMediaImmutableDerivativeStore
}>

type InjectableR2Clients = Readonly<{
  sourceClient: S3ClientLike
  derivativeClient: S3ClientLike
}>

export function createServiceMediaR2AdaptersFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  now: () => Date
): R2AdapterPair | null
export function createServiceMediaR2AdaptersFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  clients: InjectableR2Clients,
  now: () => Date
): R2AdapterPair | null
export function createServiceMediaR2AdaptersFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  clientsOrNow: InjectableR2Clients | (() => Date),
  providedNow?: () => Date
): R2AdapterPair | null {
  const common = resolveR2FactoryCommon(config)
  if (
    !common ||
    !config.r2SourceBucket ||
    !config.r2DerivativeBucket ||
    !config.r2SourceReadCredential ||
    !config.r2DerivativeWriteCredential ||
    !config.derivativeObjectKeyHmacCredential
  ) {
    return null
  }
  try {
    const sourceBucket = openServerOnlyTokenValue(config.r2SourceBucket)
    const derivativeBucket = openServerOnlyTokenValue(config.r2DerivativeBucket)
    if (
      !isValidBucketName(sourceBucket) ||
      !isValidBucketName(derivativeBucket) ||
      sourceBucket === derivativeBucket
    ) {
      return null
    }
    const now = typeof clientsOrNow === "function" ? clientsOrNow : providedNow
    if (typeof now !== "function") return null
    const clients =
      typeof clientsOrNow === "function"
        ? Object.freeze({
            sourceClient: createConfiguredR2Client(
              common,
              openR2ReadCredential(config.r2SourceReadCredential)
            ),
            derivativeClient: createConfiguredR2Client(
              common,
              openR2DerivativeWriteCredential(
                config.r2DerivativeWriteCredential
              )
            ),
          })
        : clientsOrNow
    return Object.freeze({
      sourceReader: createServiceMediaR2SourceReader({
        bucket: sourceBucket,
        client: clients.sourceClient,
        now,
        headTimeoutMs: common.headTimeoutMs,
        getTimeoutMs: common.getPutTimeoutMs,
      }),
      derivativeStore: createServiceMediaR2DerivativeStore({
        bucket: derivativeBucket,
        client: clients.derivativeClient,
        hmacSecretBase64Url: openDerivativeObjectKeyHmacCredential(
          config.derivativeObjectKeyHmacCredential
        ),
        now,
        headTimeoutMs: common.headTimeoutMs,
        getPutTimeoutMs: common.getPutTimeoutMs,
      }),
    })
  } catch {
    return null
  }
}

export function createServiceMediaR2SourceReaderFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  now: () => Date
): ServiceMediaPrivateSourceReader | null
export function createServiceMediaR2SourceReaderFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  client: S3ClientLike,
  now: () => Date
): ServiceMediaPrivateSourceReader | null
export function createServiceMediaR2SourceReaderFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  clientOrNow: S3ClientLike | (() => Date),
  providedNow?: () => Date
): ServiceMediaPrivateSourceReader | null {
  const common = resolveR2FactoryCommon(config)
  if (!common || !config.r2SourceBucket || !config.r2SourceReadCredential) {
    return null
  }
  try {
    const bucket = openServerOnlyTokenValue(config.r2SourceBucket)
    if (!isValidBucketName(bucket)) return null
    const now = typeof clientOrNow === "function" ? clientOrNow : providedNow
    if (typeof now !== "function") return null
    const client =
      typeof clientOrNow === "function"
        ? createConfiguredR2Client(
            common,
            openR2ReadCredential(config.r2SourceReadCredential)
          )
        : clientOrNow
    return createServiceMediaR2SourceReader({
      bucket,
      client,
      now,
      headTimeoutMs: common.headTimeoutMs,
      getTimeoutMs: common.getPutTimeoutMs,
    })
  } catch {
    return null
  }
}

export function createServiceMediaR2DerivativeStoreFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  now: () => Date
): ServiceMediaImmutableDerivativeStore | null
export function createServiceMediaR2DerivativeStoreFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  client: S3ClientLike,
  now: () => Date
): ServiceMediaImmutableDerivativeStore | null
export function createServiceMediaR2DerivativeStoreFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  clientOrNow: S3ClientLike | (() => Date),
  providedNow?: () => Date
): ServiceMediaImmutableDerivativeStore | null {
  const common = resolveR2FactoryCommon(config)
  if (
    !common ||
    !config.r2DerivativeBucket ||
    !config.r2DerivativeWriteCredential ||
    !config.derivativeObjectKeyHmacCredential
  ) {
    return null
  }
  try {
    const bucket = openServerOnlyTokenValue(config.r2DerivativeBucket)
    if (!isValidBucketName(bucket)) return null
    const now = typeof clientOrNow === "function" ? clientOrNow : providedNow
    if (typeof now !== "function") return null
    const client =
      typeof clientOrNow === "function"
        ? createConfiguredR2Client(
            common,
            openR2DerivativeWriteCredential(config.r2DerivativeWriteCredential)
          )
        : clientOrNow
    return createServiceMediaR2DerivativeStore({
      bucket,
      client,
      hmacSecretBase64Url: openDerivativeObjectKeyHmacCredential(
        config.derivativeObjectKeyHmacCredential
      ),
      now,
      headTimeoutMs: common.headTimeoutMs,
      getPutTimeoutMs: common.getPutTimeoutMs,
    })
  } catch {
    return null
  }
}

export function buildDerivativeContentMd5Base64(bytes: Uint8Array): string {
  return createHash("md5").update(bytes).digest("base64")
}

export function buildDerivativeApplicationObjectVersion(
  sha256: string
): string {
  return buildServiceMediaDerivativeObjectVersion(sha256)
}
