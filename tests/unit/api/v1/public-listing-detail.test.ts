import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it, vi } from "vitest"

import {
  PUBLIC_LISTING_DETAIL_ACTION,
  handlePublicListingDetail,
  type PublicListingDetailDependencies,
} from "@/lib/api/v1/public-listing-detail"
import type { AppConfig } from "@/lib/config/schema"
import type { PublicListingDetailCandidate } from "@/lib/db/repositories/public-listing.repository"
import type {
  RateLimitAdapter,
  RateLimitCheckInput,
  RateLimitDecision,
} from "@/lib/security/rate-limit"

const SECRET = "public-listing-detail-test-secret-000000"
const LISTING_ID = "00000000-0000-4000-8000-000000000101"
const DESCRIPTION_EN =
  "A carefully maintained vintage desk lamp for a quiet study."
const DESCRIPTION_AR =
  "مصباح مكتب كلاسيكي محافظ عليه بعناية ومناسب لمساحة دراسة هادئة."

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

const candidate: PublicListingDetailCandidate = Object.freeze({
  listingId: LISTING_ID,
  title: { en: "Vintage desk lamp", ar: "مصباح مكتب كلاسيكي" },
  description: { en: DESCRIPTION_EN, ar: DESCRIPTION_AR },
  amountMinor: BigInt(42_000),
  currency: "SAR",
  categoryKey: "desk-accessories",
  taxonomyRelease: {
    id: "shop-taxonomy-release-1",
    version: "1.0.0",
    status: "published" as const,
  },
  condition: "used",
  publishedAt: new Date("2026-08-11T10:00:00.000Z"),
  updatedAt: new Date("2026-08-11T11:00:00.000Z"),
  version: 3,
  seller: { displayName: "Seller One" },
})

function harness(
  options: {
    value?: PublicListingDetailCandidate | null
    categoryAllowed?: boolean
    rateDecision?: RateLimitDecision
    repositoryThrows?: boolean
  } = {}
) {
  const rateInputs: RateLimitCheckInput[] = []
  const adapter: RateLimitAdapter = {
    async checkAndConsume(input) {
      rateInputs.push(input)
      return options.rateDecision ?? { outcome: "allowed", policyVersion: "v1" }
    },
  }
  const findPublicDetailByListingId = vi.fn(async () => {
    if (options.repositoryThrows) throw new Error("private mongo evidence")
    return {
      ok: true as const,
      value: "value" in options ? (options.value ?? null) : candidate,
    }
  })
  const deps: PublicListingDetailDependencies = {
    loadConfig: () => config,
    getRateLimitAdapter: async () => adapter,
    getRepository: async () => ({ findPublicDetailByListingId }),
    isPublishedCategory: () => options.categoryAllowed ?? true,
    createRequestId: () => "request-detail-1",
    createCorrelationId: () => "correlation-detail-1",
  }
  return { deps, rateInputs, findPublicDetailByListingId }
}

async function json(response: Response) {
  return response.json() as Promise<Record<string, unknown>>
}

describe("GET /api/v1/listings/:id", () => {
  it("returns the exact anonymous, no-store, PII-minimal ListingDetailV1", async () => {
    const test = harness()
    const request = new Request(
      `http://localhost:3000/api/v1/listings/${LISTING_ID}`
    )
    expect(request.headers.has("cookie")).toBe(false)
    expect(request.headers.has("authorization")).toBe(false)

    const response = await handlePublicListingDetail(
      request,
      LISTING_ID,
      test.deps
    )
    const body = await json(response)
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(response.headers.has("set-cookie")).toBe(false)
    expect(body).toMatchObject({
      data: {
        listingId: LISTING_ID,
        title: "Vintage desk lamp",
        description: DESCRIPTION_EN,
        amountMinor: 42_000,
        currency: "SAR",
        categoryKey: "desk-accessories",
        condition: "used",
        publishedAt: "2026-08-11T10:00:00.000Z",
        updatedAt: "2026-08-11T11:00:00.000Z",
        version: 3,
        seller: { displayName: "Seller One", avatarUrl: null },
        media: [],
      },
      meta: { apiVersion: "v1", requestId: "request-detail-1" },
    })
    expect(Object.keys(body.data as object)).toEqual([
      "listingId",
      "title",
      "description",
      "amountMinor",
      "currency",
      "categoryKey",
      "condition",
      "publishedAt",
      "updatedAt",
      "version",
      "seller",
      "media",
    ])
    expect(test.findPublicDetailByListingId).toHaveBeenCalledWith(
      {
        requestId: "request-detail-1",
        correlationId: "correlation-detail-1",
      },
      LISTING_ID
    )
    expect(test.rateInputs[0]).toMatchObject({
      action: PUBLIC_LISTING_DETAIL_ACTION,
      cost: 1,
      policyVersion: "v1",
    })

    const wire = JSON.stringify(body).toLowerCase()
    for (const forbidden of [
      "owneruserid",
      "email",
      "phone",
      "address",
      "iban",
      "roles",
      "capabilities",
      "moderation",
      "deletionstate",
      "deletedat",
      "payment",
      "refund",
      "settlement",
      "shippingorigin",
      "bucket",
      "r2",
      "upload",
      "scan",
      "credential",
      "profileid",
    ]) {
      expect(wire).not.toContain(forbidden)
    }
  })

  it("rejects a mismatched forwarded host without revealing listing state", async () => {
    const test = harness()
    const response = await handlePublicListingDetail(
      new Request(`http://localhost:3000/api/v1/listings/${LISTING_ID}`, {
        headers: {
          host: "localhost:3000",
          "x-forwarded-host": "evil.example",
        },
      }),
      LISTING_ID,
      test.deps
    )

    expect(response.status).toBe(403)
    expect(test.rateInputs).toHaveLength(0)
    expect(test.findPublicDetailByListingId).not.toHaveBeenCalled()
  })

  it("projects both localized fields only when ar-SA is explicit", async () => {
    const response = await handlePublicListingDetail(
      new Request(
        `http://localhost:3000/api/v1/listings/${LISTING_ID}?locale=ar-SA`
      ),
      LISTING_ID,
      harness().deps
    )
    expect(await json(response)).toMatchObject({
      data: { title: "مصباح مكتب كلاسيكي", description: DESCRIPTION_AR },
    })
  })

  it("makes unknown, private, seller-ineligible, and unavailable-taxonomy listings indistinguishable", async () => {
    const missing = await handlePublicListingDetail(
      new Request(`http://localhost:3000/api/v1/listings/${LISTING_ID}`),
      LISTING_ID,
      harness({ value: null }).deps
    )
    const privateListing = await handlePublicListingDetail(
      new Request(`http://localhost:3000/api/v1/listings/${LISTING_ID}`),
      LISTING_ID,
      harness({ value: null }).deps
    )
    const unavailableTaxonomy = await handlePublicListingDetail(
      new Request(`http://localhost:3000/api/v1/listings/${LISTING_ID}`),
      LISTING_ID,
      harness({ categoryAllowed: false }).deps
    )
    for (const response of [missing, privateListing, unavailableTaxonomy]) {
      expect(response.status).toBe(404)
      expect(await json(response)).toMatchObject({
        error: {
          code: "RESOURCE_NOT_FOUND",
          message: "The Listing was not found.",
        },
      })
      expect(response.headers.get("cache-control")).toBe("no-store")
    }
  })

  it("rejects malformed ids and queries before rate or repository work", async () => {
    for (const [id, query, status, code] of [
      ["A0000000-0000-4000-8000-000000000101", "", 422, "VALIDATION_FAILED"],
      ["a0000000-0000-1000-8000-000000000101", "", 422, "VALIDATION_FAILED"],
      ["$where", "", 422, "VALIDATION_FAILED"],
      [LISTING_ID, "?locale=en&locale=ar-SA", 400, "REQUEST_INVALID"],
      [LISTING_ID, "?filter.$ne=x", 400, "REQUEST_INVALID"],
    ] as const) {
      const test = harness()
      const response = await handlePublicListingDetail(
        new Request(`http://localhost:3000/api/v1/listings/${id}${query}`),
        id,
        test.deps
      )
      expect(response.status).toBe(status)
      expect(await json(response)).toMatchObject({ error: { code } })
      expect(test.rateInputs).toHaveLength(0)
      expect(test.findPublicDetailByListingId).not.toHaveBeenCalled()
      expect(response.headers.get("cache-control")).toBe("no-store")
    }
  })

  it("fails rate-limit and repository dependency paths safely", async () => {
    const limitedTest = harness({
      rateDecision: {
        outcome: "limited",
        retryAfterSeconds: 17,
        policyVersion: "v1",
      },
    })
    const limited = await handlePublicListingDetail(
      new Request(`http://localhost:3000/api/v1/listings/${LISTING_ID}`),
      LISTING_ID,
      limitedTest.deps
    )
    expect(limited.status).toBe(429)
    expect(limited.headers.get("retry-after")).toBe("17")
    expect(await json(limited)).toMatchObject({
      error: { code: "RATE_LIMITED" },
    })
    expect(limitedTest.findPublicDetailByListingId).not.toHaveBeenCalled()

    const unavailable = await handlePublicListingDetail(
      new Request(`http://localhost:3000/api/v1/listings/${LISTING_ID}`),
      LISTING_ID,
      harness({ repositoryThrows: true }).deps
    )
    const body = await json(unavailable)
    expect(unavailable.status).toBe(503)
    expect(body).toMatchObject({ error: { code: "DEPENDENCY_UNAVAILABLE" } })
    expect(JSON.stringify(body)).not.toContain("private mongo evidence")
  })

  it("keeps production imports free of fixtures and authentication", () => {
    const source = [
      "app/api/v1/listings/[id]/route.ts",
      "lib/api/v1/public-listing-detail.ts",
      "lib/db/repositories/public-listing.repository.ts",
    ]
      .map((relative) =>
        readFileSync(path.join(process.cwd(), relative), "utf8")
      )
      .join("\n")
    expect(source).not.toMatch(
      /features\/discovery-(?:browse|preview)\/fixtures/u
    )
    expect(source).not.toMatch(/detail-fixtures|SHOP_LISTING_RECORDS/u)
    expect(source).not.toMatch(/Auth0|createAuth0Client|getSession/u)
    expect(source).not.toMatch(/bearer|authorization|cookie/iu)
  })
})
