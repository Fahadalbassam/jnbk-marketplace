import "server-only"

import {
  accountApiContextFailureResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  CSRF_HEADER_NAME,
  deriveCsrfSessionBinding,
  issueCsrfToken,
} from "@/lib/security/csrf"
import {
  assertTrustedProxyConfigured,
  rejectUntrustedForwardedHost,
  validateSourceOrigin,
  validateTargetHost,
} from "@/lib/security/request-origin"
import {
  readSourceOriginHeader,
  readTargetHostHeader,
} from "@/lib/security/request-origin/request-headers"

function resolveScheme(appOrigin: string, appEnv: string): "http" | "https" {
  if (appEnv === "production") {
    return "https"
  }
  try {
    return new URL(appOrigin).protocol === "https:" ? "https" : "http"
  } catch {
    return "http"
  }
}

export async function GET(request: Request): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }

  const { config, repositoryContext } = auth
  const requestId = repositoryContext.requestId
  const hostConfig = config.requestSecurity

  if (
    !assertTrustedProxyConfigured(
      hostConfig.trustedProxy,
      config.runtime.appEnv
    )
  ) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      "A required service is temporarily unavailable.",
      503
    )
  }

  if (
    rejectUntrustedForwardedHost(
      request.headers,
      hostConfig.trustedProxy,
      config.runtime.appEnv
    )
  ) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.ORIGIN_DENIED,
      "The request origin is not permitted.",
      403
    )
  }

  const scheme = resolveScheme(config.runtime.appOrigin, config.runtime.appEnv)
  const hostValidation = validateTargetHost(
    readTargetHostHeader(request, config.runtime.appEnv),
    request.headers.get("x-forwarded-host"),
    scheme,
    hostConfig
  )
  if (!hostValidation.ok) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.ORIGIN_DENIED,
      "The request origin is not permitted.",
      403
    )
  }

  const originValidation = validateSourceOrigin(
    readSourceOriginHeader(request, config.runtime.appEnv),
    request.headers.get("referer"),
    hostValidation.host,
    hostConfig
  )
  if (!originValidation.ok) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.ORIGIN_DENIED,
      "The request origin is not permitted.",
      403
    )
  }

  const binding = deriveCsrfSessionBinding(
    config.session.secret,
    auth.webSessionRef
  )
  const issued = issueCsrfToken(config.session.secret, binding)

  const response = apiV1Success(requestId, {
    csrfToken: issued.token,
    headerName: CSRF_HEADER_NAME,
    expiresAt: issued.expiresAt.toISOString(),
  })
  response.headers.set("Cache-Control", "no-store")
  return response
}
