import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it, vi } from "vitest"

import {
  PUBLIC_DISCOVERY_ACTION,
  handlePublicDiscovery,
  type PublicDiscoveryDependencies,
} from "@/lib/api/v1/public-discovery"
import type { AppConfig } from "@/lib/config/schema"
import type { PublicListingCandidatePage } from "@/lib/db/repositories/public-listing.repository"
import type {
  RateLimitAdapter,
  RateLimitCheckInput,
  RateLimitDecision,
} from "@/lib/security/rate-limit"

const SECRET = "public-discovery-test-secret-000000000"
const NOW = new Date("2026-08-11T12:00:00.000Z")
const LISTING_ID = "00000000-0000-4000-8000-000000000101"
const NEXT_ID = "00000000-0000-4000-8000-000000000102"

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

const candidate = Object.freeze({
  listingId: LISTING_ID,
  title: {
    en: "Vintage desk lamp",
    ar: "مصباح مكتب كلاسيكي",
  },
  amountMinor: BigInt(42_000),
  currency: "SAR" as const,
  categoryKey: "desk-accessories",
  taxonomyRelease: {
    id: "shop-taxonomy-release-1",
    version: "1.0.0",
    status: "published" as const,
  },
  condition: "used" as const,
  publishedAt: new Date("2026-08-11T10:00:00.000Z"),
  seller: { displayName: "Seller One" },
})

function page(
  overrides: Partial<PublicListingCandidatePage> = {}
): PublicListingCandidatePage {
  return Object.freeze({
    items: Object.freeze([candidate]),
    nextSeek: null,
    hasMore: false,
    ...overrides,
  })
}

function dependencies(
  options: {
    page?: PublicListingCandidatePage
    rateDecision?: RateLimitDecision
    appConfig?: AppConfig
    categoryAllowed?: boolean
  } = {}
) {
  const rateInputs: RateLimitCheckInput[] = []
  const rateLimitAdapter: RateLimitAdapter = {
    async checkAndConsume(input) {
      rateInputs.push(input)
      return (
        options.rateDecision ?? {
          outcome: "allowed",
          policyVersion: "v1",
        }
      )
    },
  }
  const listPublicCandidates = vi.fn(async () => ({
    ok: true as const,
    value: options.page ?? page(),
  }))
  const deps: PublicDiscoveryDependencies = {
    loadConfig: () => options.appConfig ?? config,
    getRateLimitAdapter: async () => rateLimitAdapter,
    getRepository: async () => ({ listPublicCandidates }),
    isPublishedCategory: () => options.categoryAllowed ?? true,
    createRequestId: () => "request-public-1",
    createCorrelationId: () => "correlation-public-1",
    now: () => NOW,
  }
  return { deps, rateInputs, listPublicCandidates }
}

async function json(response: Response) {
  return response.json() as Promise<Record<string, unknown>>
}

describe("GET /api/v1/discovery?kind=listing", () => {
  it("returns the exact anonymous, PII-minimal, no-store ListingCardV1 envelope", async () => {
    const harness = dependencies()
    const request = new Request(
      "http://localhost:3000/api/v1/discovery?kind=listing"
    )
    expect(request.headers.has("cookie")).toBe(false)
    expect(request.headers.has("authorization")).toBe(false)

    const response = await handlePublicDiscovery(request, harness.deps)
    const body = await json(response)

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(response.headers.has("set-cookie")).toBe(false)
    expect(body).toEqual({
      data: [
        {
          listingId: LISTING_ID,
          title: "Vintage desk lamp",
          amountMinor: 42_000,
          currency: "SAR",
          categoryKey: "desk-accessories",
          condition: "used",
          publishedAt: "2026-08-11T10:00:00.000Z",
          seller: { displayName: "Seller One", avatarUrl: null },
          thumbnail: null,
        },
      ],
      meta: {
        apiVersion: "v1",
        requestId: "request-public-1",
        serverTime: NOW.toISOString(),
        page: { nextCursor: null, hasMore: false },
      },
    })
    expect(harness.listPublicCandidates).toHaveBeenCalledWith(
      {
        requestId: "request-public-1",
        correlationId: "correlation-public-1",
      },
      { mode: "newest", cursor: undefined, limit: 20 }
    )
    expect(harness.rateInputs).toHaveLength(1)
    expect(harness.rateInputs[0]).toMatchObject({
      action: PUBLIC_DISCOVERY_ACTION,
      cost: 1,
      policyVersion: "v1",
    })

    const wire = JSON.stringify(body).toLowerCase()
    for (const forbidden of [
      "userid",
      "email",
      "phone",
      "address",
      "iban",
      "roles",
      "capabilities",
      "moderation",
      "payment",
      "refund",
      "settlement",
      "shippingorigin",
      "uploadid",
      "r2",
      "signedurl",
      "scanstate",
    ]) {
      expect(wire).not.toContain(forbidden)
    }
  })

  it("rejects a mismatched forwarded host before discovery", async () => {
    const harness = dependencies()
    const response = await handlePublicDiscovery(
      new Request("http://localhost:3000/api/v1/discovery?kind=listing", {
        headers: {
          host: "localhost:3000",
          "x-forwarded-host": "evil.example",
        },
      }),
      harness.deps
    )

    expect(response.status).toBe(403)
    expect(harness.rateInputs).toHaveLength(0)
    expect(harness.listPublicCandidates).not.toHaveBeenCalled()
  })

  it("projects Arabic without cookies or Accept-Language", async () => {
    const harness = dependencies()
    const response = await handlePublicDiscovery(
      new Request(
        "http://localhost:3000/api/v1/discovery?kind=listing&locale=ar-SA"
      ),
      harness.deps
    )
    const body = await json(response)
    expect((body.data as Array<Record<string, unknown>>)[0]?.title).toBe(
      "مصباح مكتب كلاسيكي"
    )
  })

  it("returns an authoritative empty page without a fixture fallback", async () => {
    const harness = dependencies({
      page: page({ items: Object.freeze([]), nextSeek: null, hasMore: false }),
    })
    const response = await handlePublicDiscovery(
      new Request("http://localhost:3000/api/v1/discovery?kind=listing"),
      harness.deps
    )
    expect(await json(response)).toMatchObject({
      data: [],
      meta: { page: { nextCursor: null, hasMore: false } },
    })
  })

  it("serializes an empty intermediate scan page with its required continuation", async () => {
    const harness = dependencies({
      page: page({
        items: Object.freeze([]),
        nextSeek: {
          publishedAt: candidate.publishedAt,
          listingId: NEXT_ID,
        },
        hasMore: true,
      }),
    })
    const response = await handlePublicDiscovery(
      new Request("http://localhost:3000/api/v1/discovery?kind=listing"),
      harness.deps
    )
    const body = await json(response)
    expect(response.status).toBe(200)
    expect(body.data).toEqual([])
    expect(
      (body.meta as { page: { hasMore: boolean; nextCursor: string | null } })
        .page
    ).toMatchObject({
      hasMore: true,
      nextCursor: expect.stringMatching(/^v1\./u),
    })
  })

  it("issues and consumes a deterministic, query-bound cursor", async () => {
    const firstHarness = dependencies({
      page: page({
        nextSeek: {
          publishedAt: candidate.publishedAt,
          listingId: NEXT_ID,
        },
        hasMore: true,
      }),
    })
    const first = await handlePublicDiscovery(
      new Request(
        "http://localhost:3000/api/v1/discovery?kind=listing&limit=1"
      ),
      firstHarness.deps
    )
    const firstBody = await json(first)
    const cursor = (
      (firstBody.meta as Record<string, unknown>).page as Record<
        string,
        unknown
      >
    ).nextCursor as string
    expect(cursor).toMatch(/^v1\./u)

    const secondHarness = dependencies({
      page: page({ items: Object.freeze([]) }),
    })
    const second = await handlePublicDiscovery(
      new Request(
        `http://localhost:3000/api/v1/discovery?kind=listing&limit=2&cursor=${encodeURIComponent(cursor)}`
      ),
      secondHarness.deps
    )
    expect(second.status).toBe(200)
    expect(secondHarness.listPublicCandidates).toHaveBeenCalledWith(
      expect.anything(),
      {
        mode: "newest",
        limit: 2,
        cursor: {
          publishedAt: candidate.publishedAt,
          listingId: NEXT_ID,
        },
      }
    )

    const wrongLocale = await handlePublicDiscovery(
      new Request(
        `http://localhost:3000/api/v1/discovery?kind=listing&locale=ar-SA&cursor=${encodeURIComponent(cursor)}`
      ),
      dependencies().deps
    )
    expect(wrongLocale.status).toBe(400)
    expect(await json(wrongLocale)).toMatchObject({
      error: { code: "CURSOR_INVALID" },
    })
  })

  it("rejects invalid queries before rate limiting or repository access", async () => {
    const harness = dependencies()
    const response = await handlePublicDiscovery(
      new Request(
        "http://localhost:3000/api/v1/discovery?kind=listing&q=unsafe"
      ),
      harness.deps
    )
    expect(response.status).toBe(400)
    expect(await json(response)).toMatchObject({
      error: { code: "REQUEST_INVALID", requestId: "request-public-1" },
      meta: { apiVersion: "v1" },
    })
    expect(harness.rateInputs).toHaveLength(0)
    expect(harness.listPublicCandidates).not.toHaveBeenCalled()
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("returns bounded RATE_LIMITED and dependency errors", async () => {
    const limitedHarness = dependencies({
      rateDecision: {
        outcome: "limited",
        retryAfterSeconds: 17,
        policyVersion: "v1",
      },
    })
    const limited = await handlePublicDiscovery(
      new Request("http://localhost:3000/api/v1/discovery?kind=listing"),
      limitedHarness.deps
    )
    expect(limited.status).toBe(429)
    expect(limited.headers.get("retry-after")).toBe("17")
    expect(await json(limited)).toMatchObject({
      error: { code: "RATE_LIMITED" },
    })
    expect(limitedHarness.listPublicCandidates).not.toHaveBeenCalled()

    const unavailable = await handlePublicDiscovery(
      new Request("http://localhost:3000/api/v1/discovery?kind=listing"),
      dependencies({ categoryAllowed: false }).deps
    )
    expect(unavailable.status).toBe(503)
    expect(await json(unavailable)).toMatchObject({
      error: { code: "DEPENDENCY_UNAVAILABLE" },
    })
  })

  it("requires a trusted normalized proxy signal in production", async () => {
    const productionConfig = {
      ...config,
      runtime: {
        ...config.runtime,
        nodeEnv: "production",
        appEnv: "production",
        appOrigin: "https://jnbk.sa",
        publicAppUrl: "https://jnbk.sa",
      },
      requestSecurity: {
        ...config.requestSecurity,
        publicOrigin: "https://jnbk.sa",
        localDevelopmentOrigins: [],
        trustedProxy: {
          enabled: true,
          requiredIngressMarker: "edge",
          networkKeyMaterial: SECRET,
        },
      },
    } as AppConfig

    const spoofedHarness = dependencies({ appConfig: productionConfig })
    const spoofed = await handlePublicDiscovery(
      new Request("https://jnbk.sa/api/v1/discovery?kind=listing", {
        headers: {
          host: "jnbk.sa",
          "x-jnbk-ingress": "edge",
          "x-real-ip": "203.0.113.99",
        },
      }),
      spoofedHarness.deps
    )
    expect(spoofed.status).toBe(403)
    expect(spoofedHarness.rateInputs).toHaveLength(0)

    const trustedHarness = dependencies({ appConfig: productionConfig })
    const trusted = await handlePublicDiscovery(
      new Request("https://jnbk.sa/api/v1/discovery?kind=listing", {
        headers: {
          host: "jnbk.sa",
          "x-jnbk-ingress": "edge",
          "cf-connecting-ip": "203.0.113.99",
        },
      }),
      trustedHarness.deps
    )
    expect(trusted.status).toBe(200)
    expect(trustedHarness.rateInputs[0]?.networkKey).toMatch(/^[0-9a-f]{32}$/u)
    expect(trustedHarness.rateInputs[0]?.networkKey).not.toContain(
      "203.0.113.99"
    )

    const forwardedHostHarness = dependencies({ appConfig: productionConfig })
    const forwardedHost = await handlePublicDiscovery(
      new Request("https://jnbk.sa/api/v1/discovery?kind=listing", {
        headers: {
          host: "jnbk.sa",
          "x-forwarded-host": "evil.example",
          "x-jnbk-ingress": "edge",
          "cf-connecting-ip": "203.0.113.99",
        },
      }),
      forwardedHostHarness.deps
    )
    expect(forwardedHost.status).toBe(403)
    expect(await json(forwardedHost)).toMatchObject({
      error: { code: "ORIGIN_DENIED" },
    })
    expect(forwardedHostHarness.rateInputs).toHaveLength(0)
    expect(forwardedHostHarness.listPublicCandidates).not.toHaveBeenCalled()
  })

  it("sanitizes a thrown repository failure", async () => {
    const harness = dependencies()
    const response = await handlePublicDiscovery(
      new Request("http://localhost:3000/api/v1/discovery?kind=listing"),
      {
        ...harness.deps,
        getRepository: async () => ({
          async listPublicCandidates() {
            throw new Error("private database detail")
          },
        }),
      }
    )
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(JSON.stringify(await json(response))).not.toContain(
      "private database detail"
    )
  })

  it("keeps production route imports free of fixtures and authentication", () => {
    const root = process.cwd()
    const source = [
      "app/api/v1/discovery/route.ts",
      "lib/api/v1/public-discovery.ts",
      "lib/db/repositories/public-listing.repository.ts",
    ]
      .map((relative) => readFileSync(path.join(root, relative), "utf8"))
      .join("\n")
    expect(source).not.toMatch(
      /features\/discovery-(?:browse|preview)\/fixtures/u
    )
    expect(source).not.toMatch(/SHOP_LISTING_RECORDS|createShopBrowseAdapter/u)
    expect(source).not.toMatch(/Auth0|createAuth0Client|getSession/u)
    expect(source).not.toMatch(/bearer|authorization|cookie/iu)
  })
})
