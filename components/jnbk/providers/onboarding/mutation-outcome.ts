import {
  mutateThenRefresh,
  refreshProviderOnboardingProjection,
  type ProviderMutationFailureCode,
} from "@/components/jnbk/providers/onboarding/api-client"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

export type MutationFlowResult =
  | Readonly<{ kind: "success"; projection: ProviderOnboardingV1 }>
  | Readonly<{ kind: "refresh_failed"; saved: true }>
  | Readonly<{ kind: "version_conflict_loaded"; projection: ProviderOnboardingV1 }>
  | Readonly<{ kind: "consistency_conflict" }>
  | Readonly<{ kind: "save_error"; code: ProviderMutationFailureCode }>

export async function resolveMutationFlow(
  mutation: () => ReturnType<typeof mutateThenRefresh>
): Promise<MutationFlowResult> {
  const result = await mutation()

  if (result.ok) {
    return Object.freeze({ kind: "success", projection: result.projection })
  }

  if (result.saved) {
    return Object.freeze({ kind: "refresh_failed", saved: true })
  }

  if (result.code === "VERSION_CONFLICT") {
    const reload = await refreshProviderOnboardingProjection()
    if (reload.ok) {
      return Object.freeze({
        kind: "version_conflict_loaded",
        projection: reload.projection,
      })
    }
    return Object.freeze({ kind: "refresh_failed", saved: true })
  }

  if (result.code === "PROFILE_CONSISTENCY_CONFLICT") {
    return Object.freeze({ kind: "consistency_conflict" })
  }

  return Object.freeze({ kind: "save_error", code: result.code })
}
