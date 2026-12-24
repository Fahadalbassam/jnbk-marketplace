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
import { providerAgreementAcceptanceSchema } from "@/lib/contracts/provider-agreement-schemas"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import {
  PROVIDER_AGREEMENT_KEY,
  PROVIDER_AGREEMENT_VERSION_PATTERN,
} from "@/lib/domain/providers/provider-agreement"
import {
  acceptCurrentProviderAgreement,
  bindProviderAgreementTransactionRunner,
  createProviderActivationAuditEventId,
  createProviderAgreementAcceptanceAuditEventId,
  PROVIDER_AGREEMENT_ACCEPT_OPERATION,
  type ProviderAgreementAcceptFailureCode,
} from "@/lib/providers/agreement/application"
import { isLocale } from "@/lib/i18n/locales"

function agreementError(
  requestId: string,
  code:
    | typeof API_ERROR_CODES.PROVIDER_AGREEMENT_NOT_AVAILABLE
    | typeof API_ERROR_CODES.PROVIDER_AGREEMENT_VERSION_STALE
    | typeof API_ERROR_CODES.PROVIDER_AGREEMENT_ACCEPTANCE_CONFLICT,
  status: 409 | 503
): Response {
  const messages = {
    PROVIDER_AGREEMENT_NOT_AVAILABLE:
      "The current provider agreement is not available.",
    PROVIDER_AGREEMENT_VERSION_STALE:
      "The provider agreement changed. Review and accept the current version.",
    PROVIDER_AGREEMENT_ACCEPTANCE_CONFLICT:
      "The provider agreement acceptance could not be completed.",
  } as const
  return apiV1Error(requestId, code, messages[code], status)
}

function idempotencyError(
  requestId: string,
  code:
    | typeof API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
    | typeof API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID
    | typeof API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
    | typeof API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS
    | typeof API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
): Response {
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
  return apiV1Error(requestId, code, messages[code], 409)
}

type IdempotencyTransitionResult = Readonly<{ ok: boolean }>

async function ensureIdempotencyTransition(
  requestId: string,
  transition: () => Promise<IdempotencyTransitionResult>
): Promise<Response | null> {
  try {
    const result = await transition()
    if (!result.ok) {
      return idempotencyError(
        requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
      )
    }
    return null
  } catch {
    return idempotencyError(requestId, API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN)
  }
}

function mapFailure(
  requestId: string,
  code: ProviderAgreementAcceptFailureCode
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
    case "PROVIDER_CANDIDATE_NOT_FOUND":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_PROFILE_NOT_FOUND,
        "Provider access is not available.",
        404
      )
    case "PROVIDER_CAPABILITY_DENIED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_CAPABILITY_DENIED,
        "Provider access is not available.",
        403
      )
    case "NO_CURRENT_AGREEMENT":
      return agreementError(
        requestId,
        API_ERROR_CODES.PROVIDER_AGREEMENT_NOT_AVAILABLE,
        503
      )
    case "VERSION_STALE":
      return agreementError(
        requestId,
        API_ERROR_CODES.PROVIDER_AGREEMENT_VERSION_STALE,
        409
      )
    case "ACCEPTANCE_CONFLICT":
      return agreementError(
        requestId,
        API_ERROR_CODES.PROVIDER_AGREEMENT_ACCEPTANCE_CONFLICT,
        409
      )
    case "WRITE_OUTCOME_UNCERTAIN":
      return idempotencyError(
        requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
      )
    case "DEPENDENCY_UNAVAILABLE":
      return accountApiDependencyUnavailableResponse(requestId)
  }
}

function projectAcceptance(value: {
  agreementKey: typeof PROVIDER_AGREEMENT_KEY
  version: string
  contentHash: string
  acceptedAt: Date
  alreadyAccepted: boolean
  replayed?: boolean
}) {
  return Object.freeze({
    agreementKey: value.agreementKey,
    version: value.version,
    contentHash: value.contentHash,
    acceptedAt: value.acceptedAt.toISOString(),
    alreadyAccepted: value.alreadyAccepted,
    replayed: value.replayed === true,
  })
}

export async function POST(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: PROVIDER_AGREEMENT_ACCEPT_OPERATION,
    jsonLimits: {
      maxBytes: 4096,
      maxDepth: 4,
      maxNodes: 32,
      maxKeysPerObject: 4,
      maxArrayLength: 0,
      maxStringLength: 256,
      maxNumericTokenLength: 32,
    },
  })
  if (!guarded.ok) return guarded.response

  const { repositories, repositoryContext } = guarded.auth
  const parsed = providerAgreementAcceptanceSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "One or more fields are not valid.",
      422
    )
  }

  const idempotency = readIdempotencyKey(request.headers)
  if (!idempotency.ok) {
    return apiV1Error(
      repositoryContext.requestId,
      idempotency.reason === "missing"
        ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
        : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
      idempotency.reason === "missing"
        ? "Idempotency-Key is required."
        : "Idempotency-Key is not valid.",
      400
    )
  }

  let keyFingerprint: string
  try {
    keyFingerprint = fingerprintIdempotencyKey(
      idempotency.key,
      guarded.auth.config
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  const requestDigest = digestCanonicalRequest({
    actorUserId: guarded.auth.principal.userId,
    operation: PROVIDER_AGREEMENT_ACCEPT_OPERATION,
    agreementKey: PROVIDER_AGREEMENT_KEY,
    version: parsed.data.version,
    contentHash: parsed.data.contentHash,
  })

  let claim
  try {
    claim = await repositories.unsafeCommandIdempotency.claim(
      repositoryContext,
      {
        recordId: randomUUID(),
        actorUserId: guarded.auth.principal.userId,
        operation: PROVIDER_AGREEMENT_ACCEPT_OPERATION,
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
        API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
      )
    }

    if (record.state === "COMPLETED") {
      let replay
      try {
        replay =
          await repositories.providerAgreementAcceptances.findByAcceptanceId(
            repositoryContext,
            {
              ownerUserId: guarded.auth.principal.userId,
              acceptanceId: record.resourceId,
            }
          )
      } catch {
        return idempotencyError(
          repositoryContext.requestId,
          API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
        )
      }
      if (
        !replay.ok ||
        replay.value === null ||
        replay.value.agreementKey !== PROVIDER_AGREEMENT_KEY ||
        replay.value.agreementVersion !== parsed.data.version ||
        replay.value.agreementContentHash !== parsed.data.contentHash
      ) {
        return idempotencyError(
          repositoryContext.requestId,
          API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
        )
      }
      return apiV1Success(
        repositoryContext.requestId,
        projectAcceptance({
          agreementKey: replay.value.agreementKey,
          version: replay.value.agreementVersion,
          contentHash: replay.value.agreementContentHash,
          acceptedAt: replay.value.acceptedAt,
          alreadyAccepted: true,
          replayed: true,
        })
      )
    }

    if (record.state === "IN_PROGRESS") {
      return idempotencyError(
        repositoryContext.requestId,
        API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS
      )
    }
    if (record.state === "UNCERTAIN_RECONCILIATION_REQUIRED") {
      return idempotencyError(
        repositoryContext.requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
      )
    }
    if (record.state === "FAILED_TERMINAL") {
      return apiV1Error(
        repositoryContext.requestId,
        API_ERROR_CODES.RESOURCE_STATE_INVALID,
        "The original operation is not retryable; use a new idempotency key.",
        409
      )
    }
    // FAILED_RETRYABLE reuses the reserved acceptance ID below.
  }

  let current
  try {
    current = await repositories.providerAgreementVersions.findCurrent(
      repositoryContext,
      PROVIDER_AGREEMENT_KEY,
      new Date()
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
    if (transitionError) return transitionError
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }
  if (!current.ok) {
    const transitionError = await ensureIdempotencyTransition(
      repositoryContext.requestId,
      () =>
        repositories.unsafeCommandIdempotency.markRetryable(
          repositoryContext,
          record._id,
          record.version
        )
    )
    if (transitionError) return transitionError
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }
  if (current.value === null) {
    const transitionError = await ensureIdempotencyTransition(
      repositoryContext.requestId,
      () =>
        repositories.unsafeCommandIdempotency.markTerminal(
          repositoryContext,
          record._id,
          record.version
        )
    )
    if (transitionError) return transitionError
    return agreementError(
      repositoryContext.requestId,
      API_ERROR_CODES.PROVIDER_AGREEMENT_NOT_AVAILABLE,
      503
    )
  }
  if (
    !PROVIDER_AGREEMENT_VERSION_PATTERN.test(parsed.data.version) ||
    parsed.data.version !== current.value.version ||
    parsed.data.contentHash !== current.value.contentHash
  ) {
    const transitionError = await ensureIdempotencyTransition(
      repositoryContext.requestId,
      () =>
        repositories.unsafeCommandIdempotency.markTerminal(
          repositoryContext,
          record._id,
          record.version
        )
    )
    if (transitionError) return transitionError
    return agreementError(
      repositoryContext.requestId,
      API_ERROR_CODES.PROVIDER_AGREEMENT_VERSION_STALE,
      409
    )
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
    if (transitionError) return transitionError
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  let result
  try {
    result = await acceptCurrentProviderAgreement(
      {
        principal: guarded.auth.principal,
        repositoryContext,
        networkDigest: guarded.metadata.networkDigest,
        localePresented: isLocale(guarded.auth.principal.locale)
          ? guarded.auth.principal.locale
          : null,
      },
      {
        version: parsed.data.version,
        contentHash: parsed.data.contentHash,
        acceptanceId: record.resourceId,
        auditEventId: createProviderAgreementAcceptanceAuditEventId(),
        activationAuditEventId: createProviderActivationAuditEventId(),
      },
      {
        users: repositories.users,
        providerProfiles: repositories.providerProfiles,
        providerRestrictions: repositories.providerRestrictions,
        providerFirstPrivateGig: new ServiceGigRepository({
          db: client.db(guarded.auth.config.mongodb.dbName),
        }),
        capabilityGrants: repositories.capabilityGrants,
        versions: repositories.providerAgreementVersions,
        acceptances: repositories.providerAgreementAcceptances,
        audit: repositories.providerAgreementAudit,
        onboardingAudit: repositories.providerOnboardingAudit,
        runTransaction: bindProviderAgreementTransactionRunner(client),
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
    if (transitionError) return transitionError
    return accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  if (!result.ok) {
    const transition = async () => {
      if (result.code === "WRITE_OUTCOME_UNCERTAIN") {
        return repositories.unsafeCommandIdempotency.markUncertain(
          repositoryContext,
          record._id,
          record.version
        )
      }
      if (result.code === "DEPENDENCY_UNAVAILABLE") {
        return repositories.unsafeCommandIdempotency.markRetryable(
          repositoryContext,
          record._id,
          record.version
        )
      }
      return repositories.unsafeCommandIdempotency.markTerminal(
        repositoryContext,
        record._id,
        record.version
      )
    }
    try {
      const transitioned = await transition()
      if (!transitioned.ok) {
        return idempotencyError(
          repositoryContext.requestId,
          API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
        )
      }
    } catch {
      return idempotencyError(
        repositoryContext.requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
      )
    }
    return mapFailure(repositoryContext.requestId, result.code)
  }

  try {
    const completed = await repositories.unsafeCommandIdempotency.complete(
      repositoryContext,
      record._id,
      record.version,
      1,
      result.value.alreadyAccepted ? 200 : 201
    )
    if (!completed.ok) {
      return idempotencyError(
        repositoryContext.requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
      )
    }
  } catch {
    return idempotencyError(
      repositoryContext.requestId,
      API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN
    )
  }

  return apiV1Success(
    repositoryContext.requestId,
    projectAcceptance(result.value),
    result.value.alreadyAccepted ? 200 : 201
  )
}
