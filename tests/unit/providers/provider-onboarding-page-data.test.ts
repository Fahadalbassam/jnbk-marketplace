import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { loadProviderOnboardingPageData } from "@/lib/providers/onboarding/page-data"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { parseInternalUserId } from "@/lib/db/object-id"

const mocks = vi.hoisted(() => ({
  getAuthenticatedAccountApiContext: vi.fn(),
  connectMongo: vi.fn(),
  loadProviderOnboardingProjection: vi.fn(),
  createProviderOnboardingReadDependencies: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedAccountApiContext,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

vi.mock("@/lib/providers/onboarding/private-projection-loader", () => ({
  loadProviderOnboardingProjection: mocks.loadProviderOnboardingProjection,
  createProviderOnboardingReadDependencies:
    mocks.createProviderOnboardingReadDependencies,
}))

const principal = Object.freeze({
  userId: parseInternalUserId("00000000-0000-4000-8000-000000000731"),
  accountState: "enabled",
  onboardingState: "completed",
  locale: "en",
  identityLinkId: "identity-link-provider-onboarding",
  authenticatedAt: new Date("2026-08-20T00:00:00.000Z"),
} as const satisfies JnbkPrincipal)

describe("provider onboarding page data", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createProviderOnboardingReadDependencies.mockReturnValue({})
    mocks.connectMongo.mockResolvedValue({
      db: () => ({ name: "jnbk-test" }),
    })
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue({
      ok: true,
      principal,
      repositoryContext: { requestId: "request-provider-onboarding" },
      config: { mongodb: { dbName: "jnbk-test" } },
    })
    mocks.loadProviderOnboardingProjection.mockResolvedValue({
      ok: true,
      value: Object.freeze({ status: "NOT_STARTED" }),
    })
  })

  it("always invokes authenticated account context before loading projection", async () => {
    await loadProviderOnboardingPageData("en")

    expect(mocks.getAuthenticatedAccountApiContext).toHaveBeenCalledOnce()
    expect(mocks.loadProviderOnboardingProjection).toHaveBeenCalledWith(
      expect.objectContaining({
        principal,
        locale: "en",
      }),
      expect.any(Object)
    )
  })

  it("returns authentication failure without loading projection", async () => {
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue({
      ok: false,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
      requestId: "auth-required",
    })

    await expect(loadProviderOnboardingPageData("en")).resolves.toMatchObject({
      ok: false,
      code: "AUTHENTICATION_REQUIRED",
    })
    expect(mocks.loadProviderOnboardingProjection).not.toHaveBeenCalled()
  })

  it.each(["SESSION_REVOKED", "AUTHENTICATION_INVALID"] as const)(
    "returns %s without loading projection for sign-in recovery",
    async (code) => {
      mocks.getAuthenticatedAccountApiContext.mockResolvedValue({
        ok: false,
        code,
        message: "Session is no longer active.",
        status: 401,
        requestId: "session-recovery",
      })

      await expect(loadProviderOnboardingPageData("en")).resolves.toMatchObject({
        ok: false,
        code,
      })
      expect(mocks.loadProviderOnboardingProjection).not.toHaveBeenCalled()
    }
  )

  it("does not expose a browser harness or alternate authenticated principal", () => {
    const source = readFileSync("lib/providers/onboarding/page-data.ts", "utf8")
    const routeSource = readFileSync(
      "app/[locale]/(provider-onboarding)/dashboard/services/provider/onboarding/page.tsx",
      "utf8"
    )
    const wizardSource = readFileSync(
      "components/jnbk/providers/onboarding/provider-onboarding-wizard.tsx",
      "utf8"
    )

    for (const text of [source, routeSource, wizardSource]) {
      expect(text).not.toContain("UX1B1_BROWSER_HARNESS")
      expect(text).not.toContain("isBrowserHarnessEnabled")
      expect(text).not.toContain("browserHarness")
      expect(text).not.toContain("BrowserHarnessSection")
      expect(text).not.toContain("harnessSection")
      expect(text).not.toContain("browser-harness-identity")
      expect(text).not.toContain("browser-harness-registration")
    }
  })
})
