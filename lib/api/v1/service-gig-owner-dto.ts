import "server-only"

import { serviceGigDraftContentSchema } from "@/lib/domain/services/gigs/command-schemas"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import type {
  ServiceGigAdminSuppressionState,
  ServiceGigDraftState,
  ServiceGigModerationState,
  ServiceGigReadinessState,
  ServiceGigVisibilityState,
} from "@/lib/domain/services/gigs/lifecycle"
import type {
  ResolvedReleaseRef,
  ServiceGigDraftContent,
} from "@/lib/domain/services/gigs/types"
import type {
  ServiceGigHeadRecord,
  ServiceGigStoredReadiness,
} from "@/lib/db/repositories/service-gig-document"
import type { ServiceGigReleaseRefs } from "@/lib/db/repositories/service-persistence"

export type ServiceGigOwnerReleaseRefDto = Readonly<{
  kind: ResolvedReleaseRef["kind"]
  id: string
  version: string
}>

export type ServiceGigOwnerReleaseRefsDto = Readonly<{
  taxonomy: ServiceGigOwnerReleaseRefDto
  gigSchema: ServiceGigOwnerReleaseRefDto
  briefSchema: ServiceGigOwnerReleaseRefDto | null
}>

export type ServiceGigOwnerStatesDto = Readonly<{
  draftState: ServiceGigDraftState
  readinessState: ServiceGigReadinessState
  moderationState: ServiceGigModerationState
  visibilityState: ServiceGigVisibilityState
  adminSuppressionState: ServiceGigAdminSuppressionState
}>

export type ServiceGigOwnerReadinessDto = Readonly<{
  sourceDraftVersion: number
  issues: readonly Readonly<{ path: string; code: string }>[]
  checkedAt: string
}>

export type ServiceGigOwnerDraftDto = Readonly<{
  serviceId: string
  content: ServiceGigDraftContent
  releaseRefs: ServiceGigOwnerReleaseRefsDto
  states: ServiceGigOwnerStatesDto
  readiness: ServiceGigOwnerReadinessDto | null
  version: number
  createdAt: string
  updatedAt: string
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

function isoTimestamp(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new TypeError("Service Gig owner timestamp is invalid")
  }
  return value.toISOString()
}

function mapReleaseRef(
  release: ResolvedReleaseRef
): ServiceGigOwnerReleaseRefDto {
  return Object.freeze({
    kind: release.kind,
    id: release.id,
    version: release.version,
  })
}

function mapReleaseRefs(
  releaseRefs: ServiceGigReleaseRefs
): ServiceGigOwnerReleaseRefsDto {
  return Object.freeze({
    taxonomy: mapReleaseRef(releaseRefs.taxonomy),
    gigSchema: mapReleaseRef(releaseRefs.gigSchema),
    briefSchema: releaseRefs.briefSchema
      ? mapReleaseRef(releaseRefs.briefSchema)
      : null,
  })
}

function mapStates(record: ServiceGigHeadRecord): ServiceGigOwnerStatesDto {
  return Object.freeze({
    draftState: record.draftState,
    readinessState: record.readinessState,
    moderationState: record.moderationState,
    visibilityState: record.visibilityState,
    adminSuppressionState: record.adminSuppressionState,
  })
}

function mapReadiness(
  readiness: ServiceGigStoredReadiness | null
): ServiceGigOwnerReadinessDto | null {
  if (readiness === null) return null
  return Object.freeze({
    sourceDraftVersion: readiness.sourceDraftVersion,
    issues: Object.freeze(
      readiness.issues.map((issue) =>
        Object.freeze({ path: issue.path, code: issue.code })
      )
    ),
    checkedAt: isoTimestamp(readiness.checkedAt),
  })
}

function mapContent(content: ServiceGigDraftContent): ServiceGigDraftContent {
  const parsed = serviceGigDraftContentSchema.safeParse(content)
  if (!parsed.success) {
    throw new TypeError("Service Gig owner content is invalid")
  }
  return cloneAndDeepFreeze(parsed.data)
}

/** Explicit owner projection. Raw persistence records must never be serialized. */
export function mapServiceGigOwnerDraftDto(
  record: ServiceGigHeadRecord
): ServiceGigOwnerDraftDto {
  return Object.freeze({
    serviceId: record.serviceId,
    content: mapContent(record.content),
    releaseRefs: mapReleaseRefs(record.releaseRefs),
    states: mapStates(record),
    readiness: mapReadiness(record.readiness),
    version: record.version,
    createdAt: isoTimestamp(record.createdAt),
    updatedAt: isoTimestamp(record.updatedAt),
  })
}

/** Smaller owner-list projection with no editable content or release internals. */
export function mapServiceGigOwnerDraftSummaryDto(
  record: ServiceGigHeadRecord
): ServiceGigOwnerDraftSummaryDto {
  const content = mapContent(record.content)
  return Object.freeze({
    serviceId: record.serviceId,
    title: content.title,
    categoryKey: content.categoryKey,
    states: mapStates(record),
    version: record.version,
    createdAt: isoTimestamp(record.createdAt),
    updatedAt: isoTimestamp(record.updatedAt),
  })
}
