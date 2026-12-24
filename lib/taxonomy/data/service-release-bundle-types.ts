export type ReleaseBundleComponentRef = Readonly<{
  id: string
  version: string
  status: string
  artifactPath: string
  sha256: string
}>

export type ServiceReleaseBundleComponents = Readonly<{
  taxonomy: ReleaseBundleComponentRef
  gigSchema: ReleaseBundleComponentRef
  briefSchema: ReleaseBundleComponentRef
  availability: ReleaseBundleComponentRef
}>

export type ServiceReleaseBundleData = Readonly<{
  release: Readonly<{
    id: string
    version: string
    status: string
    domain: string
    [key: string]: unknown
  }>
  components: ServiceReleaseBundleComponents
}>

export type ServiceReleaseBundleManifestEntry = Readonly<{
  id: string
  version: string
  status: string
  artifactPath: string
  sha256: string
}>

export type ServiceReleaseBundleManifest = Readonly<{
  schema: string
  domain: string
  currentReviewBundleId?: string
  currentPublishedBundleId?: string
  bundles: readonly ServiceReleaseBundleManifestEntry[]
}>
