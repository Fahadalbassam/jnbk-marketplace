import "server-only"

import type { BrowseEnvironment } from "@/features/discovery-browse/types"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

const CLIENT_ACCESS_HINTS = new Set([
  "candidate-review",
  "candidate",
  "published-only",
  "published",
])

/**
 * Selects taxonomy access mode server-side from the browse runtime environment.
 * Client input, cookies, headers, and query params must never influence this.
 */
export function resolveBrowseTaxonomyAccessMode(
  environment: BrowseEnvironment
): TaxonomyAccessMode {
  if (environment === "development" || environment === "test") {
    return "candidate-review"
  }
  return "published-only"
}

export function usesDevTestBrowseTaxonomy(environment: BrowseEnvironment): boolean {
  return environment === "development" || environment === "test"
}

/**
 * Rejects client-supplied taxonomy access hints so browse code cannot be
 * tricked into candidate-review outside dev/test.
 */
export function rejectClientTaxonomyAccessHint(value: string | undefined): void {
  if (!value) {
    return
  }
  const normalized = value.trim().toLowerCase()
  if (CLIENT_ACCESS_HINTS.has(normalized)) {
    throw new Error("Client taxonomy access hints are not permitted.")
  }
}
