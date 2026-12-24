const BLOCKED_SCHEME_PATTERN = /(?:javascript|data|file|blob|vbscript):/iu

export type LinkValidationIssue = "LINK_SCHEME_BLOCKED" | "LINK_INVALID"

export function validateMessageLinks(
  body: string
): readonly LinkValidationIssue[] {
  const compact = body
    .normalize("NFKC")
    .replace(/[\s\u0000-\u001F\u007F\u200B-\u200D\u2060\uFEFF]+/gu, "")
  return BLOCKED_SCHEME_PATTERN.test(compact)
    ? Object.freeze(["LINK_SCHEME_BLOCKED"] as const)
    : Object.freeze([])
}
