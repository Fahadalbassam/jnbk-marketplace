import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import type { ProviderProfileId } from "@/lib/domain/providers/types"

/**
 * Durable provider restriction baseline. Absence of this record is never
 * treated as "clear" by any reader; a real record with explicit false
 * booleans is the only representation of an unrestricted provider.
 */
export type ProviderRestrictionDocument = Readonly<{
  _id: string
  ownerUserId: InternalUserId
  providerProfileId: ProviderProfileId
  providerActivityBlocked: boolean
  publicationBlocked: boolean
  publicProfileBlocked: boolean
  sourceType: string
  sourceId: string
  reasonCode: string | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ProviderRestrictionProjection = Readonly<{
  ownerUserId: InternalUserId
  providerProfileId: ProviderProfileId
  providerActivityBlocked: boolean
  publicationBlocked: boolean
  publicProfileBlocked: boolean
  version: number
}>

export const PROVIDER_RESTRICTION_PROJECTION = {
  ownerUserId: 1,
  providerProfileId: 1,
  providerActivityBlocked: 1,
  publicationBlocked: 1,
  publicProfileBlocked: 1,
  version: 1,
} as const satisfies Record<keyof ProviderRestrictionProjection, 1>

export type CreateProviderRestrictionBaselineInput = Readonly<{
  restrictionId: string
  ownerUserId: InternalUserId
  providerProfileId: ProviderProfileId
  sourceType: string
  sourceId: string
}>
