import {
  DISCOVERY_ALLOWED_QUERY_KEYS,
  DISCOVERY_DEFAULT_LIMIT,
  DISCOVERY_MAX_LIMIT,
  type DiscoveryLocaleV1,
  type DiscoveryQueryV1,
} from "@/lib/contracts/discovery-v1"

export const DISCOVERY_MAX_QUERY_BYTES = 4_096 as const
export const DISCOVERY_MAX_CURSOR_LENGTH = 512 as const

type DiscoveryQueryFailure = Readonly<{
  ok: false
  code: "REQUEST_INVALID" | "VALIDATION_FAILED" | "CURSOR_INVALID"
  status: 400 | 422
}>

export type DiscoveryQueryParseResult =
  Readonly<{ ok: true; value: DiscoveryQueryV1 }> | DiscoveryQueryFailure

function failure(
  code: DiscoveryQueryFailure["code"],
  status: DiscoveryQueryFailure["status"]
): DiscoveryQueryFailure {
  return Object.freeze({ ok: false, code, status })
}

function oneValue(
  values: ReadonlyMap<string, readonly string[]>,
  key: string
): string | undefined {
  return values.get(key)?.[0]
}

export function parseDiscoveryQuery(url: URL): DiscoveryQueryParseResult {
  const rawQuery = url.search.startsWith("?") ? url.search.slice(1) : url.search
  if (
    new TextEncoder().encode(rawQuery).byteLength > DISCOVERY_MAX_QUERY_BYTES
  ) {
    return failure("REQUEST_INVALID", 400)
  }

  const allowed = new Set<string>(DISCOVERY_ALLOWED_QUERY_KEYS)
  const values = new Map<string, string[]>()
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key)) return failure("REQUEST_INVALID", 400)
    const existing = values.get(key)
    if (existing) return failure("REQUEST_INVALID", 400)
    values.set(key, [value])
  }

  const kind = oneValue(values, "kind")
  if (kind === undefined) return failure("REQUEST_INVALID", 400)
  if (kind !== "listing") return failure("VALIDATION_FAILED", 422)

  const localeValue = oneValue(values, "locale") ?? "en"
  if (localeValue !== "en" && localeValue !== "ar-SA") {
    return failure("VALIDATION_FAILED", 422)
  }
  const locale = localeValue as DiscoveryLocaleV1

  const sort = oneValue(values, "sort") ?? "newest"
  if (sort !== "newest") return failure("VALIDATION_FAILED", 422)

  const limitValue = oneValue(values, "limit")
  let limit: number = DISCOVERY_DEFAULT_LIMIT
  if (limitValue !== undefined) {
    if (!/^(?:[1-9]|[1-4][0-9]|50)$/u.test(limitValue)) {
      return failure("VALIDATION_FAILED", 422)
    }
    limit = Number(limitValue)
    if (limit < 1 || limit > DISCOVERY_MAX_LIMIT) {
      return failure("VALIDATION_FAILED", 422)
    }
  }

  const cursorValue = oneValue(values, "cursor")
  if (
    cursorValue !== undefined &&
    (cursorValue.length === 0 ||
      cursorValue.length > DISCOVERY_MAX_CURSOR_LENGTH)
  ) {
    return failure("CURSOR_INVALID", 400)
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      kind: "listing",
      locale,
      sort: "newest",
      cursor: cursorValue ?? null,
      limit,
    }),
  })
}
