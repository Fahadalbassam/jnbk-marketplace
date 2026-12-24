import { createHash } from "node:crypto"
import { describe, expect, it, beforeEach, afterEach } from "vitest"

import { handlePublicServiceMediaDelivery } from "@/lib/api/v1/public-service-media-delivery-route"
import {
  projectPublicServiceCardMedia,
  projectPublicServiceDetailMedia,
} from "@/lib/domain/services/gigs/public-media-projection"
import {
  PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES,
  installPublicServiceMediaObjectReadSeam,
  registerPublicServiceMediaObjectRead,
} from "@/lib/uploads/public-service-media-object-read-seam"
import type { ServiceGigPublicationMediaFreezeV2 } from "@/lib/domain/services/gigs/types"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  digestUploadPublicBindingMediaAuthorityV4,
  digestUploadPublicBindingMediaFreezeCoreV4,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
} from "@/lib/uploads/canonical"
import type { UploadPublicBindingMediaFreezeCoreV4 } from "@/lib/uploads/contracts"

const SERVICE_ID = "11111111-1111-4111-8111-111111111111"
const MEDIA_REF = "A".repeat(43)
const APP_ORIGIN = "http://localhost:3000"
const PROOF_CHECKSUM = createHash("sha256")
  .update(PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES)
  .digest("hex")

function routeConfig() {
  return {
    runtime: {
      appEnv: "test",
      appOrigin: APP_ORIGIN,
    },
    mongodb: { dbName: "jnbk_v2_test" },
    requestSecurity: {
      trustedProxy: { enabled: false, headerNames: [] },
      publicOrigin: APP_ORIGIN,
      localDevelopmentOrigins: [APP_ORIGIN],
      allowedTargetOrigins: [APP_ORIGIN],
    },
  } as never
}

function deliveryRequest() {
  return new Request(
    `http://localhost:3000/api/v1/services/${SERVICE_ID}/media/${MEDIA_REF}?variant=preview`,
    { headers: { host: "localhost:3000" } }
  )
}

function allowedRateLimit() {
  return Promise.resolve({
    checkAndConsume: async () => Object.freeze({ outcome: "allowed" as const }),
  } as never)
}

const PROOF_TARGET = Object.freeze({
  contentType: "image/webp" as const,
  expectedLength: PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES.byteLength,
  storageProvider: "TEST_FAKE" as const,
  objectKey: "public/proof.webp",
  objectVersion: "preview:v1",
  checksumDigest: PROOF_CHECKSUM,
})

function minimalFreeze(): ServiceGigPublicationMediaFreezeV2 {
  const mediaAuthority = {
    uploadId: "53000000-0000-4000-8000-000000000001",
    ownerUserId: parseInternalUserId("44444444-4444-4444-8444-444444444444"),
    purpose: "service_media" as const,
    resourceType: "service_gig" as const,
    resourceId: SERVICE_ID,
    resourceVersion: 1 as const,
    parentAuthorityDigest: "1".repeat(64),
    sourceReferenceId: "54000000-0000-4000-8000-000000000001",
    sourceReferenceVersion: 3,
    sourceManifestId: "55000000-0000-4000-8000-000000000001",
    sourceManifestDigest: "5".repeat(64),
    sourceObjectVersion: "source:v1",
    sourceSha256: "2".repeat(64),
    sourceSizeBytes: 2048,
    sourceDetectedMimeType: "image/png" as const,
    governanceEpoch: 4,
    governanceSealSchemaVersion: 3 as const,
    governanceSealDigest: "3".repeat(64),
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: "4".repeat(64),
    acceptedOrderWatermark: 4,
    targetSetSchemaVersion: 2 as const,
    targetSetDigest: "5".repeat(64),
    targets: [
      {
        manifestId: "56000000-0000-4000-8000-000000000001",
        manifestDigest: "6".repeat(64),
        objectVersion: "thumb:v1",
        sha256: "7".repeat(64),
        sizeBytes: 480,
        detectedMimeType: "image/webp" as const,
        sourceManifestDigest: "5".repeat(64),
        transformParametersDigest: "8".repeat(64),
        variantTransformAuthorityDigest: "9".repeat(64),
        immutableObjectProofDigest: "a".repeat(64),
        variant: "THUMBNAIL" as const,
        targetMaximumWidth: 480 as const,
      },
      {
        manifestId: "56000000-0000-4000-8000-000000000002",
        manifestDigest: "b".repeat(64),
        objectVersion: "preview:v1",
        sha256: "c".repeat(64),
        sizeBytes: 960,
        detectedMimeType: "image/webp" as const,
        sourceManifestDigest: "5".repeat(64),
        transformParametersDigest: "d".repeat(64),
        variantTransformAuthorityDigest: "e".repeat(64),
        immutableObjectProofDigest: "f".repeat(64),
        variant: "PREVIEW" as const,
        targetMaximumWidth: 960 as const,
      },
      {
        manifestId: "56000000-0000-4000-8000-000000000003",
        manifestDigest: "c".repeat(64),
        objectVersion: "primary:v1",
        sha256: "d".repeat(64),
        sizeBytes: 1600,
        detectedMimeType: "image/webp" as const,
        sourceManifestDigest: "5".repeat(64),
        transformParametersDigest: "e".repeat(64),
        variantTransformAuthorityDigest: "f".repeat(64),
        immutableObjectProofDigest: "0".repeat(64),
        variant: "PRIMARY" as const,
        targetMaximumWidth: 1600 as const,
      },
    ],
    retentionAuthorityEpoch: 1,
    holdEpoch: 0,
    activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    deliveryFence: 0,
  }
  const core = {
    ...mediaAuthority,
    referenceId: "57000000-0000-4000-8000-000000000001",
    referenceType: "PUBLIC_BINDING",
    subjectType: "service_publication",
    subjectId: "22222222-2222-4222-8222-222222222222",
    subjectVersion: 1,
    displayOrder: 0,
    altText: "Proof image",
    publicMediaRef: MEDIA_REF,
    mediaAuthorityDigest: digestUploadPublicBindingMediaAuthorityV4(
      mediaAuthority as unknown as Parameters<
        typeof digestUploadPublicBindingMediaAuthorityV4
      >[0]
    ),
  } as unknown as UploadPublicBindingMediaFreezeCoreV4
  return {
    core,
    parentAuthorityVersion: 1,
    sourceServiceVersion: 1,
    publicBindingReferenceVersion: 1,
    decisions: [
      {
        decisionId: "58000000-0000-4000-8000-000000000001",
        decisionType: "MALWARE_SCAN",
        result: "SAFE",
        decisionSource: "SCANNER",
        policyId: "media-policy-1",
        policyVersion: "v1",
        sourceManifestDigest: "5".repeat(64),
        attemptId: "59000000-0000-4000-8000-000000000001",
        leaseId: "5a000000-0000-4000-8000-000000000001",
        governanceEpoch: 1,
        acceptedOrder: 1,
        acceptedUploadVersion: 20,
        normalizedEvidenceDigest: "6".repeat(64),
      },
      {
        decisionId: "58000000-0000-4000-8000-000000000002",
        decisionType: "MEDIA_INTEGRITY",
        result: "SAFE",
        decisionSource: "GOVERNANCE",
        policyId: "media-policy-2",
        policyVersion: "v1",
        sourceManifestDigest: "5".repeat(64),
        attemptId: "59000000-0000-4000-8000-000000000002",
        leaseId: "5a000000-0000-4000-8000-000000000002",
        governanceEpoch: 2,
        acceptedOrder: 2,
        acceptedUploadVersion: 21,
        normalizedEvidenceDigest: "7".repeat(64),
      },
      {
        decisionId: "58000000-0000-4000-8000-000000000003",
        decisionType: "IMAGE_SAFETY",
        result: "SAFE",
        decisionSource: "MODERATOR",
        policyId: "media-policy-3",
        policyVersion: "v1",
        sourceManifestDigest: "5".repeat(64),
        attemptId: "59000000-0000-4000-8000-000000000003",
        leaseId: "5a000000-0000-4000-8000-000000000003",
        governanceEpoch: 3,
        acceptedOrder: 3,
        acceptedUploadVersion: 22,
        normalizedEvidenceDigest: "8".repeat(64),
      },
      {
        decisionId: "58000000-0000-4000-8000-000000000004",
        decisionType: "CONTENT_MODERATION",
        result: "SAFE",
        decisionSource: "MODERATOR",
        policyId: "media-policy-4",
        policyVersion: "v1",
        sourceManifestDigest: "5".repeat(64),
        attemptId: "59000000-0000-4000-8000-000000000004",
        leaseId: "5a000000-0000-4000-8000-000000000004",
        governanceEpoch: 4,
        acceptedOrder: 4,
        acceptedUploadVersion: 23,
        normalizedEvidenceDigest: "9".repeat(64),
      },
    ],
    mediaFreezeCoreDigest: digestUploadPublicBindingMediaFreezeCoreV4(core),
    finalRoot: {
      rootVersion: 24,
      referenceEpoch: 2,
      activeReferenceCount: 1,
      activeReferenceSetDigest: "f".repeat(64),
    },
  }
}

describe("P5B1 public Service media delivery foundation", () => {
  let uninstallSeam: (() => void) | undefined
  const originalNodeEnv = process.env.NODE_ENV
  const originalAppEnv = process.env.APP_ENV

  beforeEach(() => {
    Object.assign(process.env, { NODE_ENV: "test", APP_ENV: "test" })
    uninstallSeam = installPublicServiceMediaObjectReadSeam()
  })

  afterEach(() => {
    uninstallSeam?.()
    if (originalNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV")
    else Object.assign(process.env, { NODE_ENV: originalNodeEnv })
    if (originalAppEnv === undefined) Reflect.deleteProperty(process.env, "APP_ENV")
    else Object.assign(process.env, { APP_ENV: originalAppEnv })
  })

  it("projects zero-media and governed-media DTO descriptors without internal ids", () => {
    expect(
      projectPublicServiceCardMedia(SERVICE_ID, APP_ORIGIN, [])
    ).toEqual([])
    const freeze = minimalFreeze()
    const cardMedia = projectPublicServiceCardMedia(SERVICE_ID, APP_ORIGIN, [
      freeze,
    ])
    expect(cardMedia).toHaveLength(1)
    expect(cardMedia[0]).toEqual({
      kind: "image",
      altText: "Proof image",
      deliveryUrl: `/api/v1/services/${SERVICE_ID}/media/${MEDIA_REF}?variant=thumbnail`,
    })
    expect(JSON.stringify(cardMedia)).not.toMatch(/uploadId|publicMediaRef|bucket/)
  })

  it("projects only the exact frozen derivative variant", () => {
    const freeze = minimalFreeze()
    const withoutThumbnail = {
      ...freeze,
      core: {
        ...freeze.core,
        targets: freeze.core.targets.filter(
          (target) => target.variant !== "THUMBNAIL"
        ),
      },
    } as unknown as ServiceGigPublicationMediaFreezeV2
    expect(
      projectPublicServiceCardMedia(SERVICE_ID, APP_ORIGIN, [withoutThumbnail])
    ).toEqual([])

    const withoutPreview = {
      ...freeze,
      core: {
        ...freeze.core,
        targets: freeze.core.targets.filter(
          (target) => target.variant !== "PREVIEW"
        ),
      },
    } as unknown as ServiceGigPublicationMediaFreezeV2
    expect(
      projectPublicServiceDetailMedia(SERVICE_ID, APP_ORIGIN, [withoutPreview])
    ).toEqual([])

    const unsafePreview = {
      ...freeze,
      core: {
        ...freeze.core,
        targets: freeze.core.targets.map((target) =>
          target.variant === "PREVIEW"
            ? { ...target, detectedMimeType: "image/svg+xml" }
            : target
        ),
      },
    } as unknown as ServiceGigPublicationMediaFreezeV2
    expect(
      projectPublicServiceDetailMedia(SERVICE_ID, APP_ORIGIN, [unsafePreview])
    ).toEqual([])

    expect(
      projectPublicServiceDetailMedia(SERVICE_ID, APP_ORIGIN, [freeze])
    ).toHaveLength(1)
  })

  it("serves deterministic raster bytes from the test-only object-read seam", async () => {
    registerPublicServiceMediaObjectRead({
      storageProvider: "TEST_FAKE",
      objectKey: "public/proof.webp",
      objectVersion: "preview:v1",
      checksumDigest: PROOF_CHECKSUM,
    })

    const resolved = await import(
      "@/lib/uploads/public-service-media-object-read-seam"
    ).then((mod) =>
      mod.resolvePublicServiceMediaObjectRead({
        storageProvider: "TEST_FAKE",
        objectKey: "public/proof.webp",
        objectVersion: "preview:v1",
        checksumDigest: PROOF_CHECKSUM,
      })
    )
    expect(resolved?.contentType).toBe("image/webp")
    expect(resolved?.body.equals(PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES)).toBe(true)
  })

  it("cannot install or use the object reader in production or normal development", async () => {
    uninstallSeam?.()
    uninstallSeam = undefined
    Object.assign(process.env, { NODE_ENV: "production", APP_ENV: "production" })
    expect(() => installPublicServiceMediaObjectReadSeam()).toThrow(/APP_ENV=test/)

    Object.assign(process.env, { NODE_ENV: "development", APP_ENV: "development" })
    expect(() => installPublicServiceMediaObjectReadSeam()).toThrow(/APP_ENV=test/)
  })

  it("never registers or resolves a production storage provider", async () => {
    registerPublicServiceMediaObjectRead({
      storageProvider: "R2",
      objectKey: PROOF_TARGET.objectKey,
      objectVersion: PROOF_TARGET.objectVersion,
      checksumDigest: PROOF_CHECKSUM,
    })
    const resolved = await import(
      "@/lib/uploads/public-service-media-object-read-seam"
    ).then((mod) =>
      mod.resolvePublicServiceMediaObjectRead({
        storageProvider: "R2",
        objectKey: PROOF_TARGET.objectKey,
        objectVersion: PROOF_TARGET.objectVersion,
        checksumDigest: PROOF_CHECKSUM,
      })
    )
    expect(resolved).toBeNull()
  })

  it("returns an exact generic 404 when an authorized object is missing", async () => {
    uninstallSeam?.()
    uninstallSeam = undefined

    const response = await handlePublicServiceMediaDelivery(
      deliveryRequest(),
      SERVICE_ID,
      MEDIA_REF,
      {
        loadConfig: routeConfig,
        getRateLimitAdapter: allowedRateLimit,
        getDatabase: async () => ({}) as never,
        resolveDelivery: async () => ({ ok: true, target: PROOF_TARGET }),
      }
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({
      error: { code: "RESOURCE_NOT_FOUND" },
    })
  })

  it("returns 503 only when an authoritative dependency is unavailable", async () => {
    const response = await handlePublicServiceMediaDelivery(
      deliveryRequest(),
      SERVICE_ID,
      MEDIA_REF,
      {
        loadConfig: routeConfig,
        getRateLimitAdapter: allowedRateLimit,
        getDatabase: async () => ({}) as never,
        resolveDelivery: async () => {
          throw new Error("dependency unavailable")
        },
      }
    )
    expect(response.status).toBe(503)
  })

  it("rejects object bytes whose authoritative length does not match", async () => {
    const response = await handlePublicServiceMediaDelivery(
      deliveryRequest(),
      SERVICE_ID,
      MEDIA_REF,
      {
        loadConfig: routeConfig,
        getRateLimitAdapter: allowedRateLimit,
        getDatabase: async () => ({}) as never,
        resolveDelivery: async () => ({
          ok: true,
          target: { ...PROOF_TARGET, expectedLength: PROOF_TARGET.expectedLength + 1 },
        }),
        readObject: () => ({
          body: PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES,
          contentType: "image/webp",
          contentLength: PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES.byteLength,
        }),
      }
    )
    expect(response.status).toBe(404)
  })

  it("maps detail media with preview variant delivery URLs", () => {
    const detailMedia = projectPublicServiceDetailMedia(
      SERVICE_ID,
      APP_ORIGIN,
      [minimalFreeze()]
    )
    expect(detailMedia[0]?.deliveryUrl).toContain("variant=preview")
  })
})
