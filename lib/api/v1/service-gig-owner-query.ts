import "server-only"

import type { ServiceGigDraftState } from "@/lib/domain/services/gigs/lifecycle"

export const SERVICE_GIG_OWNER_DEFAULT_LIMIT = 20 as const
export const SERVICE_GIG_OWNER_REPOSITORY_MAX_LIMIT = 50 as const
export const SERVICE_GIG_OWNER_MAX_LIMIT = 49 as const
export const SERVICE_GIG_OWNER_MAX_QUERY_BYTES = 4_096 as const
export const SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH = 512 as const

export const SERVICE_GIG_OWNER_ALLOWED_QUERY_KEYS = Object.freeze([
  "cursor",
  "limit",
  "draftState",
] as const)

export type ServiceGigOwnerListQuery = Readonly<{
  cursor: string | null
  limit: number
  draftState: ServiceGigDraftState
}>

type ServiceGigOwnerQueryFailure = Readonly<{
  ok: false
  code: "REQUEST_INVALID" | "VALIDATION_FAILED" | "CURSOR_INVALID"
  status: 400 | 422
}>

export type ServiceGigOwnerQueryParseResult =
  | Readonly<{ ok: true; value: ServiceGigOwnerListQuery }>
  | ServiceGigOwnerQueryFailure

function failure(
  code: ServiceGigOwnerQueryFailure["code"],
  status: ServiceGigOwnerQueryFailure["status"]
): ServiceGigOwnerQueryFailure {
  return Object.freeze({ ok: false, code, status })
}

export function parseServiceGigOwnerListQuery(
  url: URL
): ServiceGigOwnerQueryParseResult {
  const rawQuery = url.search.startsWith("?") ? url.search.slice(1) : url.search
  if (
    new TextEncoder().encode(rawQuery).byteLength >
    SERVICE_GIG_OWNER_MAX_QUERY_BYTES
  ) {
    return failure("REQUEST_INVALID", 400)
  }

  const allowed = new Set<string>(SERVICE_GIG_OWNER_ALLOWED_QUERY_KEYS)
  const values = new Map<string, string>()
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key) || values.has(key)) {
      return failure("REQUEST_INVALID", 400)
    }
    values.set(key, value)
  }

  const draftStateValue = values.get("draftState") ?? "DRAFT"
  if (
    draftStateValue !== "DRAFT" &&
    draftStateValue !== "SUBMITTED" &&
    draftStateValue !== "REJECTED" &&
    draftStateValue !== "ARCHIVED"
  ) {
    return failure("VALIDATION_FAILED", 422)
  }

  const limitValue = values.get("limit")
  let limit: number = SERVICE_GIG_OWNER_DEFAULT_LIMIT
  if (limitValue !== undefined) {
    if (!/^(?:[1-9]|[1-3][0-9]|4[0-9])$/u.test(limitValue)) {
      return failure("VALIDATION_FAILED", 422)
    }
    limit = Number(limitValue)
    if (limit < 1 || limit > SERVICE_GIG_OWNER_MAX_LIMIT) {
      return failure("VALIDATION_FAILED", 422)
    }
  }

  const cursor = values.get("cursor")
  if (
    cursor !== undefined &&
    (cursor.length === 0 || cursor.length > SERVICE_GIG_OWNER_MAX_CURSOR_LENGTH)
  ) {
    return failure("CURSOR_INVALID", 400)
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      cursor: cursor ?? null,
      limit,
      draftState: draftStateValue,
    }),
  })
}
