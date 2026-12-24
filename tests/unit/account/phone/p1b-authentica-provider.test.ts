import { afterEach, describe, expect, it, vi } from "vitest"

import {
  AUTHENTICA_RESPONSE_MAX_BYTES,
  AUTHENTICA_SEND_OTP_PATH,
  AUTHENTICA_VERIFY_OTP_PATH,
  createAuthenticaPhoneOtpProvider,
} from "@/lib/account/phone-verification/authentica-provider"
import { AUTHENTICA_PROVIDER_HTTP_TIMEOUT_MS } from "@/lib/account/phone-verification/policy"
import type { PhoneOtpProvider } from "@/lib/account/phone-verification/provider"
import {
  AUTHENTICA_PRODUCTION_BASE_URL,
  type AuthenticaConfig,
} from "@/lib/config/authentica-schema"

const API_KEY = "provider-key-sentinel"
const CHALLENGE_ID = "challenge-provider-boundary"
const PHONE = "+966500000000"
const OTP = "123456"
const RAW_RESPONSE_SENTINEL = "raw-response-sentinel"

const SEND_INPUT = Object.freeze({
  challengeId: CHALLENGE_ID,
  canonicalPhone: PHONE,
  channel: "sms" as const,
  purpose: "ACCOUNT_PRIMARY_PHONE" as const,
})

const VERIFY_INPUT = Object.freeze({
  challengeId: CHALLENGE_ID,
  canonicalPhone: PHONE,
  otp: OTP,
  purpose: "ACCOUNT_PRIMARY_PHONE" as const,
})

type ProviderOperation = "send" | "verify"

function enabledConfig(templateSmsOtp?: number): AuthenticaConfig {
  return Object.freeze({
    enabled: true,
    apiBaseUrl: AUTHENTICA_PRODUCTION_BASE_URL,
    apiKey: API_KEY,
    ...(templateSmsOtp ? { templateSmsOtp } : {}),
  })
}

function response(
  body: unknown,
  init: Readonly<{
    status?: number
    contentType?: string
    omitContentType?: boolean
    headers?: Readonly<Record<string, string>>
  }> = {}
): Response {
  const headers = new Headers(init.headers)
  if (!init.omitContentType) {
    headers.set("content-type", init.contentType ?? "application/json")
  }
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status: init.status ?? 200,
    headers,
  })
}

describe("P1B Authentica provider development diagnostics", () => {
  it("returns sanitized diagnostics only when explicitly enabled", async () => {
    const { provider } = createProviderWithFetch(
      async () => response({ message: "ok" }),
      enabledConfig(),
      { developmentDiagnosticsEnabled: true }
    )

    const result = await provider.sendOtp(SEND_INPUT)
    expect(result).toMatchObject({
      outcome: "provider_protocol_error",
      developmentDiagnostic: {
        providerHttpStatus: 200,
        providerContentType: "application/json",
        topLevelFieldNames: ["message"],
        topLevelFieldTypes: { message: "string" },
        successDiscriminatorName: null,
        successDiscriminatorValue: null,
        responseParseCategory: "missing_discriminator",
      },
    })
    expect(JSON.stringify(result)).not.toContain(PHONE)
    expect(JSON.stringify(result)).not.toContain(OTP)
    expect(JSON.stringify(result)).not.toContain(API_KEY)
    expect(JSON.stringify(result)).not.toContain("ok")
  })

  it("omits diagnostics outside development mode", async () => {
    const { provider } = createProviderWithFetch(async () =>
      response({ message: "ok" })
    )

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "provider_protocol_error",
    })
  })
})

function createProviderWithFetch(
  implementation: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>,
  config: AuthenticaConfig = enabledConfig(),
  options: Readonly<{ developmentDiagnosticsEnabled?: boolean }> = {}
) {
  const fetchFn = vi.fn(implementation)
  const provider = createAuthenticaPhoneOtpProvider(config, {
    fetchFn: fetchFn as unknown as typeof fetch,
    developmentDiagnosticsEnabled: options.developmentDiagnosticsEnabled,
  })
  return { provider, fetchFn }
}

function invoke(provider: PhoneOtpProvider, operation: ProviderOperation) {
  return operation === "send"
    ? provider.sendOtp(SEND_INPUT)
    : provider.verifyOtp(VERIFY_INPUT)
}

function readOnlyFetchCall(fetchFn: ReturnType<typeof vi.fn>) {
  expect(fetchFn).toHaveBeenCalledTimes(1)
  const call = fetchFn.mock.calls[0]
  if (!call) throw new Error("Expected one mocked Authentica request")
  return {
    url: String(call[0]),
    init: call[1] as RequestInit,
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("P1B Authentica provider request contract", () => {
  it("is no-I/O and fail-closed while disabled", async () => {
    const fetchFn = vi.fn()
    const provider = createAuthenticaPhoneOtpProvider(
      Object.freeze({ enabled: false }),
      { fetchFn: fetchFn as unknown as typeof fetch }
    )

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "provider_unavailable",
    })
    await expect(provider.verifyOtp(VERIFY_INPUT)).resolves.toEqual({
      outcome: "provider_unavailable",
    })
    expect(provider.providerName).toBe("authentica-disabled")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it.each([
    {
      enabled: true,
      apiBaseUrl: "https://api.authentica.sa.evil.example",
      apiKey: API_KEY,
    },
    {
      enabled: true,
      apiBaseUrl: AUTHENTICA_PRODUCTION_BASE_URL,
      apiKey: `bad\n${API_KEY}`,
    },
    {
      enabled: true,
      apiBaseUrl: AUTHENTICA_PRODUCTION_BASE_URL,
      apiKey: API_KEY,
      templateSmsOtp: 0,
    },
  ])(
    "rejects forged or malformed enabled config before fetch %#",
    async (config) => {
      const fetchFn = vi.fn()
      const provider = createAuthenticaPhoneOtpProvider(
        config as unknown as AuthenticaConfig,
        { fetchFn: fetchFn as unknown as typeof fetch }
      )

      expect(provider.providerName).toBe("authentica-config-invalid")
      expect(provider.availability).toBe("misconfigured")
      await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
        outcome: "provider_configuration_error",
      })
      expect(fetchFn).not.toHaveBeenCalled()
    }
  )

  it("sends the exact SMS request and omits an absent template", async () => {
    const { provider, fetchFn } = createProviderWithFetch(async () =>
      response({ success: true })
    )

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "accepted",
    })

    const request = readOnlyFetchCall(fetchFn)
    expect(request.url).toBe(
      `${AUTHENTICA_PRODUCTION_BASE_URL}${AUTHENTICA_SEND_OTP_PATH}`
    )
    expect(request.init).toMatchObject({
      method: "POST",
      cache: "no-store",
      redirect: "error",
    })
    const headers = new Headers(request.init.headers)
    expect(headers.get("accept")).toBe("application/json")
    expect(headers.get("content-type")).toBe("application/json")
    expect(headers.get("x-authorization")).toBe(API_KEY)
    expect(JSON.parse(String(request.init.body))).toEqual({
      method: "sms",
      phone: PHONE,
    })
    expect(String(request.init.body)).not.toContain(CHALLENGE_ID)
    expect(request.init.signal).toBeInstanceOf(AbortSignal)
  })

  it("includes the configured SMS template under the proved field name", async () => {
    const { provider, fetchFn } = createProviderWithFetch(
      async () => response({ success: true }),
      enabledConfig(12345)
    )

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "accepted",
    })
    const request = readOnlyFetchCall(fetchFn)
    expect(JSON.parse(String(request.init.body))).toEqual({
      method: "sms",
      phone: PHONE,
      template_id: 12345,
    })
  })

  it("sends the exact verification request and accepts status or verified true", async () => {
    const { provider, fetchFn } = createProviderWithFetch(async () =>
      response({ status: true })
    )

    await expect(provider.verifyOtp(VERIFY_INPUT)).resolves.toEqual({
      outcome: "verified",
    })

    const request = readOnlyFetchCall(fetchFn)
    expect(request.url).toBe(
      `${AUTHENTICA_PRODUCTION_BASE_URL}${AUTHENTICA_VERIFY_OTP_PATH}`
    )
    expect(request.init).toMatchObject({
      method: "POST",
      cache: "no-store",
      redirect: "error",
    })
    const headers = new Headers(request.init.headers)
    expect(headers.get("accept")).toBe("application/json")
    expect(headers.get("content-type")).toBe("application/json")
    expect(headers.get("x-authorization")).toBe(API_KEY)
    expect(JSON.parse(String(request.init.body))).toEqual({
      phone: PHONE,
      otp: OTP,
    })
    expect(String(request.init.body)).not.toContain(CHALLENGE_ID)
  })

  it("accepts the official verified discriminator for verify", async () => {
    const { provider } = createProviderWithFetch(async () =>
      response({ verified: true })
    )

    await expect(provider.verifyOtp(VERIFY_INPUT)).resolves.toEqual({
      outcome: "verified",
    })
  })

  it("accepts the proved send response without a JSON content-type", async () => {
    const { provider } = createProviderWithFetch(async () =>
      response(
        { success: true, data: null, message: "OTP send successfully" },
        { omitContentType: true }
      )
    )

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "accepted",
    })
  })

  it("accepts the proved send response with text/plain content-type", async () => {
    const { provider } = createProviderWithFetch(async () =>
      response(
        { success: true, data: null },
        { contentType: "text/plain" }
      )
    )

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "accepted",
    })
  })

  it.each([
    ["send", { success: false }, "validation_rejected"],
    ["verify", { status: false }, "invalid_code"],
    ["verify", { verified: false }, "invalid_code"],
  ] as const)(
    "maps an exact false %s discriminator to the expected rejection",
    async (operation, body, outcome) => {
      const { provider, fetchFn } = createProviderWithFetch(async () =>
        response(body)
      )

      await expect(invoke(provider, operation)).resolves.toEqual({
        outcome,
      })
      expect(fetchFn).toHaveBeenCalledTimes(1)
    }
  )

  it.each([
    ["send", { success: false, message: "success" }, "validation_rejected"],
    ["verify", { status: false, message: "verified" }, "invalid_code"],
    ["send", { success: true, message: "rejected" }, "accepted"],
    ["verify", { status: true, message: "invalid otp" }, "verified"],
  ] as const)(
    "ignores contradictory provider message text for %s",
    async (operation, body, outcome) => {
      const { provider, fetchFn } = createProviderWithFetch(async () =>
        response(body)
      )

      await expect(invoke(provider, operation)).resolves.toEqual({ outcome })
      expect(fetchFn).toHaveBeenCalledTimes(1)
    }
  )
})

describe("P1B Authentica provider response protocol", () => {
  const protocolCases = [
    ["send missing discriminator", "send", () => response({ message: "ok" })],
    [
      "verify missing discriminator",
      "verify",
      () => response({ message: "ok" }),
    ],
    ["send wrong discriminator", "send", () => response({ status: true })],
    ["verify wrong discriminator", "verify", () => response({ success: true })],
    [
      "verify contradictory discriminators",
      "verify",
      () => response({ status: true, verified: false }),
    ],
    [
      "send non-boolean discriminator",
      "send",
      () => response({ success: "true" }),
    ],
    [
      "verify non-boolean discriminator",
      "verify",
      () => response({ status: 1 }),
    ],
    ["send malformed JSON", "send", () => response("{")],
    ["verify malformed JSON", "verify", () => response("{")],
    [
      "send wrong content type",
      "send",
      () => response({ success: true }, { contentType: "text/html" }),
    ],
    [
      "verify wrong content type",
      "verify",
      () => response({ status: true }, { contentType: "text/html" }),
    ],
    [
      "send oversized body",
      "send",
      () =>
        response(
          { success: true },
          {
            headers: {
              "content-length": String(AUTHENTICA_RESPONSE_MAX_BYTES + 1),
            },
          }
        ),
    ],
    [
      "verify oversized body",
      "verify",
      () =>
        response(
          { status: true },
          {
            headers: {
              "content-length": String(AUTHENTICA_RESPONSE_MAX_BYTES + 1),
            },
          }
        ),
    ],
    [
      "send invalid UTF-8",
      "send",
      () =>
        new Response(Uint8Array.of(0xff), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    ],
    [
      "verify chunked body over the actual byte limit",
      "verify",
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                new Uint8Array(AUTHENTICA_RESPONSE_MAX_BYTES + 1).fill(0x20)
              )
              controller.close()
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        ),
    ],
    [
      "send duplicate discriminator",
      "send",
      () => response('{"success":true,"success":false}'),
    ],
    ["verify trailing JSON", "verify", () => response('{"status":true}{}')],
  ] as const satisfies readonly [string, ProviderOperation, () => Response][]

  it.each(protocolCases)(
    "classifies %s as protocol error",
    async (_name, operation, responseFactory) => {
      const { provider, fetchFn } = createProviderWithFetch(async () =>
        responseFactory()
      )

      await expect(invoke(provider, operation)).resolves.toEqual({
        outcome: "provider_protocol_error",
      })
      expect(fetchFn).toHaveBeenCalledTimes(1)
    }
  )

  it("rejects a mismatched final response URL without following another request", async () => {
    const redirected = response({ success: true })
    Object.defineProperty(redirected, "url", {
      configurable: true,
      value: "https://example.invalid/api/v2/send-otp",
    })
    const { provider, fetchFn } = createProviderWithFetch(
      async () => redirected
    )

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "provider_protocol_error",
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("maps verify HTTP 422 with status false to invalid_code", async () => {
    const { provider } = createProviderWithFetch(async () =>
      response({ status: false, message: "invalid" }, { status: 422 })
    )

    await expect(provider.verifyOtp(VERIFY_INPUT)).resolves.toEqual({
      outcome: "invalid_code",
    })
  })

  it.each([
    ["verify", 400, "validation_rejected"],
    ["send", 422, "validation_rejected"],
    ["verify", 422, "validation_rejected"],
    ["send", 401, "provider_configuration_error"],
    ["verify", 401, "provider_configuration_error"],
    ["send", 403, "provider_configuration_error"],
    ["verify", 403, "provider_configuration_error"],
    ["send", 429, "rate_limited"],
    ["verify", 429, "rate_limited"],
    ["send", 500, "ambiguous_result"],
    ["verify", 500, "ambiguous_result"],
    ["send", 502, "ambiguous_result"],
    ["verify", 502, "ambiguous_result"],
    ["send", 503, "ambiguous_result"],
    ["verify", 503, "ambiguous_result"],
    ["send", 599, "ambiguous_result"],
    ["verify", 599, "ambiguous_result"],
    ["send", 408, "ambiguous_result"],
    ["verify", 408, "ambiguous_result"],
    ["send", 201, "provider_protocol_error"],
    ["verify", 201, "provider_protocol_error"],
  ] as const)(
    "maps %s HTTP %i to %s without retry",
    async (operation, status, outcome) => {
      const { provider, fetchFn } = createProviderWithFetch(async () =>
        response({}, { status })
      )

      await expect(invoke(provider, operation)).resolves.toEqual({ outcome })
      expect(fetchFn).toHaveBeenCalledTimes(1)
    }
  )

  it("returns an ambiguous result when the in-flight request times out", async () => {
    vi.useFakeTimers()
    const { provider, fetchFn } = createProviderWithFetch(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("timeout-sentinel", "AbortError")),
            { once: true }
          )
        })
    )

    const pending = provider.sendOtp(SEND_INPUT)
    await vi.advanceTimersByTimeAsync(AUTHENTICA_PROVIDER_HTTP_TIMEOUT_MS)

    await expect(pending).resolves.toEqual({ outcome: "ambiguous_result" })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("keeps the eight-second deadline active while the response body stalls", async () => {
    vi.useFakeTimers()
    const stalled = new ReadableStream<Uint8Array>({
      pull: () => new Promise<void>(() => undefined),
    })
    const { provider, fetchFn } = createProviderWithFetch(
      async () =>
        new Response(stalled, {
          status: 200,
          headers: { "content-type": "application/json" },
        })
    )

    const pending = provider.verifyOtp(VERIFY_INPUT)
    await vi.advanceTimersByTimeAsync(AUTHENTICA_PROVIDER_HTTP_TIMEOUT_MS)

    await expect(pending).resolves.toEqual({ outcome: "ambiguous_result" })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("treats a response-stream termination as ambiguous", async () => {
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("private-stream-error-sentinel"))
      },
    })
    const { provider, fetchFn } = createProviderWithFetch(
      async () =>
        new Response(broken, {
          status: 200,
          headers: { "content-type": "application/json" },
        })
    )

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "ambiguous_result",
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("does not inspect an undocumented non-200 response body", async () => {
    const rejected = new Response(
      new Uint8Array(AUTHENTICA_RESPONSE_MAX_BYTES + 1),
      {
        status: 422,
        headers: { "content-type": "text/plain" },
      }
    )
    const getReader = vi.spyOn(rejected.body!, "getReader")
    const { provider, fetchFn } = createProviderWithFetch(async () => rejected)

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "validation_rejected",
    })
    expect(getReader).not.toHaveBeenCalled()
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["AbortError", () => new DOMException("abort-sentinel", "AbortError")],
    ["unknown rejection", () => new Error("post-dispatch-rejection-sentinel")],
  ] as const)(
    "treats %s as ambiguous and never retries",
    async (_name, error) => {
      const { provider, fetchFn } = createProviderWithFetch(async () => {
        throw error()
      })

      await expect(provider.verifyOtp(VERIFY_INPUT)).resolves.toEqual({
        outcome: "ambiguous_result",
      })
      expect(fetchFn).toHaveBeenCalledTimes(1)
    }
  )

  it("treats an allowlisted ENOTFOUND cause as pre-dispatch unavailable", async () => {
    const networkError = new TypeError("network-error-sentinel", {
      cause: { code: "ENOTFOUND" },
    })
    const { provider, fetchFn } = createProviderWithFetch(async () => {
      throw networkError
    })

    await expect(provider.sendOtp(SEND_INPUT)).resolves.toEqual({
      outcome: "provider_unavailable",
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })
})

describe("P1B Authentica provider redaction", () => {
  it("returns only allowlisted outcomes and emits no console output", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined)
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined)
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          success: true,
          challengeId: CHALLENGE_ID,
          phone: PHONE,
          otp: OTP,
          key: API_KEY,
          raw: RAW_RESPONSE_SENTINEL,
        })
      )
      .mockResolvedValueOnce(
        response({
          status: true,
          challengeId: CHALLENGE_ID,
          phone: PHONE,
          otp: OTP,
          key: API_KEY,
          raw: RAW_RESPONSE_SENTINEL,
        })
      )
    const provider = createAuthenticaPhoneOtpProvider(enabledConfig(), {
      fetchFn: fetchFn as unknown as typeof fetch,
    })

    const results = [
      await provider.sendOtp(SEND_INPUT),
      await provider.verifyOtp(VERIFY_INPUT),
    ]

    expect(results).toEqual([{ outcome: "accepted" }, { outcome: "verified" }])
    const serialized = JSON.stringify(results)
    for (const privateValue of [
      CHALLENGE_ID,
      PHONE,
      OTP,
      API_KEY,
      RAW_RESPONSE_SENTINEL,
    ]) {
      expect(serialized).not.toContain(privateValue)
    }
    expect(fetchFn).toHaveBeenCalledTimes(2)
    for (const spy of [log, info, warn, error, debug]) {
      expect(spy).not.toHaveBeenCalled()
    }
  })
})
