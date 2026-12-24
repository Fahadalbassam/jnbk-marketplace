import "server-only"

import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

export type TrustedRuntimeEnvironment = "development" | "test" | "production"

export function resolveTrustedRuntimeEnvironment(
  runtimeEnvironment: string | undefined = process.env.NODE_ENV
): TrustedRuntimeEnvironment {
  if (runtimeEnvironment === "development" || runtimeEnvironment === "test") {
    return runtimeEnvironment
  }
  return "production"
}

export function isTrustedReviewRuntime(
  runtimeEnvironment: string | undefined = process.env.NODE_ENV
): boolean {
  const trusted = resolveTrustedRuntimeEnvironment(runtimeEnvironment)
  return trusted === "development" || trusted === "test"
}

export function assertTrustedReviewRuntime(
  runtimeEnvironment: string | undefined = process.env.NODE_ENV
): void {
  if (!isTrustedReviewRuntime(runtimeEnvironment)) {
    throw new TaxonomyReleaseUnavailableError(
      "services-review",
      "candidate-review",
      "candidate-review"
    )
  }
}

export function assertAccessModePermitted(
  accessMode: TaxonomyAccessMode,
  runtimeEnvironment: string | undefined = process.env.NODE_ENV
): void {
  if (accessMode === "candidate-review") {
    assertTrustedReviewRuntime(runtimeEnvironment)
  }
}
