import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

export class TaxonomyReleaseUnavailableError extends Error {
  constructor(
    readonly releaseId: string,
    readonly releaseStatus: string,
    readonly accessMode: TaxonomyAccessMode
  ) {
    super(
      `Taxonomy release ${releaseId} (${releaseStatus}) is unavailable in ${accessMode} mode.`
    )
    this.name = "TaxonomyReleaseUnavailableError"
  }
}

export function assertReleaseAvailable(
  release: Readonly<{ id: string; status: string }>,
  accessMode: TaxonomyAccessMode,
  runtimeEnvironment: string | undefined = process.env.NODE_ENV
): void {
  if (accessMode !== "published-only" && accessMode !== "candidate-review") {
    throw new TaxonomyReleaseUnavailableError(
      release.id,
      release.status,
      accessMode
    )
  }
  if (
    accessMode === "candidate-review" &&
    runtimeEnvironment !== "development" &&
    runtimeEnvironment !== "test"
  ) {
    throw new TaxonomyReleaseUnavailableError(
      release.id,
      release.status,
      accessMode
    )
  }
  if (release.status === "published") {
    return
  }
  if (
    accessMode === "candidate-review" &&
    (release.status === "candidate" ||
      release.status === "candidate-translation-review-required")
  ) {
    return
  }
  throw new TaxonomyReleaseUnavailableError(
    release.id,
    release.status,
    accessMode
  )
}
