import type { ProviderActiveProfileEditorV1 } from "@/lib/providers/profile/private-projection"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"

type ApiEnvelope<T> =
  | Readonly<{ data: T }>
  | Readonly<{ error: Readonly<{ code?: string }> }>

export type ProviderActiveProfileMutationDto = Readonly<{
  profileVersion: number
  profileState: "ACTIVE"
  publicVisibility: boolean
}>

export type ProviderActiveProfileMutationFailureCode =
  | "VALIDATION_FAILED"
  | "PROFILE_CONSISTENCY_CONFLICT"
  | "VERSION_CONFLICT"
  | "unknown"

export type ProviderActiveProfileMutationResult =
  | Readonly<{ ok: true; dto: ProviderActiveProfileMutationDto }>
  | Readonly<{ ok: false; code: ProviderActiveProfileMutationFailureCode }>

export type ProviderActiveProfileRefreshResult =
  | Readonly<{ ok: true; editor: ProviderActiveProfileEditorV1 }>
  | Readonly<{ ok: false }>

async function parseJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

function mutationFailureCode(
  payload: ApiEnvelope<ProviderActiveProfileMutationDto> | null
): ProviderActiveProfileMutationFailureCode {
  const code = payload && "error" in payload ? payload.error.code : undefined
  if (code === "PROVIDER_PROFILE_VERSION_CONFLICT") return "VERSION_CONFLICT"
  if (code === "PROVIDER_PROFILE_CONFLICT") return "PROFILE_CONSISTENCY_CONFLICT"
  if (code === "VALIDATION_FAILED") return "VALIDATION_FAILED"
  return "unknown"
}

export async function refreshActiveProviderProfile(): Promise<ProviderActiveProfileRefreshResult> {
  try {
    const response = await fetch("/api/v1/providers/profile", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
    const payload =
      await parseJson<ApiEnvelope<ProviderActiveProfileEditorV1>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({ ok: false })
    }
    return Object.freeze({ ok: true, editor: payload.data })
  } catch {
    return Object.freeze({ ok: false })
  }
}

async function putMutation(
  path: string,
  body: Record<string, unknown>
): Promise<ProviderActiveProfileMutationResult> {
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
    const payload =
      await parseJson<ApiEnvelope<ProviderActiveProfileMutationDto>>(response)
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

export async function putActiveProviderProfessionalProfile(
  body: Record<string, unknown>
): Promise<ProviderActiveProfileMutationResult> {
  return putMutation("/api/v1/providers/profile/professional-profile", body)
}

export async function putActiveProviderAvailability(
  body: Record<string, unknown>
): Promise<ProviderActiveProfileMutationResult> {
  return putMutation("/api/v1/providers/profile/availability", body)
}

export async function putActiveProviderBackground(
  body: Record<string, unknown>
): Promise<ProviderActiveProfileMutationResult> {
  return putMutation("/api/v1/providers/profile/background", body)
}

export async function mutateThenRefreshActive(
  mutation: () => Promise<ProviderActiveProfileMutationResult>
): Promise<
  | Readonly<{ ok: true; editor: ProviderActiveProfileEditorV1 }>
  | Readonly<{
      ok: false
      code: ProviderActiveProfileMutationFailureCode
      saved: boolean
    }>
> {
  const result = await mutation()
  if (!result.ok) {
    return Object.freeze({ ok: false, code: result.code, saved: false })
  }
  const refresh = await refreshActiveProviderProfile()
  if (!refresh.ok) {
    return Object.freeze({ ok: false, code: "unknown", saved: true })
  }
  return Object.freeze({ ok: true, editor: refresh.editor })
}
