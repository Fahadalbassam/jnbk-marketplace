import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runMobileBearerRequestGuard } from "@/lib/api/v1/api-mobile-request-guard"
import { apiV1Success } from "@/lib/contracts/api-v1-response"
import { MOBILE_SELF_READ_POLICIES } from "@/lib/security/rate-limit/policies"

export async function GET(request?: Request): Promise<Response> {
  const mobileSelected = request?.headers.has("authorization") ?? false
  const mobile = mobileSelected
    ? await runMobileBearerRequestGuard(request!, {
        actionId: "mobile.me.read",
        ratePolicies: MOBILE_SELF_READ_POLICIES,
      })
    : null
  if (mobile && !mobile.ok) return mobile.response

  const auth = mobile?.ok
    ? mobile.auth
    : await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositories, repositoryContext } = auth

  let profile
  try {
    profile = await repositories.profiles.findByOwner(repositoryContext, {
      ownerUserId: auth.principal.userId,
    })
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!profile.ok || !profile.value) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  return apiV1Success(repositoryContext.requestId, {
    userId: auth.principal.userId,
    displayName: profile.value.displayName,
    avatarUrl: null,
    locale: auth.principal.locale,
    accountState: auth.principal.accountState,
    capabilityHints: [],
    profileVersion: profile.value.version,
    securityVersion: auth.securityVersion,
  })
}
