import "server-only"

import {
  buildCredentialMethodSummary,
  buildUnknownCredentialMethodSummary,
} from "@/lib/account/credential-method"
import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { apiV1Success } from "@/lib/contracts/api-v1-response"

export async function GET(): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositories, repositoryContext } = auth

  let link
  try {
    link = await repositories.identityLinks.findByLinkId(
      repositoryContext,
      auth.principal.identityLinkId
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!link.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  const summary =
    link.value?.status === "active"
      ? buildCredentialMethodSummary(link.value.connection)
      : buildUnknownCredentialMethodSummary()

  return apiV1Success(repositoryContext.requestId, summary)
}
