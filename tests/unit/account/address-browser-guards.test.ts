import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  runBrowserCookieMutationGuard: vi.fn(),
  getAuthenticatedAccountApiContext: vi.fn(),
  accountApiContextFailureResponse: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  accountApiInternalErrorResponse: vi.fn(),
  listByOwnerAndPurpose: vi.fn(),
  findByOwnerAndId: vi.fn(),
  createAddress: vi.fn(),
  updateByOwner: vi.fn(),
  softDeleteByOwner: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  markRetryable: vi.fn(),
  markTerminal: vi.fn(),
  markUncertain: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.runBrowserCookieMutationGuard,
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse: mocks.accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse:
    mocks.accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse: mocks.accountApiInternalErrorResponse,
}))

import {
  DELETE as addressDelete,
  GET as addressGet,
  PATCH as addressPatch,
} from "@/app/api/v1/account/addresses/[addressId]/route"
import {
  GET as addressesGet,
  POST as addressesPost,
} from "@/app/api/v1/account/addresses/route"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"

const requestId = "request-address-guard"
const principalUserId = "00000000-0000-4000-8000-000000000777"
const fixtureDate = new Date("2026-08-12T08:00:00.000Z")
const detailContext = {
  params: Promise.resolve({ addressId: "address-id" }),
}

const addressBody = {
  purpose: "buyer_destination" as const,
  label: "Home",
  recipientName: "Guarded User",
  phone: "+966500000000",
  line1: "Guarded street",
  district: "Guarded district",
  city: "Riyadh",
}

const patchBody = {
  label: "Guarded Home",
  expectedVersion: 7,
}

const addressFixture = {
  _id: "address-id",
  ownerUserId: principalUserId,
  ...addressBody,
  line2: null,
  postalCode: null,
  country: "SA",
  isDefault: false,
  state: "active",
  createdAt: fixtureDate,
  updatedAt: fixtureDate,
  version: 7,
}

function authenticatedContext() {
  return {
    ok: true as const,
    config: { idempotency: { fingerprintKey: "address-guard-fingerprint-key" } },
    repositories: {
      users: {},
      identityLinks: {},
      profiles: {},
      notificationPreferences: {},
      settlementBeneficiaries: {},
      authCallbackIdempotency: {},
      addresses: {
        listByOwnerAndPurpose: mocks.listByOwnerAndPurpose,
        findByOwnerAndId: mocks.findByOwnerAndId,
        createAddress: mocks.createAddress,
        updateByOwner: mocks.updateByOwner,
        softDeleteByOwner: mocks.softDeleteByOwner,
      },
      unsafeCommandIdempotency: {
        claim: mocks.claim,
        complete: mocks.complete,
        markRetryable: mocks.markRetryable,
        markTerminal: mocks.markTerminal,
        markUncertain: mocks.markUncertain,
      },
    },
    repositoryContext: {
      requestId,
      correlationId: "correlation-address-guard",
      actorUserId: principalUserId,
      securityVersion: 1,
    },
    principal: {
      userId: principalUserId,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: "identity-link-id",
      authenticatedAt: fixtureDate,
    },
  }
}

function guardFailure(status: number, code: string): Response {
  return Response.json(
    { error: { code, message: "Guard denied the request.", requestId } },
    { status }
  )
}

function postRequest(body: BodyInit = JSON.stringify(addressBody)): Request {
  return new Request("http://localhost:3000/api/v1/account/addresses", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "Idempotency-Key": "address-key-1234567890",
    },
    body,
  })
}

function patchRequest(body: BodyInit = JSON.stringify(patchBody)): Request {
  return new Request(
    "http://localhost:3000/api/v1/account/addresses/address-id",
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body,
    }
  )
}

function deleteRequest(body?: BodyInit): Request {
  return new Request(
    "http://localhost:3000/api/v1/account/addresses/address-id",
    { method: "DELETE", body }
  )
}

function installSuccessfulGuard() {
  mocks.runBrowserCookieMutationGuard.mockImplementation(
    async (
      request: Request,
      action: { actionId: string; parseJson?: boolean }
    ) => ({
      ok: true as const,
      requestId,
      auth: authenticatedContext(),
      body: action.parseJson === false ? null : await request.json(),
      rateLimit: { outcome: "allowed" as const, policyVersion: "v1" },
      metadata: {
        targetOrigin: "http://localhost:3000",
        networkDigest: "guarded-network",
        actionId: action.actionId,
      },
    })
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  installSuccessfulGuard()
  mocks.getAuthenticatedAccountApiContext.mockResolvedValue(
    authenticatedContext()
  )
  mocks.accountApiDependencyUnavailableResponse.mockImplementation(
    (id: string) => guardFailure(503, `DEPENDENCY_UNAVAILABLE:${id}`)
  )
  mocks.accountApiInternalErrorResponse.mockImplementation((id: string) =>
    guardFailure(500, `INTERNAL_ERROR:${id}`)
  )
  mocks.listByOwnerAndPurpose.mockResolvedValue({
    ok: true,
    value: [addressFixture],
  })
  mocks.findByOwnerAndId.mockResolvedValue({ ok: true, value: addressFixture })
  mocks.createAddress.mockResolvedValue({ ok: true, value: addressFixture })
  mocks.updateByOwner.mockResolvedValue({ ok: true, value: addressFixture })
  mocks.softDeleteByOwner.mockResolvedValue({ ok: true, value: addressFixture })
  mocks.claim.mockImplementation((_ctx, input) =>
    Promise.resolve({
      ok: true,
      value: {
        claimed: true,
        record: {
          _id: input.recordId,
          actorUserId: input.actorUserId,
          operation: input.operation,
          keyFingerprint: input.keyFingerprint,
          requestDigest: input.requestDigest,
          resourceId: "address-id",
          state: "IN_PROGRESS",
          statusCode: null,
          resourceVersion: null,
          createdAt: fixtureDate,
          updatedAt: fixtureDate,
          version: 1,
        },
      },
    })
  )
  mocks.complete.mockResolvedValue({ ok: true, value: {} })
  mocks.markRetryable.mockResolvedValue({ ok: true, value: {} })
  mocks.markTerminal.mockResolvedValue({ ok: true, value: {} })
  mocks.markUncertain.mockResolvedValue({ ok: true, value: {} })
})

describe("address browser mutation guard adoption", () => {
  it("guards POST before durable idempotency and creates for the principal with the parsed-command digest", async () => {
    const request = postRequest()

    const response = await addressesPost(request)

    expect(response.status).toBe(201)
    expect(mocks.runBrowserCookieMutationGuard).toHaveBeenCalledWith(request, {
      actionId: "account.address.create",
    })
    expect(request.bodyUsed).toBe(true)
    expect(mocks.runBrowserCookieMutationGuard.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.claim.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER
    )
    expect(mocks.claim).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      expect.objectContaining({
        actorUserId: principalUserId,
        operation: "account.address.create",
        requestDigest: digestCanonicalRequest(addressBody),
        resourceId: expect.any(String),
      })
    )
    expect(mocks.createAddress).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      expect.objectContaining({
        addressId: "address-id",
        ownerUserId: principalUserId,
        ...addressBody,
      })
    )
  })

  it.each([
    ["foreign Origin", 403, "ORIGIN_DENIED"],
    ["cross-site Fetch Metadata", 403, "ORIGIN_DENIED"],
    ["invalid CSRF", 403, "ORIGIN_DENIED"],
    ["untrusted host/proxy", 403, "ORIGIN_DENIED"],
    ["malformed JSON", 400, "REQUEST_INVALID"],
    ["duplicate JSON key", 400, "REQUEST_INVALID"],
    ["forbidden JSON key", 400, "REQUEST_INVALID"],
    ["unsupported content type", 415, "CONTENT_TYPE_UNSUPPORTED"],
    ["oversized payload", 413, "PAYLOAD_TOO_LARGE"],
    ["rate limited", 429, "RATE_LIMITED"],
    ["rate dependency unavailable", 503, "DEPENDENCY_UNAVAILABLE"],
    ["rate adapter exception", 503, "DEPENDENCY_UNAVAILABLE"],
    ["csrf getSession exception", 503, "DEPENDENCY_UNAVAILABLE"],
  ])("stops POST %s before idempotency or address mutation", async (_scenario, status, code) => {
    mocks.runBrowserCookieMutationGuard.mockResolvedValueOnce({
      ok: false,
      response: guardFailure(status, code),
    })

    const response = await addressesPost(postRequest())

    expect(response.status).toBe(status)
    expect(mocks.claim).not.toHaveBeenCalled()
    expect(mocks.createAddress).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
    expect(mocks.markRetryable).not.toHaveBeenCalled()
    expect(mocks.markTerminal).not.toHaveBeenCalled()
    expect(mocks.markUncertain).not.toHaveBeenCalled()
  })

  it("guards PATCH and preserves principal ownership plus expected-version CAS", async () => {
    const request = patchRequest()

    const response = await addressPatch(request, detailContext)

    expect(response.status).toBe(200)
    expect(mocks.runBrowserCookieMutationGuard).toHaveBeenCalledWith(request, {
      actionId: "account.address.patch",
    })
    expect(mocks.updateByOwner).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: principalUserId },
      "address-id",
      7,
      { label: "Guarded Home" }
    )
  })

  it.each([
    ["foreign Origin", 403, "ORIGIN_DENIED"],
    ["cross-site Fetch Metadata", 403, "ORIGIN_DENIED"],
    ["invalid CSRF", 403, "ORIGIN_DENIED"],
    ["strict dangerous JSON", 400, "REQUEST_INVALID"],
    ["rate denial/outage", 503, "DEPENDENCY_UNAVAILABLE"],
  ])("stops PATCH %s before repository mutation", async (_scenario, status, code) => {
    mocks.runBrowserCookieMutationGuard.mockResolvedValueOnce({
      ok: false,
      response: guardFailure(status, code),
    })

    const response = await addressPatch(patchRequest(), detailContext)

    expect(response.status).toBe(status)
    expect(mocks.updateByOwner).not.toHaveBeenCalled()
  })

  it("keeps foreign-owner and stale PATCH misses inside the existing repository classification", async () => {
    mocks.updateByOwner.mockResolvedValueOnce({
      ok: false,
      code: "RESOURCE_NOT_FOUND",
      message: "not found",
    })
    const foreign = await addressPatch(patchRequest(), detailContext)
    expect(foreign.status).toBe(404)
    expect(mocks.updateByOwner).toHaveBeenLastCalledWith(
      expect.anything(),
      { ownerUserId: principalUserId },
      "address-id",
      7,
      { label: "Guarded Home" }
    )

    mocks.updateByOwner.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "stale",
    })
    const stale = await addressPatch(patchRequest(), detailContext)
    expect(stale.status).toBe(409)
  })

  it("guards a bodyless DELETE without content type or body consumption and forwards the pre-read version", async () => {
    const request = deleteRequest()

    const response = await addressDelete(request, detailContext)

    expect(response.status).toBe(200)
    expect(mocks.runBrowserCookieMutationGuard).toHaveBeenCalledWith(request, {
      actionId: "account.address.delete",
      parseJson: false,
    })
    expect(request.headers.has("content-type")).toBe(false)
    expect(request.bodyUsed).toBe(false)
    expect(mocks.findByOwnerAndId).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: principalUserId },
      "address-id"
    )
    expect(mocks.softDeleteByOwner).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: principalUserId },
      "address-id",
      7
    )
  })

  it.each([
    ["foreign Origin", 403, "ORIGIN_DENIED"],
    ["cross-site Fetch Metadata", 403, "ORIGIN_DENIED"],
    ["invalid CSRF", 403, "ORIGIN_DENIED"],
    ["rate denial/outage", 503, "DEPENDENCY_UNAVAILABLE"],
    ["csrf getSession exception", 503, "DEPENDENCY_UNAVAILABLE"],
  ])("stops DELETE %s before pre-read or soft delete", async (_scenario, status, code) => {
    mocks.runBrowserCookieMutationGuard.mockResolvedValueOnce({
      ok: false,
      response: guardFailure(status, code),
    })

    const response = await addressDelete(deleteRequest(), detailContext)

    expect(response.status).toBe(status)
    expect(mocks.findByOwnerAndId).not.toHaveBeenCalled()
    expect(mocks.softDeleteByOwner).not.toHaveBeenCalled()
  })

  it("keeps foreign-owner DELETE at 404 and a read/write race at 409", async () => {
    mocks.findByOwnerAndId.mockResolvedValueOnce({ ok: true, value: null })
    const foreign = await addressDelete(deleteRequest(), detailContext)
    expect(foreign.status).toBe(404)
    expect(mocks.softDeleteByOwner).not.toHaveBeenCalled()

    mocks.findByOwnerAndId.mockResolvedValueOnce({
      ok: true,
      value: addressFixture,
    })
    mocks.softDeleteByOwner.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "race",
    })
    const race = await addressDelete(deleteRequest(), detailContext)
    expect(race.status).toBe(409)
    expect(mocks.softDeleteByOwner).toHaveBeenLastCalledWith(
      expect.anything(),
      { ownerUserId: principalUserId },
      "address-id",
      7
    )
  })

  it("leaves collection and item GET owner-scoped and mutation-free", async () => {
    const collection = await addressesGet(
      new Request(
        "http://localhost:3000/api/v1/account/addresses?purpose=buyer_destination"
      )
    )
    const item = await addressGet(
      new Request("http://localhost:3000/api/v1/account/addresses/address-id"),
      detailContext
    )

    expect(collection.status).toBe(200)
    expect(item.status).toBe(200)
    expect(mocks.listByOwnerAndPurpose).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: principalUserId },
      "buyer_destination"
    )
    expect(mocks.findByOwnerAndId).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: principalUserId },
      "address-id"
    )
    expect(mocks.runBrowserCookieMutationGuard).not.toHaveBeenCalled()
    expect(mocks.claim).not.toHaveBeenCalled()
    expect(mocks.createAddress).not.toHaveBeenCalled()
    expect(mocks.updateByOwner).not.toHaveBeenCalled()
    expect(mocks.softDeleteByOwner).not.toHaveBeenCalled()
  })
})
