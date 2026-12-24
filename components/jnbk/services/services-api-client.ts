import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"
import type { ServiceAuthoringCategorySpec } from "@/lib/services/gigs/authoring-catalog-types"
import type {
  ServiceGigAdminSuppressionState,
  ServiceGigDraftState as DomainServiceGigDraftState,
  ServiceGigModerationState,
  ServiceGigReadinessState,
  ServiceGigVisibilityState,
} from "@/lib/domain/services/gigs/lifecycle"
import type {
  ResolvedReleaseRef,
  ServiceGigDraftContent as DomainServiceGigDraftContent,
} from "@/lib/domain/services/gigs/types"

// ─────────────────────────── DTOs ────────────────────────────

export type ServiceGigDraftState = DomainServiceGigDraftState

export type ServiceGigOwnerStatesDto = Readonly<{
  draftState: ServiceGigDraftState
  readinessState: ServiceGigReadinessState
  moderationState: ServiceGigModerationState
  visibilityState: ServiceGigVisibilityState
  adminSuppressionState: ServiceGigAdminSuppressionState
}>

export type ServiceGigOwnerDraftSummaryDto = Readonly<{
  serviceId: string
  title: string
  categoryKey: string | null
  states: ServiceGigOwnerStatesDto
  version: number
  createdAt: string
  updatedAt: string
}>

export type ServiceGigDraftContent = DomainServiceGigDraftContent

export type ServiceGigOwnerReadinessDto = Readonly<{
  sourceDraftVersion: number
  issues: readonly Readonly<{ path: string; code: string }>[]
  checkedAt: string
}>

export type ServiceGigOwnerReleaseRefDto = Readonly<{
  kind: ResolvedReleaseRef["kind"]
  id: string
  version: string
}>

export type ServiceGigReleaseRefs = Readonly<{
  taxonomy: ServiceGigOwnerReleaseRefDto
  gigSchema: ServiceGigOwnerReleaseRefDto
  briefSchema: ServiceGigOwnerReleaseRefDto | null
}>

export type ServiceGigOwnerDraftDto = Readonly<{
  serviceId: string
  content: ServiceGigDraftContent
  releaseRefs: ServiceGigReleaseRefs
  states: ServiceGigOwnerStatesDto
  readiness: ServiceGigOwnerReadinessDto | null
  version: number
  createdAt: string
  updatedAt: string
}>

export type ServiceGigPatchBody = Readonly<{
  expectedVersion: number
  patch: Partial<ServiceGigDraftContent>
}>

// ─────────────────────────── Error codes ────────────────────────────

export type ServiceApiErrorCode =
  | "VERSION_CONFLICT"
  | "VALIDATION_FAILED"
  | "AUTHORIZATION_DENIED"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_STATE_INVALID"
  | "FEATURE_UNAVAILABLE"
  | "SETTLEMENT_BENEFICIARY_REQUIRED"
  | "PROVIDER_LIMIT_REACHED"
  | "WRITE_OUTCOME_UNCERTAIN"
  | "IDEMPOTENCY_OPERATION_IN_PROGRESS"
  | "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
  | "DEPENDENCY_UNAVAILABLE"
  | "SERVICE_UNAVAILABLE"
  | "unknown"

export type ServicePublicationLifecycleDto = Readonly<{
  serviceId: string
  version: number
  visibilityState: ServiceGigVisibilityState
  activePublication: Readonly<{
    publicationId: string
    revision: number
  }> | null
}>

export type ServicePublicationSubmitDto = Readonly<{
  serviceId: string
  publicationId: string
  revision: number
}>

// ─────────────────────────── Result types ────────────────────────────

export type ServiceListResult =
  | Readonly<{ ok: true; items: readonly ServiceGigOwnerDraftSummaryDto[] }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>

export type ServiceDetailResult =
  | Readonly<{ ok: true; draft: ServiceGigOwnerDraftDto }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>

export type ServiceCreateResult =
  | Readonly<{ ok: true; serviceId: string }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>

export type ServicePatchResult =
  | Readonly<{ ok: true; draft: ServiceGigOwnerDraftDto }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>

// ─────────────────────────── Helpers ────────────────────────────

type ApiEnvelope<T> =
  Readonly<{ data: T }> | Readonly<{ error: Readonly<{ code?: string }> }>

async function parseJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

function mapErrorCode(
  payload: ApiEnvelope<unknown> | null,
  httpStatus: number
): ServiceApiErrorCode {
  const code = payload && "error" in payload ? payload.error.code : undefined
  if (code === "VERSION_CONFLICT") return "VERSION_CONFLICT"
  if (code === "VALIDATION_FAILED") return "VALIDATION_FAILED"
  if (code === "RESOURCE_STATE_INVALID") return "RESOURCE_STATE_INVALID"
  if (code === "SETTLEMENT_BENEFICIARY_REQUIRED")
    return "SETTLEMENT_BENEFICIARY_REQUIRED"
  if (code === "PROVIDER_LIMIT_REACHED") return "PROVIDER_LIMIT_REACHED"
  if (code === "WRITE_OUTCOME_UNCERTAIN") return "WRITE_OUTCOME_UNCERTAIN"
  if (code === "IDEMPOTENCY_OPERATION_IN_PROGRESS")
    return "IDEMPOTENCY_OPERATION_IN_PROGRESS"
  if (code === "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST")
    return "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
  if (code === "DEPENDENCY_UNAVAILABLE") return "DEPENDENCY_UNAVAILABLE"
  if (code === "SERVICE_UNAVAILABLE") return "SERVICE_UNAVAILABLE"
  if (code === "AUTHORIZATION_DENIED" || httpStatus === 403)
    return "AUTHORIZATION_DENIED"
  if (code === "RESOURCE_NOT_FOUND" || httpStatus === 404)
    return "RESOURCE_NOT_FOUND"
  if (code === "FEATURE_UNAVAILABLE") return "FEATURE_UNAVAILABLE"
  if (httpStatus === 503) return "SERVICE_UNAVAILABLE"
  return "unknown"
}

/**
 * Generate a compliant idempotency key.
 * Pattern: /^[A-Za-z0-9._~-]{16,128}$/
 */
export function generateIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, "")
}

// ─────────────────────────── API client functions ────────────────────────────

/** Owner list buckets the committed list query accepts. */
export const SERVICE_DRAFT_STATES = [
  "DRAFT",
  "SUBMITTED",
  "REJECTED",
  "ARCHIVED",
] as const

export type ServiceOwnerListState = (typeof SERVICE_DRAFT_STATES)[number]

export function isServiceOwnerListState(
  value: string
): value is ServiceOwnerListState {
  return (SERVICE_DRAFT_STATES as readonly string[]).includes(value)
}

export async function listServiceDrafts(
  draftState: ServiceOwnerListState = "DRAFT"
): Promise<ServiceListResult> {
  try {
    const response = await fetch(
      `/api/v1/account/services?draftState=${encodeURIComponent(draftState)}`,
      {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      }
    )
    const payload =
      await parseJson<
        ApiEnvelope<
          | ServiceGigOwnerDraftSummaryDto[]
          | { items?: ServiceGigOwnerDraftSummaryDto[] }
        >
      >(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    const items = Array.isArray(payload.data)
      ? payload.data
      : (payload.data?.items ?? [])
    return Object.freeze({ ok: true, items: Object.freeze(items) })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

export async function getServiceDraft(
  serviceId: string
): Promise<ServiceDetailResult> {
  try {
    const response = await fetch(
      `/api/v1/account/services/${encodeURIComponent(serviceId)}`,
      {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      }
    )
    const payload =
      await parseJson<ApiEnvelope<ServiceGigOwnerDraftDto>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({ ok: true, draft: payload.data })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

export async function createServiceDraft(
  idempotencyKey: string,
  contentLocale: "ar" | "en"
): Promise<ServiceCreateResult> {
  try {
    const csrfHeader = await getBrowserMutationCsrfHeader()
    const body = {
      content: {
        contentLocale,
        title: "",
        description: "",
        categoryKey: null,
        selectedSkillIds: [],
        serviceType: null,
        metadataValues: {},
        packageMode: "fixed",
        packages: [],
        extras: [],
        buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
      },
    }
    const response = await fetch("/api/v1/account/services", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
        ...csrfHeader,
      },
      body: JSON.stringify(body),
    })
    const payload =
      await parseJson<ApiEnvelope<ServiceGigOwnerDraftDto>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({ ok: true, serviceId: payload.data.serviceId })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

export async function updateServiceDraft(
  serviceId: string,
  idempotencyKey: string,
  expectedVersion: number,
  patch: Partial<ServiceGigDraftContent>
): Promise<ServicePatchResult> {
  try {
    const csrfHeader = await getBrowserMutationCsrfHeader()
    const body: ServiceGigPatchBody = { expectedVersion, patch }
    const response = await fetch(
      `/api/v1/account/services/${encodeURIComponent(serviceId)}`,
      {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
          ...csrfHeader,
        },
        body: JSON.stringify(body),
      }
    )
    const payload =
      await parseJson<ApiEnvelope<ServiceGigOwnerDraftDto>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({ ok: true, draft: payload.data })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

// ─────────────────────────── Authoring catalog ────────────────────────────

export type ServiceCategorySpecResult =
  | Readonly<{ ok: true; category: ServiceAuthoringCategorySpec | null }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>

/**
 * Loads the governed option catalog for one category from the owner-scoped
 * route. The browser never names a release: the server resolves the exact
 * published artifacts the draft is pinned to.
 */
export async function getAuthoringCategorySpec(
  serviceId: string,
  categoryKey: string,
  locale: "ar" | "en"
): Promise<ServiceCategorySpecResult> {
  try {
    const query = new URLSearchParams({ locale, categoryKey })
    const response = await fetch(
      `/api/v1/account/services/${encodeURIComponent(
        serviceId
      )}/authoring-catalog?${query.toString()}`,
      {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      }
    )
    const payload =
      await parseJson<
        ApiEnvelope<{ category: ServiceAuthoringCategorySpec | null }>
      >(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({ ok: true, category: payload.data.category ?? null })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

// ─────────────────────────── Publication / lifecycle ────────────────────────────

export type ServiceLifecycleCommandResult =
  | Readonly<{ ok: true; lifecycle: ServicePublicationLifecycleDto }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>

export type ServicePublicationSubmitResult =
  | Readonly<{ ok: true; publication: ServicePublicationSubmitDto }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>

async function postOwnerCommand<T>(
  serviceId: string,
  command: string,
  idempotencyKey: string,
  body: Record<string, unknown>
): Promise<
  | Readonly<{ ok: true; data: T }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>
> {
  try {
    const csrfHeader = await getBrowserMutationCsrfHeader()
    const response = await fetch(
      `/api/v1/account/services/${encodeURIComponent(serviceId)}/commands/${command}`,
      {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
          ...csrfHeader,
        },
        body: JSON.stringify(body),
      }
    )
    const payload = await parseJson<ApiEnvelope<T>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({ ok: true, data: payload.data })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

export async function submitServicePublication(
  serviceId: string,
  idempotencyKey: string,
  expectedVersion: number
): Promise<ServicePublicationSubmitResult> {
  const result = await postOwnerCommand<ServicePublicationSubmitDto>(
    serviceId,
    "submit-publication",
    idempotencyKey,
    { expectedVersion }
  )
  if (!result.ok) return result
  return Object.freeze({ ok: true, publication: result.data })
}

export async function pauseServicePublication(
  serviceId: string,
  idempotencyKey: string,
  expectedVersion: number
): Promise<ServiceLifecycleCommandResult> {
  const result = await postOwnerCommand<ServicePublicationLifecycleDto>(
    serviceId,
    "pause",
    idempotencyKey,
    { expectedVersion }
  )
  if (!result.ok) return result
  return Object.freeze({ ok: true, lifecycle: result.data })
}

export async function resumeServicePublication(
  serviceId: string,
  idempotencyKey: string,
  expectedVersion: number
): Promise<ServiceLifecycleCommandResult> {
  const result = await postOwnerCommand<ServicePublicationLifecycleDto>(
    serviceId,
    "resume",
    idempotencyKey,
    { expectedVersion }
  )
  if (!result.ok) return result
  return Object.freeze({ ok: true, lifecycle: result.data })
}

export type ServiceDraftCommandResult =
  | Readonly<{ ok: true; draft: ServiceGigOwnerDraftDto }>
  | Readonly<{ ok: false; code: ServiceApiErrorCode }>

export async function startServiceReplacement(
  serviceId: string,
  idempotencyKey: string,
  expectedVersion: number
): Promise<ServiceDraftCommandResult> {
  const result = await postOwnerCommand<ServiceGigOwnerDraftDto>(
    serviceId,
    "start-replacement",
    idempotencyKey,
    { expectedVersion }
  )
  if (!result.ok) return result
  return Object.freeze({ ok: true, draft: result.data })
}

export async function archiveServiceGig(
  serviceId: string,
  idempotencyKey: string,
  expectedVersion: number,
  reasonCode: string
): Promise<ServiceDraftCommandResult> {
  const result = await postOwnerCommand<ServiceGigOwnerDraftDto>(
    serviceId,
    "archive",
    idempotencyKey,
    { expectedVersion, reasonCode }
  )
  if (!result.ok) return result
  return Object.freeze({ ok: true, draft: result.data })
}
