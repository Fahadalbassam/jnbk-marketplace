import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  connectMongo: vi.fn(),
  complete: vi.fn(),
  runTransaction: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

vi.mock("@/lib/account/onboarding/application", () => ({
  bindOwnerOnboardingTransactionRunner: () => mocks.runTransaction,
  completeOwnerOnboarding: mocks.complete,
}))

import { POST } from "@/app/api/v1/account/onboarding/complete/route"
import { onboardingCompleteSchema } from "@/lib/contracts/account-schemas"
import { parseInternalUserId } from "@/lib/db/object-id"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000505")
const OTHER = parseInternalUserId("00000000-0000-4000-8000-000000000606")

const requestBody = Object.freeze({
  expectedUserVersion: 2,
  expectedProfileVersion: 3,
  displayName: "Noura",
  bio: "Buyer and service client",
  locale: "en" as const,
  intents: ["buy_products", "hire_services"] as const,
})

function guardedSuccess(body: Record<string, unknown> = requestBody) {
  return Object.freeze({
    ok: true as const,
    requestId: "onboarding-route-request",
    body,
    auth: {
      principal: {
        userId: OWNER,
        accountState: "enabled",
        onboardingState: "not_started",
        locale: "en",
        identityLinkId: "identity-link",
        authenticatedAt: new Date("2026-08-16T10:30:00.000Z"),
      },
      repositoryContext: {
        requestId: "onboarding-route-request",
        correlationId: "onboarding-route-correlation",
        actorUserId: OWNER,
        securityVersion: 2,
      },
      repositories: { users: {}, profiles: {} },
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.guard.mockResolvedValue(guardedSuccess())
  mocks.connectMongo.mockResolvedValue({})
  mocks.complete.mockResolvedValue({
    ok: true,
    value: {
      displayName: "Noura",
      bio: "Buyer and service client",
      locale: "en",
      intents: ["buy_products", "hire_services"],
      expectedUserVersion: 3,
      expectedProfileVersion: 4,
      onboardingState: "completed",
      idempotent: false,
    },
  })
})

describe("onboarding completion contract", () => {
  it("accepts only the finite owner-editable request shape", () => {
    expect(onboardingCompleteSchema.safeParse(requestBody).success).toBe(true)
    expect(
      onboardingCompleteSchema.safeParse({
        ...requestBody,
        bio: "First line\nSecond line",
      }).success
    ).toBe(true)
    for (const body of [
      { ...requestBody, userId: OTHER },
      { ...requestBody, ownerUserId: OTHER },
      { ...requestBody, sub: "auth0|foreign" },
      { ...requestBody, accountState: "enabled" },
      { ...requestBody, onboardingState: "completed" },
      { ...requestBody, grants: ["seller"] },
      { ...requestBody, intents: ["buy_products", "buy_products"] },
      { ...requestBody, intents: ["admin"] },
      { ...requestBody, displayName: "Member" },
      { ...requestBody, displayName: "person@example.test" },
      { ...requestBody, displayName: "Bad\u0007Name" },
      { ...requestBody, bio: "Bad\u0000Bio" },
      { ...requestBody, bio: "x".repeat(501) },
    ]) {
      expect(onboardingCompleteSchema.safeParse(body).success).toBe(false)
    }
  })
})

describe("onboarding completion route", () => {
  it("adopts the full browser mutation guard and derives owner from auth", async () => {
    const response = await POST(
      new Request("http://localhost/api/v1/account/onboarding/complete", {
        method: "POST",
      })
    )
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "account.onboarding.complete",
    })
    expect(mocks.complete).toHaveBeenCalledWith(
      {
        principal: expect.objectContaining({ userId: OWNER }),
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
      },
      requestBody,
      {
        users: {},
        profiles: {},
        runTransaction: mocks.runTransaction,
      }
    )
    expect(JSON.stringify(payload.data)).not.toMatch(
      new RegExp(`${OWNER}|email|userId|profileId|grants`, "i")
    )
  })

  it("stops immediately when CSRF/origin/rate guarding rejects the request", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: Response.json(
        { error: { code: "ORIGIN_DENIED" } },
        { status: 403 }
      ),
    })

    const response = await POST(
      new Request("http://localhost/api/v1/account/onboarding/complete", {
        method: "POST",
      })
    )

    expect(response.status).toBe(403)
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })

  it("rejects client owner selection before connecting or mutating", async () => {
    mocks.guard.mockResolvedValueOnce(
      guardedSuccess({ ...requestBody, userId: OTHER })
    )

    const response = await POST(
      new Request("http://localhost/api/v1/account/onboarding/complete", {
        method: "POST",
      })
    )

    expect(response.status).toBe(422)
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })

  it.each([
    ["ACCOUNT_STATE_DENIED", 403, "ACCOUNT_STATE_DENIED"],
    ["VERSION_CONFLICT", 409, "VERSION_CONFLICT"],
    ["RESOURCE_STATE_INVALID", 409, "RESOURCE_STATE_INVALID"],
    ["WRITE_OUTCOME_UNCERTAIN", 503, "WRITE_OUTCOME_UNCERTAIN"],
    ["DEPENDENCY_UNAVAILABLE", 503, "DEPENDENCY_UNAVAILABLE"],
  ])(
    "maps %s without exposing repository detail",
    async (code, status, apiCode) => {
      mocks.complete.mockResolvedValueOnce({ ok: false, code })

      const response = await POST(
        new Request("http://localhost/api/v1/account/onboarding/complete", {
          method: "POST",
        })
      )
      const text = await response.text()

      expect(response.status).toBe(status)
      expect(text).toContain(apiCode)
      expect(text).not.toMatch(/mongodb|internal user|securityVersion/i)
    }
  )

  it("sanitizes an unexpected application exception", async () => {
    mocks.complete.mockRejectedValueOnce(
      new Error("mongodb://private-host/onboarding-secret")
    )

    const response = await POST(
      new Request("http://localhost/api/v1/account/onboarding/complete", {
        method: "POST",
      })
    )
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).toContain("INTERNAL_ERROR")
    expect(text).not.toMatch(/private-host|onboarding-secret/i)
  })
})
