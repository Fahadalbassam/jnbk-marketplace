import {
  PUBLIC_SERVICE_DEFAULT_LIMIT,
  PUBLIC_SERVICE_LIST_ALLOWED_QUERY_KEYS,
  PUBLIC_SERVICE_MAX_LIMIT,
  type PublicServiceListQueryV1,
  type PublicServiceLocaleV1,
  type PublicServicePriceDirectionV1,
} from "@/lib/contracts/services/public-service-v1"
import { parseCanonicalToken } from "@/lib/db/repositories/service-persistence"
import { parseProviderPublicHandle } from "@/lib/domain/providers/provider-profile"

export const PUBLIC_SERVICE_MAX_QUERY_BYTES = 4_096 as const
export const PUBLIC_SERVICE_MAX_CURSOR_LENGTH = 512 as const

type PublicServiceQueryFailure = Readonly<{
  ok: false
  code: "REQUEST_INVALID" | "VALIDATION_FAILED" | "CURSOR_INVALID"
  status: 400 | 422
}>

export type PublicServiceQueryParseResult =
  Readonly<{ ok: true; value: PublicServiceListQueryV1 }> | PublicServiceQueryFailure

function failure(
  code: PublicServiceQueryFailure["code"],
  status: PublicServiceQueryFailure["status"]
): PublicServiceQueryFailure {
  return Object.freeze({ ok: false, code, status })
}

function oneValue(
  values: ReadonlyMap<string, readonly string[]>,
  key: string
): string | undefined {
  return values.get(key)?.[0]
}

function hasAny(
  values: ReadonlyMap<string, readonly string[]>,
  keys: readonly string[]
): boolean {
  return keys.some((key) => values.has(key))
}

function parseLimit(limitValue: string | undefined): number | PublicServiceQueryFailure {
  if (limitValue === undefined) return PUBLIC_SERVICE_DEFAULT_LIMIT
  if (!/^(?:[1-9]|[1-4][0-9]|50)$/u.test(limitValue)) {
    return failure("VALIDATION_FAILED", 422)
  }
  const limit = Number(limitValue)
  if (limit < 1 || limit > PUBLIC_SERVICE_MAX_LIMIT) {
    return failure("VALIDATION_FAILED", 422)
  }
  return limit
}

function parseCanonicalMoneyMinor(
  value: string
): bigint | PublicServiceQueryFailure {
  if (!/^(?:0|[1-9][0-9]*)$/u.test(value)) {
    return failure("VALIDATION_FAILED", 422)
  }
  try {
    return BigInt(value)
  } catch {
    return failure("VALIDATION_FAILED", 422)
  }
}

export function parsePublicServiceListQuery(url: URL): PublicServiceQueryParseResult {
  const rawQuery = url.search.startsWith("?") ? url.search.slice(1) : url.search
  if (
    new TextEncoder().encode(rawQuery).byteLength > PUBLIC_SERVICE_MAX_QUERY_BYTES
  ) {
    return failure("REQUEST_INVALID", 400)
  }

  const allowed = new Set<string>(PUBLIC_SERVICE_LIST_ALLOWED_QUERY_KEYS)
  const values = new Map<string, string[]>()
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key)) return failure("REQUEST_INVALID", 400)
    const existing = values.get(key)
    if (existing) return failure("REQUEST_INVALID", 400)
    values.set(key, [value])
  }

  const localeValue = oneValue(values, "locale") ?? "en"
  if (localeValue !== "en" && localeValue !== "ar-SA") {
    return failure("VALIDATION_FAILED", 422)
  }
  const locale = localeValue as PublicServiceLocaleV1

  const mode = oneValue(values, "mode") ?? "newest"
  if (
    mode !== "newest" &&
    mode !== "category" &&
    mode !== "skill" &&
    mode !== "provider" &&
    mode !== "price"
  ) {
    return failure("VALIDATION_FAILED", 422)
  }

  const limitParsed = parseLimit(oneValue(values, "limit"))
  if (typeof limitParsed !== "number") return limitParsed
  const limit = limitParsed

  const cursorValue = oneValue(values, "cursor")
  if (
    cursorValue !== undefined &&
    (cursorValue.length === 0 ||
      cursorValue.length > PUBLIC_SERVICE_MAX_CURSOR_LENGTH)
  ) {
    return failure("CURSOR_INVALID", 400)
  }
  const cursor = cursorValue ?? null

  if (mode === "newest") {
    if (
      hasAny(values, [
        "categoryKey",
        "skillId",
        "providerHandle",
        "currency",
        "direction",
        "minPrice",
        "maxPrice",
      ])
    ) {
      return failure("VALIDATION_FAILED", 422)
    }
    return Object.freeze({
      ok: true,
      value: Object.freeze({ locale, mode: "newest", cursor, limit }),
    })
  }

  if (mode === "category") {
    const categoryKey = oneValue(values, "categoryKey")
    if (!categoryKey) return failure("VALIDATION_FAILED", 422)
    try {
      parseCanonicalToken(categoryKey, "Public Service categoryKey")
    } catch {
      return failure("VALIDATION_FAILED", 422)
    }
    if (
      hasAny(values, [
        "skillId",
        "providerHandle",
        "currency",
        "direction",
        "minPrice",
        "maxPrice",
      ])
    ) {
      return failure("VALIDATION_FAILED", 422)
    }
    return Object.freeze({
      ok: true,
      value: Object.freeze({ locale, mode: "category", categoryKey, cursor, limit }),
    })
  }

  if (mode === "skill") {
    const skillId = oneValue(values, "skillId")
    if (!skillId) return failure("VALIDATION_FAILED", 422)
    try {
      parseCanonicalToken(skillId, "Public Service skillId")
    } catch {
      return failure("VALIDATION_FAILED", 422)
    }
    if (
      hasAny(values, [
        "categoryKey",
        "providerHandle",
        "currency",
        "direction",
        "minPrice",
        "maxPrice",
      ])
    ) {
      return failure("VALIDATION_FAILED", 422)
    }
    return Object.freeze({
      ok: true,
      value: Object.freeze({ locale, mode: "skill", skillId, cursor, limit }),
    })
  }

  if (mode === "provider") {
    const providerHandleRaw = oneValue(values, "providerHandle")
    if (!providerHandleRaw) return failure("VALIDATION_FAILED", 422)
    let providerHandle: string
    try {
      providerHandle = parseProviderPublicHandle(providerHandleRaw)
    } catch {
      return failure("VALIDATION_FAILED", 422)
    }
    if (
      hasAny(values, [
        "categoryKey",
        "skillId",
        "currency",
        "direction",
        "minPrice",
        "maxPrice",
      ])
    ) {
      return failure("VALIDATION_FAILED", 422)
    }
    return Object.freeze({
      ok: true,
      value: Object.freeze({
        locale,
        mode: "provider",
        providerHandle,
        cursor,
        limit,
      }),
    })
  }

  const currency = oneValue(values, "currency")
  const direction = oneValue(values, "direction") ?? "asc"
  if (!currency || !/^[A-Z]{3}$/u.test(currency)) {
    return failure("VALIDATION_FAILED", 422)
  }
  if (direction !== "asc" && direction !== "desc") {
    return failure("VALIDATION_FAILED", 422)
  }
  if (
    hasAny(values, ["categoryKey", "skillId", "providerHandle"])
  ) {
    return failure("VALIDATION_FAILED", 422)
  }
  const minPriceRaw = oneValue(values, "minPrice")
  const maxPriceRaw = oneValue(values, "maxPrice")
  let minPrice: bigint | null = null
  let maxPrice: bigint | null = null
  if (minPriceRaw !== undefined) {
    const parsed = parseCanonicalMoneyMinor(minPriceRaw)
    if (typeof parsed !== "bigint") return parsed
    minPrice = parsed
  }
  if (maxPriceRaw !== undefined) {
    const parsed = parseCanonicalMoneyMinor(maxPriceRaw)
    if (typeof parsed !== "bigint") return parsed
    maxPrice = parsed
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    return failure("VALIDATION_FAILED", 422)
  }
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      locale,
      mode: "price",
      currency,
      direction: direction as PublicServicePriceDirectionV1,
      minPrice,
      maxPrice,
      cursor,
      limit,
    }),
  })
}

export function parsePublicServiceDetailQuery(url: URL): Readonly<
  | { ok: true; value: Readonly<{ locale: PublicServiceLocaleV1 }> }
  | PublicServiceQueryFailure
> {
  const rawQuery = url.search.startsWith("?") ? url.search.slice(1) : url.search
  if (
    new TextEncoder().encode(rawQuery).byteLength > PUBLIC_SERVICE_MAX_QUERY_BYTES
  ) {
    return failure("REQUEST_INVALID", 400)
  }
  const allowed = new Set<string>(["locale"])
  const values = new Map<string, string[]>()
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key)) return failure("REQUEST_INVALID", 400)
    if (values.has(key)) return failure("REQUEST_INVALID", 400)
    values.set(key, [value])
  }
  const localeValue = oneValue(values, "locale") ?? "en"
  if (localeValue !== "en" && localeValue !== "ar-SA") {
    return failure("VALIDATION_FAILED", 422)
  }
  return Object.freeze({
    ok: true,
    value: Object.freeze({ locale: localeValue as PublicServiceLocaleV1 }),
  })
}
