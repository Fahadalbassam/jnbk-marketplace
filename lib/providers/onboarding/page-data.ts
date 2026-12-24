import "server-only"

import {
  getAuthenticatedAccountApiContext,
  type AccountApiContextFailure,
} from "@/lib/api/v1/account-route-context"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { connectMongo } from "@/lib/db/client"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { Locale } from "@/lib/i18n/locales"
import {
  buildProviderOnboardingPresentationBootstrap,
  type ProviderOnboardingPresentationBootstrap,
} from "@/lib/providers/onboarding/presentation-bootstrap"
import {
  createProviderOnboardingReadDependencies,
  loadProviderOnboardingProjection,
} from "@/lib/providers/onboarding/private-projection-loader"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

export type ProviderOnboardingPageData =
  | Readonly<{ status: "guest" }>
  | Readonly<{ status: "unavailable" }>
  | Readonly<{
      status: "authenticated"
      principal: JnbkPrincipal
      projection: ProviderOnboardingV1
      bootstrap: ProviderOnboardingPresentationBootstrap
    }>
  | Readonly<{
      status: "integrity_failure"
      principal: JnbkPrincipal
    }>

export async function loadProviderOnboardingPageData(
  locale: Locale
): Promise<ProviderOnboardingPageData | AccountApiContextFailure> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) return auth

  if (auth.principal.onboardingState !== "completed") {
    return Object.freeze({ status: "unavailable" })
  }

  let result
  try {
    const client = await connectMongo()
    const db = client.db(auth.config.mongodb.dbName)
    result = await loadProviderOnboardingProjection(
      {
        principal: auth.principal,
        repositoryContext: auth.repositoryContext,
        locale,
      },
      createProviderOnboardingReadDependencies(db)
    )
  } catch {
    return Object.freeze({ status: "unavailable" })
  }

  if (!result.ok) {
    if (result.code === "DATA_INTEGRITY_FAILURE") {
      return Object.freeze({
        status: "integrity_failure",
        principal: auth.principal,
      })
    }
    return Object.freeze({ status: "unavailable" })
  }

  return Object.freeze({
    status: "authenticated",
    principal: auth.principal,
    projection: result.value,
    bootstrap: buildProviderOnboardingPresentationBootstrap(locale),
  })
}

export function isProviderOnboardingGuest(
  data: ProviderOnboardingPageData | AccountApiContextFailure
): data is Readonly<{ status: "guest" }> {
  return "status" in data && data.status === "guest"
}

export function isProviderOnboardingAuthFailure(
  data: ProviderOnboardingPageData | AccountApiContextFailure
): data is AccountApiContextFailure {
  return "ok" in data && data.ok === false
}

export function isProviderOnboardingGuestFromFailure(
  failure: AccountApiContextFailure
): boolean {
  return (
    failure.code === API_ERROR_CODES.AUTHENTICATION_REQUIRED ||
    failure.code === API_ERROR_CODES.SESSION_REVOKED ||
    failure.code === API_ERROR_CODES.AUTHENTICATION_INVALID
  )
}
