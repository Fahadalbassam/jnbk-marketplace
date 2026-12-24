import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { addressPatchSchema } from "@/lib/contracts/account-schemas"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { mapAddressToV1 } from "@/lib/db/repositories/address-document"

type RouteContext = Readonly<{
  params: Promise<{ addressId: string }>
}>

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { addressId } = await context.params
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositories, repositoryContext } = auth

  let address
  try {
    address = await repositories.addresses.findByOwnerAndId(
      repositoryContext,
      { ownerUserId: auth.principal.userId },
      addressId
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!address.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!address.value) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
      "The requested resource is not available.",
      404
    )
  }

  return apiV1Success(repositoryContext.requestId, mapAddressToV1(address.value))
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  const { addressId } = await context.params
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: "account.address.patch",
  })
  if (!guarded.ok) {
    return guarded.response
  }
  const auth = guarded.auth
  const { repositories, repositoryContext } = auth

  const parsed = addressPatchSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "One or more fields are not valid.",
      422
    )
  }

  const { expectedVersion, ...patch } = parsed.data
  let updated
  try {
    updated = await repositories.addresses.updateByOwner(
      repositoryContext,
      { ownerUserId: auth.principal.userId },
      addressId,
      expectedVersion,
      patch
    )
  } catch {
    return accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  if (!updated.ok) {
    const code =
      updated.code === "VERSION_CONFLICT"
        ? API_ERROR_CODES.VERSION_CONFLICT
        : API_ERROR_CODES.RESOURCE_NOT_FOUND
    const status = updated.code === "VERSION_CONFLICT" ? 409 : 404
    return apiV1Error(
      repositoryContext.requestId,
      code,
      "The address could not be updated.",
      status
    )
  }

  return apiV1Success(repositoryContext.requestId, mapAddressToV1(updated.value))
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  const { addressId } = await context.params
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: "account.address.delete",
    parseJson: false,
  })
  if (!guarded.ok) {
    return guarded.response
  }
  const auth = guarded.auth
  const { repositories, repositoryContext } = auth

  let existing
  try {
    existing = await repositories.addresses.findByOwnerAndId(
      repositoryContext,
      { ownerUserId: auth.principal.userId },
      addressId
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!existing.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!existing.value) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
      "The requested resource is not available.",
      404
    )
  }

  let deleted
  try {
    deleted = await repositories.addresses.softDeleteByOwner(
      repositoryContext,
      { ownerUserId: auth.principal.userId },
      addressId,
      existing.value.version
    )
  } catch {
    return accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  if (!deleted.ok) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VERSION_CONFLICT,
      "The address could not be deleted.",
      409
    )
  }

  return apiV1Success(repositoryContext.requestId, { addressId, removed: true })
}
