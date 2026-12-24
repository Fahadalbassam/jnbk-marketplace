import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { providerProfileMutationFailureResponse } from "@/lib/api/v1/provider-profile-mutation-response"
import { apiV1Success } from "@/lib/contracts/api-v1-response"
import { defaultLocale, isLocale, type Locale } from "@/lib/i18n/locales"
import { LOCALE_COOKIE_KEY, LOCALE_REQUEST_HEADER } from "@/lib/i18n/constants"
import {
  createProviderActiveProfileMutationDependencies,
  loadActiveProviderPrivateProfile,
} from "@/lib/providers/profile/application"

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
    result = await loadActiveProviderPrivateProfile(
      {
        principal: auth.principal,
        repositoryContext,
        locale: resolveRequestLocale(request),
      },
      createProviderActiveProfileMutationDependencies(auth.repositories)
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!result.ok) {
    return providerProfileMutationFailureResponse(
      repositoryContext.requestId,
      result.code
    )
  }

  return apiV1Success(repositoryContext.requestId, result.value)
}
