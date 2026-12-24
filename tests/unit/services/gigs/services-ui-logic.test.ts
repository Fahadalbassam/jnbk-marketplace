import { afterEach, describe, expect, it, vi } from "vitest"

import {
  createServiceDraft,
  generateIdempotencyKey,
  getAuthoringCategorySpec,
  getServiceDraft,
  isServiceOwnerListState,
  listServiceDrafts,
  updateServiceDraft,
} from "@/components/jnbk/services/services-api-client"

afterEach(() => {
  vi.unstubAllGlobals()
})

// ─── Idempotency key generation ───────────────────────────────────────────────

describe("generateIdempotencyKey", () => {
  it("produces a string matching the required pattern", () => {
    const key = generateIdempotencyKey()
    expect(typeof key).toBe("string")
    expect(/^[A-Za-z0-9._~-]{16,128}$/.test(key)).toBe(true)
  })

  it("produces unique keys on repeated calls", () => {
    const keys = new Set(Array.from({ length: 20 }, generateIdempotencyKey))
    expect(keys.size).toBe(20)
  })

  it("produces a key of exactly 32 hex characters (UUID without dashes)", () => {
    const key = generateIdempotencyKey()
    // crypto.randomUUID().replace(/-/g, '') is 32 lowercase hex chars
    expect(key).toHaveLength(32)
    expect(/^[0-9a-f]{32}$/.test(key)).toBe(true)
  })
})

describe("createServiceDraft", () => {
  it("matches the strict create contract and omits governed media fields", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              csrfToken: "csrf-token",
              headerName: "X-JNBK-CSRF",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { serviceId: "service-1" } }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        })
      )
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      createServiceDraft("idempotency-key-1", "en")
    ).resolves.toEqual({ ok: true, serviceId: "service-1" })

    const createRequest = fetchMock.mock.calls[1]
    expect(createRequest?.[0]).toBe("/api/v1/account/services")
    const body = JSON.parse(String(createRequest?.[1]?.body)) as {
      content: Record<string, unknown>
    }
    expect(body.content).not.toHaveProperty("mediaUploadIds")
    expect(body.content).toMatchObject({
      contentLocale: "en",
      title: "",
      description: "",
      categoryKey: null,
    })
  })
})

// ─── Error mapping through the real client ──────────────────────────────────

function errorResponse(code: string | undefined, status: number): Response {
  return new Response(
    JSON.stringify(code === undefined ? {} : { error: { code } }),
    { status, headers: { "Content-Type": "application/json" } }
  )
}

describe("owner API error mapping", () => {
  it.each([
    ["VERSION_CONFLICT", 409, "VERSION_CONFLICT"],
    ["VALIDATION_FAILED", 400, "VALIDATION_FAILED"],
    ["AUTHORIZATION_DENIED", 403, "AUTHORIZATION_DENIED"],
    ["SETTLEMENT_BENEFICIARY_REQUIRED", 403, "SETTLEMENT_BENEFICIARY_REQUIRED"],
    ["RESOURCE_NOT_FOUND", 404, "RESOURCE_NOT_FOUND"],
    ["FEATURE_UNAVAILABLE", 503, "FEATURE_UNAVAILABLE"],
    ["DEPENDENCY_UNAVAILABLE", 503, "DEPENDENCY_UNAVAILABLE"],
    ["SERVICE_UNAVAILABLE", 503, "SERVICE_UNAVAILABLE"],
    [
      "IDEMPOTENCY_OPERATION_IN_PROGRESS",
      409,
      "IDEMPOTENCY_OPERATION_IN_PROGRESS",
    ],
    [
      "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST",
      409,
      "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST",
    ],
    [undefined, 403, "AUTHORIZATION_DENIED"],
    [undefined, 404, "RESOURCE_NOT_FOUND"],
    [undefined, 503, "SERVICE_UNAVAILABLE"],
    [undefined, 500, "unknown"],
    ["SOMETHING_ELSE", 500, "unknown"],
  ])("maps %s / %i to %s", async (code, status, expected) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          errorResponse(code as string | undefined, status as number)
        )
    )
    const result = await getServiceDraft("11111111-1111-4111-8111-111111111111")
    expect(result.ok).toBe(false)
    expect(result.ok === false && result.code).toBe(expected)
  })

  it("reports a network failure as unknown rather than throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"))
    )
    const result = await getServiceDraft("11111111-1111-4111-8111-111111111111")
    expect(result).toEqual({ ok: false, code: "unknown" })
  })
})

// ─── Owner list buckets ─────────────────────────────────────────────────────

describe("listServiceDrafts", () => {
  it("accepts only the draft states the committed list query supports", () => {
    for (const state of ["DRAFT", "SUBMITTED", "REJECTED", "ARCHIVED"]) {
      expect(isServiceOwnerListState(state)).toBe(true)
    }
    for (const state of ["PUBLISHED", "draft", "", "ALL"]) {
      expect(isServiceOwnerListState(state)).toBe(false)
    }
  })

  it("requests the selected bucket and unwraps a paged envelope", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ data: { items: [] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )
    vi.stubGlobal("fetch", fetchMock)

    const result = await listServiceDrafts("ARCHIVED")
    expect(result).toEqual({ ok: true, items: [] })
    expect(String(fetchMock.mock.calls[0][0])).toContain("draftState=ARCHIVED")
  })
})

// ─── Governed catalog reads ─────────────────────────────────────────────────

describe("getAuthoringCategorySpec", () => {
  it("reads the owner-scoped catalog without naming a release", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ data: { category: null } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )
    vi.stubGlobal("fetch", fetchMock)

    const result = await getAuthoringCategorySpec(
      "11111111-1111-4111-8111-111111111111",
      "graphics-design.logo-design",
      "ar"
    )
    expect(result).toEqual({ ok: true, category: null })

    const url = String(fetchMock.mock.calls[0][0])
    expect(url).toContain(
      "/api/v1/account/services/11111111-1111-4111-8111-111111111111/authoring-catalog"
    )
    expect(url).toContain("locale=ar")
    expect(url).toContain("categoryKey=graphics-design.logo-design")
    expect(url).not.toContain("release")
  })
})

// ─── Update contract ────────────────────────────────────────────────────────

describe("updateServiceDraft", () => {
  it("sends expectedVersion, an idempotency key and the CSRF header", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        if (String(input).includes("/api/v1/security/csrf")) {
          return new Response(
            JSON.stringify({
              data: { csrfToken: "token-value", headerName: "X-JNBK-CSRF" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        }
        return new Response(JSON.stringify({ data: { serviceId: "s" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      })
    vi.stubGlobal("fetch", fetchMock)

    await updateServiceDraft(
      "11111111-1111-4111-8111-111111111111",
      generateIdempotencyKey(),
      7,
      { title: "New title" }
    )

    const patchCall = fetchMock.mock.calls.find(
      (call) => call[1]?.method === "PATCH"
    )
    expect(patchCall).toBeDefined()

    const init = patchCall?.[1]
    expect(init?.credentials).toBe("same-origin")
    const headers = init?.headers as Record<string, string>
    expect(headers["Idempotency-Key"]).toMatch(/^[0-9a-f]{32}$/u)
    expect(headers["Content-Type"]).toBe("application/json")
    expect(headers["X-JNBK-CSRF"]).toBe("token-value")
    expect(JSON.parse(String(init?.body))).toEqual({
      expectedVersion: 7,
      patch: { title: "New title" },
    })
  })

  it("never sends governed media ids even if a caller supplies them", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        if (String(input).includes("/api/v1/security/csrf")) {
          return new Response(
            JSON.stringify({
              data: { csrfToken: "token-value", headerName: "X-JNBK-CSRF" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        }
        return new Response(
          JSON.stringify({ error: { code: "VALIDATION_FAILED" } }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        )
      })
    vi.stubGlobal("fetch", fetchMock)

    // The committed PATCH rejects mediaUploadIds outright; the editor never
    // builds such a patch, and the server stays the authority if one appears.
    const result = await updateServiceDraft(
      "11111111-1111-4111-8111-111111111111",
      generateIdempotencyKey(),
      1,
      { mediaUploadIds: ["upload-1"] }
    )
    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
  })
})
