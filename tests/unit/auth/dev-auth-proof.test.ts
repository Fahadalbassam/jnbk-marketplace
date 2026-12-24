import { describe, expect, it } from "vitest"

import { isDevAuthProofEnabled, principalToDevAuthProofResponse } from "@/lib/auth/dev-auth-proof"
import { createPrincipal } from "@/lib/auth/principal"
import { parseInternalUserId } from "@/lib/db/object-id"

describe("dev auth proof helpers", () => {
  it("is disabled unless both development gates are true", () => {
    expect(
      isDevAuthProofEnabled({
        APP_ENV: "development",
        JNBK_DEV_AUTH_PROOF_ENABLED: "false",
      })
    ).toBe(false)
    expect(
      isDevAuthProofEnabled({
        APP_ENV: "production",
        JNBK_DEV_AUTH_PROOF_ENABLED: "true",
      })
    ).toBe(false)
    expect(
      isDevAuthProofEnabled({
        APP_ENV: "development",
        JNBK_DEV_AUTH_PROOF_ENABLED: "true",
      })
    ).toBe(true)
  })

  it("returns minimal principal fields only", () => {
    const principal = createPrincipal({
      userId: parseInternalUserId("00000000-0000-4000-8000-000000000010"),
      accountState: "enabled",
      onboardingState: "not_started",
      locale: "en",
      identityLinkId: "link-1",
      authenticatedAt: new Date("2026-07-25T00:00:00.000Z"),
    })

    const response = principalToDevAuthProofResponse(principal)
    expect(response).toEqual({
      authenticated: true,
      userId: "00000000-0000-4000-8000-000000000010",
      accountState: "enabled",
      onboardingState: "not_started",
      locale: "en",
      identityLinkId: "link-1",
      authenticatedAt: "2026-07-25T00:00:00.000Z",
    })
    expect(Object.keys(response).sort()).toEqual([
      "accountState",
      "authenticated",
      "authenticatedAt",
      "identityLinkId",
      "locale",
      "onboardingState",
      "userId",
    ])
  })
})
