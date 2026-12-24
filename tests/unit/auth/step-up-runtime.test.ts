import { describe, expect, it, vi } from "vitest"

import { createStepUpSecurityEventRequest } from "@/lib/auth/account-security-events"
import {
  parseStepUpTechnicalReturnTo,
  STEP_UP_AUTH0_AUTHORIZATION_PARAMETERS,
} from "@/lib/auth/step-up-auth0"
import {
  finalTargetFromReturnToPath,
  startStepUpSettlementBeneficiaryWrite,
  type StepUpStartRuntime,
} from "@/lib/auth/step-up-runtime"
import {
  createStepUpChallengeSnapshot,
  generateStepUpChallengeHandle,
  STEP_UP_CHALLENGE_ACTION_FAMILY,
  STEP_UP_FINAL_TARGETS,
} from "@/lib/security/step-up/challenge"
import { createRepositoryTransactionAttemptIdentity } from "@/lib/db/repositories/repository.types"
import { testRepositoryContext } from "@/tests/helpers/auth-test-helpers"

const now = new Date("2026-08-26T12:00:00.000Z")
const userId = "00000000-0000-4000-8000-000000000801"
const repositoryContext = testRepositoryContext()

function baseInput(finalTarget = STEP_UP_FINAL_TARGETS[0]) {
  return {
    userId,
    identityLinkId: "identity-link-step-up",
    webSessionId: "web-session-step-up",
    securityVersion: 1,
    finalTarget,
    repositoryContext,
    requestId: "req-step-up-start",
    now,
  }
}

function createRuntime(overrides: {
  reserveOk?: boolean
  appendOk?: boolean
  consumeOk?: boolean
} = {}): StepUpStartRuntime {
  const handle = generateStepUpChallengeHandle()
  const snapshot = createStepUpChallengeSnapshot({
    userId,
    identityLinkId: "identity-link-step-up",
    webSessionId: "web-session-step-up",
    securityVersion: 1,
    finalTarget: STEP_UP_FINAL_TARGETS[0],
    now,
  })

  return {
    config: {} as never,
    auth0Config: {
      issuerBaseUrl: "https://tenant.auth0.com",
    } as never,
    db: {} as never,
    challengeRepository: {
      reserve: vi.fn(async () =>
        overrides.reserveOk === false
          ? { ok: false as const, code: "UNAVAILABLE" as const, message: "x" }
          : { ok: true as const, value: { handle, snapshot } }
      ),
      bindingDigests: vi.fn(() => ({
        userBindingDigest: "user-digest",
        identityLinkBindingDigest: "link-digest",
        sessionBindingDigest: "session-digest",
      })),
      consume: vi.fn(async () =>
        overrides.consumeOk === false
          ? { ok: false as const, code: "UNAVAILABLE" as const, message: "x" }
          : { ok: true as const, value: { outcome: "consumed" as const } }
      ),
    } as never,
    securityEvents: {
      appendStepUpEvent: vi.fn(async () =>
        overrides.appendOk === false
          ? { ok: false as const, code: "UNAVAILABLE" as const, message: "x" }
          : { ok: true as const, value: {} }
      ),
    } as never,
    runTransaction: vi.fn(async (_ctx, run) => {
      const txCtx = {
        ...repositoryContext,
        session: { inTransaction: () => true },
        correlationId: "corr-tx",
        transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
      }
      const result = await run(txCtx as never)
      if (!result.ok) {
        return {
          ok: false as const,
          code: "BUSINESS_OPERATION_REJECTED" as const,
          mayHaveCommitted: false,
          retryBusinessCommand: false as const,
          failure: result,
        }
      }
      return { ok: true as const, value: result.value }
    }) as StepUpStartRuntime["runTransaction"],
    createAuth0Client: vi.fn(),
  }
}

describe("step-up start runtime", () => {
  it("maps allowlisted returnTo paths to final targets", () => {
    expect(
      finalTargetFromReturnToPath("/en/dashboard/settings/settlement")
    ).toBe("/en/dashboard/settings/settlement")
    expect(finalTargetFromReturnToPath("/evil/path")).toBeNull()
  })

  it("returns authorization JSON after atomic reserve and SDK start", async () => {
    const runtime = createRuntime()
    const startInteractiveLogin = vi.fn(async ({ returnTo, authorizationParameters }) => {
      expect(parseStepUpTechnicalReturnTo(returnTo).ok).toBe(true)
      expect(authorizationParameters).toEqual(
        STEP_UP_AUTH0_AUTHORIZATION_PARAMETERS
      )
      return new Response(null, {
        status: 302,
        headers: {
          Location: "https://tenant.auth0.com/authorize?client_id=abc",
          "set-cookie": "auth0_transaction=tx; Path=/; HttpOnly",
        },
      })
    })

    const result = await startStepUpSettlementBeneficiaryWrite(
      runtime,
      baseInput(),
      startInteractiveLogin
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.response.status).toBe(200)
      await expect(result.response.json()).resolves.toEqual({
        authorizationUrl: "https://tenant.auth0.com/authorize?client_id=abc",
      })
      expect(result.response.headers.get("Set-Cookie")).toContain(
        "auth0_transaction"
      )
    }
    expect(runtime.runTransaction).toHaveBeenCalledTimes(1)
    expect(runtime.securityEvents.appendStepUpEvent).toHaveBeenCalledWith(
      expect.anything(),
      createStepUpSecurityEventRequest({
        eventType: "step_up_started",
        correlationId: "corr-tx",
        requestId: "req-step-up-start",
        actorUserId: userId,
        actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
        reasonCode: "OK",
        occurredAt: now,
      })
    )
    expect(startInteractiveLogin).toHaveBeenCalledOnce()
    expect(runtime.createAuth0Client).not.toHaveBeenCalled()
  })

  it("rejects a non-allowlisted final target before reserving", async () => {
    const runtime = createRuntime()
    const startInteractiveLogin = vi.fn()

    const result = await startStepUpSettlementBeneficiaryWrite(
      runtime,
      baseInput("https://evil.example" as never),
      startInteractiveLogin
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(400)
    }
    expect(runtime.runTransaction).not.toHaveBeenCalled()
    expect(startInteractiveLogin).not.toHaveBeenCalled()
  })

  it("returns 503 when reservation or started-event append fails", async () => {
    const runtime = createRuntime({ reserveOk: false })
    const result = await startStepUpSettlementBeneficiaryWrite(
      runtime,
      baseInput(),
      vi.fn()
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(503)
    }
  })

  it("burns the challenge when SDK start throws", async () => {
    const runtime = createRuntime()
    const result = await startStepUpSettlementBeneficiaryWrite(
      runtime,
      baseInput(),
      vi.fn(async () => {
        throw new Error("sdk unavailable")
      })
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(503)
    }
    expect(runtime.challengeRepository.consume).toHaveBeenCalledOnce()
    expect(runtime.securityEvents.appendStepUpEvent).toHaveBeenCalledWith(
      repositoryContext,
      expect.objectContaining({
        eventType: "step_up_failed",
        reasonCode: "SDK_START_FAILED",
        actorUserId: userId,
      })
    )
  })

  it("burns the challenge when SDK response lacks an authorization URL", async () => {
    const runtime = createRuntime()
    const result = await startStepUpSettlementBeneficiaryWrite(
      runtime,
      baseInput(),
      vi.fn(async () => new Response(null, { status: 500 }))
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(503)
    }
    expect(runtime.challengeRepository.consume).toHaveBeenCalledOnce()
    expect(runtime.securityEvents.appendStepUpEvent).toHaveBeenCalledWith(
      repositoryContext,
      expect.objectContaining({
        eventType: "step_up_failed",
        reasonCode: "SDK_START_INVALID",
      })
    )
  })

  it("burns the challenge when the SDK redirect is not bound to the configured Auth0 authority", async () => {
    const runtime = createRuntime()
    const result = await startStepUpSettlementBeneficiaryWrite(
      runtime,
      baseInput(),
      vi.fn(async () =>
        new Response(null, {
          status: 302,
          headers: { Location: "https://attacker.example/authorize" },
        })
      )
    )

    expect(result.ok).toBe(false)
    expect(runtime.challengeRepository.consume).toHaveBeenCalledOnce()
    expect(runtime.securityEvents.appendStepUpEvent).toHaveBeenCalledWith(
      repositoryContext,
      expect.objectContaining({ reasonCode: "SDK_START_INVALID" })
    )
  })

  it("burns the challenge rather than collapsing SDK Set-Cookie headers", async () => {
    const runtime = createRuntime()
    const sdkResponse = new Response(null, {
      status: 302,
      headers: {
        Location: "https://tenant.auth0.com/authorize?client_id=abc",
        "set-cookie":
          "auth0_transaction=abc; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/; HttpOnly",
      },
    })
    Object.defineProperty(sdkResponse.headers, "getSetCookie", {
      value: undefined,
    })

    const result = await startStepUpSettlementBeneficiaryWrite(
      runtime,
      baseInput(),
      vi.fn(async () => sdkResponse)
    )

    expect(result.ok).toBe(false)
    expect(runtime.challengeRepository.consume).toHaveBeenCalledOnce()
  })

  it("uses createAuth0Client when no starter is injected", async () => {
    const startInteractiveLogin = vi.fn(async () =>
      new Response(null, {
        status: 302,
        headers: {
          Location: "https://tenant.auth0.com/authorize?client_id=abc",
        },
      })
    )
    const createAuth0Client = vi.fn(() => ({
      startInteractiveLogin,
    }))
    const runtime = {
      ...createRuntime(),
      createAuth0Client: createAuth0Client as never,
    }

    await startStepUpSettlementBeneficiaryWrite(runtime, baseInput())

    expect(createAuth0Client).toHaveBeenCalledOnce()
    expect(startInteractiveLogin).toHaveBeenCalledOnce()
  })
})
