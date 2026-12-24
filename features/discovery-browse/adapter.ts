import "server-only"

import {
  PROVIDER_RECORDS,
  SERVICE_RECORDS,
  SHOP_LISTING_RECORDS,
} from "@/features/discovery-browse/fixtures"
import { createServicesBrowseAdapter } from "@/features/discovery-browse/services-adapter"
import { createShopBrowseAdapter } from "@/features/discovery-browse/shop-adapter"
import type {
  BrowseEnvironment,
  PublicBrowseAdapter,
  PublicProviderRecord,
  ServiceBrowseRecord,
  ShopListingBrowseRecord,
} from "@/features/discovery-browse/types"
import type { Locale } from "@/lib/i18n/locales"

/**
 * Backwards-compatible aggregate adapter for internal consumers that need
 * more than one browse domain. Public pages use domain-specific adapters.
 */
export function createPublicBrowseAdapter(
  environment: BrowseEnvironment = process.env.NODE_ENV
): PublicBrowseAdapter {
  const shop = createShopBrowseAdapter(environment)
  const services = createServicesBrowseAdapter(environment)
  return {
    browseShop: shop.browseShop.bind(shop),
    browseServices: services.browseServices.bind(services),
    browseProviders: services.browseProviders.bind(services),
    getProvider: services.getProvider.bind(services),
    getProviderStaticParams: services.getProviderStaticParams.bind(services),
  }
}

export function getDevelopmentBrowseRecords(
  locale: Locale,
  environment: BrowseEnvironment = process.env.NODE_ENV
): Readonly<{
  listings: readonly ShopListingBrowseRecord[]
  services: readonly ServiceBrowseRecord[]
  providers: readonly PublicProviderRecord[]
}> {
  if (environment !== "development") {
    return { listings: [], services: [], providers: [] }
  }

  return {
    listings: SHOP_LISTING_RECORDS[locale],
    services: SERVICE_RECORDS[locale],
    providers: PROVIDER_RECORDS[locale],
  }
}
