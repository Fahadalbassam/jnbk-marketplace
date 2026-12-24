import "server-only"

import {
  startPhoneVerification,
  verifyPhoneVerification,
} from "@/lib/account/phone-verification/application"
import type { AccountPhoneVerificationRuntime } from "@/lib/account/phone-verification/runtime"
import {
  PHONE_SEND_JSON_LIMITS,
  PHONE_VERIFICATION_SEND_ACTION,
  PHONE_VERIFICATION_VERIFY_ACTION,
  PHONE_VERIFY_JSON_LIMITS,
  type AccountPhoneVerificationRuntimeLoaderDependencies,
  accountPhoneVerificationSendSchema,
  accountPhoneVerificationVerifySchema,
  createPhoneVerificationCommandContext,
  loadAccountPhoneVerificationRuntime,
  phoneVerificationFailureResponse,
  projectPhoneVerificationStartSuccess,
  projectPhoneVerificationVerifySuccess,
  readPhoneVerificationSendIdempotency,
} from "@/lib/api/v1/account-phone-verification-route"
import {
  runBrowserCookieMutationGuard,
  type BrowserMutationGuardDependencies,
} from "@/lib/api/v1/api-browser-mutation-guard"
import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"

export type AccountPhoneVerificationRouteHandlerDependencies = Readonly<{
  /** Leaf dependencies for the real browser mutation guard. */
  guard?: BrowserMutationGuardDependencies
  /** Deterministic request identity for composition tests. */
  requestId?: () => string
  /** Leaf overrides while retaining the production runtime loader/factory. */
  runtimeLoader?: AccountPhoneVerificationRuntimeLoaderDependencies
  /** Trusted server clock. */
  now?: () => Date
}>

async function runPhoneMutationGuard(
  request: Request,
  action: Parameters<typeof runBrowserCookieMutationGuard>[1],
  dependencies: AccountPhoneVerificationRouteHandlerDependencies
) {
  if (!dependencies.guard && !dependencies.requestId) {
    return runBrowserCookieMutationGuard(request, action)
  }
  return runBrowserCookieMutationGuard(
    request,
    action,
    dependencies.guard,
    dependencies.requestId?.()
  )
}

function loadPhoneRuntime(
  auth: AuthenticatedAccountApiContext,
  dependencies: AccountPhoneVerificationRouteHandlerDependencies
): Promise<AccountPhoneVerificationRuntime> {
  return dependencies.runtimeLoader
    ? loadAccountPhoneVerificationRuntime(auth, dependencies.runtimeLoader)
    : loadAccountPhoneVerificationRuntime(auth)
}

/** Production-default SEND handler with injectable leaf boundaries for tests. */
export function createAccountPhoneVerificationSendHandler(
  dependencies: AccountPhoneVerificationRouteHandlerDependencies = {}
): (request: Request) => Promise<Response> {
  return async function accountPhoneVerificationSendHandler(request) {
    const guarded = await runPhoneMutationGuard(
      request,
      {
        actionId: PHONE_VERIFICATION_SEND_ACTION,
        rateLimitCost: 1,
        jsonLimits: PHONE_SEND_JSON_LIMITS,
      },
      dependencies
    )
    if (!guarded.ok) return guarded.response
    const requestId = guarded.requestId

    const parsed = accountPhoneVerificationSendSchema.safeParse(guarded.body)
    if (!parsed.success) {
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    }
    const idempotency = readPhoneVerificationSendIdempotency(
      request.headers,
      guarded.auth
    )
    if (!idempotency.ok) return idempotency.response

    let runtime: AccountPhoneVerificationRuntime
    try {
      runtime = await loadPhoneRuntime(guarded.auth, dependencies)
    } catch {
      return phoneVerificationFailureResponse(requestId, {
        ok: false,
        code: "DEPENDENCY_UNAVAILABLE",
      })
    }
    const now = (dependencies.now ?? (() => new Date()))()
    let result
    try {
      result = await startPhoneVerification(
        createPhoneVerificationCommandContext(
          guarded.auth,
          runtime,
          guarded.metadata.networkDigest,
          now,
          idempotency.keyFingerprint
        ),
        parsed.data,
        runtime.application
      )
    } catch {
      return phoneVerificationFailureResponse(requestId, {
        ok: false,
        code: "WRITE_OUTCOME_UNCERTAIN",
      })
    }
    return result.ok
      ? apiV1Success(
          requestId,
          projectPhoneVerificationStartSuccess(result, now)
        )
      : phoneVerificationFailureResponse(requestId, result, {
          includeDevelopmentDiagnostics:
            guarded.auth.config.runtime?.appEnv === "development",
        })
  }
}

/** Production-default VERIFY handler with injectable leaf boundaries for tests. */
export function createAccountPhoneVerificationVerifyHandler(
  dependencies: AccountPhoneVerificationRouteHandlerDependencies = {}
): (request: Request) => Promise<Response> {
  return async function accountPhoneVerificationVerifyHandler(request) {
    const guarded = await runPhoneMutationGuard(
      request,
      {
        actionId: PHONE_VERIFICATION_VERIFY_ACTION,
        rateLimitCost: 1,
        jsonLimits: PHONE_VERIFY_JSON_LIMITS,
      },
      dependencies
    )
    if (!guarded.ok) return guarded.response
    const requestId = guarded.requestId

    const parsed = accountPhoneVerificationVerifySchema.safeParse(guarded.body)
    if (!parsed.success) {
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    }

    let runtime: AccountPhoneVerificationRuntime
    try {
      runtime = await loadPhoneRuntime(guarded.auth, dependencies)
    } catch {
      return phoneVerificationFailureResponse(requestId, {
        ok: false,
        code: "DEPENDENCY_UNAVAILABLE",
      })
    }
    let result
    try {
      result = await verifyPhoneVerification(
        createPhoneVerificationCommandContext(
          guarded.auth,
          runtime,
          guarded.metadata.networkDigest,
          (dependencies.now ?? (() => new Date()))()
        ),
        { challengeId: parsed.data.challengeId, otp: parsed.data.code },
        runtime.application
      )
    } catch {
      return phoneVerificationFailureResponse(requestId, {
        ok: false,
        code: "WRITE_OUTCOME_UNCERTAIN",
      })
    }
    return result.ok
      ? apiV1Success(requestId, projectPhoneVerificationVerifySuccess(result))
      : phoneVerificationFailureResponse(requestId, result, {
          includeDevelopmentDiagnostics:
            guarded.auth.config.runtime?.appEnv === "development",
        })
  }
}
