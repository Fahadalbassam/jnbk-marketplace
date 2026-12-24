import { createHash } from "node:crypto"

import { describe, expect, it } from "vitest"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  issueFakeUploadTransferCapability,
  storeFakeUploadBytes,
  toUploadTransferOwnerDto,
  UPLOAD_TRANSFER_CAPABILITY_TTL_MS,
  type FakeUploadTransferStore,
} from "@/lib/uploads/transfer"
import { getServiceMediaImageFixtures } from "@/tests/unit/uploads/service-media-image-fixtures"

const UPLOAD_ID = "44444444-4444-4444-8444-444444444444"
const OWNER_ID = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const NOW = new Date("2026-08-30T09:21:00.000Z")
const DIGEST = "a".repeat(64)

function declaredMetadata(size = 128, declaredSha256: string | null = DIGEST) {
  return Object.freeze({
    filename: "cover.png",
    declaredMimeType: "image/png" as const,
    declaredSizeBytes: size,
    declaredSha256,
  })
}

function pngBytes(): Buffer {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  )
}

function minimalJpegBytes(): Buffer {
  return Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAf/CABEIAAEAAQMBIgACEQEDEQH/xAAUAAEAAAAAAAAAAAAAAAAAAAAK/8QAFQEBAQAAAAAAAAAAAAAAAAAABwn/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxAAAPwA/wD/2Q==",
    "base64"
  )
}

describe("fake upload transfer boundary", () => {
  it("issues a bounded fake capability without exposing durable locator secrets", () => {
    const capability = issueFakeUploadTransferCapability({
      uploadId: UPLOAD_ID,
      ownerUserId: OWNER_ID,
      purpose: "service_media",
      metadata: declaredMetadata(),
      now: NOW,
    })
    const owner = toUploadTransferOwnerDto(capability)

    expect(capability.url).toMatch(/^fake-r2:\/\//u)
    expect(capability.objectKey).toMatch(/^p3\./u)
    expect(owner).toMatchObject({
      method: "PUT",
      url: capability.url,
      maxBytes: 128,
      requiredHeaders: {
        "content-type": "image/png",
        "content-length": "128",
      },
    })
    expect(owner).not.toHaveProperty("objectKey")
    expect(owner).not.toHaveProperty("capabilityId")
    expect(JSON.stringify(owner)).not.toMatch(
      /object[-_ ]?key|bucket|cloudmersive|sha256|checksum|credential|secret/i
    )
    expect(capability.expiresAt.getTime() - NOW.getTime()).toBe(
      UPLOAD_TRANSFER_CAPABILITY_TTL_MS
    )
  })

  it("rejects disallowed MIME types and oversize declared bytes", () => {
    expect(() =>
      issueFakeUploadTransferCapability({
        uploadId: UPLOAD_ID,
        ownerUserId: OWNER_ID,
        purpose: "service_media",
        metadata: Object.freeze({
          ...declaredMetadata(),
          declaredMimeType: "image/gif",
        }),
        now: NOW,
      })
    ).toThrow(/invalid/u)
    expect(() =>
      issueFakeUploadTransferCapability({
        uploadId: UPLOAD_ID,
        ownerUserId: OWNER_ID,
        purpose: "service_media",
        metadata: declaredMetadata(16 * 1024 * 1024),
        now: NOW,
      })
    ).toThrow(/invalid/u)
  })

  it("stores bytes once and returns checksum proof without leaking secrets", () => {
    const store: FakeUploadTransferStore = new Map()
    const bytes = pngBytes()
    const capability = issueFakeUploadTransferCapability({
      uploadId: UPLOAD_ID,
      ownerUserId: OWNER_ID,
      purpose: "service_media",
      metadata: declaredMetadata(bytes.length, null),
      now: NOW,
    })
    store.set(
      capability.capabilityId,
      Object.freeze({
        uploadId: UPLOAD_ID,
        ownerUserId: OWNER_ID,
        capability,
        declaredMetadata: declaredMetadata(bytes.length, null),
        bytes: null,
        detectedMimeType: null,
        completionResult: null,
      })
    )
    const proof = storeFakeUploadBytes(
      store,
      capability.capabilityId,
      bytes,
      NOW
    )

    expect(proof).toMatchObject({
      objectKey: capability.objectKey,
      objectVersion: capability.objectVersion,
      actualSizeBytes: bytes.length,
      detectedMimeType: "image/png",
      checksumDigest: createHash("sha256").update(bytes).digest("hex"),
    })
    expect(JSON.stringify(proof)).not.toMatch(/secret|credential|bucket/i)
    expect(() =>
      storeFakeUploadBytes(
        store,
        capability.capabilityId,
        Buffer.from(bytes).fill(1, 16),
        NOW
      )
    ).toThrow(/conflicting/u)
  })

  it("accepts valid JPEG, PNG, and WebP actual bytes when admitted client MIME disagrees", async () => {
    const fixtures = await getServiceMediaImageFixtures()
    const cases = [
      [minimalJpegBytes(), "image/png", "image/jpeg"],
      [pngBytes(), "image/webp", "image/png"],
      [fixtures.webpOpaque, "image/jpeg", "image/webp"],
    ] as const
    for (const [bytes, declaredMimeType, detectedMimeType] of cases) {
      const store: FakeUploadTransferStore = new Map()
      const metadata = Object.freeze({
        ...declaredMetadata(bytes.length, null),
        declaredMimeType,
      })
      const capability = issueFakeUploadTransferCapability({
        uploadId: UPLOAD_ID,
        ownerUserId: OWNER_ID,
        purpose: "service_media",
        metadata,
        now: NOW,
      })
      store.set(
        capability.capabilityId,
        Object.freeze({
          uploadId: UPLOAD_ID,
          ownerUserId: OWNER_ID,
          capability,
          declaredMetadata: metadata,
          bytes: null,
          detectedMimeType: null,
          completionResult: null,
        })
      )
      expect(
        storeFakeUploadBytes(store, capability.capabilityId, bytes, NOW)
          .detectedMimeType
      ).toBe(detectedMimeType)
    }
  })

  it("rejects byte-length and checksum mismatches at completion", () => {
    const store: FakeUploadTransferStore = new Map()
    const capability = issueFakeUploadTransferCapability({
      uploadId: UPLOAD_ID,
      ownerUserId: OWNER_ID,
      purpose: "service_media",
      metadata: declaredMetadata(),
      now: NOW,
    })
    store.set(
      capability.capabilityId,
      Object.freeze({
        uploadId: UPLOAD_ID,
        ownerUserId: OWNER_ID,
        capability,
        declaredMetadata: declaredMetadata(),
        bytes: null,
        detectedMimeType: null,
        completionResult: null,
      })
    )
    expect(() =>
      storeFakeUploadBytes(
        store,
        capability.capabilityId,
        Buffer.from("short"),
        NOW
      )
    ).toThrow(/mismatch/u)
    expect(() =>
      storeFakeUploadBytes(
        store,
        capability.capabilityId,
        Buffer.alloc(128),
        NOW
      )
    ).toThrow(/checksum|detected MIME/u)
  })
})
