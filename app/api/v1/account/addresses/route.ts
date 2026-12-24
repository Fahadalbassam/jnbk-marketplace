import "server-only"

import { randomUUID } from "node:crypto"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  digestCanonicalRequest,
  fingerprintIdempotencyKey,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import { addressCreateSchema } from "@/lib/contracts/account-schemas"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { mapAddressToV1 } from "@/lib/db/repositories/address-document"

const OPERATION = "account.address.create"

type IdempotencyTransitionResult = Readonly<{ ok: boolean }>

function idempotencyError(
  requestId: string,
  code:
    | typeof API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
    | typeof API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID
    | typeof API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
    | typeof API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS
    | typeof API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
  status: 400 | 409
) {
  const messages = {
    IDEMPOTENCY_KEY_REQUIRED: "Idempotency-Key is required.",
    IDEMPOTENCY_KEY_INVALID: "Idempotency-Key is not valid.",
    IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST:
      "The idempotency key was already used for a different request.",
    IDEMPOTENCY_OPERATION_IN_PROGRESS:
      "The original operation is still in progress; retry with the same key.",
    WRITE_OUTCOME_UNCERTAIN:
      "The write outcome could not be established; retry with the same key.",
  } as const
  return apiV1Error(requestId, code, messages[code], status)
}

async function ensureIdempotencyTransition(
  requestId: string,
  transition: () => Promise<IdempotencyTransitionResult>
): Promise<Response | null> {
  try {
    const result = await transition()
    if (!result.ok) {
      return idempotencyError(
        requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
        409
      )
    }
    return null
  } catch {
    return idempotencyError(
      requestId,
      API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
      409
    )
  }
}

export async function GET(request: Request): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositories, repositoryContext } = auth

  const url = new URL(request.url)
  const purpose = url.searchParams.get("purpose")
  if (purpose !== "buyer_destination" && purpose !== "seller_origin") {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "A valid address purpose is required.",
      422
    )
  }

  let addresses
  try {
    addresses = await repositories.addresses.listByOwnerAndPurpose(
      repositoryContext,
      { ownerUserId: auth.principal.userId },
      purpose
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!addresses.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  return apiV1Success(
    repositoryContext.requestId,
    addresses.value.map(mapAddressToV1)
  )
}

export async function POST(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: OPERATION,
  })
  if (!guarded.ok) {
    return guarded.response
  }
  const auth = guarded.auth
  const { repositories, repositoryContext } = auth

  const keyResult = readIdempotencyKey(request.headers)
  if (!keyResult.ok) {
    return idempotencyError(
      repositoryContext.requestId,
      keyResult.reason === "missing"
        ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
        : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
      400
    )
  }

  const parsed = addressCreateSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "One or more fields are not valid.",
      422
    )
  }

  let keyFingerprint: string
  try {
    keyFingerprint = fingerprintIdempotencyKey(keyResult.key, auth.config)
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }
  const requestDigest = digestCanonicalRequest(parsed.data)

  let claim
  try {
    claim = await repositories.unsafeCommandIdempotency.claim(
      repositoryContext,
      {
        recordId: randomUUID(),
        actorUserId: auth.principal.userId,
        operation: OPERATION,
        keyFingerprint,
        requestDigest,
        resourceId: randomUUID(),
      }
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }
  if (!claim.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  const record = claim.value.record
  if (!claim.value.claimed) {
    if (record.requestDigest !== requestDigest) {
      return idempotencyError(
        repositoryContext.requestId,
        API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
        409
      )
    }

    let replay
    try {
      replay = await repositories.addresses.findByOwnerAndId(
        repositoryContext,
        { ownerUserId: auth.principal.userId },
        record.resourceId
      )
    } catch {
      return accountApiDependencyUnavailableResponse(
        repositoryContext.requestId
      )
    }
    if (!replay.ok) {
      return accountApiDependencyUnavailableResponse(
        repositoryContext.requestId
      )
    }
    if (replay.value) {
      const replayedAddress = replay.value
      if (record.state !== "COMPLETED") {
        const transitionError = await ensureIdempotencyTransition(
          repositoryContext.requestId,
          () =>
            repositories.unsafeCommandIdempotency.complete(
              repositoryContext,
              record._id,
              record.version,
              replayedAddress.version
            )
        )
        if (transitionError) {
          return transitionError
        }
      }
      return apiV1Success(
        repositoryContext.requestId,
        mapAddressToV1(replayedAddress),
        record.statusCode ?? 201
      )
    }
    if (record.state === "FAILED_RETRYABLE") {
      // The reserved resource ID is reused below; no second business command is created.
    } else if (record.state === "IN_PROGRESS") {
      return idempotencyError(
        repositoryContext.requestId,
        API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS,
        409
      )
    } else {
      return idempotencyError(
        repositoryContext.requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
        409
      )
    }
  }

  let created
  try {
    created = await repositories.addresses.createAddress(repositoryContext, {
      addressId: record.resourceId,
      ownerUserId: auth.principal.userId,
      ...parsed.data,
    })
  } catch {
    const transitionError = await ensureIdempotencyTransition(
      repositoryContext.requestId,
      () =>
        repositories.unsafeCommandIdempotency.markRetryable(
          repositoryContext,
          record._id,
          record.version
        )
    )
    if (transitionError) {
      return transitionError
    }
    return accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  if (!created.ok) {
    if (created.code === "UNCERTAIN_WRITE") {
      const transitionError = await ensureIdempotencyTransition(
        repositoryContext.requestId,
        () =>
          repositories.unsafeCommandIdempotency.markUncertain(
            repositoryContext,
            record._id,
            record.version
          )
      )
      if (transitionError) {
        return transitionError
      }
      return idempotencyError(
        repositoryContext.requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
        409
      )
    }
    const transitionError = await ensureIdempotencyTransition(
      repositoryContext.requestId,
      () =>
        repositories.unsafeCommandIdempotency.markTerminal(
          repositoryContext,
          record._id,
          record.version
        )
    )
    if (transitionError) {
      return transitionError
    }
    if (created.code === "VALIDATION_FAILED") {
      return apiV1Error(
        repositoryContext.requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    }
    if (created.code !== "STATE_CONFLICT") {
      return accountApiInternalErrorResponse(repositoryContext.requestId)
    }
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.RESOURCE_STATE_INVALID,
      "The address could not be created.",
      409
    )
  }

  const transitionError = await ensureIdempotencyTransition(
    repositoryContext.requestId,
    () =>
      repositories.unsafeCommandIdempotency.complete(
        repositoryContext,
        record._id,
        record.version,
        created.value.version
      )
  )
  if (transitionError) {
    return transitionError
  }

  return apiV1Success(
    repositoryContext.requestId,
    mapAddressToV1(created.value),
    201
  )
}
