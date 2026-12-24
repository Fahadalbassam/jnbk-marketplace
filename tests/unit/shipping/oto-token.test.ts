import { describe, expect, it, vi } from "vitest"

import { OtoRuntimeError } from "@/lib/shipping/oto/errors"
import {
  OTO_TOKEN_RESPONSE_MAX_BYTES,
  createOtoTokenAuthority,
} from "@/lib/shipping/oto/token"
import {
  ENABLED_OTO_TEST_CONFIG,
  jsonResponse,
} from "@/tests/unit/shipping/oto-test-fixtures"

describe("OTO token authority", () => {
  it("caches one bounded server token and never includes it in errors", async () => {
    let now = 1_000
    const fetchFn = vi.fn(async () =>
      jsonResponse({ access_token: "provider-access-secret" })
    ) as unknown as typeof fetch
    const authority = createOtoTokenAuthority(ENABLED_OTO_TEST_CONFIG, {
      fetchFn,
      now: () => now,
    })
    expect(await authority.getAccessToken()).toBe("provider-access-secret")
    expect(await authority.getAccessToken()).toBe("provider-access-secret")
    expect(fetchFn).toHaveBeenCalledTimes(1)
    now += 10 * 60 * 1000
    expect(await authority.getAccessToken()).toBe("provider-access-secret")
    expect(fetchFn).toHaveBeenCalledTimes(2)

    const failing = createOtoTokenAuthority(ENABLED_OTO_TEST_CONFIG, {
      fetchFn: vi.fn(async () =>
        jsonResponse({ message: "provider-refresh-secret" }, { status: 401 })
      ) as unknown as typeof fetch,
    })
    await expect(failing.getAccessToken()).rejects.toMatchObject({
      code: "OTO_AUTHENTICATION_FAILED",
    })
    await expect(failing.getAccessToken()).rejects.not.toThrow(
      /provider-refresh-secret/
    )
  })

  it("fails closed on malformed and oversized responses", async () => {
    const malformed = createOtoTokenAuthority(ENABLED_OTO_TEST_CONFIG, {
      fetchFn: vi.fn(async () =>
        jsonResponse({ token: "wrong-field" })
      ) as unknown as typeof fetch,
    })
    await expect(malformed.getAccessToken()).rejects.toMatchObject({
      code: "OTO_AUTHENTICATION_FAILED",
    })

    const oversized = createOtoTokenAuthority(ENABLED_OTO_TEST_CONFIG, {
      fetchFn: vi.fn(async () =>
        jsonResponse({ access_token: "x".repeat(OTO_TOKEN_RESPONSE_MAX_BYTES) })
      ) as unknown as typeof fetch,
    })
    await expect(oversized.getAccessToken()).rejects.toMatchObject({
      code: "OTO_RESPONSE_TOO_LARGE",
    })
  })

  it("classifies an aborted authentication without exposing a cause", async () => {
    const fetchFn = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("provider-refresh-secret", "AbortError"))
          )
        })
    ) as unknown as typeof fetch
    const authority = createOtoTokenAuthority(ENABLED_OTO_TEST_CONFIG, {
      fetchFn,
    })
    const error = await authority.getAccessToken().catch((value) => value)
    expect(error).toBeInstanceOf(OtoRuntimeError)
    expect(error).toMatchObject({ code: "OTO_TIMEOUT" })
    expect(JSON.stringify(error)).not.toContain("provider-refresh-secret")
  })
})
