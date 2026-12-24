import "server-only"

import { createHash, randomUUID } from "node:crypto"

import type { InternalUserId } from "@/lib/db/object-id"
import type { UploadClientDeclaredMetadata } from "@/lib/uploads/contracts"
import { generateUploadObjectKey } from "@/lib/uploads/object-key"
import {
  isMessageAttachmentAllowedDeclaredMime,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
} from "@/lib/uploads/message-attachment-policy"
import {
  isServiceMediaAllowedDeclaredMime,
  SERVICE_MEDIA_MAX_SOURCE_BYTES,
} from "@/lib/uploads/policy"
import { detectServiceMediaMimeFromBytes } from "@/lib/uploads/image-container"

export type FakeUploadPurpose = "service_media" | "message_attachment"

export const UPLOAD_TRANSFER_CAPABILITY_TTL_MS = 5 * 60 * 1000

export type UploadTransferMethod = "PUT"

export type UploadTransferCapability = Readonly<{
  capabilityId: string
  method: UploadTransferMethod
  url: string
  requiredHeaders: Readonly<Record<string, string>>
  expiresAt: Date
  maxBytes: number
  objectKey: string
  objectVersion: string
}>

export type FakeUploadTransferInput = Readonly<{
  uploadId: string
  ownerUserId: InternalUserId
  purpose: FakeUploadPurpose
  metadata: UploadClientDeclaredMetadata
  now: Date
}>

export type FakeUploadCompletionRecord = Readonly<{
  uploadId: string
  version: number
  idempotencyKeyDigest: string
  commandDigest: string
}>

export type FakeUploadDetectedMimeType =
  "image/jpeg" | "image/png" | "image/webp" | "application/pdf"

export type FakeUploadTransferEntry = Readonly<{
  uploadId: string
  ownerUserId: InternalUserId
  capability: UploadTransferCapability
  declaredMetadata: UploadClientDeclaredMetadata
  bytes: Buffer | null
  detectedMimeType: FakeUploadDetectedMimeType | null
  completionResult: FakeUploadCompletionRecord | null
}>

export type FakeUploadTransferStore = Map<string, FakeUploadTransferEntry>

function validateFakeUploadTransferInput(
  input: FakeUploadTransferInput
): boolean {
  if (input.metadata.declaredSizeBytes < 1) return false
  if (input.purpose === "service_media") {
    return (
      isServiceMediaAllowedDeclaredMime(input.metadata.declaredMimeType) &&
      input.metadata.declaredSizeBytes <= SERVICE_MEDIA_MAX_SOURCE_BYTES
    )
  }
  if (input.purpose === "message_attachment") {
    return (
      isMessageAttachmentAllowedDeclaredMime(input.metadata.declaredMimeType) &&
      input.metadata.declaredSizeBytes <= MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES
    )
  }
  return false
}

function detectFakeMimeFromBytes(
  bytes: Buffer
): FakeUploadDetectedMimeType | null {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf"
  }
  return detectServiceMediaMimeFromBytes(bytes)
}

/** In-memory fake transfer boundary. Does not call real R2. */
export function issueFakeUploadTransferCapability(
  input: FakeUploadTransferInput
): UploadTransferCapability {
  if (!validateFakeUploadTransferInput(input)) {
    throw new TypeError("Fake upload transfer input is invalid")
  }
  const capabilityId = randomUUID()
  const bindingOperationId = randomUUID()
  const objectVersion = `fake-v1-${bindingOperationId.slice(0, 8)}`
  const objectKey = generateUploadObjectKey({
    purpose: input.purpose,
    uploadId: input.uploadId,
    bindingOperationId,
    objectVersion,
  })
  const expiresAt = new Date(
    input.now.getTime() + UPLOAD_TRANSFER_CAPABILITY_TTL_MS
  )
  return Object.freeze({
    capabilityId,
    method: "PUT",
    url: `fake-r2://incoming/${capabilityId}`,
    requiredHeaders: Object.freeze({
      "content-type": input.metadata.declaredMimeType,
      "content-length": String(input.metadata.declaredSizeBytes),
    }),
    expiresAt,
    maxBytes: input.metadata.declaredSizeBytes,
    objectKey,
    objectVersion,
  })
}

export type FakeUploadCompletionProof = Readonly<{
  bindingOperationId: string
  objectKey: string
  objectVersion: string
  actualSizeBytes: number
  detectedMimeType: string
  checksumDigest: string
}>

function proofForEntry(
  capabilityId: string,
  entry: FakeUploadTransferEntry
): FakeUploadCompletionProof {
  if (!entry.bytes || !entry.detectedMimeType) {
    throw new TypeError("Fake upload transfer is unavailable")
  }
  return Object.freeze({
    bindingOperationId: capabilityId,
    objectKey: entry.capability.objectKey,
    objectVersion: entry.capability.objectVersion,
    actualSizeBytes: entry.bytes.length,
    detectedMimeType: entry.detectedMimeType,
    checksumDigest: createHash("sha256").update(entry.bytes).digest("hex"),
  })
}

export function storeFakeUploadBytes(
  store: FakeUploadTransferStore,
  capabilityId: string,
  bytes: Buffer,
  now: Date
): FakeUploadCompletionProof {
  const entry = store.get(capabilityId)
  if (!entry || now.getTime() >= entry.capability.expiresAt.getTime()) {
    throw new TypeError("Fake upload transfer is unavailable")
  }
  if (bytes.length !== entry.declaredMetadata.declaredSizeBytes) {
    throw new TypeError("Fake upload byte length mismatch")
  }
  const checksumDigest = createHash("sha256").update(bytes).digest("hex")
  if (entry.bytes && !entry.bytes.equals(bytes)) {
    throw new TypeError("Fake upload conflicting replay")
  }
  if (
    entry.declaredMetadata.declaredSha256 !== null &&
    checksumDigest !== entry.declaredMetadata.declaredSha256
  ) {
    throw new TypeError("Fake upload checksum mismatch")
  }
  const detectedMimeType = detectFakeMimeFromBytes(bytes)
  if (detectedMimeType === null) {
    throw new TypeError("Fake upload detected MIME mismatch")
  }
  const next = Object.freeze({
    ...entry,
    bytes: Buffer.from(bytes),
    detectedMimeType,
  })
  store.set(capabilityId, next)
  return proofForEntry(capabilityId, next)
}

export function findFakeUploadCompletion(
  input: Readonly<{
    store: FakeUploadTransferStore
    uploadId: string
    ownerUserId: InternalUserId
  }>
): Readonly<{
  capabilityId: string
  proof: FakeUploadCompletionProof
  completionResult: FakeUploadCompletionRecord | null
}> | null {
  for (const [capabilityId, entry] of input.store) {
    if (
      entry.uploadId === input.uploadId &&
      entry.ownerUserId === input.ownerUserId &&
      entry.bytes !== null
    ) {
      return Object.freeze({
        capabilityId,
        proof: proofForEntry(capabilityId, entry),
        completionResult: entry.completionResult,
      })
    }
  }
  return null
}

export function findFakeUploadTransfer(
  input: Readonly<{
    store: FakeUploadTransferStore
    uploadId: string
    ownerUserId: InternalUserId
  }>
): Readonly<{ capabilityId: string; entry: FakeUploadTransferEntry }> | null {
  for (const [capabilityId, entry] of input.store) {
    if (
      entry.uploadId === input.uploadId &&
      entry.ownerUserId === input.ownerUserId
    ) {
      return Object.freeze({ capabilityId, entry })
    }
  }
  return null
}

export function markFakeUploadCompleted(
  input: Readonly<{
    store: FakeUploadTransferStore
    capabilityId: string
    result: FakeUploadCompletionRecord
  }>
): void {
  const entry = input.store.get(input.capabilityId)
  if (!entry || entry.uploadId !== input.result.uploadId || !entry.bytes) {
    throw new TypeError("Fake upload completion is unavailable")
  }
  if (
    entry.completionResult &&
    (entry.completionResult.uploadId !== input.result.uploadId ||
      entry.completionResult.version !== input.result.version ||
      entry.completionResult.idempotencyKeyDigest !==
        input.result.idempotencyKeyDigest ||
      entry.completionResult.commandDigest !== input.result.commandDigest)
  ) {
    throw new TypeError("Fake upload conflicting completion")
  }
  input.store.set(
    input.capabilityId,
    Object.freeze({ ...entry, completionResult: Object.freeze(input.result) })
  )
}

/** Owner-safe transfer projection: no durable bucket/key truth in responses. */
export type UploadTransferOwnerDto = Readonly<{
  method: UploadTransferMethod
  url: string
  requiredHeaders: Readonly<Record<string, string>>
  expiresAt: string
  maxBytes: number
}>

export function toUploadTransferOwnerDto(
  capability: UploadTransferCapability
): UploadTransferOwnerDto {
  return Object.freeze({
    method: capability.method,
    url: capability.url,
    requiredHeaders: capability.requiredHeaders,
    expiresAt: capability.expiresAt.toISOString(),
    maxBytes: capability.maxBytes,
  })
}
