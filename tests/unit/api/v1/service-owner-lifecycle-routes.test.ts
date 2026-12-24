import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  createRuntime: vi.fn(),
  authorizeEnabledOwner: vi.fn(),
  loadDraftDependencies: vi.fn(),
  resolveDraftOwnerScope: vi.fn(),
  findOwnedHead: vi.fn(),
  providerRate: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  archive: vi.fn(),
  startReplacement: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/services/gigs/service-owner-lifecycle-runtime", () => ({
  createServiceOwnerLifecycleRuntimeDependencies: mocks.createRuntime,
}))

vi.mock("@/lib/api/v1/private-service-draft-route", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/api/v1/private-service-draft-route")
    >()
  return {
    ...actual,
    loadPrivateServiceDraftRouteDependencies: mocks.loadDraftDependencies,
  }
})

vi.mock(
  "@/lib/services/gigs/private-draft-application",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/services/gigs/private-draft-application")
      >()
    return {
      ...actual,
      resolvePrivateServiceDraftOwnerScope: mocks.resolveDraftOwnerScope,
    }
  }
)

vi.mock(
  "@/lib/services/gigs/service-owner-lifecycle-rate-limit",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/services/gigs/service-owner-lifecycle-rate-limit")
      >()
    return {
      ...actual,
      checkServiceOwnerLifecycleProviderRateLimit: mocks.providerRate,
    }
  }
)

vi.mock(
  "@/lib/services/gigs/service-owner-lifecycle-application",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/services/gigs/service-owner-lifecycle-application")
      >()
    return {
      ...actual,
      pauseServicePublication: mocks.pause,
      resumeServicePublication: mocks.resume,
      archiveServiceGig: mocks.archive,
      startServiceGigReplacement: mocks.startReplacement,
    }
  }
)

vi.mock("@/lib/db/client", () => ({
  connectMongo: vi.fn(async () => ({ db: () => ({ marker: "db" }) })),
}))

import { POST as pausePost } from "@/app/api/v1/account/services/[serviceId]/commands/pause/route"
import { POST as resumePost } from "@/app/api/v1/account/services/[serviceId]/commands/resume/route"
import { POST as archivePost } from "@/app/api/v1/account/services/[serviceId]/commands/archive/route"
import { POST as startReplacementPost } from "@/app/api/v1/account/services/[serviceId]/commands/start-replacement/route"
import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"
import { parseInternalUserId } from "@/lib/db/object-id"
import { repositorySuccess } from "@/lib/db/repositories/repository.types"

const OWNER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const PROVIDER_ID = "10000000-0000-4000-8000-000000000777"
const SERVICE_ID = "20000000-0000-4000-8000-000000000777"
const PUBLICATION_ID = "30000000-0000-4000-8000-000000000777"
const REQUEST_ID = "owner-lifecycle-route-test"
const IDEMPOTENCY_KEY = "owner-lifecycle-command-key"
const KEY_MATERIAL = "k".repeat(32)

function authContext(): AuthenticatedAccountApiContext {
  return Object.freeze({
    config: Object.freeze({
      runtime: { appEnv: "test" },
      mongodb: { dbName: "jnbk" },
      session: { secret: "test-session-secret" },
      idempotency: { fingerprintKey: KEY_MATERIAL },
      servicePricing: { policy: { version: "test-pricing" } },
      serviceRetention: { policySet: { policyVersion: "test-retention" } },
    }),
    repositoryContext: Object.freeze({
      requestId: REQUEST_ID,
      correlationId: REQUEST_ID,
      actorUserId: OWNER_ID,
      securityVersion: 1,
    }),
    principal: Object.freeze({
      userId: OWNER_ID,
      accountState: "enabled" as const,
    }),
  }) as AuthenticatedAccountApiContext
}

function guarded(body: Record<string, unknown>) {
  return Object.freeze({
    ok: true as const,
    requestId: REQUEST_ID,
    auth: authContext(),
    body,
    rateLimit: Object.freeze({ outcome: "allowed" as const }),
    metadata: Object.freeze({
      targetOrigin: "http://localhost:3000",
      networkDigest: "network-digest",
      actionId: "test-action",
    }),
  })
}

function request(path: string, body: Record<string, unknown>, withKey = true) {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(withKey ? { "Idempotency-Key": IDEMPOTENCY_KEY } : {}),
    },
    body: JSON.stringify(body),
  })
}

function context(serviceId = SERVICE_ID) {
  return Object.freeze({ params: Promise.resolve({ serviceId }) })
}

const publicationDto = Object.freeze({
  serviceId: SERVICE_ID,
  version: 9,
  visibilityState: "PAUSED" as const,
  activePublication: Object.freeze({
    publicationId: PUBLICATION_ID,
    revision: 1,
  }),
})

const draftDto = Object.freeze({ serviceId: SERVICE_ID, version: 9 })

const routes = [
  {
    name: "pause",
    post: pausePost,
    action: "service.gig.publication.pause",
    app: mocks.pause,
    body: { expectedVersion: 8 },
    status: 200,
    value: publicationDto,
    capabilityBinding: false,
  },
  {
    name: "resume",
    post: resumePost,
    action: "service.gig.publication.resume",
    app: mocks.resume,
    body: { expectedVersion: 8 },
    status: 200,
    value: { ...publicationDto, visibilityState: "ACTIVE" },
    capabilityBinding: true,
  },
  {
    name: "archive",
    post: archivePost,
    action: "service.gig.archive",
    app: mocks.archive,
    body: { expectedVersion: 8, reasonCode: "owner-archive" },
    status: 200,
    value: draftDto,
    capabilityBinding: false,
  },
  {
    name: "start-replacement",
    post: startReplacementPost,
    action: "service.gig.replacement.start",
    app: mocks.startReplacement,
    body: { expectedVersion: 8 },
    status: 201,
    value: draftDto,
    capabilityBinding: true,
  },
] as const

beforeEach(() => {
  vi.resetAllMocks()
  const runtimeDependencies = Object.freeze({
    authorizeEnabledOwner: mocks.authorizeEnabledOwner,
  })
  mocks.createRuntime.mockReturnValue(runtimeDependencies)
  mocks.authorizeEnabledOwner.mockResolvedValue({
    ok: true,
    value: {
      scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
      head: { serviceId: SERVICE_ID },
    },
  })
  mocks.loadDraftDependencies.mockResolvedValue({
    serviceGigs: { findOwnedHead: mocks.findOwnedHead },
  })
  mocks.resolveDraftOwnerScope.mockResolvedValue({
    ok: true,
    value: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
  })
  mocks.findOwnedHead.mockResolvedValue(
    repositorySuccess({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
    })
  )
  mocks.providerRate.mockResolvedValue({ outcome: "allowed" })
  for (const route of routes) {
    route.app.mockResolvedValue({
      ok: true,
      value: route.value,
      statusCode: route.status,
      idempotent: false,
    })
  }
})

describe("T2B7A owner lifecycle route security", () => {
  it.each(routes)(
    "$name composes auth/origin/CSRF, strict input, idempotency, owner scope, provider rate, and application",
    async (route) => {
      mocks.guard.mockResolvedValueOnce(guarded(route.body))
      const routeRequest = request(
        `/api/v1/account/services/${SERVICE_ID}/commands/${route.name}`,
        route.body
      )

      const response = await route.post(routeRequest, context())

      expect(response.status).toBe(route.status)
      expect(response.headers.get("cache-control")).toBe("no-store")
      expect(mocks.guard).toHaveBeenCalledWith(routeRequest, {
        actionId: route.action,
        rateLimitCost: 1,
        jsonLimits: expect.objectContaining({ maxArrayLength: 0 }),
      })
      expect(mocks.providerRate).toHaveBeenCalledWith(
        expect.objectContaining({
          actionId: route.action,
          providerProfileId: PROVIDER_ID,
        })
      )
      expect(route.app).toHaveBeenCalledWith(
        expect.objectContaining({
          principal: { userId: OWNER_ID, accountState: "enabled" },
          repositoryContext: expect.objectContaining({ actorUserId: OWNER_ID }),
        }),
        SERVICE_ID,
        route.body,
        fingerprintIdempotencyKey(IDEMPOTENCY_KEY, authContext().config),
        expect.any(Object)
      )
      if (route.capabilityBinding) {
        expect(mocks.resolveDraftOwnerScope).toHaveBeenCalled()
        expect(mocks.findOwnedHead).toHaveBeenCalled()
      } else {
        expect(mocks.authorizeEnabledOwner).toHaveBeenCalled()
      }
    }
  )

  it.each(routes)(
    "$name stops every guard denial before route parameters",
    async (route) => {
      const then = vi.fn()
      mocks.guard.mockResolvedValueOnce({
        ok: false,
        response: Response.json(
          { error: { code: "ORIGIN_DENIED", requestId: REQUEST_ID } },
          { status: 403 }
        ),
      })

      const response = await route.post(
        request(
          `/api/v1/account/services/${SERVICE_ID}/commands/${route.name}`,
          route.body
        ),
        { params: { then } as unknown as Promise<{ serviceId: string }> }
      )

      expect(response.status).toBe(403)
      expect(then).not.toHaveBeenCalled()
      expect(route.app).not.toHaveBeenCalled()
    }
  )

  it.each(routes)(
    "$name rejects client-derived authority fields",
    async (route) => {
      const forged = { ...route.body, ownerUserId: OWNER_ID }
      mocks.guard.mockResolvedValueOnce(guarded(forged))

      const response = await route.post(
        request(
          `/api/v1/account/services/${SERVICE_ID}/commands/${route.name}`,
          forged
        ),
        context()
      )
      const payload = await response.json()

      expect(response.status).toBe(422)
      expect(payload.error.code).toBe("VALIDATION_FAILED")
      expect(mocks.providerRate).not.toHaveBeenCalled()
      expect(route.app).not.toHaveBeenCalled()
    }
  )

  it.each(routes)(
    "$name requires idempotency before owner lookup",
    async (route) => {
      mocks.guard.mockResolvedValueOnce(guarded(route.body))

      const response = await route.post(
        request(
          `/api/v1/account/services/${SERVICE_ID}/commands/${route.name}`,
          route.body,
          false
        ),
        context()
      )

      expect(response.status).toBe(400)
      expect(mocks.providerRate).not.toHaveBeenCalled()
      expect(route.app).not.toHaveBeenCalled()
    }
  )

  it.each(routes)(
    "$name fails closed when the provider limiter is unavailable",
    async (route) => {
      mocks.guard.mockResolvedValueOnce(guarded(route.body))
      mocks.providerRate.mockResolvedValueOnce({ outcome: "unavailable" })

      const response = await route.post(
        request(
          `/api/v1/account/services/${SERVICE_ID}/commands/${route.name}`,
          route.body
        ),
        context()
      )
      const text = await response.text()

      expect(response.status).toBe(503)
      expect(text).not.toMatch(/providerProfileId|ownerUserId|mongodb/i)
      expect(route.app).not.toHaveBeenCalled()
    }
  )
})
