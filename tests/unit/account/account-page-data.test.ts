import { beforeEach, describe, expect, it, vi } from "vitest"

import { loadNotificationPreferencesData } from "@/lib/account/page-data"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { parseInternalUserId } from "@/lib/db/object-id"

const mocks = vi.hoisted(() => ({
  getAccountApiContext: vi.fn(),
  findByOwner: vi.fn(),
  createDefaults: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAccountApiContext: mocks.getAccountApiContext,
}))

const principal = Object.freeze({
  userId: parseInternalUserId("00000000-0000-4000-8000-000000000731"),
  accountState: "enabled",
  onboardingState: "completed",
  locale: "en",
  identityLinkId: "identity-link-page-data",
  authenticatedAt: new Date("2026-08-16T00:00:00.000Z"),
} as const satisfies JnbkPrincipal)

describe("account page data", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAccountApiContext.mockResolvedValue({
      repositories: {
        notificationPreferences: {
          findByOwner: mocks.findByOwner,
          createDefaults: mocks.createDefaults,
        },
      },
      repositoryContext: { requestId: "request-page-data" },
    })
  })

  it("returns effective notification defaults without persisting on read", async () => {
    mocks.findByOwner.mockResolvedValue({ ok: true, value: null })

    const preferences = await loadNotificationPreferencesData(principal)

    expect(preferences).toMatchObject({
      inAppEnabled: true,
      transactionalEmailEnabled: true,
      securityAlertsEnabled: true,
      marketingEnabled: false,
      version: 0,
    })
    expect(mocks.findByOwner).toHaveBeenCalledWith(
      { requestId: "request-page-data" },
      { ownerUserId: principal.userId }
    )
    expect(mocks.createDefaults).not.toHaveBeenCalled()
  })
})
