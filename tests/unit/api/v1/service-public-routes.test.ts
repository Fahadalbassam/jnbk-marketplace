import { describe, expect, it, vi } from "vitest"

import {
  PUBLIC_SERVICE_LIST_ACTION,
  handlePublicServicesList,
  type PublicServicesDependencies,
} from "@/lib/api/v1/public-services"
import {
  PUBLIC_SERVICE_DETAIL_ACTION,
  handlePublicServiceDetail,
  type PublicServiceDetailDependencies,
} from "@/lib/api/v1/public-service-detail"
import type { AppConfig } from "@/lib/config/schema"
import type {
  PublicServiceCandidatePage,
  PublicServiceEligibleCandidate,
} from "@/lib/db/repositories/public-service.repository"
import { bindActivePublicationForPublicRead } from "@/lib/domain/services/gigs/public-read-eligibility"
import type {
  RateLimitAdapter,
  RateLimitCheckInput,
  RateLimitDecision,
} from "@/lib/security/rate-limit"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  createServicePublicationRecordV2,
} from "@/tests/unit/db/service-gig-test-fixtures"

const SECRET = "public-service-test-secret-000000000000"
const NOW = new Date("2026-08-11T12:00:00.000Z")
const SERVICE_ID = "11111111-1111-4111-8111-111111111111"

function eligibleCandidate(): PublicServiceEligibleCandidate {
  const publication = createServicePublicationRecordV2()
  const snapshot = publication.snapshot.snapshot
  const binding = bindActivePublicationForPublicRead(
    {
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      activePublicationId: PUBLICATION_ID,
      activeCategoryKey:
        snapshot.content.categoryKey ??
        snapshot.resolvedSchemaSnapshot.category.key,
      activeSkillIds: snapshot.content.selectedSkillIds,
      activeCurrencyCode: snapshot.startingPrice.currencyCode,
      activeStartingPriceMinor: BigInt(snapshot.startingPrice.amountMinor),
      activePublishedAt: FIXED_TIME,
    },
    publication
  )
  if (!binding) throw new Error("Public Service fixture is invalid")
  return Object.freeze({ binding, publishedAt: FIXED_TIME })
}

const config = {
  runtime: {
    nodeEnv: "test",
    appEnv: "test",
    deploymentEnv: "test",
    appOrigin: "http://localhost:3000",
    publicAppUrl: "http://localhost:3000",
    appVersion: "test",
    port: 3000,
  },
  mongodb: {
    uri: "mongodb://localhost",
    dbName: "jnbk_v2_test",
    ipFamily: "auto",
  },
  auth0: { enabled: false },
  session: {
    secret: SECRET,
    cookieName: "__Host-jnbk.session",
    idleSeconds: 1_800,
    absoluteSeconds: 86_400,
  },
  idempotency: {},
  turnstile: {
    mode: "disabled_local",
    siteKey: "",
    secretKey: "",
    allowedHostnames: ["localhost"],
    verificationEnabled: false,
  },
  resend: { enabled: false },
  authentica: { enabled: false },
  r2: { enabled: false },
  cloudmersive: { enabled: false },
  socket: {
    path: "/socket.io",
    allowedOrigins: ["http://localhost:3000"],
    ticketIssuer: "jnbk",
    ticketAudience: "jnbk.socket.v1",
    ticketSecret: "socket-test-secret-material-000000000",
    ticketTtlSeconds: 60,
    recoveryMaxMs: 120_000,
  },
  zoom: { enabled: false },
  neoleap: { enabled: false },
  requestSecurity: {
    rateLimitEnforce: false,
    rateLimitKeyMaterial: SECRET,
    publicOrigin: "http://localhost:3000",
    allowedTargetOrigins: [],
    localDevelopmentOrigins: ["http://localhost:3000"],
    trustedProxy: { enabled: false, networkKeyMaterial: SECRET },
  },
} as unknown as AppConfig

function listDependencies(
  page: PublicServiceCandidatePage,
  rateDecision?: RateLimitDecision
): {
  deps: PublicServicesDependencies
  rateInputs: RateLimitCheckInput[]
  listEligibleCandidates: ReturnType<typeof vi.fn>
} {
  const rateInputs: RateLimitCheckInput[] = []
  const rateLimitAdapter: RateLimitAdapter = {
    async checkAndConsume(input) {
      rateInputs.push(input)
      return rateDecision ?? { outcome: "allowed", policyVersion: "v1" }
    },
  }
  const listEligibleCandidates = vi.fn(async () => ({
    ok: true as const,
    value: page,
  }))
  return {
    deps: {
      loadConfig: () => config,
      getRateLimitAdapter: async () => rateLimitAdapter,
      getRepository: async () => ({
        listEligibleCandidates,
        findEligibleDetailByServiceId: vi.fn(),
      }),
      createRequestId: () => "request-service-list-1",
      createCorrelationId: () => "correlation-service-list-1",
      now: () => NOW,
    },
    rateInputs,
    listEligibleCandidates,
  }
}

describe("GET /api/v1/services", () => {
  it("returns an eligible published Service without exposing Agreement evidence", async () => {
    const candidate = eligibleCandidate()
    const harness = listDependencies(
      Object.freeze({
        items: Object.freeze([candidate]),
        nextSeek: null,
        hasMore: false,
      })
    )

    const response = await handlePublicServicesList(
      new Request("http://localhost:3000/api/v1/services"),
      harness.deps
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.data).toHaveLength(1)
    expect(body.data[0]).toMatchObject({ serviceId: SERVICE_ID })
    expect(JSON.stringify(body)).not.toMatch(
      /agreement|acceptanceId|ownerUserId|providerCandidateId/u
    )
  })

  it("returns no-store list envelope without auth cookies", async () => {
    const harness = listDependencies(
      Object.freeze({
        items: Object.freeze([]),
        nextSeek: null,
        hasMore: false,
      })
    )
    const request = new Request("http://localhost:3000/api/v1/services")
    const response = await handlePublicServicesList(request, harness.deps)
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(harness.rateInputs[0]?.action).toBe(PUBLIC_SERVICE_LIST_ACTION)
    expect(Array.isArray(body.data)).toBe(true)
    expect(JSON.stringify(body).toLowerCase()).not.toContain("owneruserid")
    expect(JSON.stringify(body).toLowerCase()).not.toContain("uploadid")
  })

  it("returns 429 when rate limited", async () => {
    const harness = listDependencies(
      Object.freeze({
        items: Object.freeze([]),
        nextSeek: null,
        hasMore: false,
      }),
      { outcome: "limited", policyVersion: "v1", retryAfterSeconds: 30 }
    )
    const response = await handlePublicServicesList(
      new Request("http://localhost:3000/api/v1/services"),
      harness.deps
    )
    expect(response.status).toBe(429)
    expect(harness.listEligibleCandidates).not.toHaveBeenCalled()
  })

  it("resolves providerHandle server-side without exposing providerProfileId", async () => {
    const harness = listDependencies(
      Object.freeze({
        items: Object.freeze([]),
        nextSeek: null,
        hasMore: false,
      })
    )
    const resolveProviderProfileId = vi.fn(
      async () => "33333333-3333-4333-8333-333333333333"
    )
    const response = await handlePublicServicesList(
      new Request(
        "http://localhost:3000/api/v1/services?mode=provider&providerHandle=designer-one"
      ),
      { ...harness.deps, resolveProviderProfileId }
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(resolveProviderProfileId).toHaveBeenCalledWith(
      config,
      "designer-one"
    )
    expect(harness.listEligibleCandidates.mock.calls[0]?.[1]).toMatchObject({
      query: {
        mode: "provider",
        providerProfileId: "33333333-3333-4333-8333-333333333333",
      },
    })
    expect(JSON.stringify(body).toLowerCase()).not.toContain(
      "providerprofileid"
    )
  })

  it("fails safely when providerHandle resolution is unavailable", async () => {
    const harness = listDependencies(
      Object.freeze({
        items: Object.freeze([]),
        nextSeek: null,
        hasMore: false,
      })
    )
    const response = await handlePublicServicesList(
      new Request(
        "http://localhost:3000/api/v1/services?mode=provider&providerHandle=designer-one"
      ),
      {
        ...harness.deps,
        resolveProviderProfileId: async () => {
          throw new Error("private database detail")
        },
      }
    )
    const body = await response.json()

    expect(response.status).toBe(503)
    expect(JSON.stringify(body)).not.toContain("private database detail")
    expect(harness.listEligibleCandidates).not.toHaveBeenCalled()
  })
})

describe("GET /api/v1/services/[serviceId]", () => {
  it("returns an eligible published Service detail without exposing Agreement evidence", async () => {
    const candidate = eligibleCandidate()
    const findEligibleDetailByServiceId = vi.fn(async () => ({
      ok: true as const,
      value: candidate,
    }))
    const deps: PublicServiceDetailDependencies = {
      loadConfig: () => config,
      getRateLimitAdapter: async () => ({
        async checkAndConsume() {
          return { outcome: "allowed", policyVersion: "v1" }
        },
      }),
      getRepository: async () => ({
        listEligibleCandidates: vi.fn(),
        findEligibleDetailByServiceId,
      }),
      createRequestId: () => "request-service-detail-positive",
      createCorrelationId: () => "correlation-service-detail-positive",
      now: () => NOW,
    }

    const response = await handlePublicServiceDetail(
      new Request(`http://localhost:3000/api/v1/services/${SERVICE_ID}`),
      SERVICE_ID,
      deps
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.data).toMatchObject({ serviceId: SERVICE_ID })
    expect(JSON.stringify(body)).not.toMatch(
      /agreement|acceptanceId|ownerUserId|providerCandidateId/u
    )
    expect(findEligibleDetailByServiceId).toHaveBeenCalledOnce()
  })

  it.each([
    "head not ACTIVE",
    "PAUSED",
    "ARCHIVED/deleted",
    "admin suppression",
    "missing activePublicationId",
    "missing active publication",
    "pointer mismatch",
    "service/provider/owner identity mismatch",
    "non-ACTIVE publication disposition",
    "invalid/noncanonical/corrupt publication snapshot",
    "inactive provider",
    "provider publicVisibility false",
    "account public-ineligible",
    "providerActivityBlocked",
    "publicationBlocked",
    "publicProfileBlocked",
    "required capability absent",
    "current phone authority invalid",
    "current Provider Agreement authority invalid",
  ])("collapses %s to the same safe 404", async (reason) => {
    const rateInputs: RateLimitCheckInput[] = []
    const deps: PublicServiceDetailDependencies = {
      loadConfig: () => config,
      getRateLimitAdapter: async () => ({
        async checkAndConsume(input) {
          rateInputs.push(input)
          return { outcome: "allowed", policyVersion: "v1" }
        },
      }),
      getRepository: async () => ({
        listEligibleCandidates: vi.fn(),
        findEligibleDetailByServiceId: vi.fn(async () => ({
          ok: true as const,
          value: null,
        })),
      }),
      createRequestId: () => "request-service-detail-1",
      createCorrelationId: () => "correlation-service-detail-1",
      now: () => NOW,
    }
    const response = await handlePublicServiceDetail(
      new Request(`http://localhost:3000/api/v1/services/${SERVICE_ID}`, {
        headers: { cookie: "__Host-jnbk.session=authenticated-browser" },
      }),
      SERVICE_ID,
      deps
    )
    const body = await response.json()
    expect(response.status).toBe(404)
    expect(body).toMatchObject({
      error: {
        code: "RESOURCE_NOT_FOUND",
        message: "The Service was not found.",
      },
    })
    expect(JSON.stringify(body)).not.toContain(reason)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(rateInputs[0]?.action).toBe(PUBLIC_SERVICE_DETAIL_ACTION)
  })
})
