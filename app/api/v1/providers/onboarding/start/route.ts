import "server-only"

import { randomUUID } from "node:crypto"

import {
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  digestCanonicalRequest,
  fingerprintIdempotencyKey,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import {
  bindProviderCandidateStartTransactionRunner,
  loadOwnedProviderCandidateState,
  startProviderCandidate,
  type ProviderCandidateStartFailureCode,
} from "@/lib/providers/onboarding/application"

const OPERATION = "provider.onboarding.start"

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

function applicationFailureResponse(
  requestId: string,
  code: ProviderCandidateStartFailureCode
): Response {
  switch (code) {
    case "VALIDATION_FAILED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    case "ACCOUNT_STATE_DENIED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.ACCOUNT_STATE_DENIED,
        "Account access is not available.",
        403
      )
    case "PROVIDER_AUTHORITY_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_PROFILE_CONFLICT,
        "Provider authority already exists for this account.",
        409
      )
    case "WRITE_OUTCOME_UNCERTAIN":
      return idempotencyError(
        requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
        409
      )
    case "DEPENDENCY_UNAVAILABLE":
      return accountApiDependencyUnavailableResponse(requestId)
    case "DATA_INTEGRITY_FAILURE":
      return accountApiInternalErrorResponse(requestId)
  }
}

export async function POST(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: OPERATION,
    parseJson: false,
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

  let keyFingerprint: string
  try {
    keyFingerprint = fingerprintIdempotencyKey(keyResult.key, auth.config)
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }
  const requestDigest = digestCanonicalRequest({
    actorUserId: auth.principal.userId,
    operation: OPERATION,
  })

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
  const candidateContext = {
    principal: auth.principal,
    repositoryContext,
  }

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
      replay = await loadOwnedProviderCandidateState(
        candidateContext,
        {
          users: repositories.users,
          providerProfiles: repositories.providerProfiles,
          providerRestrictions: repositories.providerRestrictions,
          capabilityGrants: repositories.capabilityGrants,
        },
        repositoryContext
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
      const replayedState = replay.value
      if (record.state !== "COMPLETED") {
        const transitionError = await ensureIdempotencyTransition(
          repositoryContext.requestId,
          () =>
            repositories.unsafeCommandIdempotency.complete(
              repositoryContext,
              record._id,
              record.version,
              1
            )
        )
        if (transitionError) {
          return transitionError
        }
      }
      return apiV1Success(
        repositoryContext.requestId,
        replayedState,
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

  let client
  try {
    client = await connectMongo()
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
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  let result
  try {
    result = await startProviderCandidate(
      candidateContext,
      record.resourceId,
      {
        users: repositories.users,
        providerProfiles: repositories.providerProfiles,
        providerRestrictions: repositories.providerRestrictions,
        capabilityGrants: repositories.capabilityGrants,
        onboardingAudit: repositories.providerOnboardingAudit,
        runTransaction: bindProviderCandidateStartTransactionRunner(client),
      }
    )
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

  if (!result.ok) {
    if (result.code === "WRITE_OUTCOME_UNCERTAIN") {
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
      return applicationFailureResponse(
        repositoryContext.requestId,
        result.code
      )
    }

    const transitionError = await ensureIdempotencyTransition(
      repositoryContext.requestId,
      () =>
        result.code === "DEPENDENCY_UNAVAILABLE"
          ? repositories.unsafeCommandIdempotency.markRetryable(
              repositoryContext,
              record._id,
              record.version
            )
          : repositories.unsafeCommandIdempotency.markTerminal(
              repositoryContext,
              record._id,
              record.version
            )
    )
    if (transitionError) {
      return transitionError
    }
    return applicationFailureResponse(repositoryContext.requestId, result.code)
  }

  const transitionError = await ensureIdempotencyTransition(
    repositoryContext.requestId,
    () =>
      repositories.unsafeCommandIdempotency.complete(
        repositoryContext,
        record._id,
        record.version,
        1
      )
  )
  if (transitionError) {
    return transitionError
  }

  return apiV1Success(repositoryContext.requestId, result.value, 201)
}
