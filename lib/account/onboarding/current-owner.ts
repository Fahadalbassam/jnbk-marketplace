import "server-only"

import {
  loadOwnerOnboardingDto,
  type OwnerOnboardingDto,
  type OwnerOnboardingResult,
} from "@/lib/account/onboarding/application"
import {
  getAuthenticatedAccountApiContext,
  getAuthenticatedAccountApiContextWithRegistrationHints,
  type AccountApiContextFailure,
} from "@/lib/api/v1/account-route-context"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { UpstreamRegistrationProfileHints } from "@/lib/auth/upstream-registration-profile-hints"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"

export type CurrentOwnerOnboardingDtoResult =
  OwnerOnboardingResult<OwnerOnboardingDto> | AccountApiContextFailure

export type CurrentOwnerOnboardingPageData =
  | Readonly<{ status: "guest" }>
  | Readonly<{ status: "unavailable" }>
  | Readonly<{
      status: "authenticated"
      principal: JnbkPrincipal
      registrationProfileHints: UpstreamRegistrationProfileHints
      onboarding: OwnerOnboardingResult<OwnerOnboardingDto> | null
    }>

/** Server-page adapter: authenticates and always derives the owner server-side. */
export async function loadCurrentOwnerOnboardingDto(): Promise<CurrentOwnerOnboardingDtoResult> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) return auth

  return loadOwnerOnboardingDto(
    {
      principal: auth.principal,
      repositoryContext: auth.repositoryContext,
    },
    {
      users: auth.repositories.users,
      profiles: auth.repositories.profiles,
    }
  )
}

/** One-session/one-principal page adapter with only a strict safe hint. */
export async function loadCurrentOwnerOnboardingPageData(): Promise<CurrentOwnerOnboardingPageData> {
  const auth = await getAuthenticatedAccountApiContextWithRegistrationHints()
  if (!auth.ok) {
    return Object.freeze({
      status:
        auth.code === API_ERROR_CODES.AUTHENTICATION_REQUIRED &&
        auth.loginEnabled
          ? "guest"
          : "unavailable",
    })
  }

  const onboarding =
    auth.principal.onboardingState === "completed"
      ? null
      : await loadOwnerOnboardingDto(
          {
            principal: auth.principal,
            repositoryContext: auth.repositoryContext,
          },
          {
            users: auth.repositories.users,
            profiles: auth.repositories.profiles,
          }
        )

  return Object.freeze({
    status: "authenticated",
    principal: auth.principal,
    registrationProfileHints:
      auth.principal.onboardingState === "completed"
        ? Object.freeze({})
        : auth.registrationProfileHints,
    onboarding,
  })
}
