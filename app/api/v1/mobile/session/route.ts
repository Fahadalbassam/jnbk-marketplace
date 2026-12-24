import "server-only"

import { runMobileBearerRequestGuard } from "@/lib/api/v1/api-mobile-request-guard"
import {
  bootstrapMobileSessionCommand,
  revokeCurrentMobileSessionCommand,
} from "@/lib/api/v1/mobile-session-commands"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import { mobileSessionBootstrapSchema } from "@/lib/contracts/mobile-session-schemas"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  MOBILE_CURRENT_LOGOUT_POLICIES,
  MOBILE_SESSION_BOOTSTRAP_POLICIES,
} from "@/lib/security/rate-limit/policies"

export async function POST(request: Request): Promise<Response> {
  const guarded = await runMobileBearerRequestGuard(request, {
    actionId: "mobile.session.bootstrap",
    bootstrap: true,
    parseJson: true,
    requireIdempotency: true,
    ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES,
  })
  if (!guarded.ok) return guarded.response

  const parsed = mobileSessionBootstrapSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      guarded.requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "One or more fields are not valid.",
      422
    )
  }
  const result = await bootstrapMobileSessionCommand(
    guarded.auth,
    parsed.data,
    guarded.idempotencyKeyFingerprint!,
    digestCanonicalRequest(parsed.data)
  )
  if (!result.ok) {
    const conflict = result.code !== "UNAVAILABLE"
    return apiV1Error(
      guarded.requestId,
      conflict
        ? result.code === "IDEMPOTENCY_CONFLICT"
          ? API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST
          : result.code === "IN_PROGRESS"
            ? API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS
            : API_ERROR_CODES.RESOURCE_STATE_INVALID
        : API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      conflict
        ? "The request conflicts with current state."
        : "A required service is temporarily unavailable.",
      conflict ? 409 : 503
    )
  }
  const session = result.session
  return apiV1Success(
    guarded.requestId,
    {
      deviceSessionId: session.deviceSessionId,
      idleExpiresAt: session.idleExpiresAt.toISOString(),
      absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
      securityVersion: session.securityVersion,
      version: session.version,
    },
    result.reused ? 200 : 201
  )
}

export async function DELETE(request: Request): Promise<Response> {
  const guarded = await runMobileBearerRequestGuard(request, {
    actionId: "mobile.session.logout-current",
    requireIdempotency: true,
    allowCurrentLogoutReplay: true,
    ratePolicies: MOBILE_CURRENT_LOGOUT_POLICIES,
  })
  if (!guarded.ok) return guarded.response
  if (!("deviceSession" in guarded.auth)) {
    return apiV1Error(
      guarded.requestId,
      API_ERROR_CODES.AUTHENTICATION_REQUIRED,
      "Authentication is required.",
      401
    )
  }
  const result = await revokeCurrentMobileSessionCommand(
    guarded.auth,
    guarded.idempotencyKeyFingerprint!,
    digestCanonicalRequest({
      operation: "logout-current",
      deviceSessionId: guarded.auth.deviceSession.deviceSessionId,
    })
  )
  if (!result.ok) {
    return apiV1Error(
      guarded.requestId,
      result.code === "UNAVAILABLE"
        ? API_ERROR_CODES.DEPENDENCY_UNAVAILABLE
        : API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED,
      "The request could not be completed.",
      result.code === "UNAVAILABLE" ? 503 : 409
    )
  }
  return apiV1Success(guarded.requestId, { revoked: true })
}
