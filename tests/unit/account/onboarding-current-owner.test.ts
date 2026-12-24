import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { loadCurrentOwnerOnboardingPageData } from "@/lib/account/onboarding/current-owner"

const mocks = vi.hoisted(() => ({
  getContextWithHints: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: vi.fn(),
  getAuthenticatedAccountApiContextWithRegistrationHints:
    mocks.getContextWithHints,
}))

beforeEach(() => {
  mocks.getContextWithHints.mockReset()
})

describe("current owner onboarding page data", () => {
  it("treats a missing session as unavailable when login is disabled", async () => {
    mocks.getContextWithHints.mockResolvedValue({
      ok: false,
      requestId: "login-disabled",
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
      loginEnabled: false,
    })

    await expect(loadCurrentOwnerOnboardingPageData()).resolves.toEqual({
      status: "unavailable",
    })
  })

  it("treats a missing session as a guest only when login is enabled", async () => {
    mocks.getContextWithHints.mockResolvedValue({
      ok: false,
      requestId: "login-enabled",
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
      loginEnabled: true,
    })

    await expect(loadCurrentOwnerOnboardingPageData()).resolves.toEqual({
      status: "guest",
    })
  })

  it("always invokes authenticated account context with registration hints", async () => {
    mocks.getContextWithHints.mockResolvedValue({
      ok: false,
      requestId: "login-enabled",
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
      loginEnabled: true,
    })

    await loadCurrentOwnerOnboardingPageData()

    expect(mocks.getContextWithHints).toHaveBeenCalledOnce()
  })

  it("does not expose a browser harness or alternate authenticated principal", () => {
    const source = readFileSync("lib/account/onboarding/current-owner.ts", "utf8")

    expect(source).not.toContain("UX1B1_BROWSER_HARNESS")
    expect(source).not.toContain("isBrowserHarnessEnabled")
    expect(source).not.toContain("browserHarness")
    expect(source).not.toContain("browser-harness-registration")
  })
})
