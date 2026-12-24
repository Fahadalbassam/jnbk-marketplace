import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import manifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import type { ReleaseManifest } from "@/lib/taxonomy/data/service-release-manifest-validation"

export class ServiceTaxonomyManifestIntegrityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceTaxonomyManifestIntegrityError"
  }
}

export function validateServiceTaxonomyManifestArtifactIntegrity(
  rootDir: string = process.cwd()
): void {
  const manifest = manifestJson as unknown as ReleaseManifest
  for (const entry of manifest.releases) {
    const artifactPath = join(rootDir, entry.artifactPath)
    const sha256 = createHash("sha256")
      .update(readFileSync(artifactPath))
      .digest("hex")
    if (sha256 !== entry.sha256) {
      throw new ServiceTaxonomyManifestIntegrityError(
        `Artifact hash mismatch for ${entry.id}: expected ${entry.sha256}, got ${sha256}`
      )
    }
  }
}
