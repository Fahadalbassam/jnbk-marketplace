export type ServiceReleaseArtifactRef = Readonly<{
  id: string
  version: string
  status: string
  artifactSha256: string
}>

export type ServiceReleaseSnapshot = Readonly<{
  bundleRef: ServiceReleaseArtifactRef
  componentRefs: Readonly<{
    taxonomy: ServiceReleaseArtifactRef
    gigSchema: ServiceReleaseArtifactRef
    briefSchema: ServiceReleaseArtifactRef
    availability: ServiceReleaseArtifactRef
  }>
}>

export function toArtifactRef(input: {
  id: string
  version: string
  status: string
  artifactSha256: string
}): ServiceReleaseArtifactRef {
  return Object.freeze({
    id: input.id,
    version: input.version,
    status: input.status,
    artifactSha256: input.artifactSha256,
  })
}
