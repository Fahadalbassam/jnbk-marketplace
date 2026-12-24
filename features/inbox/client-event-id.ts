/** Compliant clientEventId: /^[A-Za-z0-9._~-]{16,128}$/ */
export function generateClientEventId(prefix = "inbox"): string {
  const token = crypto.randomUUID().replace(/-/g, "")
  return `${prefix}-${token}`.slice(0, 128)
}

/** Compliant Idempotency-Key: /^[A-Za-z0-9._~-]{16,128}$/ */
export function generateInboxIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, "")
}
