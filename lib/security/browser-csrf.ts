const CSRF_ISSUE_PATH = "/api/v1/security/csrf"
const CSRF_HEADER_NAME = "X-JNBK-CSRF" as const

type CsrfIssueResponse = Readonly<{
  data?: Readonly<{
    csrfToken?: unknown
    headerName?: unknown
  }>
}>

export async function getBrowserMutationCsrfHeader(
  signal?: AbortSignal
): Promise<Readonly<Record<typeof CSRF_HEADER_NAME, string>>> {
  const response = await fetch(CSRF_ISSUE_PATH, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json" },
    ...(signal ? { signal } : {}),
  })
  if (!response.ok) {
    throw new Error("CSRF token unavailable")
  }

  const payload: unknown = await response.json()
  if (typeof payload !== "object" || payload === null) {
    throw new Error("CSRF token unavailable")
  }

  const data = (payload as CsrfIssueResponse).data
  const token = data?.csrfToken
  if (
    data?.headerName !== CSRF_HEADER_NAME ||
    typeof token !== "string" ||
    token.trim().length === 0
  ) {
    throw new Error("CSRF token unavailable")
  }

  return Object.freeze({ [CSRF_HEADER_NAME]: token })
}
