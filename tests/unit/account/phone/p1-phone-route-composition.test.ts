// @vitest-environment node

import { randomUUID } from "node:crypto"

import type { SessionData } from "@auth0/nextjs-auth0/types"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createFakePhoneOtpProvider } from "@/lib/account/phone-verification/fake-provider"
import { createAuthenticaPhoneOtpProvider } from "@/lib/account/phone-verification/authentica-provider"
import {
  createAccountPhoneVerificationSendHandler,
  createAccountPhoneVerificationVerifyHandler,
} from "@/lib/api/v1/account-phone-verification-route-handlers"
import {
  createAccountRepositories,
  type AccountApiContextDependencies,
} from "@/lib/api/v1/account-route-context"
import { resolvePrincipal } from "@/lib/auth/principal-resolution"
import {
  digestWebSessionRef,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"
import type { AppConfig } from "@/lib/config/schema"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  CSRF_HEADER_NAME,
  deriveCsrfSessionBinding,
  issueCsrfToken,
} from "@/lib/security/csrf"
import { MemoryRateLimitAdapter } from "@/lib/security/rate-limit"
import {
  TEST_ALLOWED_CONNECTIONS,
  TEST_CONNECTION,
  TEST_ISSUER,
} from "@/tests/helpers/auth-test-helpers"
import {
  PHONE_RUNTIME_MONGO_COLLECTIONS,
  createPhoneRuntimeMongoDouble,
} from "@/tests/unit/account/phone/p1-phone-runtime-mongo-double"

const NOW = new Date("2026-08-22T02:30:00.000Z")
const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000701")
const LINK_ID = "00000000-0000-4000-8000-000000000702"
const SUBJECT = "auth0|phone-route-composition"
const PHONE = "+966551234567"
const OTP = "123456"
const IDEMPOTENCY_KEYS = Object.freeze({
  initial: "phone-route-composition-0001",
  cooldownOne: "phone-route-composition-0002",
  cooldownTwo: "phone-route-composition-0003",
  rateLimited: "phone-route-composition-0004",
})
const SESSION_SECRET = "phone-route-session-secret-value-0001"
const WEB_SESSION_REF = `wsr1_${"A".repeat(43)}`

const CONFIG = {
  runtime: {
    nodeEnv: "test",
    appEnv: "test",
    deploymentEnv: "test",
    appOrigin: "http://localhost:3000",
    publicAppUrl: "http://localhost:3000",
    appVersion: "test",
    port: 3000,
  },
  mongodb: {
    uri: "mongodb://localhost",
    dbName: "jnbk_v2_test",
    ipFamily: "auto",
  },
  auth0: {
    enabled: true,
    domain: "tenant.auth0.test",
    issuerBaseUrl: TEST_ISSUER,
    clientId: "client",
    clientSecret: "client-secret",
    appBaseUrl: "http://localhost:3000",
    audience: "https://api.jnbk.test",
    secret: SESSION_SECRET,
    mobileClientId: "mobile",
    tokenClockToleranceSeconds: 60,
    loginEnabled: true,
    mobileApiEnabled: false,
    connectionClaimNamespace: "https://jnbk.test/claims/connection",
    allowedConnections: TEST_ALLOWED_CONNECTIONS,
  },
  session: {
    secret: SESSION_SECRET,
    cookieName: "__Host-jnbk.session",
    idleSeconds: 1_800,
    absoluteSeconds: 86_400,
  },
  idempotency: {
    fingerprintKey: "phone-route-idempotency-fingerprint-key-v1",
  },
  turnstile: {
    mode: "disabled_local",
    siteKey: "",
    secretKey: "",
    allowedHostnames: ["localhost"],
    verificationEnabled: false,
  },
  resend: { enabled: false },
  authentica: { enabled: false },
  r2: { enabled: false },
  cloudmersive: { enabled: false },
  socket: {
    path: "/socket.io",
    allowedOrigins: ["http://localhost:3000"],
    ticketIssuer: "jnbk",
    ticketAudience: "jnbk.socket.v1",
    ticketSecret: "phone-route-ticket-secret-value-0001",
    ticketTtlSeconds: 60,
    recoveryMaxMs: 120_000,
  },
  zoom: { enabled: false },
  neoleap: { enabled: false },
  requestSecurity: {
    rateLimitEnforce: false,
    rateLimitKeyMaterial: "phone-route-rate-limit-key-material-v1",
    publicOrigin: "http://localhost:3000",
    allowedTargetOrigins: [],
    localDevelopmentOrigins: ["http://localhost:3000"],
    trustedProxy: {
      enabled: false,
      networkKeyMaterial: "phone-route-network-key-material-v1",
    },
  },
} as unknown as AppConfig

const SETUP_CONTEXT: RepositoryContext = Object.freeze({
  requestId: "phone-route-composition-setup",
  correlationId: "phone-route-composition-setup-correlation",
  actorUserId: OWNER,
  securityVersion: 1,
})

async function createCompositionFixture(
  input: Readonly<{
    sessionAvailable?: boolean
    accountState?: "enabled" | "restricted"
  }> = {}
) {
  const mongo = createPhoneRuntimeMongoDouble()
  const repositories = createAccountRepositories(mongo.db)
  const user = await repositories.users.createUser(SETUP_CONTEXT, {
    userId: OWNER,
    accountState: input.accountState ?? "enabled",
    onboardingState: "in_progress",
    defaultLocale: "en",
  })
  expect(user.ok).toBe(true)
  const link = await repositories.identityLinks.createLink(SETUP_CONTEXT, {
    linkId: LINK_ID,
    userId: OWNER,
    issuer: TEST_ISSUER,
    subject: SUBJECT,
    connection: TEST_CONNECTION,
  })
  expect(link.ok).toBe(true)
  const durableSession = await repositories.webSessions.create(SETUP_CONTEXT, {
    userId: OWNER,
    identityLinkId: LINK_ID,
    tokenDigest: digestWebSessionRef(SESSION_SECRET, WEB_SESSION_REF),
    securityVersion: 1,
    idleSeconds: CONFIG.session.idleSeconds,
    absoluteSeconds: CONFIG.session.absoluteSeconds,
    now: NOW,
  })
  expect(durableSession.ok).toBe(true)

  const session = {
    user: { sub: SUBJECT },
    tokenSet: {},
    internal: { sid: "phone-route-composition", createdAt: 1_700_000_000 },
  } as SessionData
  setJnbkSessionMetadata(session, WEB_SESSION_REF)

  let principalResolutionCalls = 0
  const auth = {
    loadConfig: () => CONFIG,
    getSession: async () => (input.sessionAvailable === false ? null : session),
    getDatabase: async () => mongo.db,
    createRepositories: () => repositories,
    getTrustedIdentity: async () => ({
      issuer: TEST_ISSUER,
      subject: SUBJECT,
      connection: TEST_CONNECTION,
      authenticatedAt: NOW,
    }),
    resolvePrincipal: async (...args) => {
      principalResolutionCalls += 1
      return resolvePrincipal(...args)
    },
  } satisfies AccountApiContextDependencies

  const provider = createFakePhoneOtpProvider()
  let mongoConnections = 0
  let requestSequence = 0
  const dependencies = {
    guard: {
      auth,
      rateLimitAdapter: new MemoryRateLimitAdapter(),
      now: NOW,
    },
    requestId: () => `phone-route-composition-${++requestSequence}`,
    runtimeLoader: {
      connectMongo: async () => {
        mongoConnections += 1
        return mongo.client
      },
      runtime: { provider },
    },
    now: () => NOW,
  }

  return Object.freeze({
    send: createAccountPhoneVerificationSendHandler(dependencies),
    verify: createAccountPhoneVerificationVerifyHandler(dependencies),
    mongo,
    provider,
    mongoConnections: () => mongoConnections,
    principalResolutionCalls: () => principalResolutionCalls,
  })
}

function csrfToken(): string {
  return issueCsrfToken(
    SESSION_SECRET,
    deriveCsrfSessionBinding(SESSION_SECRET, WEB_SESSION_REF),
    NOW
  ).token
}

function browserHeaders(
  overrides: Record<string, string | undefined> = {}
): Headers {
  const headers = new Headers({
    host: "localhost:3000",
    origin: "http://localhost:3000",
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
    [CSRF_HEADER_NAME]: csrfToken(),
  })
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) headers.delete(name)
    else headers.set(name, value)
  }
  return headers
}

function sendRequest(
  input: Readonly<{
    idempotencyKey?: string | null
    headers?: Record<string, string | undefined>
    phone?: string
  }> = {}
): Request {
  return new Request(
    "http://localhost:3000/api/v1/account/phone-verification/send",
    {
      method: "POST",
      headers: browserHeaders({
        ...(input.idempotencyKey === null
          ? {}
          : {
              "Idempotency-Key":
                input.idempotencyKey ?? IDEMPOTENCY_KEYS.initial,
            }),
        ...input.headers,
      }),
      body: JSON.stringify({ phone: input.phone ?? PHONE }),
    }
  )
}

function verifyRequest(
  challengeId: string,
  input: Readonly<{
    code?: string
    headers?: Record<string, string | undefined>
  }> = {}
): Request {
  return new Request(
    "http://localhost:3000/api/v1/account/phone-verification/verify",
    {
      method: "POST",
      headers: browserHeaders(input.headers),
      body: JSON.stringify({ challengeId, code: input.code ?? OTP }),
    }
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe("phone verification real route composition", () => {
  it("requires an authenticated browser account before SEND or VERIFY", async () => {
    const fixture = await createCompositionFixture({
      sessionAvailable: false,
    })

    const sendResponse = await fixture.send(sendRequest())
    const verifyResponse = await fixture.verify(verifyRequest(randomUUID()))

    expect(sendResponse.status).toBe(401)
    expect(await sendResponse.json()).toMatchObject({
      error: { code: "AUTHENTICATION_REQUIRED" },
    })
    expect(verifyResponse.status).toBe(401)
    expect(await verifyResponse.json()).toMatchObject({
      error: { code: "AUTHENTICATION_REQUIRED" },
    })
    expect(fixture.provider.calls.send).toHaveLength(0)
    expect(fixture.provider.calls.verify).toHaveLength(0)
    expect(fixture.mongoConnections()).toBe(0)
    expect(fixture.principalResolutionCalls()).toBe(0)
  })

  it("requires an enabled mapped account before SEND or VERIFY", async () => {
    const fixture = await createCompositionFixture({
      accountState: "restricted",
    })

    const sendResponse = await fixture.send(sendRequest())
    const verifyResponse = await fixture.verify(verifyRequest(randomUUID()))

    expect(sendResponse.status).toBe(403)
    expect(await sendResponse.json()).toMatchObject({
      error: { code: "ACCOUNT_STATE_DENIED" },
    })
    expect(verifyResponse.status).toBe(403)
    expect(await verifyResponse.json()).toMatchObject({
      error: { code: "ACCOUNT_STATE_DENIED" },
    })
    expect(fixture.provider.calls.send).toHaveLength(0)
    expect(fixture.provider.calls.verify).toHaveLength(0)
    expect(fixture.mongoConnections()).toBe(0)
    expect(fixture.principalResolutionCalls()).toBe(2)
  })

  it("composes guarded SEND replay, persistent limiting, and VERIFY through the real Mongo runtime", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const fixture = await createCompositionFixture()

    const crossSite = await fixture.send(
      sendRequest({ headers: { "sec-fetch-site": "cross-site" } })
    )
    expect(crossSite.status).toBe(403)

    const crossOrigin = await fixture.send(
      sendRequest({ headers: { origin: "http://attacker.invalid" } })
    )
    expect(crossOrigin.status).toBe(403)

    const missingIdempotency = await fixture.send(
      sendRequest({ idempotencyKey: null })
    )
    expect(missingIdempotency.status).toBe(400)
    expect(await missingIdempotency.json()).toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REQUIRED" },
    })
    expect(fixture.provider.calls.send).toHaveLength(0)
    expect(fixture.mongoConnections()).toBe(0)

    const sent = await fixture.send(sendRequest())
    const sentPayload = await sent.json()
    expect(sent.status).toBe(200)
    expect(sentPayload.data).toMatchObject({
      status: "PENDING",
      pendingMaskedPhone: "+9665****4567",
      canSend: false,
    })
    const challengeId = sentPayload.data.challengeId as string
    expect(challengeId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
    )
    expect(fixture.provider.calls.send).toHaveLength(1)

    const replay = await fixture.send(sendRequest())
    const replayPayload = await replay.json()
    expect(replay.status).toBe(200)
    expect(replayPayload.data.challengeId).toBe(challengeId)
    expect(fixture.provider.calls.send).toHaveLength(1)

    for (const idempotencyKey of [
      IDEMPOTENCY_KEYS.cooldownOne,
      IDEMPOTENCY_KEYS.cooldownTwo,
    ]) {
      const cooldown = await fixture.send(sendRequest({ idempotencyKey }))
      const cooldownPayload = await cooldown.json()
      expect(cooldown.status).toBe(200)
      expect(cooldownPayload.data.challengeId).toBe(challengeId)
      expect(fixture.provider.calls.send).toHaveLength(1)
    }

    const providerCallsBeforeLimit = fixture.provider.calls.send.length
    const limited = await fixture.send(
      sendRequest({ idempotencyKey: IDEMPOTENCY_KEYS.rateLimited })
    )
    expect(limited.status).toBe(429)
    expect(await limited.json()).toMatchObject({
      error: { code: "PHONE_VERIFICATION_RATE_LIMITED" },
    })
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1)
    expect(fixture.provider.calls.send).toHaveLength(providerCallsBeforeLimit)

    const invalidCsrf = await fixture.verify(
      verifyRequest(challengeId, {
        headers: { [CSRF_HEADER_NAME]: "invalid" },
      })
    )
    expect(invalidCsrf.status).toBe(403)
    const invalidPayload = await fixture.verify(
      verifyRequest(challengeId, { code: "" })
    )
    expect(invalidPayload.status).toBe(422)
    expect(fixture.provider.calls.verify).toHaveLength(0)

    const verified = await fixture.verify(verifyRequest(challengeId))
    expect(verified.status).toBe(200)
    expect(await verified.json()).toMatchObject({
      data: {
        status: "VERIFIED",
        maskedPhone: "+9665****4567",
        verifiedAt: NOW.toISOString(),
        canSend: false,
      },
    })
    expect(fixture.provider.calls.verify).toEqual([
      expect.objectContaining({
        challengeId,
        canonicalPhone: PHONE,
        otpPresent: true,
      }),
    ])

    const challenges = fixture.mongo.read(
      PHONE_RUNTIME_MONGO_COLLECTIONS.challenges
    )
    const evidence = fixture.mongo.read(
      PHONE_RUNTIME_MONGO_COLLECTIONS.evidence
    )
    const receipts = fixture.mongo.read(
      PHONE_RUNTIME_MONGO_COLLECTIONS.idempotency
    )
    const audit = fixture.mongo.read(PHONE_RUNTIME_MONGO_COLLECTIONS.audit)
    const rateLimit = fixture.mongo.read(
      PHONE_RUNTIME_MONGO_COLLECTIONS.rateLimit
    )

    expect(challenges).toHaveLength(1)
    expect(challenges[0]).toMatchObject({ challengeId, status: "VERIFIED" })
    expect(evidence).toHaveLength(1)
    expect(evidence[0]).toMatchObject({ challengeId, status: "CURRENT" })
    expect(receipts).toHaveLength(3)
    expect(receipts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ state: "COMPLETED", statusCode: 200 }),
        expect.objectContaining({ state: "COMPLETED", statusCode: 200 }),
        expect.objectContaining({ state: "COMPLETED", statusCode: 200 }),
      ])
    )
    expect(audit.map((document) => document.reasonCode)).toEqual(
      expect.arrayContaining([
        "SEND_CONFIRMED",
        "ABUSE_LIMIT_REJECTED",
        "VERIFICATION_CONFIRMED",
      ])
    )
    // These network policy writes only occur when the real limiter accepts the
    // guard's server-derived 32-hex network digest.
    expect(rateLimit.map((document) => document.policyCode)).toEqual(
      expect.arrayContaining([
        "RL-PHONE-VERIFICATION-START:v1",
        "RL-PHONE-VERIFICATION-START-NETWORK:v1",
        "RL-PHONE-VERIFICATION-VERIFY:v1",
        "RL-PHONE-VERIFICATION-VERIFY-NETWORK:v1",
        "RL-PHONE-VERIFICATION-VERIFY-TARGET:v1",
      ])
    )

    expect(fixture.mongoConnections()).toBe(6)
    expect(fixture.principalResolutionCalls()).toBe(11)
    expect(fixture.mongo.metrics.transactionCount).toBeGreaterThanOrEqual(7)
    expect(fixture.mongo.metrics.endedSessionCount).toBe(
      fixture.mongo.metrics.sessionCount
    )
    expect([...fixture.mongo.metrics.writeNamespaces].sort()).toEqual(
      [
        PHONE_RUNTIME_MONGO_COLLECTIONS.users,
        PHONE_RUNTIME_MONGO_COLLECTIONS.identityLinks,
        PHONE_RUNTIME_MONGO_COLLECTIONS.webSessions,
        PHONE_RUNTIME_MONGO_COLLECTIONS.challenges,
        PHONE_RUNTIME_MONGO_COLLECTIONS.evidence,
        PHONE_RUNTIME_MONGO_COLLECTIONS.audit,
        PHONE_RUNTIME_MONGO_COLLECTIONS.idempotency,
        PHONE_RUNTIME_MONGO_COLLECTIONS.rateLimit,
      ].sort()
    )
    expect(
      [...fixture.mongo.metrics.transactionWriteNamespaces].sort()
    ).toEqual(
      [
        PHONE_RUNTIME_MONGO_COLLECTIONS.challenges,
        PHONE_RUNTIME_MONGO_COLLECTIONS.evidence,
        PHONE_RUNTIME_MONGO_COLLECTIONS.audit,
        PHONE_RUNTIME_MONGO_COLLECTIONS.idempotency,
      ].sort()
    )
    expect(fixture.mongo.metrics.phoneInsertInputExtensible).toEqual({
      challenge: [true],
      evidence: [true],
    })
    expect(
      fixture.mongo.metrics.simulatedDriverIdAssignments
    ).toBeGreaterThanOrEqual(2)
    expect(fixture.provider.calls.send).toHaveLength(1)
    expect(fixture.provider.calls.verify).toHaveLength(1)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("rejects VERIFY at the persistent application lookup limiter without calling the provider", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const fixture = await createCompositionFixture()
    const unknownChallengeId = randomUUID()

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await fixture.verify(verifyRequest(unknownChallengeId))
      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({
        error: { code: "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND" },
      })
    }

    const providerCallsBeforeLimit = fixture.provider.calls.verify.length
    const limited = await fixture.verify(verifyRequest(unknownChallengeId))
    expect(limited.status).toBe(429)
    expect(await limited.json()).toMatchObject({
      error: { code: "PHONE_VERIFICATION_RATE_LIMITED" },
    })
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1)
    expect(fixture.provider.calls.verify).toHaveLength(providerCallsBeforeLimit)
    expect(fixture.provider.calls.verify).toHaveLength(0)
    expect(fixture.mongoConnections()).toBe(11)
    expect(fixture.principalResolutionCalls()).toBe(11)
    expect(
      fixture.mongo.count(PHONE_RUNTIME_MONGO_COLLECTIONS.audit, {
        reasonCode: "ABUSE_LIMIT_REJECTED",
      })
    ).toBe(1)
    expect(
      fixture.mongo.count(PHONE_RUNTIME_MONGO_COLLECTIONS.rateLimit, {
        policyCode: "RL-PHONE-VERIFICATION-VERIFY-NETWORK:v1",
      })
    ).toBe(1)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe("P1F Authentica real-shape route composition", () => {
  const DEVELOPMENT_CONFIG = {
    ...CONFIG,
    runtime: { ...CONFIG.runtime, appEnv: "development" },
    authentica: {
      enabled: true,
      apiBaseUrl: "https://api.authentica.sa",
      apiKey: "route-composition-authentica-key",
      templateSmsOtp: 12,
    },
  } as unknown as AppConfig

  async function createAuthenticaFixture(
    fetchImpl: (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => Promise<Response>
  ) {
    const mongo = createPhoneRuntimeMongoDouble()
    const repositories = createAccountRepositories(mongo.db)
    await repositories.users.createUser(SETUP_CONTEXT, {
      userId: OWNER,
      accountState: "enabled",
      onboardingState: "in_progress",
      defaultLocale: "en",
    })
    await repositories.identityLinks.createLink(SETUP_CONTEXT, {
      linkId: LINK_ID,
      userId: OWNER,
      issuer: TEST_ISSUER,
      subject: SUBJECT,
      connection: TEST_CONNECTION,
    })
    await repositories.webSessions.create(SETUP_CONTEXT, {
      userId: OWNER,
      identityLinkId: LINK_ID,
      tokenDigest: digestWebSessionRef(SESSION_SECRET, WEB_SESSION_REF),
      securityVersion: 1,
      idleSeconds: CONFIG.session.idleSeconds,
      absoluteSeconds: CONFIG.session.absoluteSeconds,
      now: NOW,
    })

    const session = {
      user: { sub: SUBJECT },
      tokenSet: {},
      internal: { sid: "phone-route-composition", createdAt: 1_700_000_000 },
    } as SessionData
    setJnbkSessionMetadata(session, WEB_SESSION_REF)

    const auth = {
      loadConfig: () => DEVELOPMENT_CONFIG,
      getSession: async () => session,
      getDatabase: async () => mongo.db,
      createRepositories: () => repositories,
      getTrustedIdentity: async () => ({
        issuer: TEST_ISSUER,
        subject: SUBJECT,
        connection: TEST_CONNECTION,
        authenticatedAt: NOW,
      }),
      resolvePrincipal,
    } satisfies AccountApiContextDependencies

    const fetchFn = vi.fn(fetchImpl)
    const provider = createAuthenticaPhoneOtpProvider(
      DEVELOPMENT_CONFIG.authentica as never,
      {
        fetchFn: fetchFn as unknown as typeof fetch,
        developmentDiagnosticsEnabled: true,
      }
    )

    const dependencies = {
      guard: {
        auth,
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        now: NOW,
      },
      runtimeLoader: {
        connectMongo: async () => mongo.client,
        runtime: { provider },
      },
      now: () => NOW,
    }

    return Object.freeze({
      send: createAccountPhoneVerificationSendHandler(dependencies),
      verify: createAccountPhoneVerificationVerifyHandler(dependencies),
      mongo,
      fetchFn,
    })
  }

  it("accepts the proved Authentica SEND shape through the real route", async () => {
    const fixture = await createAuthenticaFixture(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: null,
          message: "OTP send successfully",
        }),
        { status: 200 }
      )
    )

    const response = await fixture.send(sendRequest())
    const payload = await response.json()
    expect(response.status).toBe(200)
    expect(payload.data.status).toBe("PENDING")
    expect(fixture.fetchFn).toHaveBeenCalledTimes(1)
    expect(
      fixture.mongo.read(PHONE_RUNTIME_MONGO_COLLECTIONS.challenges)
    ).toHaveLength(1)
  })

  it("maps a provider protocol mismatch to safe 503 with sanitized development diagnostics", async () => {
    const fixture = await createAuthenticaFixture(async () =>
      new Response(JSON.stringify({ status: true }), { status: 200 })
    )

    const response = await fixture.send(sendRequest())
    const payload = await response.json()
    expect(response.status).toBe(503)
    expect(payload.error.code).toBe("PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR")
    expect(payload.development?.provider).toMatchObject({
      responseParseCategory: "missing_discriminator",
      successDiscriminatorName: null,
    })
    expect(JSON.stringify(payload)).not.toContain(PHONE)
    expect(JSON.stringify(payload)).not.toContain("route-composition-authentica-key")
    expect(
      fixture.mongo.read(PHONE_RUNTIME_MONGO_COLLECTIONS.challenges)[0]
    ).toMatchObject({ status: "DELIVERY_UNCERTAIN" })
  })

  it("accepts the proved Authentica VERIFY shape through the real route", async () => {
    const fixture = await createAuthenticaFixture(async (url, init) => {
      const body = JSON.parse(String(init?.body))
      if (String(url).endsWith("/send-otp")) {
        return new Response(
          JSON.stringify({ success: true, data: null }),
          { status: 200 }
        )
      }
      expect(body).toEqual({ phone: PHONE, otp: OTP })
      return new Response(JSON.stringify({ status: true }), { status: 200 })
    })

    const sent = await fixture.send(sendRequest())
    const sentPayload = await sent.json()
    const challengeId = sentPayload.data.challengeId as string
    const verified = await fixture.verify(verifyRequest(challengeId))
    const verifiedPayload = await verified.json()
    expect(verified.status).toBe(200)
    expect(verifiedPayload.data.status).toBe("VERIFIED")
    expect(fixture.fetchFn).toHaveBeenCalledTimes(2)
    expect(
      fixture.mongo.read(PHONE_RUNTIME_MONGO_COLLECTIONS.evidence)
    ).toHaveLength(1)
  })
})
