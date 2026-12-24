import "server-only"

import availabilityManifestJson from "@/data/taxonomy/services/service-launch-availability.release-manifest.json"
import briefManifestJson from "@/data/taxonomy/services/service-brief-schema.release-manifest.json"
import gigManifestJson from "@/data/taxonomy/services/service-gig-schema.release-manifest.json"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import {
  freezeServiceReleaseDomainManifestAuthority,
  type ServiceReleaseDomainManifestAuthority,
} from "@/lib/taxonomy/data/service-release-domain-manifest-authority"
import type { ReleaseManifest } from "@/lib/taxonomy/data/service-release-manifest-validation"

export function buildProductionServiceReleaseDomainManifestAuthority(): ServiceReleaseDomainManifestAuthority {
  return freezeServiceReleaseDomainManifestAuthority({
    taxonomy: (taxonomyManifestJson as unknown as ReleaseManifest).releases,
    gigSchema: (gigManifestJson as unknown as ReleaseManifest).releases,
    briefSchema: (briefManifestJson as unknown as ReleaseManifest).releases,
    availability: (availabilityManifestJson as unknown as ReleaseManifest).releases,
  })
}
