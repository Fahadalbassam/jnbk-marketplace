import "server-only"

import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"

export async function POST(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: "web.session.logout-all",
    rateLimitTargetKey: "current-user",
    parseJson: false,
  })
  if (!guarded.ok) return guarded.response

  const { auth, requestId } = guarded
  let incremented
  try {
    incremented = await auth.repositories.users.incrementSecurityVersion(
      auth.repositoryContext,
      auth.principal.userId,
      auth.securityVersion
    )
  } catch {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      "A required service is temporarily unavailable.",
      503
    )
  }

  if (!incremented.ok) {
    return apiV1Error(
      requestId,
      incremented.code === "UNAVAILABLE"
        ? API_ERROR_CODES.DEPENDENCY_UNAVAILABLE
        : API_ERROR_CODES.SESSION_REVOKED,
      incremented.code === "UNAVAILABLE"
        ? "A required service is temporarily unavailable."
        : "The session is no longer active.",
      incremented.code === "UNAVAILABLE" ? 503 : 401
    )
  }

  return apiV1Success(requestId, {
    securityVersion: incremented.value.securityVersion,
  })
}
