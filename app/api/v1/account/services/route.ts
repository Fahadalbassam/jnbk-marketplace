import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  createPrivateServiceDraftRouteContext,
  loadPrivateServiceDraftRouteDependencies,
  privateServiceDraftFailureResponse,
  readPrivateServiceDraftIdempotency,
  serviceGigOwnerQueryFailureResponse,
} from "@/lib/api/v1/private-service-draft-route"
import {
  decodeServiceGigOwnerCursor,
  encodeServiceGigOwnerCursor,
  serviceGigOwnerCursorIdentity,
} from "@/lib/api/v1/service-gig-owner-cursor"
import { parseServiceGigOwnerListQuery } from "@/lib/api/v1/service-gig-owner-query"
import { apiV1PageSuccess, apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  CREATE_PRIVATE_SERVICE_DRAFT_OPERATION,
  createPrivateServiceDraft,
  listPrivateServiceDrafts,
  resolvePrivateServiceDraftOwnerScope,
} from "@/lib/services/gigs/private-draft-application"

export async function POST(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: CREATE_PRIVATE_SERVICE_DRAFT_OPERATION,
    rateLimitCost: 2,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId

  const idempotency = readPrivateServiceDraftIdempotency(request.headers, auth)
  if (!idempotency.ok) return idempotency.response

  let dependencies
  try {
    dependencies = await loadPrivateServiceDraftRouteDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await createPrivateServiceDraft(
      createPrivateServiceDraftRouteContext(auth),
      guarded.body,
      idempotency.keyFingerprint,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) {
    return privateServiceDraftFailureResponse(requestId, result.code)
  }
  return apiV1Success(requestId, result.value, result.statusCode ?? 201)
}

export async function GET(request: Request): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const requestId = auth.repositoryContext.requestId

  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return serviceGigOwnerQueryFailureResponse(requestId, {
      ok: false,
      code: "REQUEST_INVALID",
      status: 400,
    })
  }
  const parsedQuery = parseServiceGigOwnerListQuery(url)
  if (!parsedQuery.ok) {
    return serviceGigOwnerQueryFailureResponse(requestId, parsedQuery)
  }

  let dependencies
  try {
    dependencies = await loadPrivateServiceDraftRouteDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
  const context = createPrivateServiceDraftRouteContext(auth)

  let scopeResult
  try {
    scopeResult = await resolvePrivateServiceDraftOwnerScope(
      context,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!scopeResult.ok) {
    return privateServiceDraftFailureResponse(requestId, scopeResult.code)
  }

  let cursorIdentity
  let cursor
  try {
    cursorIdentity = serviceGigOwnerCursorIdentity({
      ...scopeResult.value,
      draftState: parsedQuery.value.draftState,
    })
    cursor = parsedQuery.value.cursor
      ? decodeServiceGigOwnerCursor(
          parsedQuery.value.cursor,
          cursorIdentity,
          auth.config.session.secret
        )
      : undefined
  } catch {
    return privateServiceDraftFailureResponse(requestId, "CURSOR_INVALID")
  }

  let result
  try {
    result = await listPrivateServiceDrafts(
      context,
      {
        draftState: parsedQuery.value.draftState,
        limit: parsedQuery.value.limit,
        ...(cursor ? { cursor } : {}),
      },
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) {
    return privateServiceDraftFailureResponse(requestId, result.code)
  }
  if (result.value.hasMore !== (result.value.nextPosition !== null)) {
    return accountApiInternalErrorResponse(requestId)
  }

  let nextCursor: string | null
  try {
    nextCursor = result.value.nextPosition
      ? encodeServiceGigOwnerCursor(
          result.value.nextPosition,
          cursorIdentity,
          auth.config.session.secret
        )
      : null
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  return apiV1PageSuccess(
    requestId,
    result.value.items,
    Object.freeze({ nextCursor, hasMore: result.value.hasMore })
  )
}
