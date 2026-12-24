import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  connectMongo: vi.fn(),
  bindTransaction: vi.fn(),
  accept: vi.fn(),
  createAuditEventId: vi.fn(),
  createActivationAuditEventId: vi.fn(),
  getAuth: vi.fn(),
  contextFailure: vi.fn(),
  dependencyUnavailable: vi.fn(),
  internalError: vi.fn(),
  findCurrent: vi.fn(),
  findByOwner: vi.fn(),
  findExact: vi.fn(),
  findByAcceptanceId: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  markRetryable: vi.fn(),
  markTerminal: vi.fn(),
  markUncertain: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

vi.mock("@/lib/db/repositories/service-gig.repository", () => ({
  ServiceGigRepository: vi.fn().mockImplementation(() => ({})),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuth,
  accountApiContextFailureResponse: mocks.contextFailure,
  accountApiDependencyUnavailableResponse: mocks.dependencyUnavailable,
  accountApiInternalErrorResponse: mocks.internalError,
}))

vi.mock("@/lib/providers/agreement/application", () => ({
  PROVIDER_AGREEMENT_ACCEPT_OPERATION: "provider.agreement.accept",
  bindProviderAgreementTransactionRunner: mocks.bindTransaction,
  acceptCurrentProviderAgreement: mocks.accept,
  createProviderAgreementAcceptanceAuditEventId: mocks.createAuditEventId,
  createProviderActivationAuditEventId: mocks.createActivationAuditEventId,
}))

import { POST as acceptPost } from "@/app/api/v1/providers/agreement/accept/route"
import { GET as agreementGet } from "@/app/api/v1/providers/agreement/route"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  hashProviderAgreementContent,
  PROVIDER_AGREEMENT_KEY,
} from "@/lib/domain/providers/provider-agreement"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const PROFILE_ID = "10000000-0000-4000-8000-000000000777"
const ACCEPTANCE_ID = "30000000-0000-4000-8000-000000000777"
const REQUEST_ID = "p2-agreement-request"
const FIXTURE_DATE = new Date("2026-08-01T09:00:00.000Z")
const CONTENT_BY_LOCALE = Object.freeze({
  en: "owner-approved fixture agreement",
  ar: "اتفاقية اختبار معتمدة من المالك",
})
const CONTENT_HASH = hashProviderAgreementContent(CONTENT_BY_LOCALE)

const currentVersion = Object.freeze({
  _id: "agreement-v1",
  agreementKey: PROVIDER_AGREEMENT_KEY,
  version: "v1",
  publicationState: "PUBLISHED" as const,
  effectiveAt: FIXTURE_DATE,
  contentByLocale: CONTENT_BY_LOCALE,
  contentHash: CONTENT_HASH,
  createdAt: FIXTURE_DATE,
})

const acceptance = Object.freeze({
  _id: ACCEPTANCE_ID,
  schemaVersion: 1 as const,
  acceptanceId: ACCEPTANCE_ID,
  ownerUserId: OWNER,
  providerCandidateId: PROFILE_ID,
  agreementKey: PROVIDER_AGREEMENT_KEY,
  agreementVersion: "v1",
  agreementContentHash: CONTENT_HASH,
  acceptedAt: FIXTURE_DATE,
  localePresented: "en" as const,
  requestId: REQUEST_ID,
  correlationId: "p2-agreement-correlation",
  networkDigest: "a".repeat(64),
  createdAt: FIXTURE_DATE,
})

function authContext() {
  return {
    config: {
      idempotency: { fingerprintKey: "p2-test-fingerprint-key" },
      mongodb: { dbName: "jnbk_v2_dev" },
    },
    repositories: {
      providerAgreementVersions: { findCurrent: mocks.findCurrent },
      providerAgreementAcceptances: {
        findExact: mocks.findExact,
        findByAcceptanceId: mocks.findByAcceptanceId,
      },
      providerProfiles: { findByOwner: mocks.findByOwner },
      providerRestrictions: {},
      users: {},
      capabilityGrants: {},
      providerAgreementAudit: {},
      providerOnboardingAudit: {},
      unsafeCommandIdempotency: {
        claim: mocks.claim,
        complete: mocks.complete,
        markRetryable: mocks.markRetryable,
        markTerminal: mocks.markTerminal,
        markUncertain: mocks.markUncertain,
      },
    },
    repositoryContext: {
      requestId: REQUEST_ID,
      correlationId: "p2-agreement-correlation",
      actorUserId: OWNER,
      securityVersion: 4,
    },
    principal: {
      userId: OWNER,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: "identity-link",
      authenticatedAt: FIXTURE_DATE,
    },
  }
}

function request(
  body: unknown = { version: "v1", contentHash: CONTENT_HASH },
  options: Readonly<{ includeIdempotencyKey?: boolean }> = {}
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }
  if (options.includeIdempotencyKey !== false) {
    headers["Idempotency-Key"] = "p2-agreement-key-0001"
  }
  return new Request(
    "http://localhost:3000/api/v1/providers/agreement/accept",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }
  )
}

function requestDigest() {
  return digestCanonicalRequest({
    actorUserId: OWNER,
    operation: "provider.agreement.accept",
    agreementKey: PROVIDER_AGREEMENT_KEY,
    version: "v1",
    contentHash: CONTENT_HASH,
  })
}

function record(
  overrides: Partial<{
    state:
      | "IN_PROGRESS"
      | "COMPLETED"
      | "FAILED_RETRYABLE"
      | "FAILED_TERMINAL"
      | "UNCERTAIN_RECONCILIATION_REQUIRED"
    resourceId: string
    requestDigest: string
  }> = {}
) {
  return {
    _id: "idempotency-record",
    actorUserId: OWNER,
    operation: "provider.agreement.accept",
    keyFingerprint: "fingerprint",
    requestDigest: requestDigest(),
    resourceId: ACCEPTANCE_ID,
    state: "IN_PROGRESS" as const,
    statusCode: null,
    resourceVersion: null,
    version: 1,
    ...overrides,
  }
}

function guardSuccess(
  body: unknown = { version: "v1", contentHash: CONTENT_HASH }
) {
  return {
    ok: true as const,
    auth: authContext(),
    body,
    metadata: { networkDigest: "b".repeat(64) },
  }
}

function apiError(code: string, status: number, requestId = REQUEST_ID) {
  return Response.json(
    { error: { code, message: code, requestId } },
    { status }
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.guard.mockResolvedValue(guardSuccess())
  mocks.connectMongo.mockResolvedValue({
    db: vi.fn(() => ({})),
  })
  mocks.bindTransaction.mockReturnValue(vi.fn())
  mocks.createAuditEventId.mockReturnValue(
    "40000000-0000-4000-8000-000000000777"
  )
  mocks.createActivationAuditEventId.mockReturnValue(
    "50000000-0000-4000-8000-000000000777"
  )
  mocks.findCurrent.mockResolvedValue({ ok: true, value: currentVersion })
  mocks.findByOwner.mockResolvedValue({
    ok: true,
    value: { _id: PROFILE_ID, userId: OWNER },
  })
  mocks.findExact.mockResolvedValue({ ok: true, value: acceptance })
  mocks.findByAcceptanceId.mockResolvedValue({ ok: true, value: acceptance })
  mocks.claim.mockImplementation((_ctx, input) =>
    Promise.resolve({
      ok: true,
      value: { claimed: true, record: { ...record(), ...input } },
    })
  )
  mocks.complete.mockResolvedValue({ ok: true, value: {} })
  mocks.markRetryable.mockResolvedValue({ ok: true, value: {} })
  mocks.markTerminal.mockResolvedValue({ ok: true, value: {} })
  mocks.markUncertain.mockResolvedValue({ ok: true, value: {} })
  mocks.accept.mockResolvedValue({
    ok: true,
    value: {
      agreementKey: PROVIDER_AGREEMENT_KEY,
      version: "v1",
      contentHash: CONTENT_HASH,
      acceptedAt: FIXTURE_DATE,
      alreadyAccepted: false,
    },
  })
  mocks.getAuth.mockResolvedValue({ ok: true, ...authContext() })
  mocks.contextFailure.mockImplementation(() =>
    apiError("AUTHENTICATION_REQUIRED", 401)
  )
  mocks.dependencyUnavailable.mockImplementation(() =>
    apiError("DEPENDENCY_UNAVAILABLE", 503)
  )
  mocks.internalError.mockImplementation(() => apiError("INTERNAL_ERROR", 500))
})

describe("GET /api/v1/providers/agreement", () => {
  it("rejects unauthenticated access", async () => {
    mocks.getAuth.mockResolvedValueOnce({ ok: false })

    const response = await agreementGet()

    expect(response.status).toBe(401)
    expect(await response.text()).toContain("AUTHENTICATION_REQUIRED")
    expect(mocks.findByOwner).not.toHaveBeenCalled()
  })

  it("rejects disabled accounts before reading agreement state", async () => {
    const auth = authContext()
    mocks.getAuth.mockResolvedValueOnce({
      ok: true,
      ...auth,
      principal: { ...auth.principal, accountState: "disabled" as const },
    })

    const response = await agreementGet()

    expect(response.status).toBe(403)
    expect(await response.text()).toContain("ACCOUNT_STATE_DENIED")
    expect(mocks.findByOwner).not.toHaveBeenCalled()
  })

  it("projects current readiness without internal identifiers or network evidence", async () => {
    const response = await agreementGet()
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual({
      agreementKey: PROVIDER_AGREEMENT_KEY,
      readiness: "CURRENT_ACCEPTED",
      current: {
        version: "v1",
        effectiveAt: FIXTURE_DATE.toISOString(),
        contentHash: CONTENT_HASH,
        contentByLocale: CONTENT_BY_LOCALE,
      },
      currentVersion: "v1",
      contentHash: CONTENT_HASH,
      acceptedCurrent: true,
      acceptedAt: FIXTURE_DATE.toISOString(),
    })
    expect(JSON.stringify(payload)).not.toContain(PROFILE_ID)
    expect(JSON.stringify(payload)).not.toContain("networkDigest")
  })

  it("reports no-current readiness when no owner-approved version is registered", async () => {
    mocks.findCurrent.mockResolvedValueOnce({ ok: true, value: null })

    const response = await agreementGet()
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toMatchObject({
      readiness: "NO_CURRENT_AGREEMENT",
      current: null,
      currentVersion: null,
      acceptedCurrent: false,
    })
    expect(mocks.findExact).not.toHaveBeenCalled()
  })
})

describe("POST /api/v1/providers/agreement/accept", () => {
  it("rejects unauthenticated mutation before claiming idempotency", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: apiError("AUTHENTICATION_REQUIRED", 401),
    })

    const response = await acceptPost(request())

    expect(response.status).toBe(401)
    expect(mocks.claim).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("delegates browser mutation security before claiming idempotency", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: apiError("ORIGIN_DENIED", 403),
    })

    const response = await acceptPost(request())

    expect(response.status).toBe(403)
    expect(mocks.claim).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("rejects strict-schema extras before idempotency", async () => {
    mocks.guard.mockResolvedValueOnce(
      guardSuccess({
        version: "v1",
        contentHash: CONTENT_HASH,
        providerCandidateId: "another-provider",
      })
    )

    const response = await acceptPost(
      request({
        version: "v1",
        contentHash: CONTENT_HASH,
        providerCandidateId: "another-provider",
      })
    )

    expect(response.status).toBe(422)
    expect(await response.text()).toContain("VALIDATION_FAILED")
    expect(mocks.claim).not.toHaveBeenCalled()
  })

  it("requires an idempotency key", async () => {
    const response = await acceptPost(
      request(
        { version: "v1", contentHash: CONTENT_HASH },
        { includeIdempotencyKey: false }
      )
    )

    expect(response.status).toBe(400)
    expect(await response.text()).toContain("IDEMPOTENCY_KEY_REQUIRED")
    expect(mocks.claim).not.toHaveBeenCalled()
  })

  it("fails closed for a stale current-version binding and terminally resolves the claim", async () => {
    mocks.findCurrent.mockResolvedValueOnce({
      ok: true,
      value: { ...currentVersion, version: "v2" },
    })

    const response = await acceptPost(request())

    expect(response.status).toBe(409)
    expect(await response.text()).toContain("PROVIDER_AGREEMENT_VERSION_STALE")
    expect(mocks.markTerminal).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: REQUEST_ID }),
      "idempotency-record",
      1
    )
    expect(mocks.accept).not.toHaveBeenCalled()
  })

  it("fails closed for a hash-mismatched current-version binding", async () => {
    mocks.guard.mockResolvedValueOnce(
      guardSuccess({ version: "v1", contentHash: "f".repeat(64) })
    )

    const response = await acceptPost(
      request({ version: "v1", contentHash: "f".repeat(64) })
    )

    expect(response.status).toBe(409)
    expect(await response.text()).toContain("PROVIDER_AGREEMENT_VERSION_STALE")
    expect(mocks.markTerminal).toHaveBeenCalled()
    expect(mocks.accept).not.toHaveBeenCalled()
  })

  it("fails closed when no current owner-approved version exists", async () => {
    mocks.findCurrent.mockResolvedValueOnce({ ok: true, value: null })

    const response = await acceptPost(request())

    expect(response.status).toBe(503)
    expect(await response.text()).toContain("PROVIDER_AGREEMENT_NOT_AVAILABLE")
    expect(mocks.markTerminal).toHaveBeenCalled()
    expect(mocks.accept).not.toHaveBeenCalled()
  })

  it("derives the candidate in the application and completes a new acceptance", async () => {
    const response = await acceptPost(request())
    const payload = await response.json()

    expect(response.status).toBe(201)
    expect(payload.data).toMatchObject({
      agreementKey: PROVIDER_AGREEMENT_KEY,
      version: "v1",
      contentHash: CONTENT_HASH,
      alreadyAccepted: false,
      replayed: false,
    })
    expect(mocks.accept).toHaveBeenCalledWith(
      expect.objectContaining({
        principal: expect.objectContaining({ userId: OWNER }),
      }),
      expect.objectContaining({
        version: "v1",
        contentHash: CONTENT_HASH,
        acceptanceId: expect.any(String),
        auditEventId: expect.any(String),
        activationAuditEventId: expect.any(String),
      }),
      expect.objectContaining({
        users: {},
        providerProfiles: { findByOwner: mocks.findByOwner },
        providerRestrictions: {},
        providerFirstPrivateGig: expect.any(Object),
        capabilityGrants: {},
        versions: { findCurrent: mocks.findCurrent },
        acceptances: {
          findExact: mocks.findExact,
          findByAcceptanceId: mocks.findByAcceptanceId,
        },
        audit: {},
        onboardingAudit: {},
      })
    )
    expect(mocks.bindTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ db: expect.any(Function) })
    )
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: REQUEST_ID }),
      "idempotency-record",
      1,
      1,
      201
    )
  })

  it("replays completed evidence without reopening the transaction", async () => {
    mocks.claim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: record({ state: "COMPLETED" }),
      },
    })

    const response = await acceptPost(request())
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toMatchObject({
      alreadyAccepted: true,
      replayed: true,
      version: "v1",
    })
    expect(mocks.accept).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })

  it("returns an already-accepted success for a duplicate current acceptance", async () => {
    mocks.accept.mockResolvedValueOnce({
      ok: true,
      value: {
        agreementKey: PROVIDER_AGREEMENT_KEY,
        version: "v1",
        contentHash: CONTENT_HASH,
        acceptedAt: FIXTURE_DATE,
        alreadyAccepted: true,
      },
    })

    const response = await acceptPost(request())
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toMatchObject({
      alreadyAccepted: true,
      replayed: false,
    })
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: REQUEST_ID }),
      "idempotency-record",
      1,
      1,
      200
    )
  })

  it("rejects a different payload under the same idempotency key", async () => {
    mocks.claim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: record({ requestDigest: "different-request-digest" }),
      },
    })

    const response = await acceptPost(request())

    expect(response.status).toBe(409)
    expect(await response.text()).toContain(
      "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
    )
    expect(mocks.accept).not.toHaveBeenCalled()
  })

  it("does not retry a terminal idempotency claim", async () => {
    mocks.claim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: record({ state: "FAILED_TERMINAL" }),
      },
    })

    const response = await acceptPost(request())

    expect(response.status).toBe(409)
    expect(await response.text()).toContain("RESOURCE_STATE_INVALID")
    expect(mocks.accept).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("maps dependency failure to retryable idempotency and never claims success", async () => {
    mocks.accept.mockResolvedValueOnce({
      ok: false,
      code: "DEPENDENCY_UNAVAILABLE",
    })

    const response = await acceptPost(request())

    expect(response.status).toBe(503)
    expect(await response.text()).toContain("DEPENDENCY_UNAVAILABLE")
    expect(mocks.markRetryable).toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })
})
