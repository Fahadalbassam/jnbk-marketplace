const PLACEHOLDER_PREFIX =
  /^(your[-_]|changeme|todo|xxx|placeholder|replace[-_]?me|insert[-_]?here|TBD|FIXME|example)/i

export function isPlaceholderValue(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) {
    return true
  }

  if (/^<[^>]+>$/.test(trimmed) || trimmed.includes("<") || trimmed.includes(">")) {
    return true
  }

  if (PLACEHOLDER_PREFIX.test(trimmed) || trimmed.includes("YOUR_")) {
    return true
  }

  return false
}
