import {
  mutateThenRefreshActive,
  refreshActiveProviderProfile,
  type ProviderActiveProfileMutationFailureCode,
} from "@/components/jnbk/providers/profile/api-client"
import type { ProviderActiveProfileEditorV1 } from "@/lib/providers/profile/private-projection"

export type ActiveProfileMutationFlowResult =
  | Readonly<{ kind: "success"; editor: ProviderActiveProfileEditorV1 }>
  | Readonly<{ kind: "refresh_failed"; saved: boolean }>
  | Readonly<{ kind: "version_conflict_loaded"; editor: ProviderActiveProfileEditorV1 }>
  | Readonly<{ kind: "consistency_conflict" }>
  | Readonly<{
      kind: "save_error"
      code: ProviderActiveProfileMutationFailureCode
    }>

export async function resolveActiveProfileMutationFlow(
  mutation: () => ReturnType<typeof mutateThenRefreshActive>
): Promise<ActiveProfileMutationFlowResult> {
  const result = await mutation()

  if (result.ok) {
    return Object.freeze({ kind: "success", editor: result.editor })
  }

  if (result.saved) {
    return Object.freeze({ kind: "refresh_failed", saved: true })
  }

  if (result.code === "VERSION_CONFLICT") {
    const reload = await refreshActiveProviderProfile()
    if (reload.ok) {
      return Object.freeze({
        kind: "version_conflict_loaded",
        editor: reload.editor,
      })
    }
    return Object.freeze({ kind: "refresh_failed", saved: false })
  }

  if (result.code === "PROFILE_CONSISTENCY_CONFLICT") {
    return Object.freeze({ kind: "consistency_conflict" })
  }

  return Object.freeze({ kind: "save_error", code: result.code })
}
