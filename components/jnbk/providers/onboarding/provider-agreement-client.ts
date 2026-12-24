import { refreshProviderOnboardingProjection } from "@/components/jnbk/providers/onboarding/api-client"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"

type ApiEnvelope<T> =
  | Readonly<{ data: T }>
  | Readonly<{ error: Readonly<{ code?: string }> }>

export type ProviderAgreementReadinessState =
  | "CURRENT_ACCEPTED"
  | "CURRENT_NOT_ACCEPTED"
  | "NO_CURRENT_AGREEMENT"

export type ProviderAgreementCurrentDto = Readonly<{
  version: string
  effectiveAt: string
  contentHash: string
  contentByLocale: Readonly<Record<string, string>>
}>

export type ProviderAgreementGetDto = Readonly<{
  agreementKey: string
  readiness: ProviderAgreementReadinessState
  current: ProviderAgreementCurrentDto | null
  currentVersion: string | null
  contentHash: string | null
  acceptedCurrent: boolean
  acceptedAt: string | null
}>

export type ProviderAgreementAcceptFailureCode =
  | "PROVIDER_AGREEMENT_NOT_AVAILABLE"
  | "PROVIDER_AGREEMENT_VERSION_STALE"
  | "PROVIDER_AGREEMENT_ACCEPTANCE_CONFLICT"
  | "IDEMPOTENCY_KEY_REQUIRED"
  | "IDEMPOTENCY_KEY_INVALID"
  | "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
  | "IDEMPOTENCY_OPERATION_IN_PROGRESS"
  | "WRITE_OUTCOME_UNCERTAIN"
  | "ACCOUNT_STATE_DENIED"
  | "PROVIDER_PROFILE_NOT_FOUND"
  | "PROVIDER_CAPABILITY_DENIED"
  | "VALIDATION_FAILED"
  | "DEPENDENCY_UNAVAILABLE"
  | "unknown"

export type ProviderAgreementFetchResult =
  | Readonly<{ ok: true; agreement: ProviderAgreementGetDto }>
  | Readonly<{ ok: false }>

export type ProviderAgreementAcceptResult =
  | Readonly<{ ok: true }>
  | Readonly<{
      ok: false
      code: ProviderAgreementAcceptFailureCode
      retrySameKey: boolean
    }>

export type ProviderAgreementCanonicalRefreshResult =
  | Readonly<{ ok: true; agreement: ProviderAgreementGetDto; projection: ProviderOnboardingV1 }>
  | Readonly<{ ok: false; retrySameKey: boolean }>

const RETRY_SAME_KEY_CODES = new Set<ProviderAgreementAcceptFailureCode>([
  "WRITE_OUTCOME_UNCERTAIN",
  "IDEMPOTENCY_OPERATION_IN_PROGRESS",
  "unknown",
])

async function parseJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

function parseAcceptFailureCode(
  payload: ApiEnvelope<unknown> | null
): ProviderAgreementAcceptFailureCode {
  const code = payload && "error" in payload ? payload.error.code : undefined
  switch (code) {
    case "PROVIDER_AGREEMENT_NOT_AVAILABLE":
    case "PROVIDER_AGREEMENT_VERSION_STALE":
    case "PROVIDER_AGREEMENT_ACCEPTANCE_CONFLICT":
    case "IDEMPOTENCY_KEY_REQUIRED":
    case "IDEMPOTENCY_KEY_INVALID":
    case "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST":
    case "IDEMPOTENCY_OPERATION_IN_PROGRESS":
    case "WRITE_OUTCOME_UNCERTAIN":
    case "ACCOUNT_STATE_DENIED":
    case "PROVIDER_PROFILE_NOT_FOUND":
    case "PROVIDER_CAPABILITY_DENIED":
    case "VALIDATION_FAILED":
      return code
    case "DEPENDENCY_UNAVAILABLE":
      return "DEPENDENCY_UNAVAILABLE"
    default:
      return "unknown"
  }
}

export function hasCompleteAgreementLocales(
  current: ProviderAgreementCurrentDto | null
): current is ProviderAgreementCurrentDto & {
  contentByLocale: Readonly<{ en: string; ar: string }>
} {
  if (current === null) return false
  const en = current.contentByLocale.en?.trim()
  const ar = current.contentByLocale.ar?.trim()
  return Boolean(en && ar)
}

export async function fetchProviderAgreement(): Promise<ProviderAgreementFetchResult> {
  try {
    const response = await fetch("/api/v1/providers/agreement", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
    const payload = await parseJson<ApiEnvelope<ProviderAgreementGetDto>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({ ok: false })
    }
    return Object.freeze({ ok: true, agreement: payload.data })
  } catch {
    return Object.freeze({ ok: false })
  }
}

export async function acceptProviderAgreement(input: Readonly<{
  version: string
  contentHash: string
  idempotencyKey: string
}>): Promise<ProviderAgreementAcceptResult> {
  try {
    const csrfHeader = await getBrowserMutationCsrfHeader()
    const response = await fetch("/api/v1/providers/agreement/accept", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
        ...csrfHeader,
      },
      body: JSON.stringify(
        Object.freeze({
          version: input.version,
          contentHash: input.contentHash,
        })
      ),
    })
    const payload = await parseJson<ApiEnvelope<unknown>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      const code = parseAcceptFailureCode(payload)
      return Object.freeze({
        ok: false,
        code,
        retrySameKey: RETRY_SAME_KEY_CODES.has(code),
      })
    }
    return Object.freeze({ ok: true })
  } catch {
    return Object.freeze({
      ok: false,
      code: "unknown",
      retrySameKey: true,
    })
  }
}

export async function refreshAgreementAcceptanceAuthority(input: Readonly<{
  version: string
  contentHash: string
}>): Promise<ProviderAgreementCanonicalRefreshResult> {
  const agreementRefresh = await fetchProviderAgreement()
  if (
    !agreementRefresh.ok ||
    !agreementRefresh.agreement.acceptedCurrent ||
    agreementRefresh.agreement.current?.version !== input.version ||
    agreementRefresh.agreement.current?.contentHash !== input.contentHash
  ) {
    return Object.freeze({ ok: false, retrySameKey: true })
  }

  const projectionRefresh = await refreshProviderOnboardingProjection()
  if (!projectionRefresh.ok) {
    return Object.freeze({ ok: false, retrySameKey: true })
  }

  return Object.freeze({
    ok: true,
    agreement: agreementRefresh.agreement,
    projection: projectionRefresh.projection,
  })
}
