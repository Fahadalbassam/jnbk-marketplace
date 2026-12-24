import { isPlainRecord } from "@/lib/domain/services/gigs/immutability"
import {
  compareUnicodeCodePoints,
  normalizeLineEndings,
} from "@/lib/domain/services/gigs/normalization"

export const JNBK_JSON_CANONICALIZATION_VERSION = "jnbk-json-c14n-v1" as const

export type CanonicalJsonErrorCode =
  | "unsupported_value"
  | "invalid_number"
  | "cycle"
  | "non_plain_object"
  | "accessor"
  | "symbol_key"
  | "non_enumerable_property"
  | "array_hole"
  | "array_property"
  | "noncanonical_key"
  | "normalized_key_collision"

export type CanonicalJsonHash = `sha256:${string}`

export class CanonicalJsonError extends TypeError {
  readonly code: CanonicalJsonErrorCode

  constructor(code: CanonicalJsonErrorCode, message: string) {
    super(message)
    this.name = "CanonicalJsonError"
    this.code = code
    Object.setPrototypeOf(this, new.target.prototype)
  }
}

type CanonicalEntry = Readonly<{
  key: string
  value: unknown
}>

function canonicalString(value: string): string {
  return normalizeLineEndings(value).normalize("NFKC")
}

function isDataDescriptor(
  descriptor: PropertyDescriptor | undefined
): descriptor is PropertyDescriptor & Readonly<{ value: unknown }> {
  return (
    descriptor !== undefined &&
    Object.prototype.hasOwnProperty.call(descriptor, "value")
  )
}

function serializeArray(
  value: readonly unknown[],
  active: WeakSet<object>
): string {
  if (Object.getPrototypeOf(value) !== Array.prototype) {
    throw new CanonicalJsonError(
      "non_plain_object",
      "Canonical JSON arrays must use the standard Array prototype"
    )
  }

  const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length")
  if (
    !isDataDescriptor(lengthDescriptor) ||
    typeof lengthDescriptor.value !== "number" ||
    !Number.isSafeInteger(lengthDescriptor.value) ||
    lengthDescriptor.value < 0
  ) {
    throw new CanonicalJsonError(
      "array_property",
      "Canonical JSON arrays must have a valid length"
    )
  }

  const length = lengthDescriptor.value
  const ownKeys = Reflect.ownKeys(value)
  if (ownKeys.length !== length + 1) {
    throw new CanonicalJsonError(
      "array_property",
      "Canonical JSON arrays cannot have extra properties"
    )
  }

  const items: string[] = []
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
    if (!descriptor) {
      throw new CanonicalJsonError(
        "array_hole",
        "Canonical JSON arrays cannot contain holes"
      )
    }
    if (!isDataDescriptor(descriptor)) {
      throw new CanonicalJsonError(
        "accessor",
        "Canonical JSON does not allow accessor properties"
      )
    }
    if (!descriptor.enumerable) {
      throw new CanonicalJsonError(
        "non_enumerable_property",
        "Canonical JSON array items must be enumerable"
      )
    }
    items.push(serializeCanonicalJson(descriptor.value, active))
  }

  for (const key of ownKeys) {
    if (key === "length") continue
    if (
      typeof key !== "string" ||
      !/^(?:0|[1-9][0-9]*)$/.test(key) ||
      BigInt(key) >= BigInt(length)
    ) {
      throw new CanonicalJsonError(
        "array_property",
        "Canonical JSON arrays cannot have extra properties"
      )
    }
  }

  return "[" + items.join(",") + "]"
}

function serializeObject(
  value: Record<string, unknown>,
  active: WeakSet<object>
): string {
  const entries: CanonicalEntry[] = []
  const normalizedKeys = new Set<string>()

  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") {
      throw new CanonicalJsonError(
        "symbol_key",
        "Canonical JSON does not allow symbol keys"
      )
    }

    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!isDataDescriptor(descriptor)) {
      throw new CanonicalJsonError(
        "accessor",
        "Canonical JSON does not allow accessor properties"
      )
    }
    if (!descriptor.enumerable) {
      throw new CanonicalJsonError(
        "non_enumerable_property",
        "Canonical JSON object properties must be enumerable"
      )
    }

    const normalizedKey = canonicalString(key)
    if (
      normalizedKey !== key ||
      /^(?:__proto__|prototype|constructor)$/u.test(normalizedKey)
    ) {
      throw new CanonicalJsonError(
        "noncanonical_key",
        "Canonical JSON object keys must already be normalized"
      )
    }
    if (normalizedKeys.has(normalizedKey)) {
      throw new CanonicalJsonError(
        "normalized_key_collision",
        "Canonical JSON object keys collide after normalization"
      )
    }
    normalizedKeys.add(normalizedKey)
    entries.push(Object.freeze({ key: normalizedKey, value: descriptor.value }))
  }

  entries.sort((left, right) => compareUnicodeCodePoints(left.key, right.key))
  return (
    "{" +
    entries
      .map(
        (entry) =>
          JSON.stringify(entry.key) +
          ":" +
          serializeCanonicalJson(entry.value, active)
      )
      .join(",") +
    "}"
  )
}

function serializeCanonicalJson(
  value: unknown,
  active: WeakSet<object>
): string {
  if (value === null) return "null"

  switch (typeof value) {
    case "string":
      return JSON.stringify(canonicalString(value))
    case "boolean":
      return value ? "true" : "false"
    case "number": {
      if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
        throw new CanonicalJsonError(
          "invalid_number",
          "Canonical JSON only supports safe, non-negative-zero integers"
        )
      }
      const serialized = JSON.stringify(value)
      if (serialized === undefined) {
        throw new CanonicalJsonError(
          "invalid_number",
          "Canonical JSON number serialization failed"
        )
      }
      return serialized
    }
    case "undefined":
    case "function":
    case "symbol":
    case "bigint":
      throw new CanonicalJsonError(
        "unsupported_value",
        "Canonical JSON only supports JSON data values"
      )
    case "object":
      break
    default:
      throw new CanonicalJsonError(
        "unsupported_value",
        "Canonical JSON only supports JSON data values"
      )
  }

  if (active.has(value)) {
    throw new CanonicalJsonError(
      "cycle",
      "Canonical JSON does not support cyclic values"
    )
  }
  active.add(value)

  try {
    if (Array.isArray(value)) return serializeArray(value, active)
    if (!isPlainRecord(value)) {
      throw new CanonicalJsonError(
        "non_plain_object",
        "Canonical JSON only supports plain objects"
      )
    }
    return serializeObject(value, active)
  } finally {
    active.delete(value)
  }
}

/**
 * Serializes data with the exact jnbk-json-c14n-v1 rules.
 */
export function canonicalizeJson(value: unknown): string {
  return serializeCanonicalJson(value, new WeakSet<object>())
}

/**
 * Returns a new UTF-8 byte sequence for the canonical JSON string.
 */
export function canonicalizeJsonUtf8(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalizeJson(value))
}
