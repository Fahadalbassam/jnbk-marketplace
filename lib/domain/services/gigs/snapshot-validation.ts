import { isPlainRecord } from "@/lib/domain/services/gigs/immutability"
import {
  compareUnicodeCodePoints,
  normalizeCanonicalIdentifier,
  normalizePlainText,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"

type PlainDataRecord = Record<string, unknown>

function isValueDescriptor(
  descriptor: PropertyDescriptor | undefined
): descriptor is PropertyDescriptor & Readonly<{ value: unknown }> {
  return (
    descriptor !== undefined &&
    Object.prototype.hasOwnProperty.call(descriptor, "value")
  )
}

function isDataDescriptor(
  descriptor: PropertyDescriptor | undefined
): descriptor is PropertyDescriptor & Readonly<{ value: unknown }> {
  return isValueDescriptor(descriptor) && descriptor.enumerable === true
}

export function readRecord(
  value: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
  label = "Value"
): PlainDataRecord {
  if (!isPlainRecord(value)) {
    throw new TypeError(`${label} must be a plain object`)
  }

  const permitted = new Set(requiredKeys.concat(optionalKeys))
  const ownKeys = Reflect.ownKeys(value)
  if (ownKeys.length < requiredKeys.length || ownKeys.length > permitted.size) {
    throw new TypeError(`${label} has an unsupported field`)
  }

  const output = Object.create(null) as PlainDataRecord
  for (const key of ownKeys) {
    if (typeof key !== "string" || !permitted.has(key)) {
      throw new TypeError(`${label} has an unsupported field`)
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!isDataDescriptor(descriptor)) {
      throw new TypeError(`${label} must use enumerable data fields`)
    }
    output[key] = descriptor.value
  }
  for (const key of requiredKeys) {
    if (!Object.prototype.hasOwnProperty.call(output, key)) {
      throw new TypeError(`${label} is missing ${key}`)
    }
  }
  return output
}

export function readDataArray(
  value: unknown,
  label: string
): readonly unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype
  ) {
    throw new TypeError(`${label} must be an array`)
  }
  const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length")
  if (
    !isValueDescriptor(lengthDescriptor) ||
    typeof lengthDescriptor.value !== "number" ||
    !Number.isSafeInteger(lengthDescriptor.value) ||
    lengthDescriptor.value < 0
  ) {
    throw new TypeError(`${label} has an invalid length`)
  }
  const length = lengthDescriptor.value
  const ownKeys = Reflect.ownKeys(value)
  if (ownKeys.length !== length + 1) {
    throw new TypeError(`${label} must not contain holes or extra properties`)
  }

  const output: unknown[] = []
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
    if (!isDataDescriptor(descriptor)) {
      throw new TypeError(`${label} must contain enumerable data values`)
    }
    output.push(descriptor.value)
  }
  for (const key of ownKeys) {
    if (key === "length") continue
    if (
      typeof key !== "string" ||
      !/^(?:0|[1-9][0-9]*)$/u.test(key) ||
      BigInt(key) >= BigInt(length)
    ) {
      throw new TypeError(`${label} must not contain holes or extra properties`)
    }
  }
  return output
}

export function readString(value: unknown, label: string): string {
  if (typeof value !== "string")
    throw new TypeError(`${label} must be a string`)
  return value
}

export function readBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new TypeError(`${label} must be a boolean`)
  }
  return value
}

export function readSafeInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be a safe integer`)
  }
  return value
}

export function normalizeIdentifier(value: unknown, label: string): string {
  try {
    return normalizeCanonicalIdentifier(readString(value, label))
  } catch {
    throw new TypeError(`${label} must be a canonical identifier`)
  }
}

export function normalizeText(
  value: unknown,
  mode: "single-line" | "multiline",
  minimum: number,
  maximum: number,
  label: string
): string {
  try {
    const normalized = normalizePlainText(readString(value, label), mode)
    const length = unicodeCodePointLength(normalized)
    if (length < minimum || length > maximum) {
      throw new TypeError(`${label} is outside its allowed length`)
    }
    return normalized
  } catch (error) {
    if (
      error instanceof TypeError &&
      /outside its allowed length/u.test(error.message)
    ) {
      throw error
    }
    throw new TypeError(`${label} is not safe normalized text`)
  }
}

export function normalizeIdentifierArray(
  value: unknown,
  label: string,
  options: Readonly<{ preserveOrder?: boolean; maximum?: number }> = {}
): readonly string[] {
  const source = readDataArray(value, label)
  if (options.maximum !== undefined && source.length > options.maximum) {
    throw new TypeError(`${label} exceeds its maximum size`)
  }
  const normalized = source.map((item, index) =>
    normalizeIdentifier(item, `${label}.${index}`)
  )
  if (new Set(normalized).size !== normalized.length) {
    throw new TypeError(`${label} contains duplicate identifiers`)
  }
  if (!options.preserveOrder) normalized.sort(compareUnicodeCodePoints)
  return normalized
}

export function sameOrderedIdentifiers(
  left: readonly string[],
  right: readonly string[]
): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  )
}
