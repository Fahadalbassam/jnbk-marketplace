import "server-only"

const PUBLIC_READ_SECURITY_HEADER_NAMES = Object.freeze([
  "host",
  "x-forwarded-host",
  "x-forwarded-for",
  "cf-connecting-ip",
  "x-jnbk-ingress",
] as const)

/** Preserve public GET request-security evidence without forwarding identity. */
export function projectPublicReadRequestHeaders(source: Headers): Headers {
  const projected = new Headers()
  for (const name of PUBLIC_READ_SECURITY_HEADER_NAMES) {
    const value = source.get(name)
    if (value !== null) projected.set(name, value)
  }
  return projected
}
