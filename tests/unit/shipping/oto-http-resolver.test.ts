import { describe, expect, it, vi } from "vitest"

import { createOtoHttpTransport } from "@/lib/shipping/oto/http"
import { resolveOtoShortAddress } from "@/lib/shipping/oto/resolver"
import type { OtoTokenAuthority } from "@/lib/shipping/oto/token"
import type { OtoConfig } from "@/lib/shipping/oto/config"
import {
  ENABLED_OTO_TEST_CONFIG,
  jsonResponse,
  otoProviderAddressResponse,
} from "@/tests/unit/shipping/oto-test-fixtures"

function tokenAuthority(
  tokens = ["access-one", "access-two"]
): OtoTokenAuthority {
  let index = 0
  return {
    getAccessToken: vi.fn(
      async () => tokens[Math.min(index++, tokens.length - 1)]!
    ),
    invalidate: vi.fn(),
  }
}

describe("OTO bounded HTTP and short-address resolver", () => {
  it("makes no request while the provider is disabled", async () => {
    const fetchFn = vi.fn()
    const disabled = {
      ...ENABLED_OTO_TEST_CONFIG,
      enabled: false,
      refreshToken: undefined,
    } as unknown as OtoConfig
    const transport = createOtoHttpTransport(disabled, {
      fetchFn: fetchFn as unknown as typeof fetch,
      tokenAuthority: tokenAuthority(),
    })
    await expect(
      resolveOtoShortAddress("RGUC8214", transport)
    ).rejects.toMatchObject({ code: "OTO_DISABLED" })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("sends the exact POST contract and projects only allowlisted facts", async () => {
    const fetchFn = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(_input)).toBe(
          "https://staging-api.tryoto.com/rest/v2/getNationalAddressFromShortCode"
        )
        expect(init).toMatchObject({
          method: "POST",
          body: JSON.stringify({ shortAddressCode: "RGUC8214" }),
          redirect: "error",
          cache: "no-store",
        })
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer access-one"
        )
        return jsonResponse(otoProviderAddressResponse())
      }
    ) as unknown as typeof fetch
    const transport = createOtoHttpTransport(ENABLED_OTO_TEST_CONFIG, {
      fetchFn,
      tokenAuthority: tokenAuthority(),
    })
    const result = await resolveOtoShortAddress("RGUC8214", transport)
    expect(result).toMatchObject({
      provider: "OTO",
      countryCode: "SA",
      city: { name: "Riyadh" },
    })
    expect(JSON.stringify(result)).not.toMatch(/countrySettings|secret/i)
  })

  it("rejects invalid or non-normalized input before HTTP", async () => {
    const postJsonText = vi.fn()
    await expect(
      resolveOtoShortAddress(" rguc8214 ", { postJsonText })
    ).rejects.toMatchObject({ code: "OTO_CONTRACT_INVALID" })
    await expect(
      resolveOtoShortAddress("BAD", { postJsonText })
    ).rejects.toMatchObject({ code: "OTO_CONTRACT_INVALID" })
    expect(postJsonText).not.toHaveBeenCalled()
  })

  it("refreshes and retries exactly once after a 401", async () => {
    const authority = tokenAuthority()
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, { status: 401 }))
      .mockResolvedValueOnce(
        jsonResponse(otoProviderAddressResponse())
      ) as unknown as typeof fetch
    const transport = createOtoHttpTransport(ENABLED_OTO_TEST_CONFIG, {
      fetchFn,
      tokenAuthority: authority,
    })
    await expect(
      resolveOtoShortAddress("RGUC8214", transport)
    ).resolves.toBeTruthy()
    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(authority.invalidate).toHaveBeenCalledTimes(1)

    const alwaysUnauthorized = vi.fn(async () =>
      jsonResponse({}, { status: 401 })
    ) as unknown as typeof fetch
    const secondTransport = createOtoHttpTransport(ENABLED_OTO_TEST_CONFIG, {
      fetchFn: alwaysUnauthorized,
      tokenAuthority: tokenAuthority(),
    })
    await expect(
      resolveOtoShortAddress("RGUC8214", secondTransport)
    ).rejects.toMatchObject({ code: "OTO_AUTHENTICATION_FAILED" })
    expect(alwaysUnauthorized).toHaveBeenCalledTimes(2)
  })

  it.each([
    [404, "OTO_NOT_FOUND"],
    [429, "OTO_RATE_LIMITED"],
    [503, "OTO_UNAVAILABLE"],
    [504, "OTO_TIMEOUT"],
  ] as const)("maps HTTP %i to %s", async (status, code) => {
    const transport = createOtoHttpTransport(ENABLED_OTO_TEST_CONFIG, {
      fetchFn: vi.fn(async () =>
        jsonResponse({}, { status })
      ) as unknown as typeof fetch,
      tokenAuthority: tokenAuthority(),
    })
    await expect(
      resolveOtoShortAddress("RGUC8214", transport)
    ).rejects.toMatchObject({ code })
  })

  it("classifies mismatched, non-SA, malformed, and oversized responses", async () => {
    const cases = [
      [
        otoProviderAddressResponse({ shortAddressCode: "RHOD3474" }),
        "OTO_SHORT_ADDRESS_MISMATCH",
      ],
      [
        otoProviderAddressResponse({ countryShortCode: "AE" }),
        "OTO_CONTRACT_INVALID",
      ],
    ] as const
    for (const [body, code] of cases) {
      await expect(
        resolveOtoShortAddress("RGUC8214", {
          postJsonText: async () => JSON.stringify(body),
        })
      ).rejects.toMatchObject({ code })
    }
    await expect(
      resolveOtoShortAddress("RGUC8214", { postJsonText: async () => "{" })
    ).rejects.toMatchObject({ code: "OTO_CONTRACT_INVALID" })

    const transport = createOtoHttpTransport(ENABLED_OTO_TEST_CONFIG, {
      fetchFn: vi.fn(async () =>
        jsonResponse({ value: "x".repeat(256) })
      ) as unknown as typeof fetch,
      tokenAuthority: tokenAuthority(),
      responseMaximumBytes: 32,
    })
    await expect(
      resolveOtoShortAddress("RGUC8214", transport)
    ).rejects.toMatchObject({
      code: "OTO_RESPONSE_TOO_LARGE",
    })
  })
})
