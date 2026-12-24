import {
  LISTING_DETAIL_ALLOWED_QUERY_KEYS,
  type ListingDetailLocaleV1,
} from "@/lib/contracts/listing-detail-v1"

export const LISTING_DETAIL_MAX_QUERY_BYTES = 4_096 as const

type ListingDetailQueryFailure = Readonly<{
  ok: false
  code: "REQUEST_INVALID" | "VALIDATION_FAILED"
  status: 400 | 422
}>

export type ListingDetailQueryParseResult =
  | Readonly<{
      ok: true
      value: Readonly<{ locale: ListingDetailLocaleV1 }>
    }>
  | ListingDetailQueryFailure

function failure(
  code: ListingDetailQueryFailure["code"],
  status: ListingDetailQueryFailure["status"]
): ListingDetailQueryFailure {
  return Object.freeze({ ok: false, code, status })
}

export function parseListingDetailQuery(
  url: URL
): ListingDetailQueryParseResult {
  const rawQuery = url.search.startsWith("?") ? url.search.slice(1) : url.search
  if (
    new TextEncoder().encode(rawQuery).byteLength >
    LISTING_DETAIL_MAX_QUERY_BYTES
  ) {
    return failure("REQUEST_INVALID", 400)
  }

  const allowed = new Set<string>(LISTING_DETAIL_ALLOWED_QUERY_KEYS)
  let locale: string | undefined
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key) || locale !== undefined) {
      return failure("REQUEST_INVALID", 400)
    }
    locale = value
  }

  const projectedLocale = locale ?? "en"
  if (projectedLocale !== "en" && projectedLocale !== "ar-SA") {
    return failure("VALIDATION_FAILED", 422)
  }
  return Object.freeze({
    ok: true,
    value: Object.freeze({ locale: projectedLocale }),
  })
}
