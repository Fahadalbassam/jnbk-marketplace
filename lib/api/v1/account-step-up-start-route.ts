import "server-only"

import { z } from "zod"

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { accountApiDependencyUnavailableResponse } from "@/lib/api/v1/account-route-context"
import {
  runBrowserCookieMutationGuard,
  type BrowserMutationGuardDependencies,
} from "@/lib/api/v1/api-browser-mutation-guard"
import type { StrictJsonLimits } from "@/lib/api/v1/strict-json-object"
import {
  finalTargetFromReturnToPath,
  loadStepUpStartRuntime,
  startStepUpSettlementBeneficiaryWrite,
  type StepUpStartRuntime,
} from "@/lib/auth/step-up-runtime"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import { compositeRateKey } from "@/lib/security/rate-limit"
import { STEP_UP_START_POLICIES } from "@/lib/security/rate-limit/policies"

export const STEP_UP_SETTLEMENT_BENEFICIARY_WRITE_START_ACTION =
  "security.step-up.settlement-beneficiary-write.start" as const

export const STEP_UP_START_JSON_LIMITS: StrictJsonLimits = Object.freeze({
  maxBytes: 256,
  maxDepth: 2,
  maxNodes: 2,
  maxKeysPerObject: 1,
  maxArrayLength: 0,
  maxStringLength: 64,
  maxNumericTokenLength: 16,
})

export const stepUpStartBodySchema = z
  .object({
    returnTo: z.enum([
      "/en/dashboard/settings/settlement",
      "/ar/dashboard/settings/settlement",
    ]),
  })
  .strict()

export type StepUpStartRouteHandlerDependencies = Readonly<{
  guard?: BrowserMutationGuardDependencies
  requestId?: () => string
  runtimeLoader?: () => Promise<StepUpStartRuntime | { ok: false }>
  now?: () => Date
  startStepUp?: typeof startStepUpSettlementBeneficiaryWrite
}>

export function deriveStepUpStartCredentialKey(
  auth: AuthenticatedAccountApiContext
): string {
  return compositeRateKey(
    "step_up_credential",
    [
      auth.principal.userId.toString(),
      auth.webSession.sessionId,
      "settlement_beneficiary_write",
    ],
    auth.config.requestSecurity.rateLimitKeyMaterial
  )
}

export function createStepUpSettlementBeneficiaryWriteStartHandler(
  dependencies: StepUpStartRouteHandlerDependencies = {}
): (request: Request) => Promise<Response> {
  return async function stepUpSettlementBeneficiaryWriteStartHandler(
    request: Request
  ) {
    const guarded = await runBrowserCookieMutationGuard(
      request,
      {
        actionId: STEP_UP_SETTLEMENT_BENEFICIARY_WRITE_START_ACTION,
        additionalRateLimitPolicies: STEP_UP_START_POLICIES,
        deriveCredentialKey: deriveStepUpStartCredentialKey,
        jsonLimits: STEP_UP_START_JSON_LIMITS,
      },
      dependencies.guard,
      dependencies.requestId?.()
    )

    if (!guarded.ok) {
      return guarded.response
    }

    const requestId = guarded.requestId
    const parsed = stepUpStartBodySchema.safeParse(guarded.body)
    if (!parsed.success) {
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    }

    const finalTarget = finalTargetFromReturnToPath(parsed.data.returnTo)
    if (!finalTarget) {
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    }

    const runtime = dependencies.runtimeLoader
      ? await dependencies.runtimeLoader()
      : await loadStepUpStartRuntime()
    if (!("challengeRepository" in runtime)) {
      return accountApiDependencyUnavailableResponse(requestId)
    }

    const now = (dependencies.now ?? (() => new Date()))()
    const startStepUp =
      dependencies.startStepUp ?? startStepUpSettlementBeneficiaryWrite
    const result = await startStepUp(runtime, {
      userId: guarded.auth.principal.userId.toString(),
      identityLinkId: guarded.auth.principal.identityLinkId,
      webSessionId: guarded.auth.webSession.sessionId,
      securityVersion: guarded.auth.securityVersion,
      finalTarget,
      repositoryContext: {
        ...guarded.auth.repositoryContext,
        actorUserId: guarded.auth.principal.userId,
        securityVersion: guarded.auth.securityVersion,
      },
      requestId,
      now,
    })

    return result.response
  }
}
