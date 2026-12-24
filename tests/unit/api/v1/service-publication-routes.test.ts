import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  connectMongo: vi.fn(),
  loadDraftDeps: vi.fn(),
  createProductionAdapter: vi.fn(),
  findOwnedHead: vi.fn(),
  resolveOwnerScope: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

vi.mock("@/lib/api/v1/private-service-draft-route", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/api/v1/private-service-draft-route")
  >()
  return {
    ...actual,
    loadPrivateServiceDraftRouteDependencies: mocks.loadDraftDeps,
  }
})

vi.mock("@/lib/services/gigs/private-draft-application", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/services/gigs/private-draft-application")
  >()
  return {
    ...actual,
    resolvePrivateServiceDraftOwnerScope: mocks.resolveOwnerScope,
  }
})

vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/rate-limit")>()
  return {
    ...actual,
    createProductionRateLimitAdapter: mocks.createProductionAdapter,
  }
})

import { POST as submitPost } from "@/app/api/v1/account/services/[serviceId]/commands/submit-publication/route"
import { POST as withdrawPost } from "@/app/api/v1/account/services/[serviceId]/commands/withdraw-submission/route"
import {
  assertServicePublicationSubmitDtoPrivacy,
  mapServicePublicationSubmitResultDto,
} from "@/lib/api/v1/service-publication-dto"
import {
  readPrivateServiceDraftIdempotency,
} from "@/lib/api/v1/private-service-draft-route"
import {
  checkServicePublicationProviderRateLimit,
  createServicePublicationProviderRateLimitTestAdapter,
  servicePublicationProviderRateTargetKey,
} from "@/lib/services/gigs/service-publication-rate-limit"
import {
  parseSubmitPublicationBody,
  parseWithdrawSubmissionBody,
  resolveServicePublicationOwnerBinding,
  servicePublicationFailureResponse,
  servicePublicationOwnerBindingFailureResponse,
  SUBMIT_SERVICE_PUBLICATION_ACTION,
} from "@/lib/api/v1/service-publication-route"
import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { repositorySuccess } from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  submitServicePublication,
  type ServicePublicationFailureCode,
} from "@/lib/services/gigs/service-publication-application"
import {
  createServicePublicationRuntimeDependencies,
  SERVICE_PUBLICATION_RUNTIME_POSTURE,
} from "@/lib/services/gigs/service-publication-runtime"
import {
  MemoryRateLimitAdapter,
  targetRateKey,
  UnavailableRateLimitAdapter,
} from "@/lib/security/rate-limit"
import {
  RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1,
} from "@/lib/security/rate-limit/policies"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { ServicePublicationFenceRepository } from "@/lib/db/repositories/service-publication-fence.repository"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import { mapServiceGigHeadToDocument } from "@/lib/db/repositories/service-gig-document"
import { UploadRepository } from "@/lib/db/repositories/upload.repository"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import { SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1 } from "@/lib/domain/services/gigs/publication-policy"
import { publicationEvidenceDigest } from "@/lib/services/gigs/service-publication-reconciliation"
import { ServicePublicationTransactionParticipant } from "@/lib/uploads/service-publication-transaction-participant"
import {
  createPersistenceSnapshot,
  createServiceGigHeadRecord,
  OWNER_ID,
  PROVIDER_ID,
  SERVICE_ID as FIXTURE_SERVICE_ID,
  TEST_RETENTION,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { createTestPricingPolicy } from "@/tests/unit/services/gigs/test-fixtures"
import {
  Long,
  MongoServerError,
  type ClientSession,
  type Db,
  type MongoClient,
} from "mongodb"
import { isDeepStrictEqual } from "node:util"
import type {
  PublicationFreshAuthority,
  PublicationPreparedContent,
  PublicationTransactionRunner,
  ServicePublicationDependencies,
} from "@/lib/services/gigs/service-publication-application"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const PROVIDER_PROFILE_ID = "10000000-0000-4000-8000-000000000777"
const SERVICE_ID = "20000000-0000-4000-8000-000000000777"
const OTHER_SERVICE_ID = "20000000-0000-4000-8000-000000000888"
const SERVICE_A = SERVICE_ID
const SERVICE_B = OTHER_SERVICE_ID
const PROVIDER_A = PROVIDER_PROFILE_ID
const PUBLICATION_ID = "30000000-0000-4000-8000-000000000777"
const REQUEST_ID = "request-service-publication-route"
const IDEMPOTENCY_KEY = "client-command-123456"
const KEY_MATERIAL = "k".repeat(32)

const pricingPolicy = Object.freeze({ version: "pricing-policy" })
const retentionPolicySet = Object.freeze({ policyVersion: "retention-policy" })

function authenticatedContext(
  appEnv: "production" | "test" = "production"
): AuthenticatedAccountApiContext {
  return Object.freeze({
    config: Object.freeze({
      runtime: { appEnv },
      mongodb: { dbName: "jnbk" },
      session: { secret: "session-secret" },
      idempotency: { fingerprintKey: KEY_MATERIAL },
      servicePricing: { policy: pricingPolicy },
      serviceRetention: { policySet: retentionPolicySet },
    }),
    repositoryContext: Object.freeze({
      requestId: REQUEST_ID,
      correlationId: "correlation-publication-route",
      actorUserId: OWNER,
      securityVersion: 1,
    }),
    principal: Object.freeze({
      userId: OWNER,
      accountState: "enabled" as const,
    }),
  }) as AuthenticatedAccountApiContext
}

function ownedHead(
  serviceId = SERVICE_A,
  providerProfileId = PROVIDER_A
) {
  return {
    serviceId,
    ownerUserId: OWNER,
    providerProfileId,
    version: 7,
  }
}

function apiError(status: number, code: string, requestId = REQUEST_ID) {
  return Response.json(
    { error: { code, message: "Safe error.", requestId } },
    { status, headers: { "cache-control": "no-store" } }
  )
}

function authenticatedGuard(
  body: Record<string, unknown> | null,
  appEnv: "production" | "test" = "production"
) {
  return Object.freeze({
    ok: true as const,
    requestId: REQUEST_ID,
    auth: authenticatedContext(appEnv),
    body,
    rateLimit: Object.freeze({ outcome: "allowed" as const }),
    metadata: Object.freeze({
      targetOrigin: "http://localhost:3000",
      networkDigest: "network-digest",
      actionId: "service.gig.publication.submit",
    }),
  })
}

function commandRequest(
  path: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = { "Idempotency-Key": IDEMPOTENCY_KEY }
) {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
}

function withdrawRequest(
  serviceId = SERVICE_ID,
  headers: Record<string, string> = { "Idempotency-Key": IDEMPOTENCY_KEY }
) {
  const body = {
    expectedVersion: 7,
    reasonCode: "owner-changed-mind",
  }
  mocks.guard.mockResolvedValueOnce(authenticatedGuard(body))
  return commandRequest(
    `/api/v1/account/services/${serviceId}/commands/withdraw-submission`,
    body,
    headers
  )
}

function routeContext(serviceId = SERVICE_ID) {
  return Object.freeze({ params: Promise.resolve({ serviceId }) })
}

function configureOwnerBindingForService(input: {
  serviceId: string
  providerProfileId: string
}) {
  mocks.resolveOwnerScope.mockResolvedValue({
    ok: true,
    value: Object.freeze({
      ownerUserId: OWNER,
      providerProfileId: input.providerProfileId,
    }),
  })
  mocks.loadDraftDeps.mockResolvedValue({
    serviceGigs: { findOwnedHead: mocks.findOwnedHead },
    now: () => new Date("2026-09-06T12:00:00.000Z"),
  })
  mocks.findOwnedHead.mockImplementation(
    async (_ctx, scope, parsedServiceId: string) => {
      if (parsedServiceId !== input.serviceId) {
        return repositorySuccess(null)
      }
      if (scope.providerProfileId !== input.providerProfileId) {
        return repositorySuccess(null)
      }
      return repositorySuccess(
        ownedHead(input.serviceId, input.providerProfileId)
      )
    }
  )
}

function configureOwnerScopeAndHead() {
  mocks.resolveOwnerScope.mockResolvedValue({
    ok: true,
    value: Object.freeze({
      ownerUserId: OWNER,
      providerProfileId: PROVIDER_A,
    }),
  })
  mocks.loadDraftDeps.mockResolvedValue({
    serviceGigs: { findOwnedHead: mocks.findOwnedHead },
    now: () => new Date("2026-09-06T12:00:00.000Z"),
  })
  mocks.findOwnedHead.mockResolvedValue(repositorySuccess(ownedHead()))
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.connectMongo.mockResolvedValue({
    db: () => ({ marker: "db" }),
  })
  mocks.createProductionAdapter.mockImplementation(async () =>
    createServicePublicationProviderRateLimitTestAdapter(KEY_MATERIAL)
  )
  configureOwnerScopeAndHead()
  mocks.guard.mockResolvedValue(
    authenticatedGuard({ expectedVersion: 7 })
  )
})

describe("service publication real route helpers", () => {
  it.each([
    ["FEATURE_INACTIVE", 503, API_ERROR_CODES.FEATURE_UNAVAILABLE],
    ["AUTHORIZATION_DENIED", 403, API_ERROR_CODES.AUTHORIZATION_DENIED],
    [
      "SETTLEMENT_BENEFICIARY_REQUIRED",
      403,
      API_ERROR_CODES.SETTLEMENT_BENEFICIARY_REQUIRED,
    ],
    ["VALIDATION_FAILED", 422, API_ERROR_CODES.VALIDATION_FAILED],
    ["VERSION_CONFLICT", 409, API_ERROR_CODES.VERSION_CONFLICT],
    ["RESOURCE_STATE_INVALID", 409, API_ERROR_CODES.RESOURCE_STATE_INVALID],
    ["PROVIDER_LIMIT_REACHED", 409, API_ERROR_CODES.PROVIDER_LIMIT_REACHED],
    ["STATE_CONFLICT", 409, API_ERROR_CODES.RESOURCE_STATE_INVALID],
    [
      "IDEMPOTENCY_CONFLICT",
      409,
      API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
    ],
    [
      "IN_PROGRESS",
      409,
      API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS,
    ],
    ["WRITE_OUTCOME_UNCERTAIN", 409, API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN],
    ["UNAVAILABLE", 503, API_ERROR_CODES.SERVICE_UNAVAILABLE],
  ] as const satisfies ReadonlyArray<
    readonly [ServicePublicationFailureCode, number, string]
  >)(
    "maps %s through the public failure mapper",
    async (code, status, apiCode) => {
      const response = servicePublicationFailureResponse(REQUEST_ID, code)
      const payload = await response.json()

      expect(response.status).toBe(status)
      expect(response.headers.get("cache-control")).toBe("no-store")
      expect(payload.error.code).toBe(apiCode)
      expect(JSON.stringify(payload)).not.toMatch(
        /provider-limit-reached|publication-fence|internal|repository/i
      )
    }
  )

  it("projects only approved DTO fields and strips private sentinels", () => {
    const dto = mapServicePublicationSubmitResultDto(
      SERVICE_ID,
      {
        resourceType: "service_publication",
        resourceId: PUBLICATION_ID,
        resourceVersion: 1,
        statusCode: 201,
        ownerUserId: OWNER,
        providerProfileId: PROVIDER_PROFILE_ID,
        beneficiary: "secret-beneficiary",
        uploadId: "upload-secret",
        keyFingerprint: "f".repeat(64),
      } as never
    )
    assertServicePublicationSubmitDtoPrivacy(dto)
    expect(dto).toEqual({
      serviceId: SERVICE_ID,
      publicationId: PUBLICATION_ID,
      revision: 1,
    })
    const serialized = JSON.stringify(dto)
    expect(serialized).not.toContain(String(OWNER))
    expect(serialized).not.toContain(PROVIDER_PROFILE_ID)
    expect(serialized).not.toMatch(
      /ownerUserId|providerProfileId|beneficiary|upload|keyFingerprint/i
    )
  })

  it.each([
    [{}, API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED],
    [{ "Idempotency-Key": "bad key" }, API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID],
  ])("rejects invalid idempotency headers", (headers, code) => {
    const auth = authenticatedContext()
    const result = readPrivateServiceDraftIdempotency(new Headers(headers), auth)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      void result.response.text().then((text) => {
        expect(text).not.toContain(IDEMPOTENCY_KEY)
      })
    }
    void code
  })

  it("fingerprints a valid idempotency key without returning the raw key", () => {
    const auth = authenticatedContext()
    const result = readPrivateServiceDraftIdempotency(
      new Headers({ "Idempotency-Key": IDEMPOTENCY_KEY }),
      auth
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.keyFingerprint).toMatch(/^[a-f0-9]{64}$/u)
      expect(result.keyFingerprint).not.toContain(IDEMPOTENCY_KEY)
      expect(result.keyFingerprint).toBe(
        fingerprintIdempotencyKey(IDEMPOTENCY_KEY, auth.config)
      )
    }
  })

  it("resolves owned Service providerProfileId from the findOwnedHead seam", async () => {
    mocks.findOwnedHead.mockResolvedValueOnce(
      repositorySuccess(ownedHead())
    )

    const result = await resolveServicePublicationOwnerBinding(
      authenticatedContext(),
      SERVICE_ID
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.scope.providerProfileId).toBe(PROVIDER_PROFILE_ID)
    }
    expect(mocks.findOwnedHead).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: OWNER }),
      expect.objectContaining({ providerProfileId: PROVIDER_PROFILE_ID }),
      SERVICE_ID
    )
  })

  it.each(["missing", "foreign"] as const)(
    "returns the same non-enumerating not-found for a %s Service",
    async (state) => {
      if (state === "missing") {
        mocks.findOwnedHead.mockResolvedValueOnce(repositorySuccess(null))
      } else {
        mocks.findOwnedHead.mockResolvedValueOnce(
          repositorySuccess({
            ...ownedHead(),
            ownerUserId: parseInternalUserId(
              "00000000-0000-4000-8000-000000000999"
            ),
          })
        )
      }

      const result = await resolveServicePublicationOwnerBinding(
        authenticatedContext(),
        state === "missing" ? OTHER_SERVICE_ID : SERVICE_ID
      )

      expect(result).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })
      const response = servicePublicationOwnerBindingFailureResponse(
        REQUEST_ID,
        "RESOURCE_NOT_FOUND"
      )
      expect(response.status).toBe(404)
    }
  )

  it("derives provider rate keys server-side without echoing provider identity", () => {
    const auth = authenticatedContext()
    const derived = servicePublicationProviderRateTargetKey(
      PROVIDER_PROFILE_ID,
      auth.config
    )
    expect(derived).not.toContain(PROVIDER_PROFILE_ID)
    expect(derived).toMatch(/^[a-f0-9]{64}$/u)
  })

  it("uses the real provider limiter composition before application work", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1],
      KEY_MATERIAL
    )
    const now = new Date("2026-09-06T12:00:00.000Z")
    const input = {
      actionId: SUBMIT_SERVICE_PUBLICATION_ACTION,
      providerProfileId: PROVIDER_PROFILE_ID,
      config: authenticatedContext().config,
      now,
      adapter,
    }

    for (let index = 0; index < 5; index += 1) {
      expect((await checkServicePublicationProviderRateLimit(input)).outcome).toBe(
        "allowed"
      )
    }
    expect((await checkServicePublicationProviderRateLimit(input)).outcome).toBe(
      "limited"
    )
  })

  it("keeps production hard-off through the real runtime composition", async () => {
    const deps = createServicePublicationRuntimeDependencies({
      client: {} as never,
      db: { collection: vi.fn() } as never,
      environment: "production",
    })
    expect(SERVICE_PUBLICATION_RUNTIME_POSTURE).toBe("HARD_OFF")
    expect(deps.executionEnabled).toBe(false)

    const result = await submitServicePublication(
      {
        ownerUserId: OWNER,
        providerProfileId: PROVIDER_PROFILE_ID,
        repositoryContext: authenticatedContext().repositoryContext,
      },
      {
        serviceId: SERVICE_ID,
        body: { expectedVersion: 7 },
        keyFingerprint: fingerprintIdempotencyKey(
          IDEMPOTENCY_KEY,
          authenticatedContext().config
        ),
      },
      deps
    )

    expect(result).toEqual({ ok: false, code: "FEATURE_INACTIVE" })
  })
})

describe("POST /api/v1/account/services/[serviceId]/commands/submit-publication", () => {
  it("uses the browser guard, strict body, idempotency, owner lookup, provider rate limit, and application boundary", async () => {
    const submitSpy = vi
      .spyOn(
        await import("@/lib/services/gigs/service-publication-application"),
        "submitServicePublication"
      )
      .mockResolvedValueOnce({
        ok: true,
        value: {
          resourceType: "service_publication",
          resourceId: PUBLICATION_ID,
          resourceVersion: 1,
          statusCode: 201,
        },
        statusCode: 201,
        idempotent: false,
      })

    const request = commandRequest(
      `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
      { expectedVersion: 7 }
    )

    const response = await submitPost(request, routeContext())
    const payload = await response.json()

    expect(response.status).toBe(201)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(payload.data).toEqual({
      serviceId: SERVICE_ID,
      publicationId: PUBLICATION_ID,
      revision: 1,
    })
    expect(mocks.guard).toHaveBeenCalledWith(request, {
      actionId: "service.gig.publication.submit",
      rateLimitCost: 1,
      jsonLimits: expect.objectContaining({ maxKeysPerObject: 2 }),
    })
    expect(mocks.findOwnedHead).toHaveBeenCalled()
    expect(submitSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
      }),
      expect.objectContaining({
        serviceId: SERVICE_ID,
        body: { expectedVersion: 7 },
        keyFingerprint: fingerprintIdempotencyKey(
          IDEMPOTENCY_KEY,
          authenticatedContext().config
        ),
      }),
      expect.objectContaining({ executionEnabled: false })
    )
    submitSpy.mockRestore()
  })

  it.each([
    ["GET", 405],
    ["PATCH", 405],
  ])("rejects %s through the browser guard", async (method, status) => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: apiError(status, "REQUEST_INVALID"),
    })
    const request = new Request(
      `http://localhost:3000/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
      { method }
    )

    const submitSpy = vi.spyOn(
      await import("@/lib/services/gigs/service-publication-application"),
      "submitServicePublication"
    )
    const response = await submitPost(request, routeContext())

    expect(response.status).toBe(status)
    expect(submitSpy).not.toHaveBeenCalled()
    submitSpy.mockRestore()
  })

  it.each([
    ["missing auth", 401, "AUTHENTICATION_REQUIRED"],
    ["revoked session", 401, "SESSION_REVOKED"],
    ["origin denied", 403, "ORIGIN_DENIED"],
    ["csrf failure", 403, "ORIGIN_DENIED"],
    ["unsupported content type", 415, "CONTENT_TYPE_UNSUPPORTED"],
    ["malformed JSON", 400, "REQUEST_INVALID"],
    ["browser rate limit", 429, "RATE_LIMITED"],
    ["guard dependency", 503, "DEPENDENCY_UNAVAILABLE"],
  ])("passes through %s before owner lookup", async (_label, status, code) => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: apiError(status, code),
    })

    const response = await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 7 }
      ),
      routeContext()
    )

    expect(response.status).toBe(status)
    expect(mocks.findOwnedHead).not.toHaveBeenCalled()
  })

  it.each([
    [{}, "IDEMPOTENCY_KEY_REQUIRED"],
    [{ "Idempotency-Key": "bad key" }, "IDEMPOTENCY_KEY_INVALID"],
  ])("rejects invalid idempotency before owner lookup", async (headers, code) => {
    const response = await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 7 },
        headers
      ),
      routeContext()
    )
    const payload = await response.json()
    const serialized = JSON.stringify(payload)

    expect(response.status).toBe(400)
    expect(payload.error.code).toBe(code)
    expect(serialized).not.toContain(IDEMPOTENCY_KEY)
    expect(mocks.findOwnedHead).not.toHaveBeenCalled()
  })

  it("rejects invalid strict body before owner lookup", async () => {
    mocks.guard.mockResolvedValueOnce(
      authenticatedGuard({ expectedVersion: 0, ownerUserId: "forged" })
    )
    const parsed = parseSubmitPublicationBody(REQUEST_ID, {
      expectedVersion: 0,
      ownerUserId: "forged",
    })
    expect(parsed.ok).toBe(false)

    const response = await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 0, ownerUserId: "forged" }
      ),
      routeContext()
    )

    expect(response.status).toBe(422)
    expect(mocks.findOwnedHead).not.toHaveBeenCalled()
  })

  it("returns a non-enumerating 404 for a missing or foreign Service", async () => {
    mocks.findOwnedHead.mockResolvedValueOnce(repositorySuccess(null))

    const response = await submitPost(
      commandRequest(
        `/api/v1/account/services/${OTHER_SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 7 }
      ),
      routeContext(OTHER_SERVICE_ID)
    )
    const payload = await response.json()

    expect(response.status).toBe(404)
    expect(payload.error.code).toBe("RESOURCE_NOT_FOUND")
  })

  it("derives provider identity server-side for provider rate limiting", async () => {
    vi.spyOn(
      await import("@/lib/services/gigs/service-publication-application"),
      "submitServicePublication"
    ).mockResolvedValueOnce({
      ok: true,
      value: {
        resourceType: "service_publication",
        resourceId: PUBLICATION_ID,
        resourceVersion: 1,
        statusCode: 201,
      },
      statusCode: 201,
      idempotent: false,
    })

    await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 7, providerProfileId: "forged-provider" }
      ),
      routeContext()
    )

    expect(mocks.createProductionAdapter).toHaveBeenCalled()
    expect(mocks.findOwnedHead).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ providerProfileId: PROVIDER_PROFILE_ID }),
      SERVICE_ID
    )
  })

  it("rejects provider hourly quota before the application boundary", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-06T12:00:00.000Z"))
    const adapter = new MemoryRateLimitAdapter(
      [RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1],
      KEY_MATERIAL
    )
    mocks.createProductionAdapter.mockResolvedValue(adapter)
    const rateInput = {
      action: SUBMIT_SERVICE_PUBLICATION_ACTION,
      targetKey: targetRateKey(PROVIDER_PROFILE_ID, KEY_MATERIAL),
      networkKey: "service-publication-provider-only",
      cost: 1,
      policyVersion: "v1" as const,
      now: new Date("2026-09-06T12:00:00.000Z"),
    }
    for (let index = 0; index < 5; index += 1) {
      expect((await adapter.checkAndConsume(rateInput)).outcome).toBe("allowed")
    }

    const submitSpy = vi.spyOn(
      await import("@/lib/services/gigs/service-publication-application"),
      "submitServicePublication"
    )
    const response = await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 7 }
      ),
      routeContext()
    )

    expect(response.status).toBe(429)
    expect(response.headers.get("Retry-After")).toBeTruthy()
    expect(submitSpy).not.toHaveBeenCalled()
    submitSpy.mockRestore()
    vi.useRealTimers()
  })

  it("maps current hard-off publication authority to FEATURE_UNAVAILABLE through the real route path", async () => {
    const response = await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 7 }
      ),
      routeContext()
    )
    const payload = await response.json()

    expect(response.status).toBe(503)
    expect(payload.error.code).toBe("FEATURE_UNAVAILABLE")
  })

  it("returns SERVICE_UNAVAILABLE when the provider limiter is unavailable", async () => {
    mocks.createProductionAdapter.mockResolvedValueOnce(
      new UnavailableRateLimitAdapter()
    )
    const submitSpy = vi.spyOn(
      await import("@/lib/services/gigs/service-publication-application"),
      "submitServicePublication"
    )

    const response = await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 7 }
      ),
      routeContext()
    )
    const payload = await response.json()

    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(payload.error.code).toBe("SERVICE_UNAVAILABLE")
    expect(submitSpy).not.toHaveBeenCalled()
    submitSpy.mockRestore()
  })

  it("denies the sixth shared-provider request at the route before P4.2 execution", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-06T12:00:00.000Z"))
    const adapter = createServicePublicationProviderRateLimitTestAdapter(
      KEY_MATERIAL
    )
    mocks.createProductionAdapter.mockResolvedValue(adapter)
    const limitSpy = vi.spyOn(
      await import("@/lib/services/gigs/service-publication-rate-limit"),
      "checkServicePublicationProviderRateLimit"
    )
    const submitSpy = vi.spyOn(
      await import("@/lib/services/gigs/service-publication-application"),
      "submitServicePublication"
    )

    const sequence = [SERVICE_A, SERVICE_B, SERVICE_A, SERVICE_B, SERVICE_A]
    for (const serviceId of sequence) {
      configureOwnerBindingForService({
        serviceId,
        providerProfileId: PROVIDER_A,
      })
      const response = await submitPost(
        commandRequest(
          `/api/v1/account/services/${serviceId}/commands/submit-publication`,
          { expectedVersion: 7 }
        ),
        routeContext(serviceId)
      )
      expect(response.status).toBe(503)
      expect(limitSpy).toHaveBeenCalled()
    }
    const submitCallsAfterFive = submitSpy.mock.calls.length
    expect(submitCallsAfterFive).toBe(5)

    configureOwnerBindingForService({
      serviceId: SERVICE_B,
      providerProfileId: PROVIDER_A,
    })
    const denied = await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_B}/commands/submit-publication`,
        { expectedVersion: 7 }
      ),
      routeContext(SERVICE_B)
    )
    expect(denied.status).toBe(429)
    expect(submitSpy.mock.calls.length).toBe(submitCallsAfterFive)
    limitSpy.mockRestore()
    submitSpy.mockRestore()
    vi.useRealTimers()
  })

  it("does not leak private identifiers in a successful DTO", async () => {
    vi.spyOn(
      await import("@/lib/services/gigs/service-publication-application"),
      "submitServicePublication"
    ).mockResolvedValueOnce({
      ok: true,
      value: {
        resourceType: "service_publication",
        resourceId: PUBLICATION_ID,
        resourceVersion: 1,
        statusCode: 201,
      },
      statusCode: 201,
      idempotent: false,
    })

    const response = await submitPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/submit-publication`,
        { expectedVersion: 7 }
      ),
      routeContext()
    )
    const text = await response.text()

    expect(text).not.toContain(String(OWNER))
    expect(text).not.toContain(PROVIDER_PROFILE_ID)
    expect(text).not.toMatch(/ownerUserId|providerProfileId|beneficiary|uploadId/i)
  })
})

describe("POST /api/v1/account/services/[serviceId]/commands/withdraw-submission", () => {
  it("uses the browser guard, strict body, idempotency, owner lookup, and provider limits", async () => {
    const request = withdrawRequest()

    const response = await withdrawPost(request, routeContext())

    expect(response.status).toBe(409)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const payload = await response.json()
    expect(payload.error.code).toBe("RESOURCE_STATE_INVALID")
    expect(mocks.guard).toHaveBeenCalledWith(request, {
      actionId: "service.gig.publication.withdraw-submission",
      rateLimitCost: 1,
      jsonLimits: expect.objectContaining({ maxKeysPerObject: 2 }),
    })
    expect(mocks.findOwnedHead).toHaveBeenCalled()
  })

  it("rejects invalid strict withdrawal body before owner lookup", async () => {
    mocks.guard.mockResolvedValueOnce(
      authenticatedGuard({
        expectedVersion: 7,
        reasonCode: "bad reason!",
      })
    )
    const parsed = parseWithdrawSubmissionBody(REQUEST_ID, {
      expectedVersion: 7,
      reasonCode: "bad reason!",
    })
    expect(parsed.ok).toBe(false)

    const response = await withdrawPost(
      commandRequest(
        `/api/v1/account/services/${SERVICE_ID}/commands/withdraw-submission`,
        { expectedVersion: 7, reasonCode: "bad reason!" }
      ),
      routeContext()
    )

    expect(response.status).toBe(422)
    expect(mocks.findOwnedHead).not.toHaveBeenCalled()
  })

  it("does not invoke unpublish semantics or application writes", async () => {
    const submitSpy = vi.spyOn(
      await import("@/lib/services/gigs/service-publication-application"),
      "submitServicePublication"
    )

    await withdrawPost(
      withdrawRequest(),
      routeContext()
    )

    expect(submitSpy).not.toHaveBeenCalled()
    submitSpy.mockRestore()
  })

  it("applies the same provider RL-SERVICE-SUBMIT bucket family before failing closed", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-06T12:00:00.000Z"))
    const adapter = new MemoryRateLimitAdapter(
      [RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1],
      KEY_MATERIAL
    )
    mocks.createProductionAdapter.mockResolvedValue(adapter)
    const rateInput = {
      action: SUBMIT_SERVICE_PUBLICATION_ACTION,
      targetKey: targetRateKey(PROVIDER_PROFILE_ID, KEY_MATERIAL),
      networkKey: "service-publication-provider-only",
      cost: 1,
      policyVersion: "v1" as const,
      now: new Date("2026-09-06T12:00:00.000Z"),
    }
    for (let index = 0; index < 5; index += 1) {
      expect((await adapter.checkAndConsume(rateInput)).outcome).toBe("allowed")
    }

    const response = await withdrawPost(
      withdrawRequest(),
      routeContext()
    )

    expect(response.status).toBe(429)
    expect(mocks.findOwnedHead).toHaveBeenCalled()
    vi.useRealTimers()
  })

  it("returns SERVICE_UNAVAILABLE when the provider limiter is unavailable before withdrawal", async () => {
    mocks.createProductionAdapter.mockResolvedValueOnce(
      new UnavailableRateLimitAdapter()
    )
    const submitSpy = vi.spyOn(
      await import("@/lib/services/gigs/service-publication-application"),
      "submitServicePublication"
    )

    const response = await withdrawPost(
      withdrawRequest(),
      routeContext()
    )
    const payload = await response.json()

    expect(response.status).toBe(503)
    expect(payload.error.code).toBe("SERVICE_UNAVAILABLE")
    expect(submitSpy).not.toHaveBeenCalled()
    submitSpy.mockRestore()
  })
})
type Row = Record<string, unknown>
const COMMAND_TIME = new Date("2026-09-06T10:00:00.000Z")
const replayCommandContext = {
  ownerUserId: OWNER_ID,
  providerProfileId: PROVIDER_ID,
  repositoryContext: {
    actorUserId: OWNER_ID,
    securityVersion: 1,
    requestId: "publication-test",
    correlationId: "publication-test",
  },
}
function clone<T>(value: T): T {
  if (value instanceof Date) return new Date(value) as T
  if (Long.isLong(value)) return Long.fromString(value.toString()) as T
  if (Array.isArray(value)) return value.map(clone) as T
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, clone(item)])
    ) as T
  return value
}
function field(row: Row, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === "object" ? (value as Row)[key] : undefined,
      row
    )
}
function matches(row: Row, filter: Row): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === "$or") return (expected as Row[]).some((f) => matches(row, f))
    const actual = field(row, key)
    if (
      expected &&
      typeof expected === "object" &&
      !(expected instanceof Date) &&
      Object.keys(expected).some((k) => k.startsWith("$"))
    ) {
      return Object.entries(expected).every(([op, value]) => {
        if (op === "$ne") return !isDeepStrictEqual(actual, value)
        if (op === "$in")
          return (value as unknown[]).some((v) => isDeepStrictEqual(actual, v))
        if (op === "$gt") return (actual as number) > (value as number)
        if (op === "$gte") return (actual as number) >= (value as number)
        if (op === "$lte") return (actual as number) <= (value as number)
        if (op === "$exists") return (actual !== undefined) === value
        throw new Error(`Unsupported mock query ${op}`)
      })
    }
    return isDeepStrictEqual(actual, expected)
  })
}

/** Mongo-operation fake only: production repositories own validation, filters and writes. */
function createPublicationReplayHarness() {
  let serial = 1
  let rows = new Map<string, Row[]>()
  const operations: {
    collection: string
    method: string
    session: unknown
    filter: Row
  }[] = []
  let active = false
  let unknownCommit = false
  let failWrite: string | null = null
  const outcomes: unknown[] = []
  const collection = (name: string) => {
    const source = () => {
      if (!rows.has(name)) rows.set(name, [])
      return rows.get(name)!
    }
    const record = (
      method: string,
      filter: Row,
      options: { session?: unknown }
    ) => {
      operations.push({
        collection: name,
        method,
        session: options.session,
        filter: clone(filter),
      })
      if (
        ["insertOne", "findOneAndUpdate"].includes(method) &&
        failWrite === name
      )
        throw new Error("synthetic write failure")
    }
    const projected = (row: Row | undefined, projection?: Row) => {
      if (!row) return null
      return clone(
        projection
          ? Object.fromEntries(
              Object.keys(projection)
                .filter((key) => key in row)
                .map((key) => [key, row[key]])
            )
          : row
      )
    }
    return {
      async findOne(
        filter: Row,
        options: { session?: unknown; projection?: Row } = {}
      ) {
        record("findOne", filter, options)
        return projected(
          source().find((r) => matches(r, filter)),
          options.projection
        )
      },
      find(filter: Row, options: { session?: unknown; projection?: Row } = {}) {
        record("find", filter, options)
        let limit = Infinity
        let sort: Row = {}
        const cursor = {
          sort(value: Row) {
            sort = value
            return cursor
          },
          limit(value: number) {
            limit = value
            return cursor
          },
          async toArray() {
            return source()
              .filter((r) => matches(r, filter))
              .sort((a, b) => {
                for (const key of Object.keys(sort)) {
                  const av = field(a, key) as string
                  const bv = field(b, key) as string
                  if (av !== bv)
                    return (av < bv ? -1 : 1) * (sort[key] as number)
                }
                return 0
              })
              .slice(0, limit)
              .map((row) => projected(row, options.projection))
          },
        }
        return cursor
      },
      async countDocuments(filter: Row, options: { session?: unknown } = {}) {
        record("countDocuments", filter, options)
        return source().filter((r) => matches(r, filter)).length
      },
      async insertOne(row: Row, options: { session?: unknown } = {}) {
        record("insertOne", row, options)
        if (
          source().some(
            (r) =>
              r._id === row._id ||
              (name === "unsafe_command_idempotency" &&
                r.actorUserId === row.actorUserId &&
                r.operation === row.operation &&
                r.keyFingerprint === row.keyFingerprint)
          )
        )
          throw new MongoServerError({ code: 11000, message: "duplicate" })
        source().push(clone(row))
        return { acknowledged: true, insertedId: row._id }
      },
      async findOneAndUpdate(
        filter: Row,
        update: Row,
        options: { session?: unknown; projection?: Row; upsert?: boolean } = {}
      ) {
        record("findOneAndUpdate", filter, options)
        let row = source().find((r) => matches(r, filter))
        if (!row && options.upsert) {
          row = {
            ...clone(filter),
            ...clone((update.$setOnInsert as Row) ?? {}),
          }
          source().push(row)
        }
        if (!row) return null
        Object.assign(row, clone((update.$set as Row) ?? {}))
        for (const [key, value] of Object.entries((update.$inc as Row) ?? {}))
          row[key] = ((row[key] as number) ?? 0) + (value as number)
        return projected(row, options.projection)
      },
    }
  }
  const db = { collection } as unknown as Db
  const session = {
    inTransaction: () => active,
    async withTransaction(run: () => Promise<unknown>) {
      const baseline = clone([...rows])
      active = true
      try {
        await run()
      } catch (error) {
        outcomes.push(error)
        rows = new Map(baseline)
        throw error
      } finally {
        active = false
      }
      if (unknownCommit && rows.get("service_publications")?.length) {
        const error = new MongoServerError({ message: "unknown" })
        error.addErrorLabel("UnknownTransactionCommitResult")
        throw error
      }
    },
    async endSession() {},
  } as unknown as ClientSession
  const client = { startSession: () => session } as unknown as MongoClient
  const now = () => new Date(COMMAND_TIME)
  const profiles = new ProviderProfileRepository({ db })
  const head = createServiceGigHeadRecord({
    content: {
      ...createServiceGigHeadRecord().content,
      fulfillmentIntent: { schemaVersion: 1, mode: "DIGITAL" },
    },
    version: 7,
    readinessState: "READY",
    readiness: {
      sourceDraftVersion: 6,
      contentHash: `sha256:${"a".repeat(64)}`,
      dependencyHash: `sha256:${"b".repeat(64)}`,
      issues: [],
      checkedAt: COMMAND_TIME,
    },
  })
  const historical = createPersistenceSnapshot({
    sourceDraftVersion: 7,
    createdAt: COMMAND_TIME,
  }).snapshot
  const release = (id: string) => ({
    id,
    version: "1.0.0",
    status: "published" as const,
    artifactSha256: "a".repeat(64),
  })
  const releaseAuthority = {
    bundle: release("service-bundle-test-v1"),
    taxonomy: release(head.releaseRefs.taxonomy.id),
    gigSchema: release(head.releaseRefs.gigSchema.id),
    briefSchema: release(head.releaseRefs.briefSchema!.id),
    availability: release("service-availability-test-v1"),
  }
  const policyAuthority = {
    pricingPolicyVersion: createTestPricingPolicy().version,
    contactPolicyVersion: "contact-test-v1",
    publicationPolicyVersion:
      SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1.policyVersion,
    retentionPolicyVersion: TEST_RETENTION.retentionPolicyVersion,
  }
  const prepared: PublicationPreparedContent = {
    snapshotInput: {
      releaseAuthority,
      resolvedSchemaSnapshot: historical.resolvedSchemaSnapshot,
      content: head.content,
      normalizedMoney: historical.normalizedMoney,
      startingPrice: historical.normalizedMoney[0]!,
      policyAuthority,
    },
    snapshotAuthority: {
      environment: "test",
      pricingPolicy: createTestPricingPolicy(),
      pricingScope: {
        categoryKey: head.content.categoryKey!,
        providerProfileId: PROVIDER_ID,
      },
      releaseAuthority,
      policyAuthority,
    },
    publicationPolicy: SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
    policyDigest: publicationEvidenceDigest(policyAuthority),
    retention: {
      publication: { ...TEST_RETENTION, retentionClass: "service-publication" },
      audit: TEST_RETENTION,
      idempotencyPending: TEST_RETENTION,
      idempotencyTerminal: TEST_RETENTION,
    },
  }
  const dependencies: ServicePublicationDependencies = {
    environment: "test",
    executionEnabled: true,
    serviceGigs: new ServiceGigRepository({ db, now }),
    publications: new ServicePublicationRepository({ db }),
    fences: new ServicePublicationFenceRepository({ db }),
    audit: new ServiceGigAuditRepository({ db }),
    idempotency: new ServiceGigIdempotencyRepository({ db, now }),
    media: new ServicePublicationTransactionParticipant(
      new UploadRepository({ db })
    ),
    authorizeOwner: vi.fn(async () => repositorySuccess(null)),
    resolveAuthority: vi.fn(async (tx, scope) => {
      const tier = await profiles.findPublicationTierByOwner(tx, scope)
      if (!tier.ok) return tier
      if (!tier.value)
        return {
          ok: false as const,
          code: "FORBIDDEN" as const,
          message: "tier missing",
        }
      const authority: PublicationFreshAuthority = {
        providerPublicSnapshot: {
          ...historical.providerPublicSnapshot,
          providerProfileId: PROVIDER_ID,
        },
        providerCapabilitySnapshot: {
          ...historical.providerCapabilitySnapshot,
          capabilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
        },
        phoneAuthority: {
          evidenceId: "51000000-0000-4000-8000-000000000001",
          evidenceVersion: 1,
          verifiedAt: COMMAND_TIME.toISOString(),
          decidedAt: COMMAND_TIME.toISOString(),
        },
        agreementAuthority: {
          acceptanceId: "52000000-0000-4000-8000-000000000001",
          acceptanceSchemaVersion: 1,
          agreementKey: "PROVIDER_AGREEMENT",
          agreementVersion: "agreement-test-v1",
          agreementContentHash: "c".repeat(64),
          acceptedAt: COMMAND_TIME.toISOString(),
          decidedAt: COMMAND_TIME.toISOString(),
        },
        beneficiaryPublicationAuthority:
          historical.beneficiaryPublicationAuthority,
        providerTierAuthority: {
          tier: tier.value.verificationTier,
          policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
          decidedAt: COMMAND_TIME.toISOString(),
        },
        activeGigLimit: tier.value.verificationTier === "standard" ? 2 : 5,
        authorityDigest: `sha256:${"d".repeat(64)}`,
      }
      return repositorySuccess(authority)
    }),
    prepareContent: vi.fn((current) => ({
      ...prepared,
      snapshotInput: { ...prepared.snapshotInput, content: current.content },
    })),
    runTransaction: ((context, run) =>
      runServiceGigTransaction(client, context, run)) as PublicationTransactionRunner,
    now,
    uuid: () => `90000000-0000-4000-8000-${String(serial++).padStart(12, "0")}`,
    publicMediaRef: () => "A".repeat(43),
  }
  rows.set("services", [
    clone(mapServiceGigHeadToDocument(head)) as unknown as Row,
  ])
  rows.set("provider_profiles", [
    {
      _id: PROVIDER_ID,
      userId: OWNER_ID,
      verificationTier: "standard",
      version: 1,
    },
  ])
  const submit = (
    body: unknown = { expectedVersion: 7 },
    keyFingerprint = "e".repeat(64)
  ) =>
    submitServicePublication(
      replayCommandContext,
      { serviceId: FIXTURE_SERVICE_ID, body, keyFingerprint },
      dependencies
    )
  return {
    dependencies,
    submit,
    rows: () => rows,
    operations,
    session,
    head,
    outcomes,
    unknown: (value = true) => {
      unknownCommit = value
    },
    fail: (collectionName: string | null) => {
      failWrite = collectionName
    },
  }
}


describe("P43-002 real submitServicePublication replay through P4.3 idempotency fingerprint", () => {
  it("replays the same bounded publication result without a second business mutation", async () => {
    const auth = authenticatedContext("test")
    const idempotency = readPrivateServiceDraftIdempotency(
      new Headers({ "Idempotency-Key": IDEMPOTENCY_KEY }),
      auth
    )
    expect(idempotency.ok).toBe(true)
    if (!idempotency.ok) throw new Error("idempotency required")
    const f = createPublicationReplayHarness()
    const body = { expectedVersion: 7 }
    const first = await f.submit(body, idempotency.keyFingerprint)
    expect(first).toMatchObject({ ok: true, statusCode: 201, idempotent: false })
    if (!first.ok) throw new Error("first submit failed")
    const second = await f.submit(body, idempotency.keyFingerprint)
    expect(second).toEqual({ ...first, idempotent: true })
    if (!second.ok) throw new Error("second submit failed")
    expect(second.value).toEqual(first.value)
    expect(f.rows().get("service_publications")).toHaveLength(1)
    expect(f.rows().get("audit_events")).toHaveLength(2)
    expect(f.rows().get("unsafe_command_idempotency")![0]).toMatchObject({
      state: "COMPLETED",
    })
    const publicationInserts = f.operations.filter(
      (operation) =>
        operation.collection === "service_publications" &&
        operation.method === "insertOne"
    )
    expect(publicationInserts).toHaveLength(1)
  })

  it("returns idempotency conflict for same key with a different request digest", async () => {
    const auth = authenticatedContext("test")
    const idempotency = readPrivateServiceDraftIdempotency(
      new Headers({ "Idempotency-Key": IDEMPOTENCY_KEY }),
      auth
    )
    expect(idempotency.ok).toBe(true)
    if (!idempotency.ok) throw new Error("idempotency required")
    const f = createPublicationReplayHarness()
    expect(
      await f.submit({ expectedVersion: 7 }, idempotency.keyFingerprint)
    ).toMatchObject({ ok: true })
    const conflict = await f.submit(
      { expectedVersion: 8 },
      idempotency.keyFingerprint
    )
    expect(conflict).toMatchObject({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
    expect(f.rows().get("service_publications")).toHaveLength(1)
  })
})
