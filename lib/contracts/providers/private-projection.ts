import type { ProviderPrivateOwnerProjection } from "@/lib/domain/providers/public-projection"

export type ProviderOwnerDto = Readonly<{
  providerProfileId: string
  state: ProviderPrivateOwnerProjection["state"]
  publicVisibility: boolean
  phoneVerified: boolean
  agreementsAccepted: boolean
  readyForActivation: boolean
  publishEligible: boolean
  completedSteps: readonly string[]
  missingSteps: readonly string[]
  resourceCounts: ProviderPrivateOwnerProjection["resourceCounts"]
  limits: ProviderPrivateOwnerProjection["limits"]["limits"]
  restrictionStatus: ProviderPrivateOwnerProjection["restrictionStatus"]
  version: number
}>

export function mapProviderPrivateOwnerProjectionToDto(
  projection: ProviderPrivateOwnerProjection
): ProviderOwnerDto {
  return Object.freeze({
    providerProfileId: projection.providerProfileId,
    state: projection.state,
    publicVisibility: projection.publicVisibility,
    phoneVerified: projection.phoneVerified,
    agreementsAccepted: projection.agreementsAccepted,
    readyForActivation: projection.readiness.readyForActivation,
    publishEligible: projection.readiness.publishEligible,
    completedSteps: projection.readiness.completedSteps,
    missingSteps: projection.readiness.missingSteps,
    resourceCounts: projection.resourceCounts,
    limits: projection.limits.limits,
    restrictionStatus: projection.restrictionStatus,
    version: projection.version,
  })
}
