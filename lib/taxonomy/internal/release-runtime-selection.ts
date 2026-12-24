import "server-only"

import type { TrustedRuntimeEnvironment } from "@/lib/taxonomy/runtime-access"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

export type ReleaseRuntimeSelectionInput = Readonly<{
  accessMode: TaxonomyAccessMode
  runtimeEnvironment: TrustedRuntimeEnvironment
}>

export function createReleaseRuntimeSelectionInput(
  accessMode: TaxonomyAccessMode,
  runtimeEnvironment: TrustedRuntimeEnvironment
): ReleaseRuntimeSelectionInput {
  return Object.freeze({ accessMode, runtimeEnvironment })
}
