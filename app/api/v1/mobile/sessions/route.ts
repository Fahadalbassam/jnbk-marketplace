import "server-only"

import { runMobileBearerRequestGuard } from "@/lib/api/v1/api-mobile-request-guard"
import { revokeAllMobileSessionsCommand } from "@/lib/api/v1/mobile-session-commands"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { MOBILE_LOGOUT_ALL_POLICIES } from "@/lib/security/rate-limit/policies"

export async function DELETE(request: Request): Promise<Response> {
  const requestDigest = digestCanonicalRequest({ operation: "logout-all" })
  const guarded = await runMobileBearerRequestGuard(request, {
    actionId: "mobile.session.logout-all",
    requireIdempotency: true,
    logoutAllReplayRequestDigest: requestDigest,
    ratePolicies: MOBILE_LOGOUT_ALL_POLICIES,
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
  const result = await revokeAllMobileSessionsCommand(
    guarded.auth,
    guarded.idempotencyKeyFingerprint!,
    requestDigest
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
  return apiV1Success(guarded.requestId, {
    revoked: true,
    securityVersion: result.securityVersion,
  })
}
