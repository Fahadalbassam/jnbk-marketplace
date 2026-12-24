import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  accountFailureResponse: vi.fn(),
  dependencyResponse: vi.fn(),
  internalResponse: vi.fn(),
  getAuthenticatedContext: vi.fn(),
  guard: vi.fn(),
  connectMongo: vi.fn(),
  db: vi.fn(),
  createRuntimeDependencies: vi.fn(),
  createDraft: vi.fn(),
  listDrafts: vi.fn(),
  resolveOwnerScope: vi.fn(),
  readDraft: vi.fn(),
  updateDraft: vi.fn(),
  listAuthoringCategories: vi.fn(),
  resolveAuthoringCategorySpec: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  accountApiContextFailureResponse: mocks.accountFailureResponse,
  accountApiDependencyUnavailableResponse: mocks.dependencyResponse,
  accountApiInternalErrorResponse: mocks.internalResponse,
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedContext,
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

vi.mock("@/lib/services/gigs/private-draft-runtime", () => ({
  createPrivateServiceDraftRuntimeDependencies: mocks.createRuntimeDependencies,
}))

vi.mock("@/lib/services/gigs/authoring-catalog", () => ({
  listServiceAuthoringCategories: mocks.listAuthoringCategories,
  resolveServiceAuthoringCategorySpec: mocks.resolveAuthoringCategorySpec,
}))

vi.mock("@/lib/services/gigs/private-draft-application", () => ({
  CREATE_PRIVATE_SERVICE_DRAFT_OPERATION: "service.gig.draft.create",
  UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION: "service.gig.draft.update",
  createPrivateServiceDraft: mocks.createDraft,
  listPrivateServiceDrafts: mocks.listDrafts,
  resolvePrivateServiceDraftOwnerScope: mocks.resolveOwnerScope,
  readPrivateServiceDraft: mocks.readDraft,
  updatePrivateServiceDraft: mocks.updateDraft,
}))

import { GET as catalogGet } from "@/app/api/v1/account/services/[serviceId]/authoring-catalog/route"
import {
  GET as detailGet,
  PATCH as detailPatch,
} from "@/app/api/v1/account/services/[serviceId]/route"
import {
  GET as collectionGet,
  POST as collectionPost,
} from "@/app/api/v1/account/services/route"
import { privateServiceDraftFailureResponse } from "@/lib/api/v1/private-service-draft-route"
import {
  decodeServiceGigOwnerCursor,
  encodeServiceGigOwnerCursor,
  serviceGigOwnerCursorIdentity,
} from "@/lib/api/v1/service-gig-owner-cursor"
import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"
import { parseInternalUserId } from "@/lib/db/object-id"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const PROVIDER_PROFILE_ID = "10000000-0000-4000-8000-000000000777"
const OTHER_PROVIDER_PROFILE_ID = "10000000-0000-4000-8000-000000000888"
const SERVICE_ID = "20000000-0000-4000-8000-000000000777"
const REQUEST_ID = "request-service-draft-route"
const CURSOR_SECRET = "service-owner-cursor-secret-that-is-long-enough-v1"
const IDEMPOTENCY_KEY = "service-draft-key-0001"
const NOW = new Date("2026-08-20T08:30:00.000Z")

const draftDto = Object.freeze({
  serviceId: SERVICE_ID,
  content: Object.freeze({ title: "Private draft" }),
  releaseRefs: Object.freeze({
    taxonomy: Object.freeze({
      kind: "service-taxonomy",
      id: "taxonomy-release",
      version: "1.0.0",
    }),
    gigSchema: Object.freeze({
      kind: "service-gig-schema",
      id: "gig-release",
      version: "1.0.0",
    }),
    briefSchema: null,
  }),
  states: Object.freeze({
    draftState: "DRAFT",
    readinessState: "INCOMPLETE",
    moderationState: "NOT_SUBMITTED",
    visibilityState: "UNPUBLISHED",
    adminSuppressionState: "NONE",
  }),
  readiness: null,
  version: 1,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
})

const summaryDto = Object.freeze({
  serviceId: SERVICE_ID,
  title: "Private draft",
  categoryKey: null,
  states: draftDto.states,
  version: 1,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
})

const pricingPolicy = Object.freeze({ version: "pricing-policy" })
const retentionPolicySet = Object.freeze({ policyVersion: "retention-policy" })
const runtimeDependencies = Object.freeze({ marker: "service-runtime" })
const client = Object.freeze({ db: mocks.db })

function apiError(status: number, code: string, requestId = REQUEST_ID) {
  return Response.json(
    { error: { code, message: "Safe error.", requestId } },
    { status }
  )
}

function authenticatedContext() {
  return {
    ok: true as const,
    config: {
      runtime: { appEnv: "test" as const },
      mongodb: { dbName: "jnbk-test" },
      session: { secret: CURSOR_SECRET },
      idempotency: { fingerprintKey: "service-idempotency-secret-v1" },
      servicePricing: { policy: pricingPolicy },
      serviceRetention: { policySet: retentionPolicySet },
    },
    repositories: {},
    repositoryContext: {
      requestId: REQUEST_ID,
      correlationId: "correlation-service-draft-route",
      actorUserId: OWNER,
      securityVersion: 1,
    },
    principal: {
      userId: OWNER,
      accountState: "enabled" as const,
      onboardingState: "in_progress" as const,
      locale: "en" as const,
      identityLinkId: "identity-link",
      authenticatedAt: NOW,
    },
    securityVersion: 1,
    webSessionRef: "web-session",
    webSession: {},
  }
}

function guardSuccess(body: Record<string, unknown> | null) {
  return Object.freeze({
    ok: true as const,
    requestId: REQUEST_ID,
    auth: authenticatedContext(),
    body,
    rateLimit: Object.freeze({ outcome: "allowed" as const }),
    metadata: Object.freeze({
      targetOrigin: "http://localhost:3000",
      networkDigest: "network-digest",
      actionId: "service.gig.draft",
    }),
  })
}

function postRequest(
  headers: Record<string, string> = { "Idempotency-Key": IDEMPOTENCY_KEY }
) {
  return new Request("http://localhost:3000/api/v1/account/services", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ content: { title: "ignored request stream" } }),
  })
}

function patchRequest(
  serviceId = SERVICE_ID,
  headers: Record<string, string> = { "Idempotency-Key": IDEMPOTENCY_KEY }
) {
  return new Request(
    `http://localhost:3000/api/v1/account/services/${serviceId}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ expectedVersion: 99 }),
    }
  )
}

function detailContext(serviceId = SERVICE_ID) {
  return Object.freeze({ params: Promise.resolve({ serviceId }) })
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.accountFailureResponse.mockImplementation((failure) =>
    apiError(failure.status, failure.code, failure.requestId)
  )
  mocks.dependencyResponse.mockImplementation((requestId) =>
    apiError(503, "DEPENDENCY_UNAVAILABLE", requestId)
  )
  mocks.internalResponse.mockImplementation((requestId) =>
    apiError(500, "INTERNAL_ERROR", requestId)
  )
  mocks.getAuthenticatedContext.mockResolvedValue(authenticatedContext())
  mocks.guard.mockResolvedValue(guardSuccess({ content: {} }))
  mocks.db.mockReturnValue(Object.freeze({ marker: "db" }))
  mocks.connectMongo.mockResolvedValue(client)
  mocks.createRuntimeDependencies.mockReturnValue(runtimeDependencies)
  mocks.resolveOwnerScope.mockResolvedValue({
    ok: true,
    value: Object.freeze({
      ownerUserId: OWNER,
      providerProfileId: PROVIDER_PROFILE_ID,
    }),
  })
  mocks.createDraft.mockResolvedValue({
    ok: true,
    value: draftDto,
    statusCode: 201,
  })
  mocks.listDrafts.mockResolvedValue({
    ok: true,
    value: Object.freeze({
      items: Object.freeze([summaryDto]),
      hasMore: false,
      nextPosition: null,
    }),
  })
  mocks.readDraft.mockResolvedValue({ ok: true, value: draftDto })
  mocks.updateDraft.mockResolvedValue({ ok: true, value: draftDto })
})

describe("POST /api/v1/account/services", () => {
  it("uses guarded JSON, create cost 2, action-scoped idempotency, and server runtime context", async () => {
    const guardedBody = Object.freeze({ content: Object.freeze({}) })
    mocks.guard.mockResolvedValueOnce(guardSuccess(guardedBody))
    const request = postRequest()

    const response = await collectionPost(request)
    const payload = await response.json()

    expect(response.status).toBe(201)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(payload.data).toEqual(draftDto)
    expect(request.bodyUsed).toBe(false)
    expect(mocks.guard).toHaveBeenCalledWith(request, {
      actionId: "service.gig.draft.create",
      rateLimitCost: 2,
    })
    expect(mocks.createRuntimeDependencies).toHaveBeenCalledWith({
      client,
      db: { marker: "db" },
    })
    expect(mocks.createDraft).toHaveBeenCalledWith(
      {
        principal: { userId: OWNER, accountState: "enabled" },
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
        environment: "test",
        pricingPolicy,
        retentionPolicySet,
      },
      guardedBody,
      fingerprintIdempotencyKey(
        IDEMPOTENCY_KEY,
        authenticatedContext().config as never
      ),
      runtimeDependencies
    )
  })

  it.each([
    ["missing auth", 401, "AUTHENTICATION_REQUIRED"],
    ["disabled account", 403, "ACCOUNT_STATE_DENIED"],
    ["cross-site request", 403, "ORIGIN_DENIED"],
    ["invalid CSRF", 403, "ORIGIN_DENIED"],
    ["unsupported content type", 415, "CONTENT_TYPE_UNSUPPORTED"],
    ["malformed JSON", 400, "REQUEST_INVALID"],
    ["rate limit", 429, "RATE_LIMITED"],
    ["guard dependency", 503, "DEPENDENCY_UNAVAILABLE"],
  ])(
    "passes through %s guard rejection before runtime work",
    async (_scenario, status, code) => {
      mocks.guard.mockResolvedValueOnce({
        ok: false,
        response: apiError(status, code),
      })

      const response = await collectionPost(postRequest())

      expect(response.status).toBe(status)
      expect(mocks.connectMongo).not.toHaveBeenCalled()
      expect(mocks.createDraft).not.toHaveBeenCalled()
    }
  )

  it.each([
    [{}, "IDEMPOTENCY_KEY_REQUIRED"],
    [{ "Idempotency-Key": "bad key" }, "IDEMPOTENCY_KEY_INVALID"],
  ])(
    "rejects an invalid idempotency boundary before dependencies",
    async (headers, code) => {
      const response = await collectionPost(postRequest(headers))
      const payload = await response.json()

      expect(response.status).toBe(400)
      expect(payload.error.code).toBe(code)
      expect(mocks.connectMongo).not.toHaveBeenCalled()
      expect(mocks.createDraft).not.toHaveBeenCalled()
    }
  )

  it("sanitizes a runtime connection failure", async () => {
    mocks.connectMongo.mockRejectedValueOnce(
      new Error("mongodb://private-host/service-secret")
    )

    const response = await collectionPost(postRequest())
    const text = await response.text()

    expect(response.status).toBe(503)
    expect(text).toContain("DEPENDENCY_UNAVAILABLE")
    expect(text).not.toMatch(/private-host|service-secret/i)
    expect(mocks.createDraft).not.toHaveBeenCalled()
  })

  it("lets a parsed null payload reach strict application validation", async () => {
    mocks.guard.mockResolvedValueOnce(guardSuccess(null))
    mocks.createDraft.mockResolvedValueOnce({
      ok: false,
      code: "VALIDATION_FAILED",
    })

    const response = await collectionPost(postRequest())

    expect(response.status).toBe(422)
    expect(mocks.createDraft).toHaveBeenCalledWith(
      expect.any(Object),
      null,
      expect.any(String),
      runtimeDependencies
    )
  })
})

describe("GET /api/v1/account/services", () => {
  it("requires account authentication without invoking the mutation guard", async () => {
    mocks.getAuthenticatedContext.mockResolvedValueOnce({
      ok: false,
      requestId: REQUEST_ID,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
    })

    const response = await collectionGet(
      new Request("http://localhost:3000/api/v1/account/services")
    )

    expect(response.status).toBe(401)
    expect(mocks.guard).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.resolveOwnerScope).not.toHaveBeenCalled()
  })

  it("enforces the exact owner/provider authority before listing", async () => {
    mocks.resolveOwnerScope.mockResolvedValueOnce({
      ok: false,
      code: "AUTHORIZATION_DENIED",
    })

    const response = await collectionGet(
      new Request("http://localhost:3000/api/v1/account/services")
    )
    const payload = await response.json()

    expect(response.status).toBe(403)
    expect(payload.error.code).toBe("AUTHORIZATION_DENIED")
    expect(mocks.listDrafts).not.toHaveBeenCalled()
  })

  it("uses account auth without CSRF and emits a scope-bound opaque next cursor", async () => {
    const nextPosition = Object.freeze({
      updatedAt: NOW,
      serviceId: SERVICE_ID,
    })
    mocks.listDrafts.mockResolvedValueOnce({
      ok: true,
      value: Object.freeze({
        items: Object.freeze([summaryDto]),
        hasMore: true,
        nextPosition,
      }),
    })

    const response = await collectionGet(
      new Request(
        "http://localhost:3000/api/v1/account/services?limit=2&draftState=REJECTED"
      )
    )
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(mocks.getAuthenticatedContext).toHaveBeenCalledTimes(1)
    expect(mocks.guard).not.toHaveBeenCalled()
    expect(mocks.resolveOwnerScope).toHaveBeenCalledBefore(mocks.listDrafts)
    expect(mocks.listDrafts).toHaveBeenCalledWith(
      expect.objectContaining({
        principal: { userId: OWNER, accountState: "enabled" },
      }),
      { draftState: "REJECTED", limit: 2 },
      runtimeDependencies
    )
    const identity = serviceGigOwnerCursorIdentity({
      ownerUserId: OWNER,
      providerProfileId: PROVIDER_PROFILE_ID,
      draftState: "REJECTED",
    })
    expect(
      decodeServiceGigOwnerCursor(
        payload.meta.page.nextCursor,
        identity,
        CURSOR_SECRET
      )
    ).toEqual(nextPosition)
    expect(payload.meta.page.hasMore).toBe(true)
    expect(payload.meta.page.nextCursor).not.toContain(OWNER)
    expect(payload.meta.page.nextCursor).not.toContain(PROVIDER_PROFILE_ID)
  })

  it("decodes an incoming cursor only after resolving exact owner scope", async () => {
    const identity = serviceGigOwnerCursorIdentity({
      ownerUserId: OWNER,
      providerProfileId: PROVIDER_PROFILE_ID,
      draftState: "DRAFT",
    })
    const position = Object.freeze({ updatedAt: NOW, serviceId: SERVICE_ID })
    const cursor = encodeServiceGigOwnerCursor(
      position,
      identity,
      CURSOR_SECRET
    )

    const response = await collectionGet(
      new Request(
        `http://localhost:3000/api/v1/account/services?cursor=${cursor}`
      )
    )

    expect(response.status).toBe(200)
    expect(mocks.resolveOwnerScope).toHaveBeenCalledBefore(mocks.listDrafts)
    expect(mocks.listDrafts).toHaveBeenCalledWith(
      expect.any(Object),
      { draftState: "DRAFT", limit: 20, cursor: position },
      runtimeDependencies
    )
  })

  it("rejects a cursor bound to another provider after owner authorization", async () => {
    const foreignIdentity = serviceGigOwnerCursorIdentity({
      ownerUserId: OWNER,
      providerProfileId: OTHER_PROVIDER_PROFILE_ID,
      draftState: "DRAFT",
    })
    const cursor = encodeServiceGigOwnerCursor(
      { updatedAt: NOW, serviceId: SERVICE_ID },
      foreignIdentity,
      CURSOR_SECRET
    )

    const response = await collectionGet(
      new Request(
        `http://localhost:3000/api/v1/account/services?cursor=${cursor}`
      )
    )
    const payload = await response.json()

    expect(response.status).toBe(400)
    expect(payload.error.code).toBe("CURSOR_INVALID")
    expect(mocks.resolveOwnerScope).toHaveBeenCalledTimes(1)
    expect(mocks.listDrafts).not.toHaveBeenCalled()
  })

  it("fails closed on an inconsistent application page boundary", async () => {
    mocks.listDrafts.mockResolvedValueOnce({
      ok: true,
      value: Object.freeze({
        items: Object.freeze([summaryDto]),
        hasMore: true,
        nextPosition: null,
      }),
    })

    const response = await collectionGet(
      new Request("http://localhost:3000/api/v1/account/services")
    )

    expect(response.status).toBe(500)
    expect(await response.text()).toContain("INTERNAL_ERROR")
  })

  it.each([
    ["?unknown=value", "REQUEST_INVALID", 400],
    ["?limit=50", "VALIDATION_FAILED", 422],
    ["?draftState=DRAFT&draftState=DRAFT", "REQUEST_INVALID", 400],
  ])(
    "rejects the narrow query %s after auth and before runtime",
    async (search, code, status) => {
      const response = await collectionGet(
        new Request(`http://localhost:3000/api/v1/account/services${search}`)
      )
      const payload = await response.json()

      expect(response.status).toBe(status)
      expect(payload.error.code).toBe(code)
      expect(mocks.getAuthenticatedContext).toHaveBeenCalledTimes(1)
      expect(mocks.connectMongo).not.toHaveBeenCalled()
      expect(mocks.listDrafts).not.toHaveBeenCalled()
    }
  )
})

describe("GET /api/v1/account/services/[serviceId]", () => {
  it("authenticates before awaiting/classifying the ID and delegates owner lookup", async () => {
    const response = await detailGet(
      new Request(
        `http://localhost:3000/api/v1/account/services/${SERVICE_ID}`
      ),
      detailContext()
    )
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual(draftDto)
    expect(mocks.guard).not.toHaveBeenCalled()
    expect(mocks.readDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        principal: { userId: OWNER, accountState: "enabled" },
      }),
      SERVICE_ID,
      runtimeDependencies
    )
  })

  it("returns auth failure without touching route params or runtime", async () => {
    const then = vi.fn()
    mocks.getAuthenticatedContext.mockResolvedValueOnce({
      ok: false,
      requestId: REQUEST_ID,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
    })

    const response = await detailGet(
      new Request("http://localhost:3000/api/v1/account/services/not-an-id"),
      { params: { then } as unknown as Promise<{ serviceId: string }> }
    )

    expect(response.status).toBe(401)
    expect(then).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.readDraft).not.toHaveBeenCalled()
  })

  it.each(["not-an-id", "20000000-0000-4000-8000-000000000888"])(
    "returns the same non-leaking not-found response for %s",
    async (serviceId) => {
      mocks.readDraft.mockResolvedValueOnce({
        ok: false,
        code: "RESOURCE_NOT_FOUND",
      })

      const response = await detailGet(
        new Request(
          `http://localhost:3000/api/v1/account/services/${serviceId}`
        ),
        detailContext(serviceId)
      )
      const payload = await response.json()

      expect(response.status).toBe(404)
      expect(payload.error.code).toBe("RESOURCE_NOT_FOUND")
      expect(payload.error.message).toBe("The Service was not found.")
    }
  )
})

describe("PATCH /api/v1/account/services/[serviceId]", () => {
  it("uses guarded JSON, update cost 1, awaited params, and idempotency fingerprint", async () => {
    const guardedBody = Object.freeze({
      expectedVersion: 1,
      patch: Object.freeze({ title: "Updated" }),
    })
    mocks.guard.mockResolvedValueOnce(guardSuccess(guardedBody))
    const request = patchRequest()

    const response = await detailPatch(request, detailContext())

    expect(response.status).toBe(200)
    expect(request.bodyUsed).toBe(false)
    expect(mocks.guard).toHaveBeenCalledWith(request, {
      actionId: "service.gig.draft.update",
      rateLimitCost: 1,
    })
    expect(mocks.updateDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        principal: { userId: OWNER, accountState: "enabled" },
      }),
      SERVICE_ID,
      guardedBody,
      fingerprintIdempotencyKey(
        IDEMPOTENCY_KEY,
        authenticatedContext().config as never
      ),
      runtimeDependencies
    )
  })

  it.each([
    ["missing auth", 401, "AUTHENTICATION_REQUIRED"],
    ["disabled account", 403, "ACCOUNT_STATE_DENIED"],
    ["cross-site request", 403, "ORIGIN_DENIED"],
    ["invalid CSRF", 403, "ORIGIN_DENIED"],
    ["unsupported content type", 415, "CONTENT_TYPE_UNSUPPORTED"],
    ["malformed JSON", 400, "REQUEST_INVALID"],
    ["rate limit", 429, "RATE_LIMITED"],
    ["guard dependency", 503, "DEPENDENCY_UNAVAILABLE"],
  ])(
    "stops on %s guard rejection before awaiting the ID or loading runtime",
    async (_scenario, status, code) => {
      const then = vi.fn()
      mocks.guard.mockResolvedValueOnce({
        ok: false,
        response: apiError(status, code),
      })

      const response = await detailPatch(patchRequest("not-an-id"), {
        params: { then } as unknown as Promise<{ serviceId: string }>,
      })

      expect(response.status).toBe(status)
      expect(then).not.toHaveBeenCalled()
      expect(mocks.connectMongo).not.toHaveBeenCalled()
      expect(mocks.updateDraft).not.toHaveBeenCalled()
    }
  )

  it("maps stale CAS versions to the canonical conflict", async () => {
    mocks.updateDraft.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
    })

    const response = await detailPatch(patchRequest(), detailContext())
    const payload = await response.json()

    expect(response.status).toBe(409)
    expect(payload.error.code).toBe("VERSION_CONFLICT")
  })

  it("lets a parsed null payload reach strict update validation", async () => {
    mocks.guard.mockResolvedValueOnce(guardSuccess(null))
    mocks.updateDraft.mockResolvedValueOnce({
      ok: false,
      code: "VALIDATION_FAILED",
    })

    const response = await detailPatch(patchRequest(), detailContext())

    expect(response.status).toBe(422)
    expect(mocks.updateDraft).toHaveBeenCalledWith(
      expect.any(Object),
      SERVICE_ID,
      null,
      expect.any(String),
      runtimeDependencies
    )
  })
})

describe("private draft failure mapper", () => {
  it.each([
    ["AUTHORIZATION_DENIED", 403, "AUTHORIZATION_DENIED"],
    ["CURSOR_INVALID", 400, "CURSOR_INVALID"],
    ["DEPENDENCY_UNAVAILABLE", 503, "DEPENDENCY_UNAVAILABLE"],
    ["FEATURE_UNAVAILABLE", 503, "FEATURE_UNAVAILABLE"],
    [
      "IDEMPOTENCY_CONFLICT",
      409,
      "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST",
    ],
    [
      "IDEMPOTENCY_OPERATION_IN_PROGRESS",
      409,
      "IDEMPOTENCY_OPERATION_IN_PROGRESS",
    ],
    ["INTERNAL_ERROR", 500, "INTERNAL_ERROR"],
    ["RESOURCE_NOT_FOUND", 404, "RESOURCE_NOT_FOUND"],
    ["RESOURCE_STATE_INVALID", 409, "RESOURCE_STATE_INVALID"],
    ["VALIDATION_FAILED", 422, "VALIDATION_FAILED"],
    ["VERSION_CONFLICT", 409, "VERSION_CONFLICT"],
    ["WRITE_OUTCOME_UNCERTAIN", 409, "WRITE_OUTCOME_UNCERTAIN"],
  ] as const)("maps %s to %s/%s", async (failure, status, code) => {
    const response = privateServiceDraftFailureResponse(REQUEST_ID, failure)
    const payload = await response.json()

    expect(response.status).toBe(status)
    expect(payload.error.code).toBe(code)
    expect(JSON.stringify(payload)).not.toMatch(
      /mongodb|providerProfileId|ownerUserId/i
    )
  })
})

describe("GET /api/v1/account/services/[serviceId]/authoring-catalog", () => {
  function catalogRequest(query = "locale=en") {
    return new Request(
      `http://localhost:3000/api/v1/account/services/${SERVICE_ID}/authoring-catalog?${query}`
    )
  }

  it("requires authentication before reading anything", async () => {
    const then = vi.fn()
    mocks.getAuthenticatedContext.mockResolvedValueOnce({
      ok: false,
      requestId: REQUEST_ID,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
    })

    const response = await catalogGet(catalogRequest(), {
      params: { then } as unknown as Promise<{ serviceId: string }>,
    })

    expect(response.status).toBe(401)
    expect(then).not.toHaveBeenCalled()
    expect(mocks.readDraft).not.toHaveBeenCalled()
    expect(mocks.listAuthoringCategories).not.toHaveBeenCalled()
  })

  it("enforces owner scope through the owner draft read", async () => {
    mocks.listAuthoringCategories.mockReturnValue([])

    await catalogGet(catalogRequest(), detailContext())

    expect(mocks.readDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        principal: { userId: OWNER, accountState: "enabled" },
      }),
      SERVICE_ID,
      runtimeDependencies
    )
  })

  it("does not disclose another owner's Service", async () => {
    mocks.readDraft.mockResolvedValueOnce({
      ok: false,
      code: "RESOURCE_NOT_FOUND",
    })

    const response = await catalogGet(catalogRequest(), detailContext())
    const payload = await response.json()

    expect(response.status).toBe(404)
    expect(payload.error.code).toBe("RESOURCE_NOT_FOUND")
    expect(mocks.listAuthoringCategories).not.toHaveBeenCalled()
    expect(mocks.resolveAuthoringCategorySpec).not.toHaveBeenCalled()
  })

  it("projects from the draft's frozen releases, never from the query", async () => {
    mocks.resolveAuthoringCategorySpec.mockReturnValue(null)

    await catalogGet(
      catalogRequest(
        "locale=ar&categoryKey=graphics-design.logo-design&taxonomyReleaseId=attacker-release"
      ),
      detailContext()
    )

    expect(mocks.resolveAuthoringCategorySpec).toHaveBeenCalledWith(
      "taxonomy-release",
      "gig-release",
      "graphics-design.logo-design",
      "ar"
    )
  })

  it("rejects an unsupported locale", async () => {
    const response = await catalogGet(
      catalogRequest("locale=fr"),
      detailContext()
    )

    expect(response.status).toBe(422)
    expect(mocks.readDraft).not.toHaveBeenCalled()
  })

  it("rejects a non-canonical category key", async () => {
    const response = await catalogGet(
      catalogRequest("locale=en&categoryKey=NOT%20canonical"),
      detailContext()
    )

    expect(response.status).toBe(422)
    expect(mocks.readDraft).not.toHaveBeenCalled()
  })

  it("returns the category index when no category is requested", async () => {
    mocks.listAuthoringCategories.mockReturnValue([
      { key: "graphics-design.logo-design", label: "Logo Design", groupLabel: "Graphics & Design" },
    ])

    const response = await catalogGet(catalogRequest(), detailContext())
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data.categories).toHaveLength(1)
    expect(payload.data).not.toHaveProperty("releaseRefs")
    expect(JSON.stringify(payload)).not.toContain("taxonomy-release")
    expect(JSON.stringify(payload)).not.toContain("gig-release")
  })

  it("never returns raw draft content or release internals", async () => {
    mocks.resolveAuthoringCategorySpec.mockReturnValue({
      categoryKey: "graphics-design.logo-design",
      categoryLabel: "Logo Design",
      groupLabel: "Graphics & Design",
      pricingModeDefault: "packages",
      serviceType: { required: false, groupKey: null, groupLabel: null, values: [] },
      metadata: [],
      featureRows: [],
      extras: [],
      skills: [],
    })

    const response = await catalogGet(
      catalogRequest("locale=en&categoryKey=graphics-design.logo-design"),
      detailContext()
    )
    const body = JSON.stringify(await response.json())

    expect(body).not.toContain("Private draft")
    expect(body).not.toContain("taxonomy-release")
    expect(body).not.toContain("artifactSha256")
    expect(body).not.toContain("provenance")
  })
})
