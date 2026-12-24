import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"

export const CANONICAL_IDENTIFIER_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,127})$/

const forbiddenControlOrBidi =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u
const unsafeMarkupOrScheme =
  /[<>]|(?:javascript|vbscript)\s*:|data\s*:\s*text\s*\/\s*html/iu

export function unicodeCodePointLength(value: string): number {
  return Array.from(value).length
}

export function compareUnicodeCodePoints(left: string, right: string): number {
  const leftPoints = Array.from(
    left,
    (character) => character.codePointAt(0) ?? 0
  )
  const rightPoints = Array.from(
    right,
    (character) => character.codePointAt(0) ?? 0
  )
  const count = Math.min(leftPoints.length, rightPoints.length)
  for (let index = 0; index < count; index += 1) {
    const difference = leftPoints[index] - rightPoints[index]
    if (difference !== 0) return difference
  }
  return leftPoints.length - rightPoints.length
}

export function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n?/gu, "\n")
}

export function normalizePlainText(
  value: string,
  mode: "single-line" | "multiline"
): string {
  const normalized = normalizeLineEndings(value).normalize("NFKC")
  const result =
    mode === "single-line"
      ? normalized.replace(/[\t\n ]+/gu, " ").trim()
      : normalized
          .split("\n")
          .map((line) => line.replace(/[\t ]+/gu, " ").trim())
          .join("\n")
          .replace(/\n{3,}/gu, "\n\n")
          .trim()
  if (forbiddenControlOrBidi.test(result)) {
    throw new TypeError("Text contains forbidden control characters")
  }
  if (unsafeMarkupOrScheme.test(result)) {
    throw new TypeError("Text contains unsafe markup or an executable URL")
  }
  return result
}

export function normalizeCanonicalIdentifier(value: string): string {
  const normalized = value.normalize("NFKC").trim()
  if (normalized !== value || !CANONICAL_IDENTIFIER_PATTERN.test(normalized)) {
    throw new TypeError("Identifier is not canonical")
  }
  return normalized
}

export function normalizeSafeObjectKey(value: string): string {
  const normalized = normalizeCanonicalIdentifier(value)
  if (
    normalized.includes(".") ||
    /^(?:__proto__|prototype|constructor)$/u.test(normalized)
  ) {
    throw new TypeError("Object key is unsafe")
  }
  return normalized
}

export function normalizeCanonicalIdArray(
  values: readonly string[],
  options: Readonly<{
    preserveOrder?: boolean
    rejectDuplicates?: boolean
  }> = {}
): readonly string[] {
  const seen = new Set<string>()
  const normalized: string[] = []
  for (const value of values) {
    const identifier = normalizeCanonicalIdentifier(value)
    if (seen.has(identifier)) {
      if (options.rejectDuplicates) {
        throw new TypeError("Duplicate canonical identifier")
      }
      continue
    }
    seen.add(identifier)
    normalized.push(identifier)
  }
  if (!options.preserveOrder) {
    normalized.sort(compareUnicodeCodePoints)
  }
  return cloneAndDeepFreeze(normalized)
}

export function hasForbiddenPlainText(value: string): boolean {
  return forbiddenControlOrBidi.test(value)
}
