import "server-only"

const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/
const ABSOLUTE_URL_PATTERN = /^[a-z][a-z0-9+.-]*:/i

function decodeSafely(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

function isUnsafeDecodedPath(value: string): boolean {
  if (!value.startsWith("/")) {
    return true
  }
  if (value.startsWith("//")) {
    return true
  }
  if (value.includes("\\")) {
    return true
  }
  if (CONTROL_CHAR_PATTERN.test(value)) {
    return true
  }

  const lower = value.toLowerCase()
  if (lower.startsWith("javascript:") || lower.startsWith("data:")) {
    return true
  }
  if (ABSOLUTE_URL_PATTERN.test(value)) {
    return true
  }
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) {
    return true
  }
  if (/^\/https?:/i.test(value)) {
    return true
  }

  return false
}

/**
 * Sanitize a future login/logout return path.
 * Returns a same-origin relative application path or `/`.
 */
export function sanitizeReturnPath(value: string | null | undefined): string {
  if (typeof value !== "string") {
    return "/"
  }

  if (CONTROL_CHAR_PATTERN.test(value)) {
    return "/"
  }

  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return "/"
  }

  if (CONTROL_CHAR_PATTERN.test(trimmed)) {
    return "/"
  }

  if (trimmed.startsWith("//")) {
    return "/"
  }

  if (!trimmed.startsWith("/")) {
    return "/"
  }

  const decoded = decodeSafely(trimmed)
  if (decoded === null || isUnsafeDecodedPath(decoded)) {
    return "/"
  }

  return decoded
}
