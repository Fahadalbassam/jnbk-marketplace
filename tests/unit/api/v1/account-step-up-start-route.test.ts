import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  dependencyResponse: vi.fn(),
  startStepUp: vi.fn(),
  runtimeLoader: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  accountApiDependencyUnavailableResponse: mocks.dependencyResponse,
}))

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import {
  createStepUpSettlementBeneficiaryWriteStartHandler,
  deriveStepUpStartCredentialKey,
  STEP_UP_SETTLEMENT_BENEFICIARY_WRITE_START_ACTION,
} from "@/lib/api/v1/account-step-up-start-route"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { parseInternalUserId } from "@/lib/db/object-id"
import { STEP_UP_START_POLICIES } from "@/lib/security/rate-limit/policies"

const REQUEST_ID = "req-step-up-route"
const USER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const ROUTE_URL =
  "http://localhost:3000/api/v1/security/step-up/settlement-beneficiary-write/start"

function authContext(): AuthenticatedAccountApiContext {
  return {
    requestId: REQUEST_ID,
    config: {
      session: { secret: "a".repeat(32) },
      idempotency: { fingerprintKey: "idem-key-material-32-chars-minimum!!" },
      requestSecurity: {
        rateLimitKeyMaterial: "rate-limit-key-material-32-chars!!",
      },
    } as never,
    principal: {
      userId: USER_ID,
      identityLinkId: "identity-link",
    } as never,
    webSession: { sessionId: "web-session-id" },
    securityVersion: 1,
    repositoryContext: {
      requestId: REQUEST_ID,
      correlationId: "corr-step-up",
      actorUserId: USER_ID,
      securityVersion: 1,
    },
  } as never
}

function guardedSuccess(body: unknown = {
  returnTo: "/en/dashboard/settings/settlement",
}) {
  mocks.guard.mockResolvedValue({
    ok: true,
    requestId: REQUEST_ID,
    body,
    auth: authContext(),
    metadata: { actionId: STEP_UP_SETTLEMENT_BENEFICIARY_WRITE_START_ACTION },
  })
}

describe("account step-up start route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.dependencyResponse.mockImplementation(
      (requestId: string) =>
        new Response(
          JSON.stringify({
            error: { code: API_ERROR_CODES.DEPENDENCY_UNAVAILABLE },
          }),
          { status: 503, headers: { "x-request-id": requestId } }
        )
    )
    mocks.runtimeLoader.mockResolvedValue({
      config: {},
      auth0Config: {},
      db: {},
      challengeRepository: {},
      securityEvents: {},
      runTransaction: vi.fn(),
      createAuth0Client: vi.fn(),
    })
    mocks.startStepUp.mockResolvedValue({
      ok: true,
      response: new Response(
        JSON.stringify({
          authorizationUrl: "https://tenant.auth0.com/authorize?client_id=abc",
        }),
        { status: 200, headers: { "Cache-Control": "no-store" } }
      ),
    })
  })

  it("invokes the browser mutation guard first with step-up policies", async () => {
    mocks.guard.mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 403 }),
    })
    const handler = createStepUpSettlementBeneficiaryWriteStartHandler({
      guard: { auth: {} as never },
    })

    const response = await handler(
      new Request(ROUTE_URL, {
        method: "POST",
        body: JSON.stringify({ returnTo: "/en/dashboard/settings/settlement" }),
      })
    )

    expect(response.status).toBe(403)
    expect(mocks.guard).toHaveBeenCalledOnce()
    expect(mocks.guard).toHaveBeenCalledWith(
      expect.any(Request),
      expect.objectContaining({
        actionId: STEP_UP_SETTLEMENT_BENEFICIARY_WRITE_START_ACTION,
        additionalRateLimitPolicies: STEP_UP_START_POLICIES,
        deriveCredentialKey: deriveStepUpStartCredentialKey,
      }),
      { auth: {} as never },
      undefined
    )
    expect(mocks.runtimeLoader).not.toHaveBeenCalled()
  })

  it("returns guard auth failures without loading runtime", async () => {
    mocks.guard.mockResolvedValue({
      ok: false,
      response: new Response(
        JSON.stringify({ error: { code: API_ERROR_CODES.SESSION_REVOKED } }),
        { status: 401 }
      ),
    })
    const handler = createStepUpSettlementBeneficiaryWriteStartHandler({
      runtimeLoader: mocks.runtimeLoader,
    })

    const response = await handler(new Request(ROUTE_URL, { method: "POST" }))

    expect(response.status).toBe(401)
    expect(mocks.runtimeLoader).not.toHaveBeenCalled()
  })

  it("returns guard rate-limit failures before body validation", async () => {
    mocks.guard.mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 429 }),
    })
    const handler = createStepUpSettlementBeneficiaryWriteStartHandler({
      runtimeLoader: mocks.runtimeLoader,
    })

    const response = await handler(new Request(ROUTE_URL, { method: "POST" }))

    expect(response.status).toBe(429)
    expect(mocks.runtimeLoader).not.toHaveBeenCalled()
  })

  it("rejects invalid JSON bodies with validation failed", async () => {
    guardedSuccess({ returnTo: "/evil/path" })
    const handler = createStepUpSettlementBeneficiaryWriteStartHandler({
      runtimeLoader: mocks.runtimeLoader,
      startStepUp: mocks.startStepUp,
    })

    const response = await handler(
      new Request(ROUTE_URL, {
        method: "POST",
        body: JSON.stringify({ returnTo: "/evil/path" }),
      })
    )

    expect(response.status).toBe(422)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: API_ERROR_CODES.VALIDATION_FAILED },
    })
    expect(mocks.runtimeLoader).not.toHaveBeenCalled()
    expect(mocks.startStepUp).not.toHaveBeenCalled()
  })

  it("returns dependency unavailable when Auth0 start runtime is disabled", async () => {
    guardedSuccess()
    mocks.runtimeLoader.mockResolvedValue({ ok: false })
    const handler = createStepUpSettlementBeneficiaryWriteStartHandler({
      runtimeLoader: mocks.runtimeLoader,
      startStepUp: mocks.startStepUp,
      requestId: () => REQUEST_ID,
    })

    const response = await handler(
      new Request(ROUTE_URL, {
        method: "POST",
        body: JSON.stringify({ returnTo: "/en/dashboard/settings/settlement" }),
      })
    )

    expect(response.status).toBe(503)
    expect(mocks.dependencyResponse).toHaveBeenCalledWith(REQUEST_ID)
    expect(mocks.startStepUp).not.toHaveBeenCalled()
  })

  it("delegates to startStepUp with authenticated context on success", async () => {
    guardedSuccess({ returnTo: "/ar/dashboard/settings/settlement" })
    const now = new Date("2026-08-26T12:00:00.000Z")
    const runtime = {
      config: {},
      auth0Config: {},
      db: {},
      challengeRepository: {},
      securityEvents: {},
      runTransaction: vi.fn(),
      createAuth0Client: vi.fn(),
    }
    mocks.runtimeLoader.mockResolvedValue(runtime)
    const handler = createStepUpSettlementBeneficiaryWriteStartHandler({
      runtimeLoader: mocks.runtimeLoader,
      startStepUp: mocks.startStepUp,
      now: () => now,
      requestId: () => REQUEST_ID,
    })

    const response = await handler(
      new Request(ROUTE_URL, {
        method: "POST",
        body: JSON.stringify({ returnTo: "/ar/dashboard/settings/settlement" }),
      })
    )

    expect(response.status).toBe(200)
    expect(mocks.startStepUp).toHaveBeenCalledWith(
      runtime,
      expect.objectContaining({
        userId: USER_ID.toString(),
        identityLinkId: "identity-link",
        webSessionId: "web-session-id",
        finalTarget: "/ar/dashboard/settings/settlement",
        requestId: REQUEST_ID,
        now,
      })
    )
  })

  it("derives a stable credential rate-limit key", () => {
    const auth = authContext()
    const first = deriveStepUpStartCredentialKey(auth)
    const second = deriveStepUpStartCredentialKey(auth)

    expect(first).toBe(second)
    expect(first).not.toContain(USER_ID.toString())
    expect(first).not.toContain("web-session-id")

    const changedAuthority = {
      ...auth,
      config: {
        ...auth.config,
        requestSecurity: {
          ...auth.config.requestSecurity,
          rateLimitKeyMaterial: "different-rate-limit-authority-key!",
        },
      },
    } as AuthenticatedAccountApiContext
    expect(deriveStepUpStartCredentialKey(changedAuthority)).not.toBe(first)
  })
})
