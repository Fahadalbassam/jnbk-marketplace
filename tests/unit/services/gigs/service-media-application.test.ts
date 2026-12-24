import { describe, expect, it, vi } from "vitest"

import {
  attachServiceMediaInputSchema,
  detachServiceMediaInputSchema,
  reorderServiceMediaInputSchema,
} from "@/lib/domain/services/gigs/command-schemas"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
  findServiceRetentionPolicySet,
} from "@/lib/domain/services/gigs/retention-policy"
import {
  ATTACH_SERVICE_MEDIA_OPERATION,
  claimMediaCommand,
  type ServiceMediaApplicationDependencies,
  type ServiceMediaContext,
} from "@/lib/services/gigs/service-media-application"
import {
  digestServiceMediaFreezeCandidate,
  mapGovernedMediaEvidenceAdapter,
  resolveServiceMediaPrePublicationReadiness,
} from "@/lib/uploads/service-media-governance-evidence"

const SERVICE_ID = "11111111-1111-4111-8111-111111111111"
const UPLOAD_A = "22222222-2222-4222-8222-222222222222"
const UPLOAD_B = "33333333-3333-4333-8333-333333333333"
const PARENT_AUTHORITY_DIGEST = "d".repeat(64)
const OWNER_ID = parseInternalUserId("77777777-7777-4777-8777-777777777777")
const KEY_FINGERPRINT = "e".repeat(64)

function claimFixture(state: "IN_PROGRESS" | "COMPLETED" = "IN_PROGRESS") {
  const now = new Date("2026-09-01T12:00:00.000Z")
  const record = Object.freeze({
    recordId: "44444444-4444-4444-8444-444444444444",
    actorUserId: OWNER_ID,
    operation: ATTACH_SERVICE_MEDIA_OPERATION,
    targetScopeDigest: "a".repeat(64),
    keyFingerprint: KEY_FINGERPRINT,
    requestDigest: "b".repeat(64),
    reservedResourceId: SERVICE_ID,
    safeResponseRef:
      state === "COMPLETED"
        ? Object.freeze({
            resourceType: "service_gig" as const,
            resourceId: SERVICE_ID,
            resourceVersion: 2,
            statusCode: 200,
          })
        : null,
    state,
    leaseExpiresAt: state === "IN_PROGRESS" ? now : null,
    reconcileAfter: null,
    retentionPolicyVersion:
      SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
    purgeAfter: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
  })
  const context = Object.freeze({
    principal: Object.freeze({ userId: OWNER_ID, accountState: "enabled" as const }),
    repositoryContext: Object.freeze({
      actorUserId: OWNER_ID,
      requestId: "req-media",
      correlationId: "corr-media",
      securityVersion: 1,
    }),
    environment: "test" as const,
    retentionPolicySet: findServiceRetentionPolicySet(
      SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20
    ),
  }) satisfies ServiceMediaContext
  const service = Object.freeze({
    serviceId: SERVICE_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: "55555555-5555-4555-8555-555555555555",
  })
  return { now, record, context, service }
}

describe("service media command schemas", () => {
  it("accepts bounded attach payloads", () => {
    const parsed = attachServiceMediaInputSchema.safeParse({
      expectedServiceVersion: 1,
      uploadId: UPLOAD_A,
      position: 0,
    })
    expect(parsed.success).toBe(true)
  })

  it("rejects positions beyond ten", () => {
    const parsed = attachServiceMediaInputSchema.safeParse({
      expectedServiceVersion: 1,
      uploadId: UPLOAD_A,
      position: 11,
    })
    expect(parsed.success).toBe(false)
  })

  it("accepts detach payloads with only expectedServiceVersion", () => {
    const parsed = detachServiceMediaInputSchema.safeParse({
      expectedServiceVersion: 3,
    })
    expect(parsed.success).toBe(true)
  })

  it("rejects detach payloads with extra fields", () => {
    const parsed = detachServiceMediaInputSchema.safeParse({
      expectedServiceVersion: 3,
      uploadId: UPLOAD_A,
    })
    expect(parsed.success).toBe(false)
  })

  it("accepts bounded reorder payloads with unique upload ids", () => {
    const parsed = reorderServiceMediaInputSchema.safeParse({
      expectedServiceVersion: 2,
      uploadIds: [UPLOAD_A, UPLOAD_B],
    })
    expect(parsed.success).toBe(true)
  })

  it.each([
    ["duplicate uploadIds", { expectedServiceVersion: 2, uploadIds: [UPLOAD_A, UPLOAD_A] }],
    ["more than ten uploadIds", {
      expectedServiceVersion: 2,
      uploadIds: Array.from({ length: 11 }, (_, index) =>
        `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`
      ),
    }],
    ["invalid upload id", { expectedServiceVersion: 2, uploadIds: ["not-a-uuid"] }],
    ["extra field", {
      expectedServiceVersion: 2,
      uploadIds: [UPLOAD_A],
      position: 0,
    }],
  ])("rejects reorder payload for %s", (_label, payload) => {
    expect(reorderServiceMediaInputSchema.safeParse(payload).success).toBe(false)
  })

  it("accepts an empty exact-set reorder for a zero-media service", () => {
    expect(
      reorderServiceMediaInputSchema.safeParse({
        expectedServiceVersion: 2,
        uploadIds: [],
      }).success
    ).toBe(true)
  })
})

describe("mapGovernedMediaEvidenceAdapter", () => {
  it("maps not-required, resolved, and unresolved readiness states", () => {
    const empty = resolveServiceMediaPrePublicationReadiness({
      serviceId: SERVICE_ID,
      sourceServiceVersion: 1,
      parentAuthorityDigest: PARENT_AUTHORITY_DIGEST,
      bindings: [],
      uploadsById: new Map(),
      decisionsByUploadId: new Map(),
    })
    expect(mapGovernedMediaEvidenceAdapter(empty)).toBe("not-required")

    const unresolved = resolveServiceMediaPrePublicationReadiness({
      serviceId: SERVICE_ID,
      sourceServiceVersion: 1,
      parentAuthorityDigest: PARENT_AUTHORITY_DIGEST,
      bindings: [
        Object.freeze({
          referenceId: "44444444-4444-4444-8444-444444444445",
          uploadId: UPLOAD_A,
          displayOrder: 0,
          altText: null,
          binding: Object.freeze({
            sourceManifestDigest: "a".repeat(64),
            governanceEpoch: 1,
            governanceSealDigest: "b".repeat(64),
            targetSetDigest: "c".repeat(64),
          }),
          referenceVersion: 1,
        }),
      ],
      uploadsById: new Map(),
      decisionsByUploadId: new Map(),
    })
    expect(mapGovernedMediaEvidenceAdapter(unresolved)).toBe("unresolved")

    const resolved = Object.freeze({
      state: "PRE_PUBLICATION_MEDIA_READY" as const,
      serviceId: SERVICE_ID,
      sourceServiceVersion: 1,
      mediaCount: 1,
      orderedEvidence: Object.freeze([]),
      freezeCandidateDigest: digestServiceMediaFreezeCandidate([]),
    })
    expect(mapGovernedMediaEvidenceAdapter(resolved)).toBe("resolved")
  })
})

describe("service media command idempotency", () => {
  it("claims the established Service idempotency repository before mutation", async () => {
    const fixture = claimFixture()
    const claim = vi.fn().mockResolvedValue({
      ok: true,
      value: { claimed: true, record: fixture.record },
    })
    const result = await claimMediaCommand(
      fixture.context,
      {
        idempotency: { claim },
        now: () => fixture.now,
        uuid: () => fixture.record.recordId,
      } as unknown as ServiceMediaApplicationDependencies,
      {
        operation: ATTACH_SERVICE_MEDIA_OPERATION,
        service: fixture.service as never,
        keyFingerprint: KEY_FINGERPRINT,
        request: { expectedServiceVersion: 1, uploadId: UPLOAD_A, position: 0 },
      }
    )
    expect(result.ok).toBe(true)
    expect(claim).toHaveBeenCalledOnce()
    expect(claim.mock.calls[0]?.[1]).toMatchObject({
      operation: ATTACH_SERVICE_MEDIA_OPERATION,
      keyFingerprint: KEY_FINGERPRINT,
      reservedResourceId: SERVICE_ID,
    })
  })

  it("returns deterministic replay for the same completed command", async () => {
    const fixture = claimFixture("COMPLETED")
    const result = await claimMediaCommand(
      fixture.context,
      {
        idempotency: {
          claim: vi.fn().mockResolvedValue({
            ok: true,
            value: { claimed: false, record: fixture.record },
          }),
        },
        now: () => fixture.now,
        uuid: () => "66666666-6666-4666-8666-666666666666",
      } as unknown as ServiceMediaApplicationDependencies,
      {
        operation: ATTACH_SERVICE_MEDIA_OPERATION,
        service: fixture.service as never,
        keyFingerprint: KEY_FINGERPRINT,
        request: { expectedServiceVersion: 1, uploadId: UPLOAD_A, position: 0 },
      }
    )
    expect(result).toEqual({ ok: true, value: "REPLAY" })
  })

  it("fails closed when the repository detects key reuse with another command", async () => {
    const fixture = claimFixture()
    const result = await claimMediaCommand(
      fixture.context,
      {
        idempotency: {
          claim: vi.fn().mockResolvedValue({
            ok: false,
            code: "IDEMPOTENCY_CONFLICT",
            message: "conflict",
          }),
        },
        now: () => fixture.now,
        uuid: () => fixture.record.recordId,
      } as unknown as ServiceMediaApplicationDependencies,
      {
        operation: ATTACH_SERVICE_MEDIA_OPERATION,
        service: fixture.service as never,
        keyFingerprint: KEY_FINGERPRINT,
        request: { expectedServiceVersion: 1, uploadId: UPLOAD_B, position: 0 },
      }
    )
    expect(result).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
  })
})
