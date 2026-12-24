// @vitest-environment node

import { readFileSync } from "node:fs"
import { PassThrough, Writable } from "node:stream"

import { describe, expect, it, vi } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import {
  readHiddenOtpFromTerminal,
  runAuthenticaPhoneLiveProof,
  validateAuthenticaLiveProofPreflight,
  type AuthenticaLiveProofIo,
  type AuthenticaLiveProofOperations,
  type LiveProofPersistenceProof,
  type LiveProofPreflight,
  type LiveProofProviderObservation,
  type LiveProofRegressionBaseline,
} from "@/scripts/ops/authentica-phone-live-proof"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000801")
const IDENTITY_LINK = "00000000-0000-4000-8000-000000000802"
const CHALLENGE_ID = "p1c-internal-challenge"
const OTP = "731946"
const RAW_PHONE = "0551234567"
const CANONICAL_PHONE = "+966551234567"
const MASKED_PHONE = "+9665****4567"

const PREFLIGHT: LiveProofPreflight = Object.freeze({
  args: ["--live-authentica"],
  interactive: true,
  appEnv: "development",
  database: "jnbk_v2_dev",
  authenticaBaseUrl: "https://api.authentica.sa",
  authenticaApiKeyPresent: true,
})

const REGRESSION_BASELINE: LiveProofRegressionBaseline = Object.freeze({
  providerProfileDigest: "provider-profile-digest",
  servicePublishGrantDigest: "service-publish-grant-digest",
  serviceStateDigest: "service-state-digest",
  servicePublicationDigest: "service-publication-digest",
  shopListingDigest: "shop-listing-digest",
})

const COMPLETE_PROOF: LiveProofPersistenceProof = Object.freeze({
  evidenceCurrent: true,
  challengeVerified: true,
  exactDigestBinding: true,
  otpMaterialStored: false,
  auditWritten: true,
  providerSendCalls: 1,
  providerVerifyCalls: 1,
  providerProfileUnchanged: true,
  servicePublishGrantUnchanged: true,
  servicePublicationStateUnchanged: true,
  shopListingStateUnchanged: true,
})

function harness(
  overrides: {
    preflight?: Partial<LiveProofPreflight>
    interactive?: boolean
    identity?: string
    phone?: string
    confirmation?: string
    otp?: string
    observe?: AuthenticaLiveProofOperations["readProviderObservation"]
    resolve?: AuthenticaLiveProofOperations["resolveAccount"]
    prepare?: AuthenticaLiveProofOperations["prepareRuntime"]
    capture?: AuthenticaLiveProofOperations["captureRegressionBaseline"]
    start?: AuthenticaLiveProofOperations["start"]
    verify?: AuthenticaLiveProofOperations["verify"]
    status?: AuthenticaLiveProofOperations["loadStatus"]
    inspect?: AuthenticaLiveProofOperations["inspectPersistence"]
  } = {}
) {
  const output: string[] = []
  const io = {
    interactive: overrides.interactive ?? true,
    readAccountIdentity: vi.fn(async () => overrides.identity ?? IDENTITY_LINK),
    readPhone: vi.fn(async () => overrides.phone ?? RAW_PHONE),
    confirmRealSms: vi.fn(async () => overrides.confirmation ?? "y"),
    readOtpHidden: vi.fn(async () => overrides.otp ?? OTP),
    writeLine: vi.fn((line: string) => output.push(line)),
  } satisfies AuthenticaLiveProofIo
  const operations = {
    readProviderObservation:
      overrides.observe ??
      vi.fn(
        (): LiveProofProviderObservation => ({
          send: "TYPED_RESULT_RETURNED",
          verify: "TYPED_RESULT_RETURNED",
        })
      ),
    resolveAccount:
      overrides.resolve ??
      vi.fn(async () => ({
        ok: true as const,
        account: { ownerUserId: OWNER, securityVersion: 4 },
      })),
    prepareRuntime:
      overrides.prepare ?? vi.fn(async () => ({ ok: true as const })),
    captureRegressionBaseline:
      overrides.capture ?? vi.fn(async () => REGRESSION_BASELINE),
    start:
      overrides.start ??
      vi.fn(async () => ({
        ok: true as const,
        outcome: "PENDING" as const,
        providerCalled: true,
        challenge: {
          challengeId: CHALLENGE_ID,
          purpose: "ACCOUNT_PRIMARY_PHONE" as const,
          status: "PENDING" as const,
          maskedPhone: MASKED_PHONE,
          expiresAt: "2026-08-22T12:05:00.000Z",
          resendAfter: "2026-08-22T12:05:00.000Z",
          attemptsRemaining: 5,
        },
      })),
    verify:
      overrides.verify ??
      vi.fn(async () => ({
        ok: true as const,
        maskedPhone: MASKED_PHONE,
        verifiedAt: "2026-08-22T12:01:00.000Z",
      })),
    loadStatus:
      overrides.status ??
      vi.fn(async () => ({
        ok: true as const,
        value: {
          status: "VERIFIED" as const,
          canSend: false as const,
          maskedPhone: MASKED_PHONE,
          verifiedAt: "2026-08-22T12:01:00.000Z",
        },
      })),
    inspectPersistence: overrides.inspect ?? vi.fn(async () => COMPLETE_PROOF),
  } satisfies AuthenticaLiveProofOperations
  const preflight = Object.freeze({
    ...PREFLIGHT,
    ...overrides.preflight,
  })
  return { io, operations, output, preflight }
}

describe("P1C live proof hard preflight", () => {
  it.each([
    [{ args: [] }, "LIVE_FLAG_REQUIRED"],
    [
      { args: ["--live-authentica", "--live-authentica"] },
      "UNEXPECTED_ARGUMENT",
    ],
    [{ args: ["--live-authentica", "--unknown"] }, "UNEXPECTED_ARGUMENT"],
    [{ interactive: false }, "INTERACTIVE_TERMINAL_REQUIRED"],
    [{ appEnv: "production" }, "APP_ENV_DEVELOPMENT_REQUIRED"],
    [{ appEnv: "test" }, "APP_ENV_DEVELOPMENT_REQUIRED"],
    [{ appEnv: undefined }, "APP_ENV_DEVELOPMENT_REQUIRED"],
    [{ database: "jnbk_v2_prod" }, "PRODUCTION_DATABASE_REFUSED"],
    [{ database: "jnbk_v2_test" }, "DEVELOPMENT_DATABASE_REQUIRED"],
    [{ database: "unknown" }, "DEVELOPMENT_DATABASE_REQUIRED"],
    [{ database: undefined }, "DEVELOPMENT_DATABASE_REQUIRED"],
    [
      { authenticaBaseUrl: "https://sandbox.authentica.sa" },
      "AUTHENTICA_LIVE_BASE_URL_MISMATCH",
    ],
    [
      { authenticaBaseUrl: "https://api.authentica.sa/path" },
      "AUTHENTICA_LIVE_BASE_URL_MISMATCH",
    ],
    [
      { authenticaBaseUrl: "https://api.authentica.sa.evil.test" },
      "AUTHENTICA_LIVE_BASE_URL_MISMATCH",
    ],
    [{ authenticaApiKeyPresent: false }, "AUTHENTICA_API_KEY_MISSING"],
  ] as const)("refuses %j as %s", (override, expected) => {
    expect(
      validateAuthenticaLiveProofPreflight({ ...PREFLIGHT, ...override })
    ).toBe(expected)
  })

  it("stops before every prompt and operation when a guard fails", async () => {
    const test = harness({ preflight: { database: "jnbk_v2_prod" } })
    const result = await runAuthenticaPhoneLiveProof(test)

    expect(result).toEqual({
      ok: false,
      code: "PRODUCTION_DATABASE_REFUSED",
    })
    expect(test.io.readAccountIdentity).not.toHaveBeenCalled()
    expect(test.operations.resolveAccount).not.toHaveBeenCalled()
    expect(test.operations.start).not.toHaveBeenCalled()
  })
})

describe("P1C interactive account, consent, and send", () => {
  it.each([
    "ACCOUNT_IDENTITY_INVALID",
    "ACCOUNT_IDENTITY_NOT_RESOLVED",
    "ACCOUNT_IDENTITY_AMBIGUOUS",
    "ACCOUNT_STATE_DENIED",
    "DEPENDENCY_UNAVAILABLE",
  ] as const)("fails closed for account result %s", async (code) => {
    const test = harness({
      resolve: vi.fn(async () => ({ ok: false as const, code })),
    })
    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code,
    })
    expect(test.output.join("\n")).not.toContain(IDENTITY_LINK)
    expect(test.operations.prepareRuntime).not.toHaveBeenCalled()
    expect(test.operations.start).not.toHaveBeenCalled()
  })

  it.each(["", "n", "no", "later"])(
    "treats confirmation %j as default-no with zero send calls",
    async (confirmation) => {
      const test = harness({ confirmation })
      await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
        ok: false,
        code: "REAL_SMS_DECLINED",
      })
      expect(test.operations.start).not.toHaveBeenCalled()
      expect(test.io.readOtpHidden).not.toHaveBeenCalled()
      expect(test.operations.captureRegressionBaseline).not.toHaveBeenCalled()
    }
  )

  it("fails before SEND when the read-only regression baseline is unavailable", async () => {
    const test = harness({
      capture: vi.fn(async () => {
        throw new Error("database read failed")
      }),
    })

    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "REGRESSION_BASELINE_UNAVAILABLE",
    })
    expect(test.operations.captureRegressionBaseline).toHaveBeenCalledTimes(1)
    expect(test.operations.start).not.toHaveBeenCalled()
    expect(test.io.readOtpHidden).not.toHaveBeenCalled()
  })

  it("rejects an invalid Saudi phone before SEND", async () => {
    const test = harness({ phone: "+12025550123" })
    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "PHONE_INVALID",
    })
    expect(test.operations.start).not.toHaveBeenCalled()
  })

  it.each(["0551234567", "551234567", "966551234567", CANONICAL_PHONE])(
    "normalizes supported Saudi input %s through the central authority",
    async (phone) => {
      const test = harness({ phone })
      await runAuthenticaPhoneLiveProof(test)
      expect(test.operations.start).toHaveBeenCalledTimes(1)
      expect(test.operations.start).toHaveBeenCalledWith(
        { ownerUserId: OWNER, securityVersion: 4 },
        CANONICAL_PHONE
      )
      const emitted = test.output.join("\n")
      expect(emitted).toContain(MASKED_PHONE)
      expect(emitted).not.toContain(CANONICAL_PHONE)
      expect(emitted).not.toContain(RAW_PHONE)
    }
  )

  it.each([
    ["PHONE_VERIFICATION_PROVIDER_REJECTED", "VALIDATION_REJECTED"],
    ["PHONE_VERIFICATION_RATE_LIMITED", "RATE_LIMITED"],
    ["PHONE_VERIFICATION_PROVIDER_UNAVAILABLE", "PROVIDER_UNAVAILABLE"],
    ["PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR", "PROVIDER_PROTOCOL_ERROR"],
    ["PHONE_VERIFICATION_AMBIGUOUS_RESULT", "AMBIGUOUS_RESULT"],
  ] as const)(
    "sanitizes SEND failure %s and stops before OTP",
    async (code, safe) => {
      const test = harness({
        start: vi.fn(async () =>
          code === "PHONE_VERIFICATION_RATE_LIMITED"
            ? {
                ok: false as const,
                code,
                retryAfterSeconds: 60,
              }
            : { ok: false as const, code }
        ),
      })
      await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual(
        code === "PHONE_VERIFICATION_AMBIGUOUS_RESULT"
          ? {
              ok: false,
              code: safe,
              operation: "SEND",
              failureStage: "PROVIDER_DISPATCH_UNCERTAIN",
            }
          : code === "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
            ? {
                ok: false,
                code: safe,
                operation: "SEND",
                failureStage: "PROVIDER_DISPATCH_UNCERTAIN",
              }
          : { ok: false, code: safe }
      )
      expect(test.operations.start).toHaveBeenCalledTimes(1)
      expect(test.io.readOtpHidden).not.toHaveBeenCalled()
      expect(test.operations.verify).not.toHaveBeenCalled()
    }
  )

  it("does not turn a replay or already-verified truth into a live proof", async () => {
    for (const start of [
      {
        ok: true as const,
        outcome: "PENDING" as const,
        providerCalled: false,
        challenge: {
          challengeId: CHALLENGE_ID,
          purpose: "ACCOUNT_PRIMARY_PHONE" as const,
          status: "PENDING" as const,
          maskedPhone: MASKED_PHONE,
          expiresAt: "2026-08-22T12:05:00.000Z",
          resendAfter: "2026-08-22T12:05:00.000Z",
          attemptsRemaining: 5,
        },
      },
      {
        ok: true as const,
        outcome: "VERIFIED" as const,
        providerCalled: false as const,
        maskedPhone: MASKED_PHONE,
        verifiedAt: "2026-08-22T12:00:00.000Z",
      },
    ]) {
      const test = harness({ start: vi.fn(async () => start) })
      const result = await runAuthenticaPhoneLiveProof(test)
      expect(result.ok).toBe(false)
      expect(test.io.readOtpHidden).not.toHaveBeenCalled()
      expect(test.operations.verify).not.toHaveBeenCalled()
    }
  })

  it("classifies a typed pre-provider SEND write uncertainty without retry", async () => {
    const start = vi.fn(async () => ({
      ok: false as const,
      code: "WRITE_OUTCOME_UNCERTAIN" as const,
    }))
    const test = harness({
      start,
      observe: vi.fn(() => ({
        send: "NOT_ENTERED" as const,
        verify: "NOT_ENTERED" as const,
      })),
    })

    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
      operation: "SEND",
      failureStage: "PRE_PROVIDER_LOCAL_FAILURE",
    })
    expect(start).toHaveBeenCalledTimes(1)
    expect(test.operations.verify).not.toHaveBeenCalled()
  })

  it("classifies a typed pre-provider SEND dependency failure without retry", async () => {
    const start = vi.fn(async () => ({
      ok: false as const,
      code: "DEPENDENCY_UNAVAILABLE" as const,
    }))
    const test = harness({
      start,
      observe: vi.fn(() => ({
        send: "NOT_ENTERED" as const,
        verify: "NOT_ENTERED" as const,
      })),
    })

    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "DEPENDENCY_UNAVAILABLE",
      operation: "SEND",
      failureStage: "PRE_PROVIDER_LOCAL_FAILURE",
    })
    expect(start).toHaveBeenCalledTimes(1)
    expect(test.operations.verify).not.toHaveBeenCalled()
  })

  it("classifies a pre-provider SEND protocol failure without claiming dispatch", async () => {
    const test = harness({
      start: vi.fn(async () => ({
        ok: false as const,
        code: "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR" as const,
      })),
      observe: vi.fn(() => ({
        send: "NOT_ENTERED" as const,
        verify: "NOT_ENTERED" as const,
      })),
    })

    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "PROVIDER_PROTOCOL_ERROR",
      operation: "SEND",
      failureStage: "PRE_PROVIDER_LOCAL_FAILURE",
    })
    expect(test.operations.start).toHaveBeenCalledTimes(1)
    expect(test.operations.verify).not.toHaveBeenCalled()
  })

  it.each([
    ["NOT_ENTERED", "PRE_PROVIDER_LOCAL_FAILURE"],
    ["ENTERED_NO_TYPED_RESULT", "PROVIDER_DISPATCH_UNCERTAIN"],
    ["TYPED_RESULT_RETURNED", "POST_PROVIDER_PERSIST_UNCERTAIN"],
  ] as const)(
    "classifies a thrown SEND at %s as %s with zero retry",
    async (observation, failureStage) => {
      const privateFailure = `unsafe ${RAW_PHONE} ${CANONICAL_PHONE} ${OTP} ${CHALLENGE_ID} test-api-key`
      const start = vi.fn(async () => {
        throw new Error(privateFailure)
      })
      const test = harness({
        start,
        observe: vi.fn(() => ({
          send: observation,
          verify: "NOT_ENTERED" as const,
        })),
      })
      const result = await runAuthenticaPhoneLiveProof(test)

      expect(result).toEqual({
        ok: false,
        code: "WRITE_OUTCOME_UNCERTAIN",
        operation: "SEND",
        failureStage,
      })
      expect(start).toHaveBeenCalledTimes(1)
      expect(test.operations.verify).not.toHaveBeenCalled()
      expect(test.output).toContain("LIVE_PROOF_OPERATION: SEND")
      expect(test.output).toContain(`LIVE_PROOF_FAILURE_STAGE: ${failureStage}`)
      const emitted = `${test.output.join("\n")}\n${JSON.stringify(result)}`
      for (const secret of [
        RAW_PHONE,
        CANONICAL_PHONE,
        OTP,
        CHALLENGE_ID,
        "test-api-key",
        privateFailure,
      ]) {
        expect(emitted).not.toContain(secret)
      }
    }
  )

  it("defaults an unavailable SEND observation to dispatch uncertainty", async () => {
    const start = vi.fn(async () => {
      throw new Error(`private ${CANONICAL_PHONE}`)
    })
    const test = harness({
      start,
      observe: vi.fn(() => {
        throw new Error(`private observation ${OTP}`)
      }),
    })

    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
      operation: "SEND",
      failureStage: "PROVIDER_DISPATCH_UNCERTAIN",
    })
    expect(start).toHaveBeenCalledTimes(1)
    expect(test.output.join("\n")).not.toContain(CANONICAL_PHONE)
    expect(test.output.join("\n")).not.toContain(OTP)
  })
})

describe("P1C OTP, canonical status, and post-success proof", () => {
  it("runs exactly one hidden verify and emits only the PII-free summary", async () => {
    const test = harness()
    const result = await runAuthenticaPhoneLiveProof(test)

    expect(result).toEqual({
      ok: true,
      summary: {
        provider: "authentica",
        providerEnvironment: "production",
        jnbkEnvironment: "development",
        database: "jnbk_v2_dev",
        send: "success",
        verify: "success",
        status: "VERIFIED",
        evidenceCurrent: true,
        auditWritten: true,
        providerActivated: false,
        servicePublishGranted: false,
        servicePublished: false,
        shopChanged: false,
      },
    })
    expect(test.io.readOtpHidden).toHaveBeenCalledTimes(1)
    expect(test.operations.captureRegressionBaseline).toHaveBeenCalledTimes(1)
    expect(test.operations.verify).toHaveBeenCalledTimes(1)
    expect(test.operations.verify).toHaveBeenCalledWith(
      { ownerUserId: OWNER, securityVersion: 4 },
      CHALLENGE_ID,
      OTP
    )
    expect(test.operations.loadStatus).toHaveBeenCalledTimes(1)
    expect(test.operations.inspectPersistence).toHaveBeenCalledWith({
      account: { ownerUserId: OWNER, securityVersion: 4 },
      challengeId: CHALLENGE_ID,
      otp: OTP,
      regressionBaseline: REGRESSION_BASELINE,
      statusMaskedPhone: MASKED_PHONE,
    })
    const emitted = test.output.join("\n")
    for (const secret of [
      RAW_PHONE,
      CANONICAL_PHONE,
      OTP,
      IDENTITY_LINK,
      CHALLENGE_ID,
      "test-api-key",
    ]) {
      expect(emitted).not.toContain(secret)
    }
    expect(emitted).toContain("PHONE_VERIFICATION_STATUS: VERIFIED")
    expect(emitted).toContain("OTP_MATERIAL_STORED: NO")
    expect(emitted).toContain("PROVIDER_SEND_CALLS: 1")
    expect(emitted).toContain("PROVIDER_VERIFY_CALLS: 1")
  })

  it.each([
    "PHONE_VERIFICATION_PROVIDER_REJECTED",
    "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE",
    "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
    "PHONE_VERIFICATION_AMBIGUOUS_RESULT",
    "PHONE_VERIFICATION_EXPIRED",
    "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED",
  ] as const)(
    "stops after one VERIFY failure %s without retry",
    async (code) => {
      const verify = vi.fn(async () => ({ ok: false as const, code }))
      const test = harness({ verify })
      const result = await runAuthenticaPhoneLiveProof(test)
      expect(result).toEqual(
        code === "PHONE_VERIFICATION_AMBIGUOUS_RESULT"
          ? {
              ok: false,
              code: "AMBIGUOUS_RESULT",
              operation: "VERIFY",
              failureStage: "PROVIDER_DISPATCH_UNCERTAIN",
            }
          : code === "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
            ? {
                ok: false,
                code: "PROVIDER_PROTOCOL_ERROR",
                operation: "VERIFY",
                failureStage: "PROVIDER_DISPATCH_UNCERTAIN",
              }
          : expect.objectContaining({ ok: false })
      )
      expect(verify).toHaveBeenCalledTimes(1)
      expect(test.operations.loadStatus).not.toHaveBeenCalled()
      expect(test.operations.inspectPersistence).not.toHaveBeenCalled()
    }
  )

  it("classifies a typed pre-provider VERIFY write uncertainty without retry", async () => {
    const verify = vi.fn(async () => ({
      ok: false as const,
      code: "WRITE_OUTCOME_UNCERTAIN" as const,
    }))
    const test = harness({
      verify,
      observe: vi.fn(() => ({
        send: "TYPED_RESULT_RETURNED" as const,
        verify: "NOT_ENTERED" as const,
      })),
    })

    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
      operation: "VERIFY",
      failureStage: "PRE_PROVIDER_LOCAL_FAILURE",
    })
    expect(test.operations.start).toHaveBeenCalledTimes(1)
    expect(verify).toHaveBeenCalledTimes(1)
    expect(test.operations.loadStatus).not.toHaveBeenCalled()
  })

  it("classifies a typed pre-provider VERIFY dependency failure without retry", async () => {
    const verify = vi.fn(async () => ({
      ok: false as const,
      code: "DEPENDENCY_UNAVAILABLE" as const,
    }))
    const test = harness({
      verify,
      observe: vi.fn(() => ({
        send: "TYPED_RESULT_RETURNED" as const,
        verify: "NOT_ENTERED" as const,
      })),
    })

    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "DEPENDENCY_UNAVAILABLE",
      operation: "VERIFY",
      failureStage: "PRE_PROVIDER_LOCAL_FAILURE",
    })
    expect(verify).toHaveBeenCalledTimes(1)
    expect(test.operations.loadStatus).not.toHaveBeenCalled()
  })

  it("classifies a pre-provider VERIFY protocol failure without claiming dispatch", async () => {
    const test = harness({
      verify: vi.fn(async () => ({
        ok: false as const,
        code: "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR" as const,
      })),
      observe: vi.fn(() => ({
        send: "TYPED_RESULT_RETURNED" as const,
        verify: "NOT_ENTERED" as const,
      })),
    })

    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "PROVIDER_PROTOCOL_ERROR",
      operation: "VERIFY",
      failureStage: "PRE_PROVIDER_LOCAL_FAILURE",
    })
    expect(test.operations.verify).toHaveBeenCalledTimes(1)
    expect(test.operations.loadStatus).not.toHaveBeenCalled()
  })

  it.each([
    ["NOT_ENTERED", "PRE_PROVIDER_LOCAL_FAILURE"],
    ["ENTERED_NO_TYPED_RESULT", "PROVIDER_DISPATCH_UNCERTAIN"],
    ["TYPED_RESULT_RETURNED", "POST_PROVIDER_PERSIST_UNCERTAIN"],
  ] as const)(
    "classifies a thrown VERIFY at %s as %s with zero retry",
    async (observation, failureStage) => {
      const privateFailure = `unsafe ${RAW_PHONE} ${CANONICAL_PHONE} ${OTP} ${CHALLENGE_ID} test-api-key`
      const verify = vi.fn(async () => {
        throw new Error(privateFailure)
      })
      const test = harness({
        verify,
        observe: vi.fn(() => ({
          send: "TYPED_RESULT_RETURNED" as const,
          verify: observation,
        })),
      })
      const result = await runAuthenticaPhoneLiveProof(test)

      expect(result).toEqual({
        ok: false,
        code: "WRITE_OUTCOME_UNCERTAIN",
        operation: "VERIFY",
        failureStage,
      })
      expect(test.operations.start).toHaveBeenCalledTimes(1)
      expect(verify).toHaveBeenCalledTimes(1)
      expect(test.operations.loadStatus).not.toHaveBeenCalled()
      expect(test.output).toContain("LIVE_PROOF_OPERATION: VERIFY")
      expect(test.output).toContain(`LIVE_PROOF_FAILURE_STAGE: ${failureStage}`)
      const emitted = `${test.output.join("\n")}\n${JSON.stringify(result)}`
      for (const secret of [
        RAW_PHONE,
        CANONICAL_PHONE,
        OTP,
        CHALLENGE_ID,
        "test-api-key",
        privateFailure,
      ]) {
        expect(emitted).not.toContain(secret)
      }
    }
  )

  it("fails closed when canonical status is not VERIFIED", async () => {
    const test = harness({
      status: vi.fn(async () => ({
        ok: true as const,
        value: { status: "UNVERIFIED" as const, canSend: true as const },
      })),
    })
    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "POST_VERIFY_PROOF_FAILED",
    })
    expect(test.operations.inspectPersistence).not.toHaveBeenCalled()
  })

  it.each(["throws", "returns dependency failure"] as const)(
    "classifies a post-verify status query that %s as proof failure",
    async (mode) => {
      const privateFailure = `unsafe status ${CANONICAL_PHONE} ${OTP}`
      const status = vi.fn(async () => {
        if (mode === "throws") throw new Error(privateFailure)
        return {
          ok: false as const,
          code: "DEPENDENCY_UNAVAILABLE" as const,
        }
      })
      const test = harness({ status })
      const result = await runAuthenticaPhoneLiveProof(test)

      expect(result).toEqual({
        ok: false,
        code: "POST_VERIFY_PROOF_FAILED",
      })
      expect(test.operations.verify).toHaveBeenCalledTimes(1)
      expect(status).toHaveBeenCalledTimes(1)
      expect(test.operations.inspectPersistence).not.toHaveBeenCalled()
      const emitted = `${test.output.join("\n")}\n${JSON.stringify(result)}`
      expect(emitted).not.toContain(CANONICAL_PHONE)
      expect(emitted).not.toContain(OTP)
      expect(emitted).not.toContain(privateFailure)
    }
  )

  it("sanitizes a thrown post-verify persistence inspection", async () => {
    const inspect = vi.fn(async () => {
      throw new Error(`unsafe proof ${CANONICAL_PHONE} ${OTP} ${CHALLENGE_ID}`)
    })
    const test = harness({ inspect })
    const result = await runAuthenticaPhoneLiveProof(test)

    expect(result).toEqual({ ok: false, code: "POST_VERIFY_PROOF_FAILED" })
    expect(inspect).toHaveBeenCalledTimes(1)
    const emitted = `${test.output.join("\n")}\n${JSON.stringify(result)}`
    expect(emitted).not.toContain(CANONICAL_PHONE)
    expect(emitted).not.toContain(OTP)
    expect(emitted).not.toContain(CHALLENGE_ID)
  })

  it.each([
    "evidenceCurrent",
    "challengeVerified",
    "exactDigestBinding",
    "auditWritten",
    "providerProfileUnchanged",
    "servicePublishGrantUnchanged",
    "servicePublicationStateUnchanged",
    "shopListingStateUnchanged",
  ] as const)("rejects an incomplete %s persistence proof", async (field) => {
    const test = harness({
      inspect: vi.fn(async () => ({ ...COMPLETE_PROOF, [field]: false })),
    })
    await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
      ok: false,
      code: "POST_VERIFY_PROOF_FAILED",
    })
    expect(test.output.join("\n")).not.toContain(
      "PHONE_VERIFICATION_STATUS: VERIFIED"
    )
  })

  it("rejects stored OTP material and unexpected provider call counts", async () => {
    for (const proof of [
      { ...COMPLETE_PROOF, otpMaterialStored: true },
      { ...COMPLETE_PROOF, providerSendCalls: 2 },
      { ...COMPLETE_PROOF, providerVerifyCalls: 0 },
    ]) {
      const test = harness({ inspect: vi.fn(async () => proof) })
      await expect(runAuthenticaPhoneLiveProof(test)).resolves.toEqual({
        ok: false,
        code: "POST_VERIFY_PROOF_FAILED",
      })
    }
  })
})

describe("P1C raw-mode OTP input and static boundary", () => {
  function fakeTerminal() {
    const input = new PassThrough() as PassThrough & {
      isTTY: true
      isRaw: boolean
      setRawMode: ReturnType<typeof vi.fn>
    }
    input.isTTY = true
    input.isRaw = false
    input.setRawMode = vi.fn((enabled: boolean) => {
      input.isRaw = enabled
      return input
    })
    let rendered = ""
    const output = new Writable({
      write(chunk, _encoding, callback) {
        rendered += chunk.toString()
        callback()
      },
    }) as Writable & { isTTY: true }
    output.isTTY = true
    return { input, output, rendered: () => rendered }
  }

  it("accepts editing without echoing OTP characters or length", async () => {
    const terminal = fakeTerminal()
    const answer = readHiddenOtpFromTerminal(
      terminal.input as never,
      terminal.output as never
    )
    terminal.input.write("12")
    terminal.input.write("\u007f")
    terminal.input.write("345\r")

    await expect(answer).resolves.toBe("1345")
    expect(terminal.rendered()).toBe("Enter OTP: \n")
    expect(terminal.input.setRawMode).toHaveBeenNthCalledWith(1, true)
    expect(terminal.input.setRawMode).toHaveBeenLastCalledWith(false)
  })

  it("restores raw mode after Ctrl+C without exposing input", async () => {
    const terminal = fakeTerminal()
    const answer = readHiddenOtpFromTerminal(
      terminal.input as never,
      terminal.output as never
    )
    terminal.input.write(`12${String.fromCharCode(3)}`)

    await expect(answer).rejects.toThrow("Hidden input was not completed")
    expect(terminal.rendered()).toBe("Enter OTP: \n")
    expect(terminal.input.isRaw).toBe(false)
  })

  it("contains no alternate Authentica client or forbidden product dependency", () => {
    const source = readFileSync(
      "scripts/ops/authentica-phone-live-proof.ts",
      "utf8"
    )
    const runtimeSource = readFileSync(
      "lib/account/phone-verification/runtime.ts",
      "utf8"
    )
    const applicationSource = readFileSync(
      "lib/account/phone-verification/application.ts",
      "utf8"
    )
    const packageJson = readFileSync("package.json", "utf8")
    const imports = [source, runtimeSource, applicationSource]
      .flatMap((candidate) =>
        [...candidate.matchAll(/from\s+"([^"]+)"/gu)].map(
          (match) => match[1]
        )
      )
      .join("\n")
    expect(source).not.toMatch(/\bfetch\s*\(/u)
    expect(source).not.toMatch(/api\.authentica\.sa\/api/u)
    expect(source).not.toContain("X-Authorization")
    expect(imports).not.toMatch(
      /provider-profile|service-publication|listing\.repository|payment|neoleap|\boto\b|cloudflare-r2|refund|settlement/iu
    )
    expect(source).toContain("createAccountPhoneVerificationRuntime")
    expect(source).toContain("startPhoneVerification")
    expect(source).toContain("verifyPhoneVerification")
    expect(source).toContain("loadAccountPhoneVerificationStatus")
    expect(source).toContain("fingerprintIdempotencyKey")
    expect(source).toContain("captureOwnerRegressionBaseline")
    expect(source).toContain(
      ".limit(REGRESSION_SNAPSHOT_MAX_DOCUMENTS + 1)"
    )
    expect(source).toContain(".maxTimeMS(REGRESSION_SNAPSHOT_MAX_TIME_MS)")
    expect(source).toContain("lifecycleState: 1")
    expect(source).toContain("moderationState: 1")
    expect(source).toContain("deletionState: 1")
    expect(packageJson).toContain('"ops:authentica-phone-proof"')
  })
})
