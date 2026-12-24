import "server-only"

import { accountApiInternalErrorResponse } from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { providerProfileMutationFailureResponse } from "@/lib/api/v1/provider-profile-mutation-response"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { providerProfessionalProfileUpdateSchema } from "@/lib/contracts/provider-profile-schemas"
import { defaultLocale, isLocale, type Locale } from "@/lib/i18n/locales"
import { LOCALE_COOKIE_KEY, LOCALE_REQUEST_HEADER } from "@/lib/i18n/constants"
import {
  createProviderActiveProfileMutationDependencies,
  updateActiveProviderProfessionalProfile,
} from "@/lib/providers/profile/application"

const OPERATION = "provider.profile.professional-profile.update"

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

export async function PUT(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: OPERATION,
  })
  if (!guarded.ok) {
    return guarded.response
  }
  const auth = guarded.auth
  const { repositories, repositoryContext } = auth

  const parsed = providerProfessionalProfileUpdateSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "One or more fields are not valid.",
      422
    )
  }

  let result
  try {
    result = await updateActiveProviderProfessionalProfile(
      {
        principal: auth.principal,
        repositoryContext,
        locale: resolveRequestLocale(request),
      },
      {
        expectedVersion: parsed.data.expectedVersion,
        publicTitle: parsed.data.publicTitle,
        publicSummary: parsed.data.publicSummary,
        skillIds: parsed.data.skillIds,
        languageCodes: parsed.data.languageCodes,
      },
      createProviderActiveProfileMutationDependencies(repositories)
    )
  } catch {
    return accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  if (!result.ok) {
    return providerProfileMutationFailureResponse(
      repositoryContext.requestId,
      result.code
    )
  }

  return apiV1Success(repositoryContext.requestId, result.value)
}
