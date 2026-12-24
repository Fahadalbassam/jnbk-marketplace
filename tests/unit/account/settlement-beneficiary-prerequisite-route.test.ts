import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  getAuthenticatedAccountApiContext: vi.fn(),
  accountApiContextFailureResponse: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  evaluatePhoneReadiness: vi.fn(),
  stepUpAuthorityLoader: vi.fn(),
  cookieReader: vi.fn(),
  findActiveByOwner: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  createBeneficiary: vi.fn(),
  verifyStepUpEvidence: vi.fn(),
  consumeStepUpEvidence: vi.fn(),
  executeCreateInitialSettlementBeneficiary: vi.fn(),
  connectMongo: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse: mocks.accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse:
    mocks.accountApiDependencyUnavailableResponse,
}))

vi.mock("@/lib/account/phone-verification/readiness", () => ({
  evaluateAccountPrimaryPhoneReadiness: mocks.evaluatePhoneReadiness,
}))

vi.mock("@/lib/security/step-up/application", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/step-up/application")>()
  mocks.verifyStepUpEvidence.mockImplementation(actual.verifyStepUpEvidence)
  return {
    ...actual,
    verifyStepUpEvidence: mocks.verifyStepUpEvidence,
    consumeStepUpEvidence: mocks.consumeStepUpEvidence,
  }
})

vi.mock("@/lib/account/settlement-beneficiary/application", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/account/settlement-beneficiary/application")
    >()
  return {
    ...actual,
    executeCreateInitialSettlementBeneficiary:
      mocks.executeCreateInitialSettlementBeneficiary,
  }
})

import {
  GET as settlementGet,
} from "@/app/api/v1/account/settlement-beneficiary/route"
import {
  createSettlementBeneficiaryPostHandler,
  SETTLEMENT_BENEFICIARY_CREATE_ACTION,
  SETTLEMENT_BENEFICIARY_POST_JSON_LIMITS,
} from "@/lib/api/v1/account-settlement-beneficiary-route"
import { createStepUpAuthority } from "@/lib/security/step-up/application"
import { issueStepUpEvidenceToken } from "@/lib/security/step-up/evidence"
import {
  STEP_UP_EVIDENCE_COOKIE_NAME,
  STEP_UP_EVIDENCE_COOKIE_PATH,
} from "@/lib/security/step-up/evidence-cookie"
import { SETTLEMENT_BENEFICIARY_WRITE_POLICIES } from "@/lib/security/rate-limit/policies"
import { generateSyntheticSaudiIban } from "@/lib/finance/iban"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { StepUpReplayDocument } from "@/lib/db/repositories/step-up-replay-document"
import type { Db } from "mongodb"
import type { Collection } from "mongodb"

const REQUEST_ID = "req-settlement-preflight"
const USER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const IDENTITY_LINK_ID = "identity-link-id"
const WEB_SESSION_ID = "web-session-id"
const STEP_UP_SECRET = "s".repeat(32)
const NOW = new Date("2026-08-27T12:00:00.000Z")

const settlementBody = Object.freeze({
  iban: generateSyntheticSaudiIban("settlement-preflight", "80"),
  beneficiaryName: "Reviewed User",
  ownerAttestationAccepted: true as const,
})

const createSuccessPayload = Object.freeze({
  beneficiaryId: "00000000-0000-4000-8000-000000000101",
  ibanLastFour: "7519",
  bankDisplayName: "Al Rajhi Bank",
  beneficiaryName: "Reviewed User",
  verificationStatus: "VERIFIED" as const,
  verificationMethod: "OWNER_ATTESTED_STRUCTURAL_V1" as const,
  bankOwnershipVerified: false as const,
  version: 1,
  createdAt: NOW.toISOString(),
})

const beneficiaryFixture = Object.freeze({
  _id: "beneficiary-id",
  ownerUserId: USER_ID,
  country: "SA",
  ibanEnvelope: {
    format: "jnbk-field-v1",
    keyVersion: 1,
    iv: "iv",
    authTag: "tag",
    ciphertext: "cipher",
  },
  ibanFingerprint: "fingerprint",
  ibanLastFour: "7519",
  bankCode: "80",
  bankDisplayName: "Al Rajhi Bank",
  beneficiaryName: "Reviewed User",
  bic: null,
  status: "PENDING_VERIFICATION",
  version: 1,
  createdAt: NOW,
  updatedAt: NOW,
})

function authenticatedContext() {
  return {
    ok: true as const,
    config: {
      mongodb: { dbName: "jnbk_v2_test" },
      idempotency: { fingerprintKey: "idem-key-material-32-chars-minimum!!" },
    },
    repositories: {
      settlementBeneficiaries: {
        findActiveByOwner: mocks.findActiveByOwner,
        createBeneficiary: mocks.createBeneficiary,
      },
      phoneVerificationEvidence: {},
      unsafeCommandIdempotency: {
        claim: mocks.claim,
        complete: mocks.complete,
      },
      accountSecurityEvents: {},
      settlementBeneficiaryNotifications: {},
    },
    repositoryContext: {
      requestId: REQUEST_ID,
      correlationId: "corr-settlement-preflight",
      actorUserId: USER_ID,
      securityVersion: 1,
    },
    principal: {
      userId: USER_ID,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: IDENTITY_LINK_ID,
      authenticatedAt: NOW,
    },
    webSession: { sessionId: WEB_SESSION_ID },
    securityVersion: 1,
  }
}

function issueEvidenceToken(
  overrides: Partial<{
    userId: string
    identityLinkId: string
    webSessionId: string
    securityVersion: number
    actionFamily: "settlement_beneficiary_write"
    authTime: Date
    now: Date
  }> = {}
) {
  return issueStepUpEvidenceToken(STEP_UP_SECRET, {
    bindings: {
      userId: USER_ID.toString(),
      identityLinkId: IDENTITY_LINK_ID,
      webSessionId: WEB_SESSION_ID,
      actionFamily: "settlement_beneficiary_write",
      securityVersion: 1,
      ...overrides,
    },
    authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1",
    authenticationMethods: ["pwd"],
    authTime: overrides.authTime ?? NOW,
    now: overrides.now ?? NOW,
  }).token
}

function createAuthority() {
  const db = {
    collection: () =>
      ({
        insertOne: async () => ({ acknowledged: true }),
        findOne: async () => null,
        findOneAndUpdate: async () => null,
      }) as unknown as Collection<StepUpReplayDocument>,
  } as unknown as Db
  return createStepUpAuthority({ db, keyMaterial: STEP_UP_SECRET })
}

function guardedSuccess(body: Record<string, unknown> = settlementBody) {
  return Object.freeze({
    ok: true as const,
    requestId: REQUEST_ID,
    body,
    auth: authenticatedContext(),
    rateLimit: { outcome: "allowed" as const, policyVersion: "v1" },
    metadata: {
      targetOrigin: "http://localhost:3000",
      networkDigest: "network-digest",
      actionId: SETTLEMENT_BENEFICIARY_CREATE_ACTION,
    },
  })
}

function postRequest(
  body: Record<string, unknown> = settlementBody,
  headers: Record<string, string> = {
    "content-type": "application/json",
    "Idempotency-Key": "test-key-1234567890",
  }
) {
  return new Request(
    "http://localhost:3000/api/v1/account/settlement-beneficiary",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }
  )
}

function createHandler() {
  return createSettlementBeneficiaryPostHandler({
    guard: { auth: {} as never },
    now: () => NOW,
    cookieReader: mocks.cookieReader,
    stepUpAuthorityLoader: mocks.stepUpAuthorityLoader,
    evaluatePhoneReadiness: mocks.evaluatePhoneReadiness,
    connectMongo: mocks.connectMongo,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.guard.mockImplementation(async (request: Request) => guardedSuccess(await request.json()))
  mocks.getAuthenticatedAccountApiContext.mockResolvedValue(authenticatedContext())
  mocks.accountApiDependencyUnavailableResponse.mockImplementation(
    (requestId: string) =>
      Response.json(
        { error: { code: "DEPENDENCY_UNAVAILABLE", requestId } },
        { status: 503 }
      )
  )
  mocks.accountApiContextFailureResponse.mockImplementation(
    (failure: { code: string; requestId: string; status: number }) =>
      Response.json(
        { error: { code: failure.code, requestId: failure.requestId } },
        { status: failure.status }
      )
  )
  mocks.evaluatePhoneReadiness.mockResolvedValue({ ready: true })
  mocks.stepUpAuthorityLoader.mockResolvedValue({
    available: true,
    evidenceAuthority: createAuthority(),
    challengeAuthority: Object.freeze({}),
  })
  mocks.cookieReader.mockResolvedValue({
    ok: true,
    token: issueEvidenceToken(),
  })
  mocks.findActiveByOwner.mockResolvedValue({ ok: true, value: beneficiaryFixture })
  mocks.claim.mockResolvedValue({ ok: true, value: { claimed: true, record: {} } })
  mocks.complete.mockResolvedValue({ ok: true, value: {} })
  mocks.createBeneficiary.mockResolvedValue({ ok: true, value: beneficiaryFixture })
  mocks.consumeStepUpEvidence.mockResolvedValue({ ok: true, payload: {} })
  mocks.connectMongo.mockResolvedValue({} as never)
  mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValue({
    ok: true,
    value: createSuccessPayload,
    statusCode: 201,
  })
})

describe("settlement beneficiary prerequisite POST", () => {
  it("invokes the browser mutation guard first with exact action and policies", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: new Response(null, { status: 403 }),
    })
    const handler = createHandler()
    const response = await handler(postRequest())

    expect(response.status).toBe(403)
    expect(mocks.guard).toHaveBeenCalledOnce()
    expect(mocks.guard).toHaveBeenCalledWith(
      expect.any(Request),
      expect.objectContaining({
        actionId: SETTLEMENT_BENEFICIARY_CREATE_ACTION,
        additionalRateLimitPolicies: SETTLEMENT_BENEFICIARY_WRITE_POLICIES,
        jsonLimits: SETTLEMENT_BENEFICIARY_POST_JSON_LIMITS,
      }),
      { auth: {} as never },
      undefined
    )
    expect(mocks.evaluatePhoneReadiness).not.toHaveBeenCalled()
    expect(mocks.claim).not.toHaveBeenCalled()
  })

  it("short-circuits on missing idempotency key before phone or IBAN work", async () => {
    const handler = createHandler()
    const response = await handler(
      postRequest(settlementBody, { "content-type": "application/json" })
    )

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REQUIRED" },
    })
    expect(mocks.evaluatePhoneReadiness).not.toHaveBeenCalled()
    expect(mocks.claim).not.toHaveBeenCalled()
  })

  it("short-circuits on malformed idempotency key", async () => {
    const handler = createHandler()
    const response = await handler(
      postRequest(settlementBody, {
        "content-type": "application/json",
        "Idempotency-Key": "bad key",
      })
    )

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_INVALID" },
    })
    expect(mocks.claim).not.toHaveBeenCalled()
  })

  it("rejects invalid request schema and forbidden owner override fields", async () => {
    const handler = createHandler()
    const response = await handler(
      postRequest({
        ...settlementBody,
        userId: "00000000-0000-4000-8000-000000000999",
      })
    )

    expect(response.status).toBe(422)
    expect(mocks.evaluatePhoneReadiness).not.toHaveBeenCalled()
  })

  it("requires step-up evidence from the dedicated cookie", async () => {
    mocks.cookieReader.mockResolvedValueOnce({ ok: false, reason: "missing" })
    const handler = createHandler()
    const response = await handler(postRequest())

    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "STEP_UP_REQUIRED" },
    })
    expect(mocks.evaluatePhoneReadiness).not.toHaveBeenCalled()
  })

  it.each(["malformed", "duplicate"] as const)(
    "clears %s cookie evidence and denies without consuming",
    async (reason) => {
      mocks.cookieReader.mockResolvedValueOnce({ ok: false, reason })
      const handler = createHandler()
      const response = await handler(postRequest())

      expect(response.status).toBe(403)
      const cleared = response.headers.get("set-cookie") ?? ""
      expect(cleared).toContain(STEP_UP_EVIDENCE_COOKIE_NAME)
      expect(cleared).toContain(`Path=${STEP_UP_EVIDENCE_COOKIE_PATH}`)
      expect(mocks.consumeStepUpEvidence).not.toHaveBeenCalled()
    }
  )

  it("fails closed when the dedicated cookie reader is unavailable or throws", async () => {
    const handler = createHandler()

    mocks.cookieReader.mockResolvedValueOnce({
      ok: false,
      reason: "unavailable",
    })
    const unavailable = await handler(postRequest())
    expect(unavailable.status).toBe(503)
    await expect(unavailable.json()).resolves.toMatchObject({
      error: { code: "DEPENDENCY_UNAVAILABLE" },
    })

    mocks.cookieReader.mockRejectedValueOnce(new Error("cookie-store-secret"))
    const rejected = await handler(postRequest())
    expect(rejected.status).toBe(503)
    const text = await rejected.text()
    expect(text).toContain("DEPENDENCY_UNAVAILABLE")
    expect(text).not.toContain("cookie-store-secret")
    expect(mocks.stepUpAuthorityLoader).not.toHaveBeenCalled()
    expect(mocks.evaluatePhoneReadiness).not.toHaveBeenCalled()
  })

  it("denies wrong-user evidence without consumption", async () => {
    mocks.cookieReader.mockResolvedValueOnce({
      ok: true,
      token: issueEvidenceToken({
        userId: "00000000-0000-4000-8000-000000000999",
      }),
    })
    const handler = createHandler()
    const response = await handler(postRequest())

    expect(response.status).toBe(403)
    expect(mocks.consumeStepUpEvidence).not.toHaveBeenCalled()
  })

  it("denies expired evidence without consumption", async () => {
    mocks.cookieReader.mockResolvedValueOnce({
      ok: true,
      token: issueEvidenceToken({
        now: new Date(NOW.getTime() - 6 * 60 * 1000),
        authTime: new Date(NOW.getTime() - 6 * 60 * 1000),
      }),
    })
    const handler = createHandler()
    const response = await handler(postRequest())

    expect(response.status).toBe(403)
    expect(mocks.consumeStepUpEvidence).not.toHaveBeenCalled()
  })

  it.each([
    ["identity link", { identityLinkId: "other-link" }],
    ["durable web session", { webSessionId: "other-session" }],
    ["security version", { securityVersion: 2 }],
  ])("binds evidence to the authenticated %s", async (_label, overrides) => {
    mocks.cookieReader.mockResolvedValueOnce({
      ok: true,
      token: issueEvidenceToken(overrides),
    })

    const response = await createHandler()(postRequest())

    expect(response.status).toBe(403)
    expect(mocks.evaluatePhoneReadiness).not.toHaveBeenCalled()
    expect(mocks.consumeStepUpEvidence).not.toHaveBeenCalled()
  })

  it("fails closed when step-up authority loading is unavailable or throws", async () => {
    const handler = createHandler()

    mocks.stepUpAuthorityLoader.mockResolvedValueOnce({
      available: false,
      reason: "unavailable",
    })
    const unavailable = await handler(postRequest())
    expect(unavailable.status).toBe(503)

    mocks.stepUpAuthorityLoader.mockRejectedValueOnce(
      new Error("step-up-authority-secret")
    )
    const rejected = await handler(postRequest())
    expect(rejected.status).toBe(503)
    const text = await rejected.text()
    expect(text).toContain("DEPENDENCY_UNAVAILABLE")
    expect(text).not.toContain("step-up-authority-secret")
    expect(mocks.evaluatePhoneReadiness).not.toHaveBeenCalled()
    expect(mocks.consumeStepUpEvidence).not.toHaveBeenCalled()
  })

  it("maps missing phone readiness to PHONE_VERIFICATION_REQUIRED", async () => {
    mocks.evaluatePhoneReadiness.mockResolvedValueOnce({
      ready: false,
      reason: "NOT_VERIFIED",
    })
    const handler = createHandler()
    const response = await handler(postRequest())

    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "PHONE_VERIFICATION_REQUIRED" },
    })
    expect(mocks.consumeStepUpEvidence).not.toHaveBeenCalled()
  })

  it("fails closed when phone authority is unavailable", async () => {
    mocks.evaluatePhoneReadiness.mockResolvedValueOnce({
      ready: false,
      reason: "DEPENDENCY_UNAVAILABLE",
    })
    const handler = createHandler()
    const response = await handler(postRequest())

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "DEPENDENCY_UNAVAILABLE" },
    })
  })

  it("sanitizes an unexpected phone-readiness failure", async () => {
    mocks.evaluatePhoneReadiness.mockRejectedValueOnce(
      new Error("phone-readiness-secret")
    )
    const response = await createHandler()(postRequest())

    expect(response.status).toBe(503)
    const text = await response.text()
    expect(text).toContain("DEPENDENCY_UNAVAILABLE")
    expect(text).not.toContain("phone-readiness-secret")
    expect(mocks.consumeStepUpEvidence).not.toHaveBeenCalled()
  })

  it("rejects invalid Saudi IBAN without persistence", async () => {
    const handler = createHandler()
    const response = await handler(
      postRequest({ ...settlementBody, iban: "GB82WEST12345698765432" })
    )

    expect(response.status).toBe(422)
    expect(mocks.createBeneficiary).not.toHaveBeenCalled()
    const text = await response.text()
    expect(text).not.toContain("GB82WEST12345698765432")
  })

  it("hands off to application and returns 201 when every prerequisite passes", async () => {
    const handler = createHandler()
    const response = await handler(postRequest())

    expect(response.status).toBe(201)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    await expect(response.json()).resolves.toMatchObject({
      data: createSuccessPayload,
      meta: { apiVersion: "v1", requestId: REQUEST_ID },
    })
    expect(mocks.createBeneficiary).not.toHaveBeenCalled()
    expect(mocks.claim).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
    expect(mocks.consumeStepUpEvidence).not.toHaveBeenCalled()
    expect(mocks.executeCreateInitialSettlementBeneficiary).toHaveBeenCalledOnce()
    expect(mocks.connectMongo).toHaveBeenCalledOnce()
    expect(mocks.evaluatePhoneReadiness).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: USER_ID,
        securityVersion: 1,
      }),
      { ownerUserId: USER_ID, now: NOW },
      {
        evidenceRepository:
          authenticatedContext().repositories.phoneVerificationEvidence,
      }
    )
    expect(mocks.verifyStepUpEvidence).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(String),
      {
        userId: USER_ID.toString(),
        identityLinkId: IDENTITY_LINK_ID,
        webSessionId: WEB_SESSION_ID,
        actionFamily: "settlement_beneficiary_write",
        securityVersion: 1,
      },
      NOW
    )
  })

  it("does not echo raw IBAN, phone, or evidence in responses", async () => {
    const token = issueEvidenceToken()
    mocks.cookieReader.mockResolvedValueOnce({ ok: true, token })
    const handler = createHandler()
    const response = await handler(postRequest())
    const text = await response.text()

    expect(text).not.toContain(settlementBody.iban)
    expect(text).not.toContain(token)
  })
})

describe("settlement beneficiary GET regression", () => {
  it("preserves authentication failure mapping without a beneficiary lookup", async () => {
    mocks.getAuthenticatedAccountApiContext.mockResolvedValueOnce({
      ok: false,
      requestId: REQUEST_ID,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
    })

    const response = await settlementGet()

    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "AUTHENTICATION_REQUIRED" },
    })
    expect(mocks.findActiveByOwner).not.toHaveBeenCalled()
  })

  it("preserves active beneficiary projection", async () => {
    const response = await settlementGet()
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload).toMatchObject({
      data: {
        beneficiaryId: beneficiaryFixture._id,
        ibanLastFour: beneficiaryFixture.ibanLastFour,
        bankDisplayName: beneficiaryFixture.bankDisplayName,
        beneficiaryName: beneficiaryFixture.beneficiaryName,
        verificationStatus: beneficiaryFixture.status,
        version: beneficiaryFixture.version,
      },
    })
    const serialized = JSON.stringify(payload)
    expect(serialized).not.toContain(beneficiaryFixture.ibanEnvelope.ciphertext)
    expect(serialized).not.toContain(beneficiaryFixture.ibanFingerprint)
    expect(mocks.findActiveByOwner).toHaveBeenCalledWith(
      expect.any(Object),
      { ownerUserId: USER_ID }
    )
  })

  it("preserves 404 when no active beneficiary exists", async () => {
    mocks.findActiveByOwner.mockResolvedValueOnce({ ok: true, value: null })
    const response = await settlementGet()
    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "RESOURCE_NOT_FOUND" },
    })
  })

  it.each(["rejection", "failed result"])(
    "preserves sanitized dependency handling for beneficiary lookup %s",
    async (mode) => {
      if (mode === "rejection") {
        mocks.findActiveByOwner.mockRejectedValueOnce(
          new Error("beneficiary-read-secret")
        )
      } else {
        mocks.findActiveByOwner.mockResolvedValueOnce({
          ok: false,
          code: "UNAVAILABLE",
        })
      }

      const response = await settlementGet()
      expect(response.status).toBe(503)
      const text = await response.text()
      expect(text).toContain("DEPENDENCY_UNAVAILABLE")
      expect(text).not.toContain("beneficiary-read-secret")
    }
  )
})
