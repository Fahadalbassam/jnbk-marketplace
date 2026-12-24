import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import {
  createPrivateServiceDraftRouteContext,
  loadPrivateServiceDraftRouteDependencies,
  privateServiceDraftFailureResponse,
} from "@/lib/api/v1/private-service-draft-route"
import { apiV1Success } from "@/lib/contracts/api-v1-response"
import { CANONICAL_IDENTIFIER_PATTERN } from "@/lib/domain/services/gigs/normalization"
import type { ServiceGigContentLocale } from "@/lib/domain/services/gigs/types"
import {
  listServiceAuthoringCategories,
  resolveServiceAuthoringCategorySpec,
} from "@/lib/services/gigs/authoring-catalog"
import { readPrivateServiceDraft } from "@/lib/services/gigs/private-draft-application"

type ServiceCatalogRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string }>>
}>

const CATEGORY_KEY_MAX_LENGTH = 128

function parseLocale(value: string | null): ServiceGigContentLocale | null {
  return value === "ar" || value === "en" ? value : null
}

function parseCategoryKey(value: string | null): string | null | undefined {
  if (value === null) return null
  if (value.length > CATEGORY_KEY_MAX_LENGTH) return undefined
  return CANONICAL_IDENTIFIER_PATTERN.test(value) ? value : undefined
}

/**
 * Owner-scoped read of the governed authoring option catalog for one draft.
 *
 * The draft is loaded first so the projection always uses the exact published
 * releases that draft is pinned to. The browser never names a release, and a
 * caller who does not own the draft gets the same `RESOURCE_NOT_FOUND` the
 * owner read returns.
 */
export async function GET(
  request: Request,
  routeContext: ServiceCatalogRouteContext
): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return privateServiceDraftFailureResponse(requestId, "VALIDATION_FAILED")
  }

  const locale = parseLocale(url.searchParams.get("locale"))
  if (locale === null) {
    return privateServiceDraftFailureResponse(requestId, "VALIDATION_FAILED")
  }

  const categoryKey = parseCategoryKey(url.searchParams.get("categoryKey"))
  if (categoryKey === undefined) {
    return privateServiceDraftFailureResponse(requestId, "VALIDATION_FAILED")
  }

  let dependencies
  try {
    dependencies = await loadPrivateServiceDraftRouteDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let draft
  try {
    draft = await readPrivateServiceDraft(
      createPrivateServiceDraftRouteContext(auth),
      serviceId,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!draft.ok) {
    return privateServiceDraftFailureResponse(requestId, draft.code)
  }

  const taxonomyReleaseId = draft.value.releaseRefs.taxonomy.id
  const gigSchemaReleaseId = draft.value.releaseRefs.gigSchema.id

  try {
    if (categoryKey === null) {
      return apiV1Success(
        requestId,
        Object.freeze({
          categories: listServiceAuthoringCategories(
            taxonomyReleaseId,
            locale
          ),
        })
      )
    }
    return apiV1Success(
      requestId,
      Object.freeze({
        category: resolveServiceAuthoringCategorySpec(
          taxonomyReleaseId,
          gigSchemaReleaseId,
          categoryKey,
          locale
        ),
      })
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
}
