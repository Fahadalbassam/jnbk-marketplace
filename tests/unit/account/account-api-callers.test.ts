import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getAuthenticatedAccountApiContext: vi.fn(),
  accountApiContextFailureResponse: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  accountApiInternalErrorResponse: vi.fn(),
  runBrowserCookieMutationGuard: vi.fn(),
  evaluatePhoneReadiness: vi.fn(),
  stepUpAuthorityLoader: vi.fn(),
  cookieReader: vi.fn(),
  profileFindByOwner: vi.fn(),
  profileUpdateByOwner: vi.fn(),
  addressListByOwnerAndPurpose: vi.fn(),
  addressFindByOwnerAndId: vi.fn(),
  addressCreate: vi.fn(),
  addressUpdateByOwner: vi.fn(),
  addressSoftDeleteByOwner: vi.fn(),
  notificationFindByOwner: vi.fn(),
  notificationCreateDefaults: vi.fn(),
  notificationUpdateByOwner: vi.fn(),
  identityFindByLinkId: vi.fn(),
  settlementFindActiveByOwner: vi.fn(),
  settlementFindByOwnerAndId: vi.fn(),
  settlementFindByFingerprint: vi.fn(),
  settlementCreateBeneficiary: vi.fn(),
  unsafeCommandClaim: vi.fn(),
  unsafeCommandComplete: vi.fn(),
  unsafeCommandMarkRetryable: vi.fn(),
  unsafeCommandMarkTerminal: vi.fn(),
  unsafeCommandMarkUncertain: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse: mocks.accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse:
    mocks.accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse: mocks.accountApiInternalErrorResponse,
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.runBrowserCookieMutationGuard,
}))

vi.mock("@/lib/account/phone-verification/readiness", () => ({
  evaluateAccountPrimaryPhoneReadiness: mocks.evaluatePhoneReadiness,
}))

import {
  GET as addressDetailGet,
  PATCH as addressDetailPatch,
  DELETE as addressDetailDelete,
} from "@/app/api/v1/account/addresses/[addressId]/route"
import {
  GET as addressesGet,
  POST as addressesPost,
} from "@/app/api/v1/account/addresses/route"
import {
  GET as notificationsGet,
  PATCH as notificationsPatch,
} from "@/app/api/v1/account/notification-preferences/route"
import {
  GET as profileGet,
  PATCH as profilePatch,
} from "@/app/api/v1/account/profile/route"
import { GET as credentialMethodGet } from "@/app/api/v1/account/security/credential-method/route"
import {
  GET as settlementGet,
  POST as settlementPost,
} from "@/app/api/v1/account/settlement-beneficiary/route"
import { GET as meGet } from "@/app/api/v1/me/route"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"

const failure = {
  ok: false as const,
  requestId: "request-all-callers",
  code: "DEPENDENCY_UNAVAILABLE" as const,
  message: "A required service is temporarily unavailable.",
  status: 503 as const,
}

const detailContext = {
  params: Promise.resolve({ addressId: "address-id" }),
}

const routeRequestId = "request-domain-read"
const routeUserId = "00000000-0000-4000-8000-000000000777"
const fixtureDate = new Date("2026-07-30T12:00:00.000Z")

const addressFixture = {
  _id: "address-id",
  ownerUserId: routeUserId,
  purpose: "buyer_destination",
  label: "Home",
  recipientName: "Reviewed User",
  phone: "+966500000000",
  line1: "Reviewed street",
  line2: null,
  district: "Reviewed district",
  city: "Riyadh",
  postalCode: null,
  country: "SA",
  isDefault: true,
  state: "active",
  createdAt: fixtureDate,
  updatedAt: fixtureDate,
  version: 1,
} as const

const profileFixture = {
  _id: "profile-id",
  userId: routeUserId,
  displayName: "Reviewed User",
  bio: "",
  avatarUploadId: null,
  locale: "en",
  state: "active",
  createdAt: fixtureDate,
  updatedAt: fixtureDate,
  version: 1,
} as const

const notificationFixture = {
  _id: "preferences-id",
  ownerUserId: routeUserId,
  inAppEnabled: true,
  transactionalEmailEnabled: true,
  securityAlertsEnabled: true,
  shopOrderUpdatesEnabled: true,
  shopPaymentUpdatesEnabled: true,
  shopShippingUpdatesEnabled: true,
  shopRefundUpdatesEnabled: true,
  shopSettlementUpdatesEnabled: true,
  servicesInquiryEnabled: true,
  servicesMessageEnabled: true,
  marketingEnabled: false,
  createdAt: fixtureDate,
  updatedAt: fixtureDate,
  version: 1,
} as const

const settlementFixture = {
  _id: "beneficiary-id",
  ownerUserId: routeUserId,
  country: "SA",
  ibanEnvelope: {
    format: "jnbk-field-v1",
    keyVersion: 1,
    iv: "reviewed-iv",
    ciphertext: "reviewed-ciphertext",
    tag: "reviewed-tag",
  },
  ibanFingerprint: "reviewed-fingerprint",
  ibanLastFour: "0000",
  bankCode: "80",
  bankDisplayName: "Al Rajhi Bank",
  beneficiaryName: "Reviewed User",
  bic: null,
  status: "PENDING_VERIFICATION",
  verificationMethod: null,
  verifiedAt: null,
  changeRequestedAt: fixtureDate,
  settlementHoldUntil: null,
  supersededById: null,
  createdAt: fixtureDate,
  updatedAt: fixtureDate,
  version: 1,
} as const

function authenticatedContext() {
  return {
    ok: true as const,
    config: { idempotency: { fingerprintKey: "test-idempotency-key" } },
    repositories: {
      users: {},
      identityLinks: {
        findByLinkId: mocks.identityFindByLinkId,
      },
      profiles: {
        findByOwner: mocks.profileFindByOwner,
        updateByOwner: mocks.profileUpdateByOwner,
      },
      addresses: {
        listByOwnerAndPurpose: mocks.addressListByOwnerAndPurpose,
        findByOwnerAndId: mocks.addressFindByOwnerAndId,
        createAddress: mocks.addressCreate,
        updateByOwner: mocks.addressUpdateByOwner,
        softDeleteByOwner: mocks.addressSoftDeleteByOwner,
      },
      settlementBeneficiaries: {
        findActiveByOwner: mocks.settlementFindActiveByOwner,
        findByOwnerAndId: mocks.settlementFindByOwnerAndId,
        findByFingerprint: mocks.settlementFindByFingerprint,
        createBeneficiary: mocks.settlementCreateBeneficiary,
      },
      notificationPreferences: {
        findByOwner: mocks.notificationFindByOwner,
        createDefaults: mocks.notificationCreateDefaults,
        updateByOwner: mocks.notificationUpdateByOwner,
      },
      authCallbackIdempotency: {},
      unsafeCommandIdempotency: {
        claim: mocks.unsafeCommandClaim,
        complete: mocks.unsafeCommandComplete,
        markRetryable: mocks.unsafeCommandMarkRetryable,
        markTerminal: mocks.unsafeCommandMarkTerminal,
        markUncertain: mocks.unsafeCommandMarkUncertain,
      },
    },
    repositoryContext: {
      requestId: routeRequestId,
      correlationId: "correlation-domain-read",
      actorUserId: routeUserId,
      securityVersion: 1,
    },
    principal: {
      userId: routeUserId,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: "identity-link-id",
      authenticatedAt: fixtureDate,
    },
  }
}

function errorResponse(
  requestId: string,
  code: "DEPENDENCY_UNAVAILABLE" | "INTERNAL_ERROR",
  status: 503 | 500
): Response {
  return Response.json(
    {
      error: {
        code,
        message:
          code === "DEPENDENCY_UNAVAILABLE"
            ? "A required service is temporarily unavailable."
            : "The request could not be completed.",
        requestId,
      },
    },
    { status }
  )
}

function jsonRequest(url: string, method: "POST" | "PATCH", body: unknown) {
  return new Request(url, {
    method,
    headers: {
      "content-type": "application/json",
      "Idempotency-Key": "test-key-1234567890",
    },
    body: JSON.stringify(body),
  })
}

function mockSuccessfulBrowserMutationGuard() {
  mocks.runBrowserCookieMutationGuard.mockImplementation(
    async (
      request: Request,
      action: { actionId: string; parseJson?: boolean }
    ) => {
      const auth = await mocks.getAuthenticatedAccountApiContext()
      if (!auth.ok) {
        return {
          ok: false as const,
          response: mocks.accountApiContextFailureResponse(auth),
        }
      }

      try {
        return {
          ok: true as const,
          requestId: auth.repositoryContext.requestId,
          auth,
          body: action.parseJson === false ? null : await request.json(),
          rateLimit: { outcome: "allowed" as const, policyVersion: "v1" },
          metadata: {
            targetOrigin: "http://localhost:3000",
            networkDigest: "test-network",
            actionId: action.actionId,
          },
        }
      } catch {
        return {
          ok: false as const,
          response: Response.json(
            {
              error: {
                code: "REQUEST_INVALID",
                message: "The request could not be parsed.",
                requestId: auth.repositoryContext.requestId,
              },
            },
            { status: 400 }
          ),
        }
      }
    }
  )
}

const callers: ReadonlyArray<readonly [string, () => Promise<Response>]> = [
  ["me GET", () => meGet()],
  [
    "addresses GET",
    () =>
      addressesGet(
        new Request(
          "http://localhost:3000/api/v1/account/addresses?purpose=buyer_destination"
        )
      ),
  ],
  [
    "addresses POST",
    () =>
      addressesPost(
        new Request("http://localhost:3000/api/v1/account/addresses", {
          method: "POST",
          headers: { "Idempotency-Key": "test-key-1234567890" },
        })
      ),
  ],
  [
    "address detail GET",
    () =>
      addressDetailGet(
        new Request(
          "http://localhost:3000/api/v1/account/addresses/address-id"
        ),
        detailContext
      ),
  ],
  [
    "address detail PATCH",
    () =>
      addressDetailPatch(
        new Request(
          "http://localhost:3000/api/v1/account/addresses/address-id",
          { method: "PATCH" }
        ),
        detailContext
      ),
  ],
  [
    "address detail DELETE",
    () =>
      addressDetailDelete(
        new Request(
          "http://localhost:3000/api/v1/account/addresses/address-id",
          { method: "DELETE" }
        ),
        detailContext
      ),
  ],
  ["profile GET", () => profileGet()],
  [
    "profile PATCH",
    () =>
      profilePatch(
        new Request("http://localhost:3000/api/v1/account/profile", {
          method: "PATCH",
        })
      ),
  ],
  ["notification preferences GET", () => notificationsGet()],
  [
    "notification preferences PATCH",
    () =>
      notificationsPatch(
        new Request(
          "http://localhost:3000/api/v1/account/notification-preferences",
          { method: "PATCH" }
        )
      ),
  ],
  ["credential method GET", () => credentialMethodGet()],
  ["settlement beneficiary GET", () => settlementGet()],
  [
    "settlement beneficiary POST",
    () =>
      settlementPost(
        new Request(
          "http://localhost:3000/api/v1/account/settlement-beneficiary",
          {
            method: "POST",
            headers: { "Idempotency-Key": "test-key-1234567890" },
          }
        )
      ),
  ],
]

describe("account API callers share dependency failure classification", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSuccessfulBrowserMutationGuard()
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue(failure)
    mocks.accountApiContextFailureResponse.mockImplementation(() =>
      Response.json(
        {
          error: {
            code: failure.code,
            message: failure.message,
            requestId: failure.requestId,
          },
        },
        { status: failure.status }
      )
    )
  })

  it.each(callers)(
    "%s returns the shared sanitized 503",
    async (_name, call) => {
      const response = await call()

      expect(response.status).toBe(503)
      await expect(response.json()).resolves.toMatchObject({
        error: {
          code: "DEPENDENCY_UNAVAILABLE",
          requestId: "request-all-callers",
        },
      })
      expect(mocks.getAuthenticatedAccountApiContext).toHaveBeenCalledTimes(1)
      expect(mocks.accountApiContextFailureResponse).toHaveBeenCalledWith(
        failure
      )
    }
  )
})

describe("account API callers sanitize repository failures", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockSuccessfulBrowserMutationGuard()

    mocks.getAuthenticatedAccountApiContext.mockResolvedValue(
      authenticatedContext()
    )
    mocks.accountApiDependencyUnavailableResponse.mockImplementation(
      (requestId: string) =>
        errorResponse(requestId, "DEPENDENCY_UNAVAILABLE", 503)
    )
    mocks.accountApiInternalErrorResponse.mockImplementation(
      (requestId: string) => errorResponse(requestId, "INTERNAL_ERROR", 500)
    )
    mocks.evaluatePhoneReadiness.mockResolvedValue({ ready: true })
    mocks.stepUpAuthorityLoader.mockResolvedValue({ available: false, reason: "unavailable" })
    mocks.cookieReader.mockResolvedValue({ ok: false, reason: "missing" })

    mocks.profileFindByOwner.mockResolvedValue({
      ok: true,
      value: profileFixture,
    })
    mocks.profileUpdateByOwner.mockResolvedValue({
      ok: true,
      value: profileFixture,
    })
    mocks.addressListByOwnerAndPurpose.mockResolvedValue({
      ok: true,
      value: [addressFixture],
    })
    mocks.addressFindByOwnerAndId.mockResolvedValue({
      ok: true,
      value: addressFixture,
    })
    mocks.addressCreate.mockResolvedValue({ ok: true, value: addressFixture })
    mocks.addressUpdateByOwner.mockResolvedValue({
      ok: true,
      value: addressFixture,
    })
    mocks.addressSoftDeleteByOwner.mockResolvedValue({
      ok: true,
      value: addressFixture,
    })
    mocks.notificationFindByOwner.mockResolvedValue({
      ok: true,
      value: notificationFixture,
    })
    mocks.notificationCreateDefaults.mockResolvedValue({
      ok: true,
      value: notificationFixture,
    })
    mocks.notificationUpdateByOwner.mockResolvedValue({
      ok: true,
      value: notificationFixture,
    })
    mocks.identityFindByLinkId.mockResolvedValue({
      ok: true,
      value: {
        _id: "identity-link-id",
        userId: routeUserId,
        issuer: "https://tenant.auth0.test",
        subject: "auth0|reviewed-user",
        connection: "Username-Password-Authentication",
        status: "active",
        version: 1,
      },
    })
    mocks.settlementFindActiveByOwner.mockResolvedValue({
      ok: true,
      value: null,
    })
    mocks.settlementFindByFingerprint.mockResolvedValue({
      ok: true,
      value: null,
    })
    mocks.settlementCreateBeneficiary.mockResolvedValue({
      ok: true,
      value: settlementFixture,
    })
    mocks.unsafeCommandClaim.mockImplementation((_ctx, input) =>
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
            resourceId: input.resourceId,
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
    mocks.unsafeCommandComplete.mockResolvedValue({ ok: true, value: {} })
    mocks.unsafeCommandMarkRetryable.mockResolvedValue({ ok: true, value: {} })
    mocks.unsafeCommandMarkTerminal.mockResolvedValue({ ok: true, value: {} })
    mocks.unsafeCommandMarkUncertain.mockResolvedValue({ ok: true, value: {} })
  })

  const readCallers = [
    ["me GET", mocks.profileFindByOwner, () => meGet()],
    [
      "addresses GET",
      mocks.addressListByOwnerAndPurpose,
      () =>
        addressesGet(
          new Request(
            "http://localhost:3000/api/v1/account/addresses?purpose=buyer_destination"
          )
        ),
    ],
    [
      "address detail GET",
      mocks.addressFindByOwnerAndId,
      () =>
        addressDetailGet(
          new Request(
            "http://localhost:3000/api/v1/account/addresses/address-id"
          ),
          detailContext
        ),
    ],
    [
      "address detail DELETE pre-read",
      mocks.addressFindByOwnerAndId,
      () =>
        addressDetailDelete(
          new Request(
            "http://localhost:3000/api/v1/account/addresses/address-id",
            { method: "DELETE" }
          ),
          detailContext
        ),
    ],
    ["profile GET", mocks.profileFindByOwner, () => profileGet()],
    [
      "notification preferences GET",
      mocks.notificationFindByOwner,
      () => notificationsGet(),
    ],
    [
      "credential method GET",
      mocks.identityFindByLinkId,
      () => credentialMethodGet(),
    ],
    [
      "settlement beneficiary GET",
      mocks.settlementFindActiveByOwner,
      () => settlementGet(),
    ],
  ] as const

  it.each(readCallers)(
    "%s maps a rejected repository read to a sanitized 503",
    async (_name, repositoryRead, call) => {
      repositoryRead.mockRejectedValueOnce(
        new Error("mongodb://private-host/repository-read-secret")
      )

      const response = await call()
      const text = await response.text()

      expect(response.status).toBe(503)
      expect(text).toContain("DEPENDENCY_UNAVAILABLE")
      expect(text).not.toMatch(/private-host|repository-read-secret/i)
      expect(
        mocks.accountApiDependencyUnavailableResponse
      ).toHaveBeenCalledWith(routeRequestId)
    }
  )

  it.each(readCallers)(
    "%s maps an explicit repository read failure to a sanitized 503",
    async (_name, repositoryRead, call) => {
      repositoryRead.mockResolvedValueOnce({
        ok: false,
        code: "UNAVAILABLE",
        message: "provider-query-secret",
      })

      const response = await call()
      const text = await response.text()

      expect(response.status).toBe(503)
      expect(text).toContain("DEPENDENCY_UNAVAILABLE")
      expect(text).not.toMatch(/provider-query-secret/i)
    }
  )

  it("returns version-0 notification defaults without creating state", async () => {
    mocks.notificationFindByOwner.mockResolvedValueOnce({
      ok: true,
      value: null,
    })

    const response = await notificationsGet()

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      data: {
        securityAlertsEnabled: true,
        version: 0,
      },
    })
    expect(mocks.notificationCreateDefaults).not.toHaveBeenCalled()
  })

  it.each([
    [
      "addresses",
      mocks.addressCreate,
      () =>
        addressesPost(
          jsonRequest(
            "http://localhost:3000/api/v1/account/addresses",
            "POST",
            {
              purpose: "buyer_destination",
              label: "Home",
              recipientName: "Reviewed User",
              phone: "+966500000000",
              line1: "Reviewed street",
              district: "Reviewed district",
              city: "Riyadh",
            }
          )
        ),
    ],
  ] as const)(
    "%s maps a proven state conflict to a 409 resource-state error",
    async (_name, repositoryMutation, call) => {
      repositoryMutation.mockResolvedValueOnce({
        ok: false,
        code: "STATE_CONFLICT",
        message: "duplicate or stale state details",
      })

      const response = await call()

      expect(response.status).toBe(409)
      const text = await response.text()
      expect(JSON.parse(text)).toMatchObject({
        error: { code: "RESOURCE_STATE_INVALID", requestId: routeRequestId },
      })
      expect(text).not.toContain("duplicate or stale state details")
    }
  )

  it.each([
    [
      "addresses",
      mocks.addressCreate,
      () =>
        addressesPost(
          jsonRequest(
            "http://localhost:3000/api/v1/account/addresses",
            "POST",
            {
              purpose: "buyer_destination",
              label: "Home",
              recipientName: "Reviewed User",
              phone: "+966500000000",
              line1: "Reviewed street",
              district: "Reviewed district",
              city: "Riyadh",
            }
          )
        ),
    ],
  ] as const)(
    "%s keeps an uncertain write fail-closed as a sanitized replay outcome",
    async (_name, repositoryMutation, call) => {
      repositoryMutation.mockResolvedValueOnce({
        ok: false,
        code: "UNCERTAIN_WRITE",
        message: "write outcome cannot be established",
      })

      const response = await call()
      const text = await response.text()

      expect(response.status).toBe(409)
      expect(text).toContain("WRITE_OUTCOME_UNCERTAIN")
      expect(text).not.toContain("write outcome cannot be established")
    }
  )

  it.each([
    [
      "addresses",
      mocks.addressCreate,
      () =>
        addressesPost(
          jsonRequest(
            "http://localhost:3000/api/v1/account/addresses",
            "POST",
            {
              purpose: "buyer_destination",
              label: "Home",
              recipientName: "Reviewed User",
              phone: "+966500000000",
              line1: "Reviewed street",
              district: "Reviewed district",
              city: "Riyadh",
            }
          )
        ),
    ],
  ] as const)(
    "%s maps a repository validation failure to a 422",
    async (_name, repositoryMutation, call) => {
      repositoryMutation.mockResolvedValueOnce({
        ok: false,
        code: "VALIDATION_FAILED",
        message: "provider validation details",
      })

      const response = await call()
      const text = await response.text()

      expect(response.status).toBe(422)
      expect(text).toContain("VALIDATION_FAILED")
      expect(text).not.toContain("provider validation details")
    }
  )

  it.each([
    [
      "addresses POST",
      mocks.addressCreate,
      () =>
        addressesPost(
          jsonRequest(
            "http://localhost:3000/api/v1/account/addresses",
            "POST",
            {
              purpose: "buyer_destination",
              label: "Home",
              recipientName: "Reviewed User",
              phone: "+966500000000",
              line1: "Reviewed street",
              district: "Reviewed district",
              city: "Riyadh",
            }
          )
        ),
    ],
    [
      "address detail PATCH",
      mocks.addressUpdateByOwner,
      () =>
        addressDetailPatch(
          jsonRequest(
            "http://localhost:3000/api/v1/account/addresses/address-id",
            "PATCH",
            { expectedVersion: 1, label: "Updated" }
          ),
          detailContext
        ),
    ],
    [
      "address detail DELETE",
      mocks.addressSoftDeleteByOwner,
      () =>
        addressDetailDelete(
          new Request(
            "http://localhost:3000/api/v1/account/addresses/address-id",
            { method: "DELETE" }
          ),
          detailContext
        ),
    ],
    [
      "profile PATCH",
      mocks.profileUpdateByOwner,
      () =>
        profilePatch(
          jsonRequest("http://localhost:3000/api/v1/account/profile", "PATCH", {
            expectedVersion: 1,
            displayName: "Updated",
          })
        ),
    ],
    [
      "notification preferences PATCH",
      mocks.notificationUpdateByOwner,
      () =>
        notificationsPatch(
          jsonRequest(
            "http://localhost:3000/api/v1/account/notification-preferences",
            "PATCH",
            { expectedVersion: 1, marketingEnabled: true }
          )
        ),
    ],
  ] as const)(
    "%s sanitizes an outcome-uncertain mutation without advertising 503",
    async (_name, repositoryMutation, call) => {
      repositoryMutation.mockRejectedValueOnce(
        new Error("mongodb://private-host/mutation-outcome-secret")
      )

      const response = await call()
      const text = await response.text()

      expect(response.status).toBe(500)
      expect(text).toContain("INTERNAL_ERROR")
      expect(text).not.toContain("DEPENDENCY_UNAVAILABLE")
      expect(text).not.toMatch(/private-host|mutation-outcome-secret/i)
    }
  )
})

describe("account create idempotency boundary", () => {
  const addressBody = {
    purpose: "buyer_destination",
    label: "Home",
    recipientName: "Reviewed User",
    phone: "+966500000000",
    line1: "Reviewed street",
    district: "Reviewed district",
    city: "Riyadh",
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockSuccessfulBrowserMutationGuard()
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue(
      authenticatedContext()
    )
    mocks.addressFindByOwnerAndId.mockResolvedValue({ ok: true, value: null })
    mocks.addressCreate.mockResolvedValue({ ok: true, value: addressFixture })
    mocks.unsafeCommandComplete.mockResolvedValue({ ok: true, value: {} })
  })

  it("rejects a missing key before the address write", async () => {
    const response = await addressesPost(
      new Request("http://localhost:3000/api/v1/account/addresses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(addressBody),
      })
    )

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REQUIRED" },
    })
    expect(mocks.addressCreate).not.toHaveBeenCalled()
    expect(mocks.unsafeCommandClaim).not.toHaveBeenCalled()
  })

  it("replays a completed same-digest claim and rejects a digest mismatch", async () => {
    const requestDigest = digestCanonicalRequest(addressBody)
    const request = () =>
      addressesPost(
        jsonRequest(
          "http://localhost:3000/api/v1/account/addresses",
          "POST",
          addressBody
        )
      )
    mocks.unsafeCommandClaim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: {
          _id: "record-id",
          actorUserId: routeUserId,
          operation: "account.address.create",
          keyFingerprint: "key-fingerprint",
          requestDigest,
          resourceId: "address-id",
          state: "COMPLETED",
          statusCode: 201,
          resourceVersion: 1,
          createdAt: fixtureDate,
          updatedAt: fixtureDate,
          version: 2,
        },
      },
    })
    mocks.addressFindByOwnerAndId.mockResolvedValueOnce({
      ok: true,
      value: addressFixture,
    })

    const replay = await request()
    expect(replay.status).toBe(201)
    expect(mocks.addressCreate).not.toHaveBeenCalled()

    mocks.unsafeCommandClaim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: {
          _id: "record-id",
          actorUserId: routeUserId,
          operation: "account.address.create",
          keyFingerprint: "key-fingerprint",
          requestDigest: "different-digest",
          resourceId: "address-id",
          state: "COMPLETED",
          statusCode: 201,
          resourceVersion: 1,
          createdAt: fixtureDate,
          updatedAt: fixtureDate,
          version: 2,
        },
      },
    })
    const mismatch = await request()
    expect(mismatch.status).toBe(409)
    await expect(mismatch.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST" },
    })
  })

  it("returns retry-later for an in-progress claim and uncertainty for an unresolved write", async () => {
    const record = {
      _id: "record-id",
      actorUserId: routeUserId,
      operation: "account.address.create",
      keyFingerprint: "key-fingerprint",
      requestDigest: digestCanonicalRequest(addressBody),
      resourceId: "address-id",
      state: "IN_PROGRESS",
      statusCode: null,
      resourceVersion: null,
      createdAt: fixtureDate,
      updatedAt: fixtureDate,
      version: 1,
    }
    mocks.unsafeCommandClaim.mockResolvedValueOnce({
      ok: true,
      value: { claimed: false, record },
    })
    const inProgress = await addressesPost(
      jsonRequest(
        "http://localhost:3000/api/v1/account/addresses",
        "POST",
        addressBody
      )
    )
    expect(inProgress.status).toBe(409)
    await expect(inProgress.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_OPERATION_IN_PROGRESS" },
    })

    mocks.unsafeCommandClaim.mockResolvedValueOnce({
      ok: true,
      value: {
        claimed: false,
        record: { ...record, state: "UNCERTAIN_RECONCILIATION_REQUIRED" },
      },
    })
    const uncertain = await addressesPost(
      jsonRequest(
        "http://localhost:3000/api/v1/account/addresses",
        "POST",
        addressBody
      )
    )
    expect(uncertain.status).toBe(409)
    await expect(uncertain.json()).resolves.toMatchObject({
      error: { code: "WRITE_OUTCOME_UNCERTAIN" },
    })
  })
})

describe("account create idempotency forward-fix races", () => {
  const addressBody = {
    purpose: "buyer_destination",
    label: "Home",
    recipientName: "Reviewed User",
    phone: "+966500000000",
    line1: "Reviewed street",
    district: "Reviewed district",
    city: "Riyadh",
  }

  function makeRecord(
    input: Record<string, unknown>,
    overrides: Record<string, unknown> = {}
  ) {
    return {
      _id: String(input.recordId ?? "record-id"),
      actorUserId: input.actorUserId ?? routeUserId,
      operation: input.operation ?? "account.address.create",
      keyFingerprint: input.keyFingerprint ?? "fingerprint-only",
      requestDigest: input.requestDigest ?? "digest-only",
      resourceId: input.resourceId ?? "reserved-resource-id",
      state: "IN_PROGRESS",
      statusCode: null,
      resourceVersion: null,
      createdAt: fixtureDate,
      updatedAt: fixtureDate,
      version: 1,
      ...overrides,
    }
  }

  function configureDefaults() {
    vi.resetAllMocks()
    mockSuccessfulBrowserMutationGuard()
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue(
      authenticatedContext()
    )
    mocks.accountApiDependencyUnavailableResponse.mockImplementation(
      (requestId: string) =>
        errorResponse(requestId, "DEPENDENCY_UNAVAILABLE", 503)
    )
    mocks.accountApiInternalErrorResponse.mockImplementation(
      (requestId: string) => errorResponse(requestId, "INTERNAL_ERROR", 500)
    )
    mocks.evaluatePhoneReadiness.mockResolvedValue({ ready: true })
    mocks.addressFindByOwnerAndId.mockResolvedValue({ ok: true, value: null })
    mocks.addressCreate.mockResolvedValue({ ok: true, value: addressFixture })
    mocks.settlementFindActiveByOwner.mockResolvedValue({
      ok: true,
      value: null,
    })
    mocks.settlementFindByOwnerAndId.mockResolvedValue({
      ok: true,
      value: null,
    })
    mocks.settlementFindByFingerprint.mockResolvedValue({
      ok: true,
      value: null,
    })
    mocks.settlementCreateBeneficiary.mockResolvedValue({
      ok: true,
      value: settlementFixture,
    })
    mocks.unsafeCommandClaim.mockImplementation((_ctx, input) =>
      Promise.resolve({
        ok: true,
        value: { claimed: true, record: makeRecord(input) },
      })
    )
    mocks.unsafeCommandComplete.mockResolvedValue({ ok: true, value: {} })
    mocks.unsafeCommandMarkRetryable.mockResolvedValue({ ok: true, value: {} })
    mocks.unsafeCommandMarkTerminal.mockResolvedValue({ ok: true, value: {} })
    mocks.unsafeCommandMarkUncertain.mockResolvedValue({ ok: true, value: {} })
  }

  beforeEach(configureDefaults)

  it("rejects a malformed endpoint key before claiming or inserting", async () => {
    const response = await addressesPost(
      new Request("http://localhost:3000/api/v1/account/addresses", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": "bad key",
        },
        body: JSON.stringify(addressBody),
      })
    )

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_INVALID" },
    })
    expect(mocks.unsafeCommandClaim).not.toHaveBeenCalled()
    expect(mocks.addressCreate).not.toHaveBeenCalled()
  })

  it("never returns 201 when first-create completion loses a CAS race", async () => {
    mocks.unsafeCommandComplete.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "internal version detail",
    })

    const response = await addressesPost(
      jsonRequest(
        "http://localhost:3000/api/v1/account/addresses",
        "POST",
        addressBody
      )
    )
    const text = await response.text()

    expect(response.status).toBe(409)
    expect(text).toContain("WRITE_OUTCOME_UNCERTAIN")
    expect(text).not.toContain("internal version detail")
    expect(mocks.addressCreate).toHaveBeenCalledTimes(1)
  })

  it("returns uncertainty when replay reconciliation cannot persist completion", async () => {
    const request = jsonRequest(
      "http://localhost:3000/api/v1/account/addresses",
      "POST",
      addressBody
    )
    mocks.unsafeCommandClaim.mockImplementationOnce((_ctx, input) =>
      Promise.resolve({
        ok: true,
        value: {
          claimed: false,
          record: makeRecord(input, { state: "IN_PROGRESS" }),
        },
      })
    )
    mocks.addressFindByOwnerAndId.mockResolvedValueOnce({
      ok: true,
      value: addressFixture,
    })
    mocks.unsafeCommandComplete.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "stale idempotency version",
    })

    const response = await addressesPost(request)

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "WRITE_OUTCOME_UNCERTAIN" },
    })
    expect(mocks.addressCreate).not.toHaveBeenCalled()
  })

  it("reconciles an existing reserved resource on the original key without inserting twice", async () => {
    let input: Record<string, unknown> | undefined
    mocks.unsafeCommandClaim
      .mockImplementationOnce((_ctx, claimInput) => {
        input = claimInput
        return Promise.resolve({
          ok: true,
          value: { claimed: true, record: makeRecord(claimInput) },
        })
      })
      .mockImplementationOnce((_ctx, claimInput) =>
        Promise.resolve({
          ok: true,
          value: {
            claimed: false,
            record: makeRecord(input ?? claimInput, { state: "IN_PROGRESS" }),
          },
        })
      )
    mocks.unsafeCommandComplete.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "race detail",
    })
    mocks.unsafeCommandComplete.mockResolvedValueOnce({ ok: true, value: {} })
    mocks.addressFindByOwnerAndId.mockResolvedValueOnce({
      ok: true,
      value: addressFixture,
    })

    const first = await addressesPost(
      jsonRequest(
        "http://localhost:3000/api/v1/account/addresses",
        "POST",
        addressBody
      )
    )
    const retry = await addressesPost(
      jsonRequest(
        "http://localhost:3000/api/v1/account/addresses",
        "POST",
        addressBody
      )
    )

    expect(first.status).toBe(409)
    expect(retry.status).toBe(201)
    expect(mocks.addressCreate).toHaveBeenCalledTimes(1)
    expect(mocks.addressFindByOwnerAndId).toHaveBeenCalledTimes(1)
  })

  it("returns uncertainty when a terminal failure cannot be recorded", async () => {
    mocks.addressCreate.mockResolvedValueOnce({
      ok: false,
      code: "VALIDATION_FAILED",
      message: "private repository validation detail",
    })
    mocks.unsafeCommandMarkTerminal.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "internal CAS detail",
    })

    const response = await addressesPost(
      jsonRequest(
        "http://localhost:3000/api/v1/account/addresses",
        "POST",
        addressBody
      )
    )
    const text = await response.text()

    expect(response.status).toBe(409)
    expect(text).toContain("WRITE_OUTCOME_UNCERTAIN")
    expect(text).not.toMatch(/private repository|internal CAS/i)
  })

  it("keeps a failed retryable transition actor-safe after a thrown business write", async () => {
    mocks.addressCreate.mockRejectedValueOnce(new Error("database detail"))
    mocks.unsafeCommandMarkRetryable.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "internal retry-state detail",
    })

    const response = await addressesPost(
      jsonRequest(
        "http://localhost:3000/api/v1/account/addresses",
        "POST",
        addressBody
      )
    )

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "WRITE_OUTCOME_UNCERTAIN" },
    })
  })

  it("keeps an uncertain write with no provable resource from inserting on retry", async () => {
    mocks.unsafeCommandClaim.mockImplementationOnce((_ctx, input) =>
      Promise.resolve({
        ok: true,
        value: {
          claimed: false,
          record: makeRecord(input, {
            state: "UNCERTAIN_RECONCILIATION_REQUIRED",
          }),
        },
      })
    )

    const response = await addressesPost(
      jsonRequest(
        "http://localhost:3000/api/v1/account/addresses",
        "POST",
        addressBody
      )
    )

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "WRITE_OUTCOME_UNCERTAIN" },
    })
    expect(mocks.addressCreate).not.toHaveBeenCalled()
  })

  it("allows only one business insert for a concurrent same-key claim", async () => {
    let claimCount = 0
    mocks.unsafeCommandClaim.mockImplementation((_ctx, input) => {
      claimCount += 1
      return Promise.resolve({
        ok: true,
        value: {
          claimed: claimCount === 1,
          record: makeRecord(input, {
            state: claimCount === 1 ? "IN_PROGRESS" : "IN_PROGRESS",
          }),
        },
      })
    })

    const [first, second] = await Promise.all([
      addressesPost(
        jsonRequest(
          "http://localhost:3000/api/v1/account/addresses",
          "POST",
          addressBody
        )
      ),
      addressesPost(
        jsonRequest(
          "http://localhost:3000/api/v1/account/addresses",
          "POST",
          addressBody
        )
      ),
    ])
    const statuses = [first.status, second.status].sort()

    expect(statuses).toEqual([201, 409])
    expect(mocks.addressCreate).toHaveBeenCalledTimes(1)
  })

  it("scopes the same literal key by actor and operation", async () => {
    const secondContext = authenticatedContext()
    const secondUserId = "00000000-0000-4000-8000-000000000778"
    secondContext.principal.userId = secondUserId
    secondContext.repositoryContext.actorUserId = secondUserId
    mocks.getAuthenticatedAccountApiContext
      .mockResolvedValueOnce(authenticatedContext())
      .mockResolvedValueOnce(secondContext)

    const request = () =>
      addressesPost(
        jsonRequest(
          "http://localhost:3000/api/v1/account/addresses",
          "POST",
          addressBody
        )
      )
    const first = await request()
    const second = await request()

    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(
      mocks.unsafeCommandClaim.mock.calls.map(([, input]) => input.actorUserId)
    ).toEqual([routeUserId, secondUserId])
  })

  it("never exposes idempotency internals in an uncertain response", async () => {
    const key = "private-test-key-123456"
    let claimInput: Record<string, unknown> | undefined
    mocks.unsafeCommandClaim.mockImplementationOnce((_ctx, input) => {
      claimInput = input
      return Promise.resolve({
        ok: true,
        value: {
          claimed: false,
          record: makeRecord(input, {
            state: "UNCERTAIN_RECONCILIATION_REQUIRED",
          }),
        },
      })
    })
    const response = await addressesPost(
      new Request("http://localhost:3000/api/v1/account/addresses", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(addressBody),
      })
    )
    const text = await response.text()

    expect(response.status).toBe(409)
    expect(text).toContain("WRITE_OUTCOME_UNCERTAIN")
    expect(text).not.toContain(key)
    expect(text).not.toContain(addressBody.phone)
    expect(text).not.toContain(String(claimInput?.requestDigest))
    expect(text).not.toContain(String(claimInput?.keyFingerprint))
  })
})
