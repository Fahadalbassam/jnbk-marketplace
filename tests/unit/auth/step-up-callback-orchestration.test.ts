import { randomUUID } from "node:crypto"

import type { SessionData } from "@auth0/nextjs-auth0/types"
import { afterEach, describe, expect, it, vi } from "vitest"

const evidenceMocks = vi.hoisted(() => ({ issue: vi.fn() }))

vi.mock("@/lib/security/step-up/application", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/security/step-up/application")
  >()
  return { ...actual, issueStepUpEvidence: evidenceMocks.issue }
})

import { CallbackProvisioningFailure } from "@/lib/auth/auth-errors"
import { AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT } from "@/lib/config/auth0-schema"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import {
  encodeStepUpTechnicalReturnTo,
  parseStepUpTechnicalReturnTo,
} from "@/lib/auth/step-up-auth0"
import {
  isStepUpCallbackContext,
  orchestrateStepUpCallbackFailure,
  orchestrateStepUpCallbackSuccess,
  setStepUpCallbackDepsFactoryForTests,
  type StepUpCallbackDeps,
} from "@/lib/auth/step-up-callback-orchestration"
import {
  digestWebSessionRef,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import { generateStepUpChallengeHandle } from "@/lib/security/step-up/challenge"
import { STEP_UP_EVIDENCE_COOKIE_NAME } from "@/lib/security/step-up/evidence-cookie"
import {
  createInMemoryAuthDb,
  createProvisioningDeps,
  TEST_ALLOWED_CONNECTIONS,
  TEST_CONNECTION,
  TEST_ISSUER,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"

const NOW = new Date("2026-08-26T12:00:00.000Z")
const USER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000901")
const LINK_ID = "step-up-link-1"
const SESSION_SECRET = "s".repeat(32)
const WEB_SESSION_REF = `wsr1_${"A".repeat(43)}`

function enabledConfig(): EnabledAuth0Config {
  return {
    enabled: true,
    domain: "tenant.auth0.com",
    issuerBaseUrl: TEST_ISSUER,
    clientId: "web-client-id",
    clientSecret: "web-client-secret",
    appBaseUrl: "http://localhost:3000",
    audience: "https://api.jnbk.sa",
    secret: "x".repeat(32),
    mobileClientId: "mobile-client-id",
    tokenClockToleranceSeconds: 60,
    loginEnabled: true,
    mobileApiEnabled: false,
    connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
    allowedConnections: TEST_ALLOWED_CONNECTIONS,
  }
}

function technicalReturnTo() {
  const handle = generateStepUpChallengeHandle()
  return encodeStepUpTechnicalReturnTo({
    handle,
    challengeCreatedAtMs: NOW.getTime(),
    targetLocale: "en",
  })
}

function freshSession(overrides: Record<string, unknown> = {}): SessionData {
  return {
    user: {
      sub: "auth0|step-up-user",
      auth_time: Math.floor(NOW.getTime() / 1_000),
      amr: ["pwd"],
      acr: "http://schemas.openid.net/pape/policies/2007/06/multi-factor",
      [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
      ...overrides,
    },
    tokenSet: {},
    internal: { sid: "provider-sid", createdAt: NOW.getTime() },
  } as unknown as SessionData
}

async function seedPrincipal(db: ReturnType<typeof createInMemoryAuthDb>["db"]) {
  const repositories = createProvisioningDeps(db)
  const ctx = testRepositoryContext()
  await repositories.users.createUser(ctx, {
    userId: USER_ID,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: "en",
  })
  await repositories.identityLinks.createLink(ctx, {
    linkId: LINK_ID,
    userId: USER_ID,
    issuer: TEST_ISSUER,
    subject: "auth0|step-up-user",
    connection: TEST_CONNECTION,
  })
  return repositories
}

async function seedActiveWebSession(
  db: ReturnType<typeof createInMemoryAuthDb>["db"],
  securityVersion = 1
) {
  const webSessions = new WebSessionRepository({ db })
  const created = await webSessions.create(testRepositoryContext(), {
    userId: USER_ID,
    identityLinkId: LINK_ID,
    tokenDigest: digestWebSessionRef(SESSION_SECRET, WEB_SESSION_REF),
    securityVersion,
    idleSeconds: 900,
    absoluteSeconds: 3600,
    now: NOW,
  })
  if (!created.ok) {
    throw new Error("fixture web session creation failed")
  }
  return { webSessions, session: created.value }
}

function buildDeps(
  db: ReturnType<typeof createInMemoryAuthDb>["db"],
  overrides: Partial<StepUpCallbackDeps> = {}
): StepUpCallbackDeps {
  const repositories = createProvisioningDeps(db)
  return {
    config: enabledConfig(),
    appConfig: {
      session: {
        secret: SESSION_SECRET,
        cookieName: "__session",
        idleSeconds: 900,
        absoluteSeconds: 3600,
      },
    } as never,
    db,
    challengeRepository: {
      bindingDigests: vi.fn(() => ({
        userBindingDigest: "user-digest",
        identityLinkBindingDigest: "link-digest",
        sessionBindingDigest: "session-digest",
      })),
      consume: vi.fn(async () => ({
        ok: true as const,
        value: {
          outcome: "consumed" as const,
          record: { finalTarget: "/en/dashboard/settings/settlement" },
        },
      })),
    } as never,
    evidenceAuthority: {} as never,
    securityEvents: {
      appendStepUpEvent: vi.fn(async () => ({ ok: true, value: {} })),
    } as never,
    webSessions: new WebSessionRepository({ db }),
    identityLinks: repositories.identityLinks,
    users: repositories.users,
    runTransaction: vi.fn(async (_ctx, run) => {
      const txCtx = {
        ...testRepositoryContext(),
        session: { inTransaction: () => true },
        correlationId: "corr-step-up-tx",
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
    }) as StepUpCallbackDeps["runTransaction"],
    getPredecessorSession: vi.fn(),
    now: () => NOW,
    ...overrides,
  }
}

async function runAcceptedClaims(overrides: Record<string, unknown>) {
  const { db } = createInMemoryAuthDb()
  await seedPrincipal(db)
  const { webSessions, session: activeSession } =
    await seedActiveWebSession(db)
  const predecessor = freshSession()
  setJnbkSessionMetadata(predecessor, WEB_SESSION_REF)
  const successorSessionId = randomUUID()
  const rotateForStepUp = vi
    .spyOn(webSessions, "rotateForStepUp")
    .mockResolvedValue({
      ok: true as const,
      value: {
        predecessor: activeSession,
        successor: { sessionId: successorSessionId } as never,
      },
    })
  evidenceMocks.issue.mockResolvedValueOnce({
    ok: true,
    token: `v1.${Buffer.from("evidence").toString("base64url")}.${"A".repeat(43)}`,
    payload: { expiresAt: new Date(NOW.getTime() + 60_000).toISOString() },
  })
  setStepUpCallbackDepsFactoryForTests(async () =>
    buildDeps(db, {
      getPredecessorSession: vi.fn(async () => predecessor),
      webSessions,
    })
  )

  const response = await orchestrateStepUpCallbackSuccess(
    enabledConfig(),
    { returnTo: technicalReturnTo() },
    freshSession(overrides)
  )
  return { response, rotateForStepUp, successorSessionId }
}

async function runDeniedClaims(overrides: Record<string, unknown>) {
  const { db } = createInMemoryAuthDb()
  const webSessions = new WebSessionRepository({ db })
  const rotateForStepUp = vi.spyOn(webSessions, "rotateForStepUp")
  setStepUpCallbackDepsFactoryForTests(async () =>
    buildDeps(db, {
      getPredecessorSession: vi.fn(async () => null),
      webSessions,
    })
  )

  await expect(
    orchestrateStepUpCallbackSuccess(
      enabledConfig(),
      { returnTo: technicalReturnTo() },
      freshSession(overrides)
    )
  ).rejects.toBeInstanceOf(CallbackProvisioningFailure)
  return { rotateForStepUp }
}

afterEach(() => {
  setStepUpCallbackDepsFactoryForTests(null)
  evidenceMocks.issue.mockReset()
})

describe("step-up callback orchestration", () => {
  it("detects reserved technical callback context", () => {
    const returnTo = technicalReturnTo()
    expect(isStepUpCallbackContext({ returnTo })).toBe(true)
    expect(parseStepUpTechnicalReturnTo(returnTo).ok).toBe(true)
    expect(isStepUpCallbackContext({ returnTo: "/en/dashboard" })).toBe(false)
  })

  it("redirects provider failures to callback-failed when sentinel is absent", async () => {
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(createInMemoryAuthDb().db, {
        securityEvents: {
          appendStepUpEvent: vi.fn(async () => ({ ok: true, value: {} })),
        } as never,
      })
    )

    const response = await orchestrateStepUpCallbackFailure(
      enabledConfig(),
      { returnTo: "/en/dashboard" },
      new Error("provider failed")
    )

    expect(response.status).toBe(302)
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/?auth=callback-failed"
    )
  })

  it("uses the generic failure destination when predecessor identity is unrecoverable", async () => {
    const appendStepUpEvent = vi.fn(async () => ({ ok: true, value: {} }))
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(createInMemoryAuthDb().db, {
        getPredecessorSession: vi.fn(async () => null),
        securityEvents: { appendStepUpEvent } as never,
      })
    )

    const returnTo = technicalReturnTo()
    const response = await orchestrateStepUpCallbackFailure(
      enabledConfig(),
      { returnTo },
      null
    )

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/?auth=callback-failed"
    )
    expect(appendStepUpEvent).not.toHaveBeenCalled()
  })

  it("attributes provider cancel to the trusted predecessor and redirects from its consumed durable challenge", async () => {
    const { db } = createInMemoryAuthDb()
    await seedPrincipal(db)
    await seedActiveWebSession(db)
    const predecessor = freshSession()
    setJnbkSessionMetadata(predecessor, WEB_SESSION_REF)
    const appendStepUpEvent = vi.fn(async () => ({ ok: true, value: {} }))
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(db, {
        getPredecessorSession: vi.fn(async () => predecessor),
        securityEvents: { appendStepUpEvent } as never,
      })
    )

    const response = await orchestrateStepUpCallbackFailure(
      enabledConfig(),
      { returnTo: technicalReturnTo() },
      null
    )

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/dashboard/settings/settlement"
    )
    expect(appendStepUpEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: USER_ID,
        securityVersion: 1,
      }),
      expect.objectContaining({
        eventType: "step_up_failed",
        reasonCode: "PROVIDER_CANCEL",
        actorUserId: USER_ID.toString(),
      })
    )
  })

  it("accepts absent AMR with absent ACR and records the JNBK fresh-login method", async () => {
    const { response, rotateForStepUp, successorSessionId } =
      await runAcceptedClaims({ amr: undefined, acr: undefined })

    expect(response.status).toBe(302)
    expect(rotateForStepUp).toHaveBeenCalledOnce()
    expect(evidenceMocks.issue).toHaveBeenCalledOnce()
    const evidenceInput = evidenceMocks.issue.mock.calls[0]?.[2] as
      | {
          authenticationContext: string
          authenticationMethods: readonly string[]
          bindings: { webSessionId: string }
        }
      | undefined
    expect(evidenceInput).toMatchObject({
      authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1",
      authenticationMethods: ["auth0_oidc_fresh_login"],
      bindings: { webSessionId: successorSessionId },
    })
    expect(evidenceInput?.authenticationMethods).not.toEqual(
      expect.arrayContaining(["mfa", "pwd", "otp", "google"])
    )
  })

  it.each([
    ["one method", ["pwd"], ["pwd"]],
    ["multiple methods", ["pwd", "mfa"], ["mfa", "pwd"]],
    ["duplicate methods", ["pwd", "mfa", "pwd"], ["mfa", "pwd"]],
  ])(
    "preserves normalized provider AMR for %s",
    async (_label, amr, expectedMethods) => {
      await runAcceptedClaims({ amr })

      expect(evidenceMocks.issue).toHaveBeenCalledOnce()
      const evidenceInput = evidenceMocks.issue.mock.calls[0]?.[2] as
        | { authenticationMethods: readonly string[] }
        | undefined
      expect(evidenceInput?.authenticationMethods).toEqual(expectedMethods)
      expect(evidenceInput?.authenticationMethods).not.toContain(
        "auth0_oidc_fresh_login"
      )
    }
  )

  it.each([
    ["scalar AMR", "pwd"],
    ["null AMR", null],
    ["object AMR", { method: "pwd" }],
    ["empty AMR", []],
    ["non-string AMR", ["pwd", 7]],
    ["normalization-invalid AMR", ["bad value"]],
  ])("fails closed for present malformed %s", async (_label, amr) => {
    const { rotateForStepUp } = await runDeniedClaims({ amr })

    expect(rotateForStepUp).not.toHaveBeenCalled()
    expect(evidenceMocks.issue).not.toHaveBeenCalled()
  })

  it.each([
    ["missing auth_time", { auth_time: undefined }],
    [
      "stale auth_time",
      { auth_time: Math.floor((NOW.getTime() - 300_001) / 1_000) },
    ],
    [
      "future auth_time",
      { auth_time: Math.floor((NOW.getTime() + 31_000) / 1_000) },
    ],
    ["malformed ACR", { acr: "" }],
  ])("does not let absent AMR relax %s", async (_label, overrides) => {
    const { rotateForStepUp } = await runDeniedClaims({
      amr: undefined,
      ...overrides,
    })

    expect(rotateForStepUp).not.toHaveBeenCalled()
    expect(evidenceMocks.issue).not.toHaveBeenCalled()
  })

  it.each([
    ["NaN auth_time", { auth_time: Number.NaN }],
    ["infinite auth_time", { auth_time: Number.POSITIVE_INFINITY }],
    ["fractional auth_time", { auth_time: 1.5 }],
    ["negative auth_time", { auth_time: -1 }],
    [
      "stale auth_time",
      { auth_time: Math.floor((NOW.getTime() - 300_001) / 1_000) },
    ],
    [
      "future auth_time",
      { auth_time: Math.floor((NOW.getTime() + 31_000) / 1_000) },
    ],
    ["blank ACR", { acr: "" }],
    ["oversized ACR", { acr: "a".repeat(257) }],
  ])("fails closed for %s", async (_label, overrides) => {
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(createInMemoryAuthDb().db, {
        getPredecessorSession: vi.fn(async () => null),
      })
    )

    await expect(
      orchestrateStepUpCallbackSuccess(
        enabledConfig(),
        { returnTo: technicalReturnTo() },
        freshSession(overrides)
      )
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)
  })

  it("fails closed when the callback evaluation clock is invalid", async () => {
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(createInMemoryAuthDb().db, {
        getPredecessorSession: vi.fn(async () => null),
        now: () => new Date(Number.NaN),
      })
    )

    await expect(
      orchestrateStepUpCallbackSuccess(
        enabledConfig(),
        { returnTo: technicalReturnTo() },
        freshSession()
      )
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)
  })

  it("denies when principal resolution fails", async () => {
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(createInMemoryAuthDb().db, {
        getPredecessorSession: vi.fn(async () => freshSession()),
      })
    )

    await expect(
      orchestrateStepUpCallbackSuccess(
        enabledConfig(),
        { returnTo: technicalReturnTo() },
        freshSession()
      )
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)
  })

  it("denies when the initiating durable session is missing", async () => {
    const { db } = createInMemoryAuthDb()
    await seedPrincipal(db)
    const appendStepUpEvent = vi.fn(async () => ({ ok: true, value: {} }))
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(db, {
        securityEvents: { appendStepUpEvent } as never,
        getPredecessorSession: vi.fn(async () => null),
      })
    )

    await expect(
      orchestrateStepUpCallbackSuccess(
        enabledConfig(),
        { returnTo: technicalReturnTo() },
        freshSession()
      )
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)

    expect(appendStepUpEvent).not.toHaveBeenCalled()
  })

  it("completes success with redirect, successor metadata, and evidence cookie", async () => {
    const { db, store } = createInMemoryAuthDb()
    await seedPrincipal(db)
    const currentUser = store.users.get(USER_ID)
    if (!currentUser) throw new Error("fixture user missing")
    store.users.set(USER_ID, { ...currentUser, securityVersion: 7 })
    const { webSessions, session: activeSession } = await seedActiveWebSession(
      db,
      7
    )
    const predecessor = freshSession()
    setJnbkSessionMetadata(predecessor, WEB_SESSION_REF)

    const successorRef = `wsr1_${"B".repeat(43)}`
    const evidenceExpiresAt = new Date(NOW.getTime() + 60_000)
    const evidenceToken = `v1.${Buffer.from("{}").toString("base64url")}.${"A".repeat(43)}`
    const runTransactionMock = vi.fn(
      async (_ctx: unknown, _run: unknown) => {
        void _ctx
        void _run
        return {
          ok: true as const,
          value: {
            evidenceToken,
            evidenceExpiresAt,
            finalTarget: "/en/dashboard/settings/settlement" as const,
            successorWebSessionRef: successorRef,
          },
        }
      }
    )
    const runTransaction =
      runTransactionMock as StepUpCallbackDeps["runTransaction"]
    vi.spyOn(webSessions, "rotateForStepUp").mockResolvedValue({
      ok: true as const,
      value: {
        predecessor: activeSession,
        successor: { sessionId: randomUUID() } as never,
      },
    })

    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(db, {
        getPredecessorSession: vi.fn(async () => predecessor),
        runTransaction,
        webSessions,
      })
    )

    const sdkSession = freshSession()
    const response = await orchestrateStepUpCallbackSuccess(
      enabledConfig(),
      { returnTo: technicalReturnTo() },
      sdkSession
    )

    expect(response.status).toBe(302)
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/dashboard/settings/settlement"
    )
    expect(runTransactionMock).toHaveBeenCalledOnce()
    expect(runTransactionMock.mock.calls[0]?.[0]).toMatchObject({
      actorUserId: USER_ID,
      securityVersion: 7,
    })
    expect((sdkSession as Record<string, unknown>).jnbk).toMatchObject({
      version: 1,
      webSessionRef: successorRef,
    })
    const cookie = response.cookies.get(STEP_UP_EVIDENCE_COOKIE_NAME)
    expect(cookie?.value).toBe(evidenceToken)
  })

  it("records TRANSACTION_FAILED when the required transaction rejects", async () => {
    const { db } = createInMemoryAuthDb()
    await seedPrincipal(db)
    await seedActiveWebSession(db)
    const predecessor = freshSession()
    setJnbkSessionMetadata(predecessor, WEB_SESSION_REF)
    const appendStepUpEvent = vi.fn(async () => ({ ok: true, value: {} }))

    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(db, {
        securityEvents: { appendStepUpEvent } as never,
        getPredecessorSession: vi.fn(async () => predecessor),
        runTransaction: vi.fn(async () => ({
          ok: false as const,
          code: "TRANSACTION_FAILED" as const,
          mayHaveCommitted: false,
          retryBusinessCommand: false as const,
        })) as StepUpCallbackDeps["runTransaction"],
      })
    )

    await expect(
      orchestrateStepUpCallbackSuccess(
        enabledConfig(),
        { returnTo: technicalReturnTo() },
        freshSession()
      )
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)

    expect(appendStepUpEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        eventType: "step_up_failed",
        reasonCode: "TRANSACTION_FAILED",
        actorUserId: USER_ID.toString(),
      })
    )
  })

  it("persists CHALLENGE_REPLAY after transaction abort without successor or evidence escape", async () => {
    const { db } = createInMemoryAuthDb()
    await seedPrincipal(db)
    await seedActiveWebSession(db)
    const predecessor = freshSession()
    setJnbkSessionMetadata(predecessor, WEB_SESSION_REF)
    const appendStepUpEvent = vi.fn(async () => ({ ok: true, value: {} }))
    const consume = vi.fn(async (_ctx: unknown, _input: unknown) => {
      void _ctx
      void _input
      return {
        ok: true as const,
        value: { outcome: "replay_denied" as const, record: null },
      }
    })
    const rotateForStepUp = vi.fn()
    const webSessions = new WebSessionRepository({ db })
    vi.spyOn(webSessions, "rotateForStepUp").mockImplementation(rotateForStepUp)

    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(db, {
        getPredecessorSession: vi.fn(async () => predecessor),
        securityEvents: { appendStepUpEvent } as never,
        challengeRepository: {
          bindingDigests: vi.fn(() => ({
            userBindingDigest: "user-digest",
            identityLinkBindingDigest: "link-digest",
            sessionBindingDigest: "session-digest",
          })),
          consume,
        } as never,
        webSessions,
      })
    )

    const sdkSession = freshSession()
    await expect(
      orchestrateStepUpCallbackSuccess(
        enabledConfig(),
        { returnTo: technicalReturnTo() },
        sdkSession
      )
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)

    expect(consume).toHaveBeenCalledOnce()
    expect(rotateForStepUp).not.toHaveBeenCalled()
    expect((sdkSession as Record<string, unknown>).jnbk).toBeUndefined()
    expect(appendStepUpEvent).toHaveBeenCalledTimes(1)
    expect(appendStepUpEvent).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: USER_ID, securityVersion: 1 }),
      expect.objectContaining({
        eventType: "step_up_failed",
        reasonCode: "CHALLENGE_REPLAY",
      })
    )
    expect(appendStepUpEvent).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ reasonCode: "TRANSACTION_FAILED" })
    )
  })

  it("does not start an independent burn or leak browser state after an unknown commit result", async () => {
    const { db } = createInMemoryAuthDb()
    await seedPrincipal(db)
    await seedActiveWebSession(db)
    const predecessor = freshSession()
    setJnbkSessionMetadata(predecessor, WEB_SESSION_REF)
    const consume = vi.fn()
    const appendStepUpEvent = vi.fn(async () => ({ ok: true, value: {} }))
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(db, {
        getPredecessorSession: vi.fn(async () => predecessor),
        challengeRepository: {
          bindingDigests: vi.fn(() => ({
            userBindingDigest: "user-digest",
            identityLinkBindingDigest: "link-digest",
            sessionBindingDigest: "session-digest",
          })),
          consume,
        } as never,
        securityEvents: { appendStepUpEvent } as never,
        runTransaction: vi.fn(async () => ({
          ok: false as const,
          code: "UNKNOWN_COMMIT_RESULT" as const,
          mayHaveCommitted: true,
          retryBusinessCommand: false as const,
        })) as StepUpCallbackDeps["runTransaction"],
      })
    )

    const sdkSession = freshSession()
    await expect(
      orchestrateStepUpCallbackSuccess(
        enabledConfig(),
        { returnTo: technicalReturnTo() },
        sdkSession
      )
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)

    expect(consume).not.toHaveBeenCalled()
    expect(appendStepUpEvent).not.toHaveBeenCalled()
    expect((sdkSession as Record<string, unknown>).jnbk).toBeUndefined()
  })

  it("returns only the successful retry attempt evidence and forwards exact transaction contexts", async () => {
    const { db } = createInMemoryAuthDb()
    await seedPrincipal(db)
    const { session: activeSession } = await seedActiveWebSession(db)
    const predecessor = freshSession()
    setJnbkSessionMetadata(predecessor, WEB_SESSION_REF)
    const consume = vi.fn(async (_ctx: unknown, _input: unknown) => {
      void _ctx
      void _input
      return {
        ok: true as const,
        value: {
          outcome: "consumed" as const,
          record: { finalTarget: "/en/dashboard/settings/settlement" },
        },
      }
    })
    const rotateForStepUp = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        value: {
          predecessor: activeSession,
          successor: { sessionId: "aborted-successor" },
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          predecessor: activeSession,
          successor: { sessionId: "committed-successor" },
        },
      })
    const webSessions = new WebSessionRepository({ db })
    vi.spyOn(webSessions, "rotateForStepUp").mockImplementation(
      rotateForStepUp
    )
    evidenceMocks.issue
      .mockResolvedValueOnce({
        ok: true,
        token: `v1.${Buffer.from("aborted").toString("base64url")}.${"A".repeat(43)}`,
        payload: { expiresAt: new Date(NOW.getTime() + 60_000).toISOString() },
      })
      .mockResolvedValueOnce({
        ok: true,
        token: `v1.${Buffer.from("committed").toString("base64url")}.${"A".repeat(43)}`,
        payload: { expiresAt: new Date(NOW.getTime() + 60_000).toISOString() },
      })
    const appendStepUpEvent = vi.fn(async () => ({ ok: true, value: {} }))
    const sessions = [
      { inTransaction: () => true, attempt: 1 },
      { inTransaction: () => true, attempt: 2 },
    ]
    const runTransaction = vi.fn(async (ctx, run) => {
      const first = await run({ ...ctx, session: sessions[0] } as never)
      expect(first.ok).toBe(true)
      const second = await run({ ...ctx, session: sessions[1] } as never)
      if (!second.ok) throw new Error("retry fixture failed")
      return { ok: true as const, value: second.value }
    }) as StepUpCallbackDeps["runTransaction"]

    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(db, {
        getPredecessorSession: vi.fn(async () => predecessor),
        challengeRepository: {
          bindingDigests: vi.fn(() => ({
            userBindingDigest: "user-digest",
            identityLinkBindingDigest: "link-digest",
            sessionBindingDigest: "session-digest",
          })),
          consume,
        } as never,
        webSessions,
        securityEvents: { appendStepUpEvent } as never,
        runTransaction,
      })
    )

    const response = await orchestrateStepUpCallbackSuccess(
      enabledConfig(),
      { returnTo: technicalReturnTo() },
      freshSession()
    )

    const deliveredCookie = response.cookies.get(STEP_UP_EVIDENCE_COOKIE_NAME)
    expect(deliveredCookie?.value).toContain(
      Buffer.from("committed").toString("base64url")
    )
    expect(deliveredCookie?.value).not.toContain(
      Buffer.from("aborted").toString("base64url")
    )
    expect(consume.mock.calls[0]?.[0]).toMatchObject({
      actorUserId: USER_ID,
      securityVersion: 1,
      session: sessions[0],
    })
    expect(consume.mock.calls[1]?.[0]).toMatchObject({
      actorUserId: USER_ID,
      securityVersion: 1,
      session: sessions[1],
    })
    const evidenceCalls = evidenceMocks.issue.mock.calls as unknown[][]
    expect(evidenceCalls[0]?.[2]).toMatchObject({
      bindings: { webSessionId: "aborted-successor" },
    })
    expect(evidenceCalls[1]?.[2]).toMatchObject({
      bindings: { webSessionId: "committed-successor" },
    })
  })

  it("fails closed after commit when evidence-cookie delivery cannot be built", async () => {
    const { db } = createInMemoryAuthDb()
    await seedPrincipal(db)
    await seedActiveWebSession(db)
    const predecessor = freshSession()
    setJnbkSessionMetadata(predecessor, WEB_SESSION_REF)
    const successorRef = `wsr1_${"J".repeat(43)}`
    setStepUpCallbackDepsFactoryForTests(async () =>
      buildDeps(db, {
        getPredecessorSession: vi.fn(async () => predecessor),
        runTransaction: vi.fn(async () => ({
          ok: true as const,
          value: {
            evidenceToken: `v1.${Buffer.from("committed").toString("base64url")}.${"A".repeat(43)}`,
            evidenceExpiresAt: new Date(Number.NaN),
            finalTarget: "/en/dashboard/settings/settlement" as const,
            successorWebSessionRef: successorRef,
          },
        })) as StepUpCallbackDeps["runTransaction"],
      })
    )

    const sdkSession = freshSession()
    await expect(
      orchestrateStepUpCallbackSuccess(
        enabledConfig(),
        { returnTo: technicalReturnTo() },
        sdkSession
      )
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)

    expect((sdkSession as Record<string, unknown>).jnbk).toMatchObject({
      webSessionRef: successorRef,
    })
  })
})
