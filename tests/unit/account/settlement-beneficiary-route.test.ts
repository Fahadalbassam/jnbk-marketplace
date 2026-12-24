import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  getAuthenticatedAccountApiContext: vi.fn(),
  accountApiContextFailureResponse: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  evaluatePhoneReadiness: vi.fn(),
  stepUpAuthorityLoader: vi.fn(),
  cookieReader: vi.fn(),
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

vi.mock(
  "@/lib/account/settlement-beneficiary/application",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/account/settlement-beneficiary/application")
      >()
    return {
      ...actual,
      executeCreateInitialSettlementBeneficiary:
        mocks.executeCreateInitialSettlementBeneficiary,
    }
  }
)

import {
  createSettlementBeneficiaryPostHandler,
  SETTLEMENT_BENEFICIARY_CREATE_ACTION,
} from "@/lib/api/v1/account-settlement-beneficiary-route"
import { createStepUpAuthority } from "@/lib/security/step-up/application"
import { issueStepUpEvidenceToken } from "@/lib/security/step-up/evidence"
import {
  STEP_UP_EVIDENCE_COOKIE_NAME,
  STEP_UP_EVIDENCE_COOKIE_PATH,
} from "@/lib/security/step-up/evidence-cookie"
import { generateSyntheticSaudiIban } from "@/lib/finance/iban"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { StepUpReplayDocument } from "@/lib/db/repositories/step-up-replay-document"
import type { Collection, Db } from "mongodb"

const REQUEST_ID = "req-settlement-route"
const USER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const IDENTITY_LINK_ID = "identity-link-id"
const WEB_SESSION_ID = "web-session-id"
const STEP_UP_SECRET = "s".repeat(32)
const NOW = new Date("2026-08-27T12:00:00.000Z")

const settlementBody = Object.freeze({
  iban: generateSyntheticSaudiIban("settlement-route", "80"),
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

function authenticatedContext() {
  return {
    ok: true as const,
    config: {
      mongodb: { dbName: "jnbk_v2_test" },
      idempotency: { fingerprintKey: "idem-key-material-32-chars-minimum!!" },
    },
    repositories: {
      settlementBeneficiaries: {},
      phoneVerificationEvidence: {},
      unsafeCommandIdempotency: {},
      accountSecurityEvents: {},
      settlementBeneficiaryNotifications: {},
    },
    repositoryContext: {
      requestId: REQUEST_ID,
      correlationId: "corr-settlement-route",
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

function issueEvidenceToken() {
  return issueStepUpEvidenceToken(STEP_UP_SECRET, {
    bindings: {
      userId: USER_ID.toString(),
      identityLinkId: IDENTITY_LINK_ID,
      webSessionId: WEB_SESSION_ID,
      actionFamily: "settlement_beneficiary_write",
      securityVersion: 1,
    },
    authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1",
    authenticationMethods: ["pwd"],
    authTime: NOW,
    now: NOW,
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
  mocks.guard.mockImplementation(async (request: Request) =>
    guardedSuccess(await request.json())
  )
  mocks.getAuthenticatedAccountApiContext.mockResolvedValue(
    authenticatedContext()
  )
  mocks.accountApiDependencyUnavailableResponse.mockImplementation(
    (requestId: string) =>
      Response.json(
        { error: { code: "DEPENDENCY_UNAVAILABLE", requestId } },
        { status: 503 }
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
  mocks.connectMongo.mockResolvedValue({} as never)
  mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValue({
    ok: true,
    value: createSuccessPayload,
    statusCode: 201,
  })
})

describe("settlement beneficiary A2 POST handoff", () => {
  it("returns 201 with the safe create DTO and clears evidence on success", async () => {
    const response = await createHandler()(postRequest())

    expect(response.status).toBe(201)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    await expect(response.json()).resolves.toMatchObject({
      data: createSuccessPayload,
      meta: { apiVersion: "v1", requestId: REQUEST_ID },
    })
    const cleared = response.headers.get("set-cookie") ?? ""
    expect(cleared).toContain(STEP_UP_EVIDENCE_COOKIE_NAME)
    expect(cleared).toContain(`Path=${STEP_UP_EVIDENCE_COOKIE_PATH}`)
    expect(
      mocks.executeCreateInitialSettlementBeneficiary
    ).toHaveBeenCalledOnce()
  })

  it("maps application failures to stable API errors", async () => {
    const handler = createHandler()

    mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValueOnce({
      ok: false,
      code: "BENEFICIARY_ALREADY_EXISTS",
    })
    const exists = await handler(postRequest())
    expect(exists.status).toBe(409)
    await expect(exists.json()).resolves.toMatchObject({
      error: { code: "BENEFICIARY_ALREADY_EXISTS" },
    })

    mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValueOnce({
      ok: false,
      code: "IDEMPOTENCY_OPERATION_IN_PROGRESS",
      retryAfterSeconds: 30,
    })
    const inProgress = await handler(postRequest())
    expect(inProgress.status).toBe(409)
    expect(inProgress.headers.get("Retry-After")).toBe("30")
    await expect(inProgress.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_OPERATION_IN_PROGRESS" },
    })

    mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValueOnce({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
    })
    const uncertain = await handler(postRequest())
    expect(uncertain.status).toBe(409)
    await expect(uncertain.json()).resolves.toMatchObject({
      error: { code: "WRITE_OUTCOME_UNCERTAIN" },
    })

    mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValueOnce({
      ok: false,
      code: "DEPENDENCY_UNAVAILABLE",
    })
    const unavailable = await handler(postRequest())
    expect(unavailable.status).toBe(503)
    await expect(unavailable.json()).resolves.toMatchObject({
      error: { code: "DEPENDENCY_UNAVAILABLE" },
    })
  })

  it("clears step-up evidence when application reports STEP_UP_REQUIRED", async () => {
    mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValueOnce({
      ok: false,
      code: "STEP_UP_REQUIRED",
    })
    const response = await createHandler()(postRequest())

    expect(response.status).toBe(403)
    const cleared = response.headers.get("set-cookie") ?? ""
    expect(cleared).toContain(STEP_UP_EVIDENCE_COOKIE_NAME)
  })

  it("retains step-up evidence for unrelated internal validation failures", async () => {
    mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL_ERROR",
    })

    const response = await createHandler()(postRequest())

    expect(response.status).toBe(500)
    expect(response.headers.get("set-cookie")).toBeNull()
  })

  it("retains step-up evidence when the replay dependency is unavailable", async () => {
    mocks.executeCreateInitialSettlementBeneficiary.mockResolvedValueOnce({
      ok: false,
      code: "DEPENDENCY_UNAVAILABLE",
    })

    const response = await createHandler()(postRequest())

    expect(response.status).toBe(503)
    expect(response.headers.get("set-cookie")).toBeNull()
  })

  it("preserves prerequisite short-circuit order before application handoff", async () => {
    mocks.evaluatePhoneReadiness.mockResolvedValueOnce({
      ready: false,
      reason: "NOT_VERIFIED",
    })
    const response = await createHandler()(postRequest())

    expect(response.status).toBe(403)
    expect(
      mocks.executeCreateInitialSettlementBeneficiary
    ).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("fails closed before claim when the authoritative locale is unsupported", async () => {
    const auth = authenticatedContext()
    mocks.guard.mockResolvedValueOnce({
      ...guardedSuccess(),
      auth: {
        ...auth,
        principal: { ...auth.principal, locale: "../../hostile-template" },
      },
    })

    const response = await createHandler()(postRequest())

    expect(response.status).toBe(503)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(
      mocks.executeCreateInitialSettlementBeneficiary
    ).not.toHaveBeenCalled()
  })

  it("rejects missing owner attestation and unknown fields before application", async () => {
    const handler = createHandler()

    const missingAttestation = await handler(
      postRequest({
        iban: settlementBody.iban,
        beneficiaryName: settlementBody.beneficiaryName,
      })
    )
    expect(missingAttestation.status).toBe(422)
    expect(
      mocks.executeCreateInitialSettlementBeneficiary
    ).not.toHaveBeenCalled()

    const callerBic = await handler(
      postRequest({
        ...settlementBody,
        bic: "RIBLSARI",
      })
    )
    expect(callerBic.status).toBe(422)
    expect(
      mocks.executeCreateInitialSettlementBeneficiary
    ).not.toHaveBeenCalled()
  })

  it("does not echo raw IBAN or evidence in success bodies", async () => {
    const token = issueEvidenceToken()
    const response = await createHandler()(postRequest())
    const text = await response.text()

    expect(text).not.toContain(settlementBody.iban)
    expect(text).not.toContain(token)
  })
})
