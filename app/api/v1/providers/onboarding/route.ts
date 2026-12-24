import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { apiV1Success } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import { defaultLocale, isLocale, type Locale } from "@/lib/i18n/locales"
import { LOCALE_COOKIE_KEY, LOCALE_REQUEST_HEADER } from "@/lib/i18n/constants"
import {
  createProviderOnboardingReadDependencies,
  loadProviderOnboardingProjection,
} from "@/lib/providers/onboarding/private-projection-loader"

/**
 * Locale only ever selects between the two published locales; the browser can
 * never supply a label or widen the locale authority.
 */
function resolveRequestLocale(request: Request): Locale {
  const header = request.headers.get(LOCALE_REQUEST_HEADER)
  if (header && isLocale(header)) {
    return header
  }

  const cookieHeader = request.headers.get("cookie")
  if (cookieHeader) {
    for (const part of cookieHeader.split(";")) {
      const separator = part.indexOf("=")
      if (separator < 1) continue
      if (part.slice(0, separator).trim() !== LOCALE_COOKIE_KEY) continue
      const value = decodeURIComponent(part.slice(separator + 1).trim())
      if (isLocale(value)) return value
    }
  }

  return defaultLocale
}

export async function GET(request: Request): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositoryContext } = auth

  let result
  try {
    const client = await connectMongo()
    const db = client.db(auth.config.mongodb.dbName)
    result = await loadProviderOnboardingProjection(
      {
        principal: auth.principal,
        repositoryContext,
        locale: resolveRequestLocale(request),
      },
      createProviderOnboardingReadDependencies(db)
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!result.ok) {
    return result.code === "DEPENDENCY_UNAVAILABLE"
      ? accountApiDependencyUnavailableResponse(repositoryContext.requestId)
      : accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  return apiV1Success(repositoryContext.requestId, result.value)
}
