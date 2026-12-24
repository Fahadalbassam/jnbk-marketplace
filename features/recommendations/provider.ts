import "server-only"

import type { ListingCardData, ServiceCardData } from "@/components/jnbk/marketplace/card-contracts"
import { getDevelopmentBrowseRecords } from "@/features/discovery-browse/adapter"
import type {
  BrowseEnvironment,
  PublicProviderRecord,
} from "@/features/discovery-browse/types"
import type { InternalUserId } from "@/lib/db/object-id"
import type { Locale } from "@/lib/i18n/locales"

export type RecommendationSelection = Readonly<{
  listing: ListingCardData
  service: ServiceCardData
  provider: PublicProviderRecord
}>

export interface RecommendationProvider {
  getRecommendations(
    locale: Locale,
    internalUserId: InternalUserId,
    environment?: BrowseEnvironment
  ): RecommendationSelection | undefined
}

function deterministicIndex(seed: string, namespace: string, length: number) {
  let hash = 2166136261
  const input = `${namespace}:${seed}`

  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }

  return (hash >>> 0) % length
}

export const developmentRecommendationProvider: RecommendationProvider = {
  getRecommendations(
    locale,
    internalUserId,
    environment = process.env.NODE_ENV
  ) {
    const records = getDevelopmentBrowseRecords(locale, environment)
    if (
      records.listings.length === 0 ||
      records.services.length === 0 ||
      records.providers.length === 0
    ) {
      return undefined
    }

    const listing =
      records.listings[
        deterministicIndex(internalUserId, "listing", records.listings.length)
      ]!
    const service =
      records.services[
        deterministicIndex(internalUserId, "service", records.services.length)
      ]!
    const provider =
      records.providers[
        deterministicIndex(internalUserId, "provider", records.providers.length)
      ]!

    return {
      listing,
      service,
      provider,
    }
  },
}
