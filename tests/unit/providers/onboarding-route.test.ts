import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  connectMongo: vi.fn(),
  bindProviderCandidateStartTransactionRunner: vi.fn(),
  loadOwnedProviderCandidateState: vi.fn(),
  startProviderCandidate: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  markRetryable: vi.fn(),
  markTerminal: vi.fn(),
  markUncertain: vi.fn(),
  getAuthenticatedAccountApiContext: vi.fn(),
  accountApiContextFailureResponse: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  accountApiInternalErrorResponse: vi.fn(),
  findByOwner: vi.fn(),
  createMarketplaceWorkspaceAuthorityDependencies: vi.fn(),
  evaluateMarketplaceWorkspaceAuthority: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

vi.mock("@/lib/providers/onboarding/application", () => ({
  bindProviderCandidateStartTransactionRunner:
    mocks.bindProviderCandidateStartTransactionRunner,
  loadOwnedProviderCandidateState: mocks.loadOwnedProviderCandidateState,
  startProviderCandidate: mocks.startProviderCandidate,
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse: mocks.accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse:
    mocks.accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse: mocks.accountApiInternalErrorResponse,
}))

vi.mock("@/lib/account/marketplace-workspace-authority", () => ({
  createMarketplaceWorkspaceAuthorityDependencies:
    mocks.createMarketplaceWorkspaceAuthorityDependencies,
  evaluateMarketplaceWorkspaceAuthority:
    mocks.evaluateMarketplaceWorkspaceAuthority,
}))

import { POST as onboardingStartPost } from "@/app/api/v1/providers/onboarding/start/route"
import { GET as onboardingStatusGet } from "@/app/api/v1/providers/onboarding/status/route"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import { parseInternalUserId } from "@/lib/db/object-id"
import { policyUnavailableMarketplaceWorkspaceAuthority } from "@/lib/domain/marketplace/workspace-capabilities"

const requestId = "request-provider-onboarding"
const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const fixtureDate = new Date("2026-08-18T08:00:00.000Z")

function guardFailure(status: number, code: string): Response {
  return Response.json(
    { error: { code, message: "Guard denied the request.", requestId } },
    { status }
  )
}

function authenticatedContext() {
  return {
    config: {
      idempotency: { fingerprintKey: "provider-onboarding-fingerprint-key" },
      mongodb: { dbName: "jnbk_test" },
    },
    repositories: {
      users: {},
      providerProfiles: { findByOwner: mocks.findByOwner },
      providerRestrictions: {},
      capabilityGrants: {},
      providerOnboardingAudit: {},
      unsafeCommandIdempotency: {
        claim: mocks.claim,
        complete: mocks.complete,
        markRetryable: mocks.markRetryable,
        markTerminal: mocks.markTerminal,
        markUncertain: mocks.markUncertain,
      },
    },
    repositoryContext: {
      requestId,
      correlationId: "correlation-provider-onboarding",
      actorUserId: OWNER,
      securityVersion: 1,
    },
    principal: {
      userId: OWNER,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: "identity-link-id",
      authenticatedAt: fixtureDate,
    },
  }
}

function startRequest(headers: Record<string, string> = {}): Request {
  return new Request(
    "http://localhost:3000/api/v1/providers/onboarding/start",
    {
      method: "POST",
      headers: { "Idempotency-Key": "provider-start-key-1234567890", ...headers },
    }
  )
}

function startRequestWithoutIdempotencyKey(): Request {
  return new Request(
    "http://localhost:3000/api/v1/providers/onboarding/start",
    { method: "POST" }
  )
}

function candidateDto() {
  return {
    profileState: "DRAFT" as const,
    publicVisibility: false as const,
    idempotent: false,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.guard.mockResolvedValue({ ok: true, auth: authenticatedContext() })
  mocks.connectMongo.mockResolvedValue({
    db: vi.fn().mockReturnValue({}),
  })
  mocks.bindProviderCandidateStartTransactionRunner.mockReturnValue(vi.fn())
  mocks.accountApiDependencyUnavailableResponse.mockImplementation(
    (id: string) =>
      Response.json(
        {
          error: {
            code: "DEPENDENCY_UNAVAILABLE",
            message: "A required dependency is unavailable.",
            requestId: id,
          },
        },
        { status: 503 }
      )
  )
  mocks.accountApiInternalErrorResponse.mockImplementation((id: string) =>
    Response.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "An internal error occurred.",
          requestId: id,
        },
      },
      { status: 500 }
    )
  )
  mocks.claim.mockImplementation((_ctx, input) =>
    Promise.resolve({
      ok: true,
      value: {
        claimed: true,
        record: {
          _id: input.recordId,
          actorUserId: input.actorUserId,
          operation: input.operation,
          keyFingerprint: input.keyFingerprint,
          requestDigest: input.requestDigest,
          resourceId: input.resourceId,
          state: "IN_PROGRESS",
          statusCode: null,
          resourceVersion: null,
          createdAt: fixtureDate,
          updatedAt: fixtureDate,
          version: 1,
        },
      },
    })
  )
  mocks.complete.mockResolvedValue({ ok: true, value: {} })
  mocks.markRetryable.mockResolvedValue({ ok: true, value: {} })
  mocks.markTerminal.mockResolvedValue({ ok: true, value: {} })
  mocks.markUncertain.mockResolvedValue({ ok: true, value: {} })
  mocks.startProviderCandidate.mockResolvedValue({
    ok: true,
    value: candidateDto(),
  })
  mocks.loadOwnedProviderCandidateState.mockResolvedValue({
    ok: true,
    value: null,
  })
  mocks.findByOwner.mockResolvedValue({ ok: true, value: null })
  mocks.createMarketplaceWorkspaceAuthorityDependencies.mockReturnValue({})
  mocks.evaluateMarketplaceWorkspaceAuthority.mockResolvedValue({
    buyerClient: { available: true },
    shopSeller: {
      state: "NOT_ACTIVATED",
      workspaceGranted: false,
      canCreateListing: false,
      canManageListing: false,
      canPublishListing: false,
    },
    servicesProvider: {
      state: "NOT_ACTIVATED",
      workspaceGranted: false,
      canAttemptPublishService: false,
      readinessAvailability: "NOT_EVALUATED",
    },
  })
})

describe("POST /api/v1/providers/onboarding/start", () => {
  it("guards before durable idempotency and atomically starts the candidate for the principal", async () => {
    const response = await onboardingStartPost(startRequest())
    const payload = await response.json()

    expect(response.status).toBe(201)
    expect(payload.data).toEqual(candidateDto())
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "provider.onboarding.start",
      parseJson: false,
    })
    expect(mocks.claim).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      expect.objectContaining({
        actorUserId: OWNER,
        operation: "provider.onboarding.start",
        requestDigest: digestCanonicalRequest({
          actorUserId: OWNER,
          operation: "provider.onboarding.start",
        }),
        resourceId: expect.any(String),
      })
    )
    expect(mocks.startProviderCandidate).toHaveBeenCalledWith(
      {
        principal: expect.objectContaining({ userId: OWNER }),
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
      },
      expect.any(String),
      expect.objectContaining({
        users: {},
        providerProfiles: { findByOwner: mocks.findByOwner },
        providerRestrictions: {},
        capabilityGrants: {},
        onboardingAudit: {},
      })
    )
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      expect.any(String),
      1,
      1
    )
  })

  it("stops immediately when CSRF/origin/rate guarding rejects the request", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: guardFailure(403, "ORIGIN_DENIED"),
    })

    const response = await onboardingStartPost(startRequest())

    expect(response.status).toBe(403)
    expect(mocks.claim).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.startProviderCandidate).not.toHaveBeenCalled()
  })

  it("requires a valid Idempotency-Key before claiming", async () => {
    const missing = await onboardingStartPost(startRequestWithoutIdempotencyKey())
    expect(missing.status).toBe(400)
    expect(await missing.text()).toContain("IDEMPOTENCY_KEY_REQUIRED")

    const invalid = await onboardingStartPost(
      startRequest({ "Idempotency-Key": "x" })
    )
    expect(invalid.status).toBe(400)
    expect(await invalid.text()).toContain("IDEMPOTENCY_KEY_INVALID")

    expect(mocks.claim).not.toHaveBeenCalled()
  })

  it("replays a completed candidate without re-invoking the transaction", async () => {
    mocks.claim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: {
          _id: "record-id",
          resourceId: "profile-id",
          requestDigest: digestCanonicalRequest({
            actorUserId: OWNER,
            operation: "provider.onboarding.start",
          }),
          state: "COMPLETED",
          statusCode: 201,
          version: 2,
        },
      },
    })
    mocks.loadOwnedProviderCandidateState.mockResolvedValueOnce({
      ok: true,
      value: { ...candidateDto(), idempotent: true },
    })

    const response = await onboardingStartPost(startRequest())
    const payload = await response.json()

    expect(response.status).toBe(201)
    expect(payload.data).toEqual({ ...candidateDto(), idempotent: true })
    expect(mocks.startProviderCandidate).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })

  it("rejects reuse of an idempotency key for a different request", async () => {
    mocks.claim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: {
          _id: "record-id",
          resourceId: "profile-id",
          requestDigest: "a-different-digest",
          state: "COMPLETED",
          statusCode: 201,
          version: 2,
        },
      },
    })

    const response = await onboardingStartPost(startRequest())

    expect(response.status).toBe(409)
    expect(await response.text()).toContain(
      "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
    )
    expect(mocks.startProviderCandidate).not.toHaveBeenCalled()
  })

  it("reports operation-in-progress when a concurrent claim has not resolved", async () => {
    mocks.claim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: {
          _id: "record-id",
          resourceId: "profile-id",
          requestDigest: digestCanonicalRequest({
            actorUserId: OWNER,
            operation: "provider.onboarding.start",
          }),
          state: "IN_PROGRESS",
          statusCode: null,
          version: 1,
        },
      },
    })

    const response = await onboardingStartPost(startRequest())

    expect(response.status).toBe(409)
    expect(await response.text()).toContain("IDEMPOTENCY_OPERATION_IN_PROGRESS")
    expect(mocks.startProviderCandidate).not.toHaveBeenCalled()
  })

  it("retries the reserved resource id after a failed-retryable prior attempt", async () => {
    mocks.claim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: {
          _id: "record-id",
          resourceId: "retry-profile-id",
          requestDigest: digestCanonicalRequest({
            actorUserId: OWNER,
            operation: "provider.onboarding.start",
          }),
          state: "FAILED_RETRYABLE",
          statusCode: null,
          version: 2,
        },
      },
    })

    const response = await onboardingStartPost(startRequest())

    expect(response.status).toBe(201)
    expect(mocks.startProviderCandidate).toHaveBeenCalledWith(
      expect.anything(),
      "retry-profile-id",
      expect.anything()
    )
  })

  it.each([
    ["VALIDATION_FAILED", 422, "VALIDATION_FAILED", "markTerminal"],
    ["ACCOUNT_STATE_DENIED", 403, "ACCOUNT_STATE_DENIED", "markTerminal"],
    ["PROVIDER_AUTHORITY_CONFLICT", 409, "PROVIDER_PROFILE_CONFLICT", "markTerminal"],
    ["WRITE_OUTCOME_UNCERTAIN", 409, "WRITE_OUTCOME_UNCERTAIN", "markUncertain"],
    ["DEPENDENCY_UNAVAILABLE", 503, "DEPENDENCY_UNAVAILABLE", "markRetryable"],
    ["DATA_INTEGRITY_FAILURE", 500, "INTERNAL_ERROR", "markTerminal"],
  ] as const)(
    "maps %s to status %d and transitions idempotency via %s",
    async (code, status, apiCode, transition) => {
      mocks.startProviderCandidate.mockResolvedValueOnce({ ok: false, code })

      const response = await onboardingStartPost(startRequest())
      const text = await response.text()

      expect(response.status).toBe(status)
      expect(text).toContain(apiCode)
      expect(text).not.toMatch(/mongodb|securityVersion|internal user/i)
      expect(mocks[transition]).toHaveBeenCalledTimes(1)
    }
  )

  it("marks the claim retryable and reports dependency unavailability when connectMongo fails", async () => {
    mocks.connectMongo.mockRejectedValueOnce(new Error("mongodb://private-host"))

    const response = await onboardingStartPost(startRequest())
    const text = await response.text()

    expect(response.status).toBe(503)
    expect(mocks.markRetryable).toHaveBeenCalledTimes(1)
    expect(mocks.startProviderCandidate).not.toHaveBeenCalled()
    expect(text).not.toMatch(/private-host/i)
  })

  it("sanitizes an unexpected exception from the application command", async () => {
    mocks.startProviderCandidate.mockRejectedValueOnce(
      new Error("mongodb://private-host/provider-secret")
    )

    const response = await onboardingStartPost(startRequest())
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(mocks.markRetryable).toHaveBeenCalledTimes(1)
    expect(text).not.toMatch(/private-host|provider-secret/i)
  })
})

describe("GET /api/v1/providers/onboarding/status", () => {
  beforeEach(() => {
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue(
      Object.freeze({ ok: true, ...authenticatedContext() })
    )
    mocks.accountApiDependencyUnavailableResponse.mockImplementation(
      (id: string) => guardFailure(503, `DEPENDENCY_UNAVAILABLE:${id}`)
    )
    mocks.accountApiContextFailureResponse.mockImplementation(() =>
      guardFailure(401, "AUTHENTICATION_REQUIRED")
    )
  })

  it("reports NOT_ACTIVATED with no profile authority and a start action", async () => {
    const response = await onboardingStatusGet()
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual({
      status: "NOT_ACTIVATED",
      providerWorkspaceAvailable: false,
      profileState: null,
      publicVisibility: null,
      nextAction: "START_ONBOARDING",
      policySource: "AVAILABLE",
    })
  })

  it("reports CANDIDATE with a draft profile and a continue action", async () => {
    mocks.findByOwner.mockResolvedValueOnce({
      ok: true,
      value: { state: "draft", publicVisibility: false },
    })
    mocks.evaluateMarketplaceWorkspaceAuthority.mockResolvedValueOnce({
      buyerClient: { available: true },
      shopSeller: {
        state: "NOT_ACTIVATED",
        workspaceGranted: false,
        canCreateListing: false,
        canManageListing: false,
        canPublishListing: false,
      },
      servicesProvider: {
        state: "CANDIDATE",
        workspaceGranted: false,
        canAttemptPublishService: false,
        readinessAvailability: "NOT_EVALUATED",
      },
    })

    const response = await onboardingStatusGet()
    const payload = await response.json()

    expect(payload.data).toEqual({
      status: "CANDIDATE",
      providerWorkspaceAvailable: false,
      profileState: "DRAFT",
      publicVisibility: false,
      nextAction: "CONTINUE_ONBOARDING",
      policySource: "AVAILABLE",
    })
  })

  it("fails closed without evaluating authority when the profile read is unavailable", async () => {
    mocks.findByOwner.mockResolvedValueOnce({
      ok: false,
      code: "UNAVAILABLE",
    })

    const response = await onboardingStatusGet()

    expect(response.status).toBe(503)
    expect(mocks.evaluateMarketplaceWorkspaceAuthority).not.toHaveBeenCalled()
  })

  it("falls back to the policy-unavailable authority when evaluation throws", async () => {
    mocks.evaluateMarketplaceWorkspaceAuthority.mockRejectedValueOnce(
      new Error("mongodb://private-host")
    )

    const response = await onboardingStatusGet()
    const payload = await response.json()

    const fallback = policyUnavailableMarketplaceWorkspaceAuthority()
    expect(payload.data.status).toBe(fallback.servicesProvider.state)
    expect(payload.data.policySource).toBe("UNAVAILABLE")
    expect(JSON.stringify(payload)).not.toMatch(/private-host/i)
  })

  it.each([
    ["SOURCE_NOT_IMPLEMENTED", "NOT_IMPLEMENTED"],
    ["SOURCE_INVALID", "INVALID"],
    ["SOURCE_UNAVAILABLE", "UNAVAILABLE"],
  ] as const)(
    "maps readiness availability %s to policySource %s",
    async (readinessAvailability, policySource) => {
      mocks.evaluateMarketplaceWorkspaceAuthority.mockResolvedValueOnce({
        buyerClient: { available: true },
        shopSeller: {
          state: "POLICY_UNAVAILABLE",
          workspaceGranted: false,
          canCreateListing: false,
          canManageListing: false,
          canPublishListing: false,
        },
        servicesProvider: {
          state: "POLICY_SOURCE_UNAVAILABLE",
          workspaceGranted: false,
          canAttemptPublishService: false,
          readinessAvailability,
        },
      })

      const response = await onboardingStatusGet()
      const payload = await response.json()

      expect(payload.data.policySource).toBe(policySource)
    }
  )

  it("never leaks the owner id or repository detail in the status payload", async () => {
    const response = await onboardingStatusGet()
    const text = await response.text()

    expect(text).not.toMatch(new RegExp(OWNER, "i"))
    expect(text).not.toMatch(/mongodb|securityVersion/i)
  })

  it("returns the authentication failure response when the session is not valid", async () => {
    mocks.getAuthenticatedAccountApiContext.mockResolvedValueOnce({
      ok: false,
      requestId,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
    })

    const response = await onboardingStatusGet()

    expect(response.status).toBe(401)
    expect(mocks.findByOwner).not.toHaveBeenCalled()
  })
})
