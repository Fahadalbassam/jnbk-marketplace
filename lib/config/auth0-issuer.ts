import { isPlaceholderValue } from "@/lib/config/placeholder"

export type Auth0IssuerValidationResult =
  | Readonly<{ ok: true; normalizedIssuer: string }>
  | Readonly<{ ok: false; reason: string }>

const FORBIDDEN_ISSUER_PATH_PREFIXES = [
  "/authorize",
  "/oauth",
  "/login",
  "/dashboard",
  "/u/",
] as const

export function validateAuth0IssuerBaseUrl(
  raw: string
): Auth0IssuerValidationResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, reason: "missing_value" }
  }

  if (isPlaceholderValue(trimmed)) {
    return { ok: false, reason: "contains_placeholder_markers" }
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return { ok: false, reason: "invalid_url" }
  }

  if (url.protocol !== "https:") {
    return { ok: false, reason: "must_use_https" }
  }

  if (url.username || url.password) {
    return { ok: false, reason: "embedded_credentials_forbidden" }
  }

  const pathname = url.pathname.replace(/\/$/, "")
  if (pathname) {
    if (
      FORBIDDEN_ISSUER_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))
    ) {
      return { ok: false, reason: "forbidden_auth_path" }
    }
    return { ok: false, reason: "must_be_tenant_issuer_root" }
  }

  if (url.search || url.hash) {
    return { ok: false, reason: "must_be_tenant_issuer_root" }
  }

  return { ok: true, normalizedIssuer: url.origin }
}
