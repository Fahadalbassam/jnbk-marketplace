import "server-only"

import { createHash } from "node:crypto"
import { types as nodeUtilTypes } from "node:util"

import {
  CLOUDMERSIVE_MAX_RESPONSE_BYTES,
  CLOUDMERSIVE_REQUEST_TIMEOUT_MS,
  CLOUDMERSIVE_VIRUS_ORIGIN,
  CLOUDMERSIVE_VIRUS_SCAN_PATH,
  openCloudmersiveMalwareCredential,
  SERVICE_MEDIA_SOURCE_MAX_BYTES,
  type SecretHandle,
  type ServiceMediaGovernanceRuntimeConfig,
} from "@/lib/config/service-media-governance-runtime"
import {
  canonicalDigest,
  isSha256Digest,
  UPLOAD_DIGEST_DOMAINS,
} from "@/lib/uploads/canonical"
import {
  P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY,
  type NormalizedMalwareEvidenceV1,
  type UploadGovernanceFailureClass,
  type UploadGovernanceFailureDisposition,
} from "@/lib/uploads/governance-work"
import { isServerGeneratedUploadObjectKey } from "@/lib/uploads/object-key"
import type { VerifiedPrivateSourceBytesV1 } from "@/lib/uploads/storage/r2-service-media"

export const CLOUDMERSIVE_VIRUS_SCAN_URL =
  `${CLOUDMERSIVE_VIRUS_ORIGIN}${CLOUDMERSIVE_VIRUS_SCAN_PATH}` as const

export type CloudmersiveVirusFetch = (
  url: typeof CLOUDMERSIVE_VIRUS_SCAN_URL,
  init: Readonly<{
    method: "POST"
    headers: Headers
    body: FormData
    redirect: "error"
    signal: AbortSignal
  }>
) => Promise<Pick<Response, "status" | "headers" | "body">>

type CloudmersiveMalwareObservation = Readonly<
  | { kind: "CLEAN"; detectionCount: 0 }
  | { kind: "INFECTED"; detectionCount: number }
  | {
      kind: "FAILED"
      failure:
        | "DEPENDENCY_UNAVAILABLE"
        | "TLS_ORIGIN_REJECTED"
        | "SIZE_OR_PLAN_REJECTED"
        | "ENDPOINT_OR_REQUEST_REJECTED"
        | "TIMEOUT"
        | "HTTP_TIMEOUT"
        | "RATE_LIMITED"
        | "MALFORMED_RESPONSE"
        | "UNDOCUMENTED_SUCCESS_STATUS"
        | "AUTH_FAILURE"
        | "PROVIDER_INTERNAL_FAILURE"
    }
>

type CloudmersiveMalwareFailureKind =
  | "DEPENDENCY_UNAVAILABLE"
  | "TLS_ORIGIN_REJECTED"
  | "SIZE_OR_PLAN_REJECTED"
  | "ENDPOINT_OR_REQUEST_REJECTED"
  | "TIMEOUT"
  | "HTTP_TIMEOUT"
  | "RATE_LIMITED"
  | "MALFORMED_RESPONSE"
  | "UNDOCUMENTED_SUCCESS_STATUS"
  | "AUTH_FAILURE"
  | "PROVIDER_INTERNAL_FAILURE"

function mapCloudmersiveMalwareFailure(
  failure: CloudmersiveMalwareFailureKind
): Readonly<{
  failureClass: UploadGovernanceFailureClass
  failureDisposition: UploadGovernanceFailureDisposition
  failureCode: string
}> {
  switch (failure) {
    case "TIMEOUT":
      return Object.freeze({
        failureClass: "PROVIDER_TIMEOUT",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_TIMEOUT",
      })
    case "HTTP_TIMEOUT":
      return Object.freeze({
        failureClass: "PROVIDER_TIMEOUT",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_HTTP_TIMEOUT",
      })
    case "RATE_LIMITED":
      return Object.freeze({
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_RATE_LIMITED",
      })
    case "PROVIDER_INTERNAL_FAILURE":
      return Object.freeze({
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_INTERNAL_FAILURE",
      })
    case "MALFORMED_RESPONSE":
      return Object.freeze({
        failureClass: "MALFORMED_PROVIDER_RESPONSE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_MALFORMED_RESPONSE",
      })
    case "UNDOCUMENTED_SUCCESS_STATUS":
      return Object.freeze({
        failureClass: "MALFORMED_PROVIDER_RESPONSE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_UNDOCUMENTED_SUCCESS_STATUS",
      })
    case "AUTH_FAILURE":
      return Object.freeze({
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "CLOUDMERSIVE_AUTH_FAILURE",
      })
    case "TLS_ORIGIN_REJECTED":
      return Object.freeze({
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "CLOUDMERSIVE_TLS_ORIGIN_REJECTED",
      })
    case "SIZE_OR_PLAN_REJECTED":
      return Object.freeze({
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "CLOUDMERSIVE_SIZE_OR_PLAN_REJECTED",
      })
    case "ENDPOINT_OR_REQUEST_REJECTED":
      return Object.freeze({
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED",
      })
    case "DEPENDENCY_UNAVAILABLE":
      return Object.freeze({
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "CLOUDMERSIVE_NETWORK_UNAVAILABLE",
      })
    default:
      return Object.freeze({
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED",
      })
  }
}

function mapCloudmersiveMalwareObservationToEvidence(
  input: Readonly<{
    observation: CloudmersiveMalwareObservation
    source: VerifiedPrivateSourceBytesV1
    lineage: MalwareEvidenceLineageV1
    observedAt: Date
  }>
): NormalizedMalwareEvidenceV1 {
  const registry = P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY
  const baseFacts = Object.freeze({
    schemaVersion: 1 as const,
    decisionType: "MALWARE_SCAN" as const,
    authorityClass: registry.authorityClass,
    providerCode: registry.providerCode,
    providerContractVersion: registry.providerContractVersion,
    endpointCode: registry.endpointCode,
    scanPolicyId: registry.scanPolicyId,
    scanPolicyVersion: registry.scanPolicyVersion,
    scanPolicyDigest: input.lineage.scanPolicyDigest,
    sourceManifestDigest: input.source.authority.sourceManifestDigest,
    sourceObjectVersion: input.source.authority.applicationObjectVersion,
    sourceSha256: input.source.recomputedSha256,
    sourceSizeBytes: input.source.recomputedSizeBytes,
    attemptId: input.lineage.attemptId,
    leaseId: input.lineage.leaseId,
    leaseOwnerId: input.lineage.leaseOwnerId,
    claimReceiptDigest: input.lineage.claimReceiptDigest,
    rootVersionAtClaim: input.lineage.rootVersionAtClaim,
    governanceEpochAtClaim: input.lineage.governanceEpochAtClaim,
    observedAt: new Date(input.observedAt.getTime()),
  })
  if (input.observation.kind === "CLEAN") {
    const facts = Object.freeze({
      ...baseFacts,
      result: "SAFE" as const,
      detectionCount: 0,
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
    })
    return Object.freeze({
      ...facts,
      evidenceDigest: canonicalDigest(
        UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE,
        1,
        {
          kind: "MALWARE_RESULT",
          evidence: { ...facts, observedAt: facts.observedAt.toISOString() },
        }
      ),
    })
  }
  if (input.observation.kind === "INFECTED") {
    const facts = Object.freeze({
      ...baseFacts,
      result: "MALWARE_DETECTED" as const,
      detectionCount: input.observation.detectionCount,
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
    })
    return Object.freeze({
      ...facts,
      evidenceDigest: canonicalDigest(
        UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE,
        1,
        {
          kind: "MALWARE_RESULT",
          evidence: { ...facts, observedAt: facts.observedAt.toISOString() },
        }
      ),
    })
  }
  const failureMapping = mapCloudmersiveMalwareFailure(
    input.observation.failure
  )
  const facts = Object.freeze({
    ...baseFacts,
    result: "ERROR" as const,
    detectionCount: null,
    failureClass: failureMapping.failureClass,
    failureDisposition: failureMapping.failureDisposition,
    failureCode: failureMapping.failureCode,
  })
  return Object.freeze({
    ...facts,
    evidenceDigest: canonicalDigest(
      UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE,
      1,
      {
        kind: "MALWARE_RESULT",
        evidence: { ...facts, observedAt: facts.observedAt.toISOString() },
      }
    ),
  })
}

export type MalwareEvidenceLineageV1 = Readonly<{
  attemptId: string
  leaseId: string
  leaseOwnerId: string
  claimReceiptDigest: string
  rootVersionAtClaim: number
  governanceEpochAtClaim: number
  scanPolicyDigest: string
}>

export interface ServiceMediaMalwareAdapter {
  scanExact(
    input: Readonly<{
      source: VerifiedPrivateSourceBytesV1
      evidenceLineage: MalwareEvidenceLineageV1
    }>,
    signal: AbortSignal
  ): Promise<
    | { kind: "EVIDENCE"; evidence: NormalizedMalwareEvidenceV1 }
    | { kind: "CALLER_CANCELLED" }
  >
}

const MIME_EXTENSION: Readonly<
  Record<
    VerifiedPrivateSourceBytesV1["authority"]["expectedContentType"],
    string
  >
> = Object.freeze({
  "image/jpeg": "source.jpg",
  "image/png": "source.png",
  "image/webp": "source.webp",
})

const ALLOWED_RESPONSE_MEDIA_TYPES = new Set(["application/json", "text/json"])
const EXACT_SOURCE_KEYS = Object.freeze([
  "authority",
  "storageEntityTag",
  "bytes",
  "recomputedSha256",
  "recomputedSizeBytes",
  "verifiedAt",
] as const)
const EXACT_SOURCE_AUTHORITY_KEYS = Object.freeze([
  "storageProvider",
  "logicalBucketCode",
  "objectKey",
  "sourceManifestDigest",
  "applicationObjectVersion",
  "expectedSha256",
  "expectedSizeBytes",
  "expectedContentType",
] as const)
const EXACT_LINEAGE_KEYS = Object.freeze([
  "attemptId",
  "leaseId",
  "leaseOwnerId",
  "claimReceiptDigest",
  "rootVersionAtClaim",
  "governanceEpochAtClaim",
  "scanPolicyDigest",
] as const)
const TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const PERMANENT_TLS_ERROR_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "CERT_REVOKED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
])
const PERMANENT_TLS_MESSAGE_PATTERN =
  /certificate (?:has expired|is not yet valid|is revoked)|self[- ]signed certificate|unable to (?:get local issuer certificate|verify the first certificate)|hostname\/ip does not match certificate|certificate.*(?:invalid|untrusted|revoked)|certificate signature algorithm/i
const REDIRECT_REJECTION_MESSAGE = "unexpected redirect"
const CALLER_ABORT_REASON = Object.freeze({
  kind: "CLOUDMERSIVE_CALLER_CANCELLED" as const,
})
const DEADLINE_ABORT_REASON = Object.freeze({
  kind: "CLOUDMERSIVE_DEADLINE_TIMEOUT" as const,
})
const BODY_CANCEL_REASON = Object.freeze({
  kind: "CLOUDMERSIVE_RESPONSE_BODY_CANCELLED" as const,
})

type ComposedAbortCause = "CALLER_CANCELLED" | "TIMEOUT"

type ComposedAbortState = Readonly<{
  signal: AbortSignal
  getCause: () => ComposedAbortCause | null
  cleanup: () => void
}>

type BoundedBodyReadResult = Readonly<
  | { kind: "BYTES"; bytes: Uint8Array }
  | { kind: "MALFORMED" }
  | { kind: "TRANSPORT_ERROR"; error: unknown }
>

function extensionForMime(
  mime: VerifiedPrivateSourceBytesV1["authority"]["expectedContentType"]
): string {
  return MIME_EXTENSION[mime]
}

function composeAbortSignals(
  callerSignal: AbortSignal,
  deadlineMs: number
): ComposedAbortState {
  const controller = new AbortController()
  let cause: ComposedAbortCause | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const abortOnce = (nextCause: ComposedAbortCause) => {
    if (cause !== null) {
      return
    }
    cause = nextCause
    controller.abort(
      nextCause === "CALLER_CANCELLED"
        ? CALLER_ABORT_REASON
        : DEADLINE_ABORT_REASON
    )
  }
  const onCallerAbort = () => abortOnce("CALLER_CANCELLED")
  if (callerSignal.aborted) {
    onCallerAbort()
  } else {
    callerSignal.addEventListener("abort", onCallerAbort, { once: true })
    timer = setTimeout(() => abortOnce("TIMEOUT"), deadlineMs)
  }
  const cleanup = () => {
    if (timer !== null) {
      clearTimeout(timer)
    }
    callerSignal.removeEventListener("abort", onCallerAbort)
  }
  return {
    signal: controller.signal,
    getCause: () => cause,
    cleanup,
  }
}

async function requestReaderCancellation(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  reason: unknown
): Promise<void> {
  let cancellation: Promise<void>
  try {
    cancellation = reader.cancel(reason)
  } catch {
    return
  }
  await Promise.race([
    cancellation.catch(() => undefined),
    new Promise<void>((resolve) => queueMicrotask(resolve)),
  ])
}

function releaseReader(reader: ReadableStreamDefaultReader<Uint8Array>): void {
  try {
    reader.releaseLock()
  } catch {
    // A hostile implementation may reject lock release; no further reads occur.
  }
}

function cancelResponseBody(body: ReadableStream<Uint8Array> | null): void {
  if (!body) {
    return
  }
  try {
    void body.cancel(BODY_CANCEL_REASON).catch(() => undefined)
  } catch {
    // The response classification never depends on provider stream cleanup.
  }
}

function readWithAbort(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal
): Promise<ReadableStreamReadResult<Uint8Array>> {
  return new Promise((resolve, reject) => {
    let settled = false
    const settleResolved = (value: ReadableStreamReadResult<Uint8Array>) => {
      if (settled) {
        return
      }
      settled = true
      signal.removeEventListener("abort", onAbort)
      resolve(value)
    }
    const settleRejected = (error: unknown) => {
      if (settled) {
        return
      }
      settled = true
      signal.removeEventListener("abort", onAbort)
      reject(error)
    }
    const onAbort = () => settleRejected(signal.reason)
    signal.addEventListener("abort", onAbort, { once: true })
    if (signal.aborted) {
      onAbort()
      return
    }
    reader.read().then(settleResolved, settleRejected)
  })
}

function isUint8ArrayChunk(value: unknown): value is Uint8Array {
  return nodeUtilTypes.isUint8Array(value)
}

async function readBoundedBody(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  abortState: ComposedAbortState
): Promise<BoundedBodyReadResult> {
  if (!body) {
    return Object.freeze({ kind: "MALFORMED" })
  }
  let reader: ReadableStreamDefaultReader<Uint8Array>
  try {
    reader = body.getReader()
  } catch {
    cancelResponseBody(body)
    return Object.freeze({ kind: "MALFORMED" })
  }
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await readWithAbort(reader, abortState.signal)
      if (done) {
        break
      }
      if (!isUint8ArrayChunk(value)) {
        await requestReaderCancellation(reader, BODY_CANCEL_REASON)
        return Object.freeze({ kind: "MALFORMED" })
      }
      if (value.byteLength > maxBytes - total) {
        await requestReaderCancellation(reader, BODY_CANCEL_REASON)
        return Object.freeze({ kind: "MALFORMED" })
      }
      total += value.byteLength
      chunks.push(value)
    }
  } catch (error) {
    await requestReaderCancellation(
      reader,
      abortState.signal.reason ?? BODY_CANCEL_REASON
    )
    if (abortState.getCause() !== null) {
      throw error
    }
    return Object.freeze({ kind: "TRANSPORT_ERROR", error })
  } finally {
    releaseReader(reader)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return Object.freeze({ kind: "BYTES", bytes: out })
}

function hasAllowedJsonContentType(value: string | null): boolean {
  if (!value) {
    return false
  }
  const segments = value.split(";").map((segment) => segment.trim())
  const mediaType = segments.shift()?.toLowerCase()
  if (!mediaType || !ALLOWED_RESPONSE_MEDIA_TYPES.has(mediaType)) {
    return false
  }
  if (segments.length === 0) {
    return true
  }
  return (
    segments.length === 1 &&
    /^charset\s*=\s*(?:utf-8|"utf-8")$/iu.test(segments[0] ?? "")
  )
}

function hasDuplicateJsonObjectKeys(bodyText: string): boolean {
  let offset = 0
  const skipWhitespace = () => {
    while (/\s/u.test(bodyText[offset] ?? "")) {
      offset += 1
    }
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
        if (keys.has(key)) {
          return true
        }
        keys.add(key)
        skipWhitespace()
        if (bodyText[offset] !== ":") {
          throw new SyntaxError("Invalid JSON object separator")
        }
        offset += 1
        if (readValue()) {
          return true
        }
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
        if (readValue()) {
          return true
        }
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

function parseStrictResponse(
  bodyText: string
): CloudmersiveMalwareObservation | "MALFORMED" {
  let parsed: unknown
  try {
    parsed = JSON.parse(bodyText)
  } catch {
    return "MALFORMED"
  }
  if (hasDuplicateJsonObjectKeys(bodyText)) {
    return "MALFORMED"
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return "MALFORMED"
  }
  const record = parsed as Record<string, unknown>
  const keys = Object.keys(record).sort()
  const allowedKeys = ["CleanResult", "FoundViruses"]
  if (
    keys.join("|") !==
    allowedKeys
      .filter((k) => k in record)
      .sort()
      .join("|")
  ) {
    const extra = keys.filter((k) => !allowedKeys.includes(k))
    if (extra.length > 0) {
      return "MALFORMED"
    }
  }
  if (typeof record.CleanResult !== "boolean") {
    return "MALFORMED"
  }
  let detectionCount = 0
  if (record.FoundViruses === null) {
    // Cloudmersive's current provider-authored Basic Virus Scan example uses
    // null for a clean response with no detections. Accept that exact pairing
    // only; null with any non-clean verdict remains malformed and fails closed.
    if (record.CleanResult !== true) {
      return "MALFORMED"
    }
  } else if (record.FoundViruses !== undefined) {
    if (!Array.isArray(record.FoundViruses)) {
      return "MALFORMED"
    }
    if (record.FoundViruses.length > 256) {
      return "MALFORMED"
    }
    for (const item of record.FoundViruses) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return "MALFORMED"
      }
      const detection = item as Record<string, unknown>
      const detectionKeys = Object.keys(detection).sort()
      const allowedDetectionKeys = ["FileName", "VirusName"].filter(
        (k) => k in detection
      )
      if (
        detectionKeys.join("|") !== allowedDetectionKeys.sort().join("|") ||
        detectionKeys.some((k) => !["FileName", "VirusName"].includes(k))
      ) {
        return "MALFORMED"
      }
      if (
        detection.FileName !== undefined &&
        typeof detection.FileName !== "string"
      ) {
        return "MALFORMED"
      }
      if (
        detection.VirusName !== undefined &&
        typeof detection.VirusName !== "string"
      ) {
        return "MALFORMED"
      }
    }
    detectionCount = record.FoundViruses.length
  }
  if (record.CleanResult === true && detectionCount > 0) {
    return "MALFORMED"
  }
  if (record.CleanResult === true) {
    return Object.freeze({ kind: "CLEAN", detectionCount: 0 })
  }
  return Object.freeze({ kind: "INFECTED", detectionCount })
}

function mapHttpStatus(status: number): CloudmersiveMalwareObservation {
  if (status >= 200 && status <= 299) {
    return Object.freeze({
      kind: "FAILED",
      failure: "UNDOCUMENTED_SUCCESS_STATUS",
    })
  }
  if (status === 408) {
    return Object.freeze({ kind: "FAILED", failure: "HTTP_TIMEOUT" })
  }
  if (status === 429) {
    return Object.freeze({ kind: "FAILED", failure: "RATE_LIMITED" })
  }
  if (status >= 500 && status <= 599) {
    return Object.freeze({
      kind: "FAILED",
      failure: "PROVIDER_INTERNAL_FAILURE",
    })
  }
  if (status === 401 || status === 403) {
    return Object.freeze({ kind: "FAILED", failure: "AUTH_FAILURE" })
  }
  if (status === 413) {
    return Object.freeze({
      kind: "FAILED",
      failure: "SIZE_OR_PLAN_REJECTED",
    })
  }
  if (status >= 300 && status <= 499) {
    return Object.freeze({
      kind: "FAILED",
      failure: "ENDPOINT_OR_REQUEST_REJECTED",
    })
  }
  return Object.freeze({
    kind: "FAILED",
    failure: "MALFORMED_RESPONSE",
  })
}

function mapTransportError(error: unknown): CloudmersiveMalwareObservation {
  const errorChain: unknown[] = []
  const seen = new Set<object>()
  let current: unknown = error
  for (let depth = 0; depth < 8; depth += 1) {
    errorChain.push(current)
    if (
      !current ||
      (typeof current !== "object" && typeof current !== "function")
    ) {
      break
    }
    if (seen.has(current)) {
      break
    }
    seen.add(current)
    try {
      current = (current as { cause?: unknown }).cause
    } catch {
      break
    }
    if (current === undefined) {
      break
    }
  }

  for (const candidate of errorChain) {
    let message = ""
    let code = ""
    try {
      if (
        candidate &&
        (typeof candidate === "object" || typeof candidate === "function")
      ) {
        const record = candidate as { message?: unknown; code?: unknown }
        message = typeof record.message === "string" ? record.message : ""
        code = typeof record.code === "string" ? record.code : ""
      }
    } catch {
      continue
    }
    if (message.trim().toLowerCase() === REDIRECT_REJECTION_MESSAGE) {
      return Object.freeze({
        kind: "FAILED",
        failure: "ENDPOINT_OR_REQUEST_REJECTED",
      })
    }
    if (
      PERMANENT_TLS_ERROR_CODES.has(code.toUpperCase()) ||
      PERMANENT_TLS_MESSAGE_PATTERN.test(message)
    ) {
      return Object.freeze({
        kind: "FAILED",
        failure: "TLS_ORIGIN_REJECTED",
      })
    }
  }

  return Object.freeze({
    kind: "FAILED",
    failure: "DEPENDENCY_UNAVAILABLE",
  })
}

function hasExactDataKeys(
  value: unknown,
  expectedKeys: readonly string[]
): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    return false
  }
  const descriptors = Object.getOwnPropertyDescriptors(value)
  return (
    Object.getOwnPropertySymbols(value).length === 0 &&
    Object.keys(descriptors).sort().join("|") ===
      [...expectedKeys].sort().join("|") &&
    Object.values(descriptors).every(
      (descriptor) => "value" in descriptor && descriptor.enumerable === true
    )
  )
}

function hasValidEvidenceLineage(lineage: MalwareEvidenceLineageV1): boolean {
  return (
    hasExactDataKeys(lineage, EXACT_LINEAGE_KEYS) &&
    typeof lineage.attemptId === "string" &&
    UUID_V4_PATTERN.test(lineage.attemptId) &&
    typeof lineage.leaseId === "string" &&
    UUID_V4_PATTERN.test(lineage.leaseId) &&
    typeof lineage.leaseOwnerId === "string" &&
    lineage.leaseOwnerId.length >= 8 &&
    TOKEN_PATTERN.test(lineage.leaseOwnerId) &&
    isSha256Digest(lineage.claimReceiptDigest) &&
    Number.isSafeInteger(lineage.rootVersionAtClaim) &&
    lineage.rootVersionAtClaim >= 1 &&
    Number.isSafeInteger(lineage.governanceEpochAtClaim) &&
    lineage.governanceEpochAtClaim >= 1 &&
    isSha256Digest(lineage.scanPolicyDigest)
  )
}

function revalidateSourceBytes(source: VerifiedPrivateSourceBytesV1): boolean {
  try {
    if (
      !hasExactDataKeys(source, EXACT_SOURCE_KEYS) ||
      !hasExactDataKeys(source.authority, EXACT_SOURCE_AUTHORITY_KEYS)
    ) {
      return false
    }
    const authority = source.authority
    const bytes = source.bytes
    if (
      authority.storageProvider !== "R2" ||
      authority.logicalBucketCode !== "quarantine" ||
      typeof authority.objectKey !== "string" ||
      !isServerGeneratedUploadObjectKey(authority.objectKey) ||
      !isSha256Digest(authority.sourceManifestDigest) ||
      typeof authority.applicationObjectVersion !== "string" ||
      !TOKEN_PATTERN.test(authority.applicationObjectVersion) ||
      !isSha256Digest(authority.expectedSha256) ||
      !Number.isSafeInteger(authority.expectedSizeBytes) ||
      authority.expectedSizeBytes < 1 ||
      authority.expectedSizeBytes > SERVICE_MEDIA_SOURCE_MAX_BYTES ||
      !Object.hasOwn(MIME_EXTENSION, authority.expectedContentType) ||
      !nodeUtilTypes.isUint8Array(bytes) ||
      bytes.byteLength < 1 ||
      bytes.byteLength > SERVICE_MEDIA_SOURCE_MAX_BYTES ||
      !Number.isSafeInteger(source.recomputedSizeBytes) ||
      source.recomputedSizeBytes < 1 ||
      source.recomputedSizeBytes > SERVICE_MEDIA_SOURCE_MAX_BYTES ||
      !isSha256Digest(source.recomputedSha256) ||
      typeof source.storageEntityTag !== "string" ||
      !TOKEN_PATTERN.test(source.storageEntityTag) ||
      !(source.verifiedAt instanceof Date) ||
      !Number.isFinite(source.verifiedAt.getTime())
    ) {
      return false
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex")
    return (
      sha256 === source.recomputedSha256 &&
      sha256 === authority.expectedSha256 &&
      bytes.byteLength === source.recomputedSizeBytes &&
      bytes.byteLength === authority.expectedSizeBytes
    )
  } catch {
    return false
  }
}

export function createCloudmersiveMalwareAdapter(
  input: Readonly<{
    credential: SecretHandle<"cloudmersive-malware">
    fetchImpl: CloudmersiveVirusFetch
    now: () => Date
    requestTimeoutMs?: number
    maximumResponseBytes?: number
  }>
): ServiceMediaMalwareAdapter {
  const apiKey = openCloudmersiveMalwareCredential(input.credential)
  const timeoutMs = input.requestTimeoutMs ?? CLOUDMERSIVE_REQUEST_TIMEOUT_MS
  const maxResponseBytes =
    input.maximumResponseBytes ?? CLOUDMERSIVE_MAX_RESPONSE_BYTES
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > CLOUDMERSIVE_REQUEST_TIMEOUT_MS
  ) {
    throw new TypeError(
      "Cloudmersive request timeout is outside the locked bound"
    )
  }
  if (
    !Number.isSafeInteger(maxResponseBytes) ||
    maxResponseBytes < 1 ||
    maxResponseBytes > CLOUDMERSIVE_MAX_RESPONSE_BYTES
  ) {
    throw new TypeError(
      "Cloudmersive response limit is outside the locked bound"
    )
  }
  let requestInFlight = false

  return {
    async scanExact(scanInput, callerSignal) {
      if (
        !revalidateSourceBytes(scanInput.source) ||
        !hasValidEvidenceLineage(scanInput.evidenceLineage)
      ) {
        throw new TypeError("Source byte authority mismatch")
      }
      if (callerSignal.aborted) {
        return Object.freeze({ kind: "CALLER_CANCELLED" })
      }
      if (requestInFlight) {
        throw new TypeError("Cloudmersive adapter concurrency bound exceeded")
      }
      requestInFlight = true
      try {
        const exclusiveCopy = Uint8Array.from(scanInput.source.bytes)
        const recomputedSha = createHash("sha256")
          .update(exclusiveCopy)
          .digest("hex")
        if (
          recomputedSha !== scanInput.source.recomputedSha256 ||
          exclusiveCopy.byteLength !== scanInput.source.recomputedSizeBytes
        ) {
          throw new TypeError("Source byte authority mismatch")
        }

        const abortState = composeAbortSignals(callerSignal, timeoutMs)
        let observation: CloudmersiveMalwareObservation
        try {
          if (abortState.getCause() === "CALLER_CANCELLED") {
            return Object.freeze({ kind: "CALLER_CANCELLED" })
          }
          const form = new FormData()
          const blob = new Blob([exclusiveCopy], {
            type: scanInput.source.authority.expectedContentType,
          })
          form.append(
            "inputFile",
            blob,
            extensionForMime(scanInput.source.authority.expectedContentType)
          )
          const headers = new Headers({
            Apikey: apiKey,
            Accept: "application/json",
          })
          const response = await input.fetchImpl(CLOUDMERSIVE_VIRUS_SCAN_URL, {
            method: "POST",
            headers,
            body: form,
            redirect: "error",
            signal: abortState.signal,
          })
          const responseBody =
            response.body as ReadableStream<Uint8Array> | null
          if (response.status !== 200) {
            cancelResponseBody(responseBody)
            observation = mapHttpStatus(response.status)
          } else if (
            !hasAllowedJsonContentType(response.headers.get("content-type"))
          ) {
            cancelResponseBody(responseBody)
            observation = Object.freeze({
              kind: "FAILED",
              failure: "MALFORMED_RESPONSE",
            })
          } else {
            const bodyResult = await readBoundedBody(
              responseBody,
              maxResponseBytes,
              abortState
            )
            if (bodyResult.kind === "TRANSPORT_ERROR") {
              throw bodyResult.error
            }
            if (bodyResult.kind === "MALFORMED") {
              observation = Object.freeze({
                kind: "FAILED",
                failure: "MALFORMED_RESPONSE",
              })
            } else {
              let bodyText: string | null = null
              try {
                bodyText = new TextDecoder("utf-8", { fatal: true }).decode(
                  bodyResult.bytes
                )
              } catch {
                // Fatal UTF-8 decoding is provider-contract failure, not transport failure.
              }
              const parsed =
                bodyText === null ? "MALFORMED" : parseStrictResponse(bodyText)
              observation =
                parsed === "MALFORMED"
                  ? Object.freeze({
                      kind: "FAILED",
                      failure: "MALFORMED_RESPONSE",
                    })
                  : parsed
            }
          }
          if (abortState.getCause() !== null) {
            throw abortState.signal.reason
          }
        } catch (error) {
          const abortCause = abortState.getCause()
          if (abortCause === "CALLER_CANCELLED") {
            return Object.freeze({ kind: "CALLER_CANCELLED" })
          }
          observation =
            abortCause === "TIMEOUT"
              ? Object.freeze({ kind: "FAILED", failure: "TIMEOUT" })
              : mapTransportError(error)
        } finally {
          abortState.cleanup()
        }

        const observedAt = input.now()
        const evidence = mapCloudmersiveMalwareObservationToEvidence({
          observation,
          source: scanInput.source,
          lineage: scanInput.evidenceLineage,
          observedAt,
        })
        return Object.freeze({ kind: "EVIDENCE", evidence })
      } finally {
        requestInFlight = false
      }
    },
  }
}

export function createCloudmersiveMalwareAdapterFromConfig(
  config: ServiceMediaGovernanceRuntimeConfig,
  fetchImpl: CloudmersiveVirusFetch,
  now: () => Date
): ServiceMediaMalwareAdapter | null {
  if (!config.cloudmersiveMalwareCredential) {
    return null
  }
  return createCloudmersiveMalwareAdapter({
    credential: config.cloudmersiveMalwareCredential,
    fetchImpl,
    now,
    requestTimeoutMs: config.cloudmersiveRequestTimeoutMs,
    maximumResponseBytes: config.cloudmersiveMaximumResponseBytes,
  })
}

export function digestCloudmersiveMalwareRegistry(): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE, 1, {
    registry: P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY,
  })
}
