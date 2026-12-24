import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"

type ApiEnvelope<T> =
  | Readonly<{ data: T }>
  | Readonly<{ error: Readonly<{ code?: string }> }>

export type ProviderCoreMutationDto = Readonly<{
  profileVersion: number
  profileState: "DRAFT"
  publicVisibility: false
}>

export type ProviderMutationFailureCode =
  | "VALIDATION_FAILED"
  | "PROFILE_CONSISTENCY_CONFLICT"
  | "VERSION_CONFLICT"
  | "unknown"

export type ProviderMutationResult =
  | Readonly<{ ok: true; dto: ProviderCoreMutationDto }>
  | Readonly<{ ok: false; code: ProviderMutationFailureCode }>

export type ProviderRefreshResult =
  | Readonly<{ ok: true; projection: ProviderOnboardingV1 }>
  | Readonly<{ ok: false }>

export type ProviderStartResult =
  | Readonly<{ ok: true; projection: ProviderOnboardingV1 }>
  | Readonly<{ ok: false; reason: "post_failed" | "refresh_failed" }>

async function parseJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

export async function refreshProviderOnboardingProjection(): Promise<ProviderRefreshResult> {
  try {
    const response = await fetch("/api/v1/providers/onboarding", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
    const payload = await parseJson<ApiEnvelope<ProviderOnboardingV1>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({ ok: false })
    }
    return Object.freeze({ ok: true, projection: payload.data })
  } catch {
    return Object.freeze({ ok: false })
  }
}

export async function startProviderOnboarding(
  idempotencyKey: string
): Promise<ProviderStartResult> {
  try {
    const csrfHeader = await getBrowserMutationCsrfHeader()
    const response = await fetch("/api/v1/providers/onboarding/start", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
        ...csrfHeader,
      },
    })
    if (!response.ok) {
      return Object.freeze({ ok: false, reason: "post_failed" })
    }
    const refresh = await refreshProviderOnboardingProjection()
    return refresh.ok
      ? Object.freeze({ ok: true, projection: refresh.projection })
      : Object.freeze({ ok: false, reason: "refresh_failed" })
  } catch {
    return Object.freeze({ ok: false, reason: "post_failed" })
  }
}

function mutationFailureCode(
  payload: ApiEnvelope<ProviderCoreMutationDto> | null
): ProviderMutationFailureCode {
  const code = payload && "error" in payload ? payload.error.code : undefined
  if (code === "PROVIDER_PROFILE_VERSION_CONFLICT") return "VERSION_CONFLICT"
  if (code === "PROVIDER_PROFILE_CONFLICT") return "PROFILE_CONSISTENCY_CONFLICT"
  if (code === "VALIDATION_FAILED") return "VALIDATION_FAILED"
  return "unknown"
}

async function putMutation(
  path: string,
  body: Record<string, unknown>
): Promise<ProviderMutationResult> {
  try {
    const csrfHeader = await getBrowserMutationCsrfHeader()
    const response = await fetch(path, {
      method: "PUT",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...csrfHeader,
      },
      body: JSON.stringify(body),
    })
    const payload = await parseJson<ApiEnvelope<ProviderCoreMutationDto>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mutationFailureCode(payload),
      })
    }
    return Object.freeze({ ok: true, dto: payload.data })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

export async function putProviderWorkFocus(
  body: Record<string, unknown>
): Promise<ProviderMutationResult> {
  return putMutation("/api/v1/providers/onboarding/work-focus", body)
}

export async function putProviderProfessionalProfile(
  body: Record<string, unknown>
): Promise<ProviderMutationResult> {
  return putMutation(
    "/api/v1/providers/onboarding/professional-profile",
    body
  )
}

export async function putProviderBackground(
  body: Record<string, unknown>
): Promise<ProviderMutationResult> {
  return putMutation("/api/v1/providers/onboarding/background", body)
}

export async function putProviderAvailability(
  body: Record<string, unknown>
): Promise<ProviderMutationResult> {
  return putMutation("/api/v1/providers/onboarding/availability", body)
}

export async function mutateThenRefresh(
  mutation: () => Promise<ProviderMutationResult>
): Promise<
  | Readonly<{ ok: true; projection: ProviderOnboardingV1 }>
  | Readonly<{ ok: false; code: ProviderMutationFailureCode; saved: boolean }>
> {
  const result = await mutation()
  if (!result.ok) {
    return Object.freeze({ ok: false, code: result.code, saved: false })
  }
  const refresh = await refreshProviderOnboardingProjection()
  if (!refresh.ok) {
    return Object.freeze({ ok: false, code: "unknown", saved: true })
  }
  return Object.freeze({ ok: true, projection: refresh.projection })
}
