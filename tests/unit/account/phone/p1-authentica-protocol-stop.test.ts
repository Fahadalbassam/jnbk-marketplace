import { describe, expect, it } from "vitest"

import {
  AUTHENTICA_PROVIDER_HTTP_TIMEOUT_MS,
  createAccountPhoneVerificationRuntime,
  createAuthenticaPhoneOtpProvider,
} from "@/lib/account/phone-verification"
import { parseInternalUserId } from "@/lib/db/object-id"

describe("P1B Authentica runtime selection", () => {
  it("locks the future provider timeout to eight seconds", () => {
    expect(AUTHENTICA_PROVIDER_HTTP_TIMEOUT_MS).toBe(8_000)
  })

  it("performs no I/O while Authentica is disabled", async () => {
    const provider = createAuthenticaPhoneOtpProvider({ enabled: false })

    await expect(
      provider.sendOtp({
        challengeId: "challenge-1",
        canonicalPhone: "+966500000000",
        channel: "sms",
        purpose: "ACCOUNT_PRIMARY_PHONE",
      })
    ).resolves.toEqual({ outcome: "provider_unavailable" })
    await expect(
      provider.verifyOtp({
        challengeId: "challenge-1",
        canonicalPhone: "+966500000000",
        otp: "never-forwarded",
        purpose: "ACCOUNT_PRIMARY_PHONE",
      })
    ).resolves.toEqual({ outcome: "provider_unavailable" })
    expect(provider.providerName).toBe("authentica-disabled")
    expect(provider.availability).toBe("disabled")
  })

  it("wires the HTTP adapter only for validated enabled configuration", () => {
    const ownerUserId = parseInternalUserId(
      "00000000-0000-4000-8000-000000000701"
    )
    const runtime = createAccountPhoneVerificationRuntime({
      client: { startSession() {} } as never,
      db: { collection() {} } as never,
      config: {
        authentica: {
          enabled: true,
          apiBaseUrl: "https://api.authentica.sa",
          apiKey: "not-observed-by-runtime",
        },
        requestSecurity: { rateLimitKeyMaterial: "rate-key-material" },
      } as never,
      repositoryContext: {
        requestId: "request-runtime-stop",
        correlationId: "correlation-runtime-stop",
        actorUserId: ownerUserId,
        securityVersion: 1,
      },
      webSessionRef: "private-web-session-reference",
      users: { findByUserId: async () => ({ ok: true, value: null }) } as never,
      idempotency: {} as never,
    })

    expect(runtime.application.provider.providerName).toBe("authentica-http-v2")
    expect(runtime.application.provider.availability).toBe("available")
    expect(runtime.credentialBinding.referenceDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(runtime.credentialBinding.referenceDigest).not.toContain(
      "private-web-session-reference"
    )
  })
})
