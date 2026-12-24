import type { OtoConfig } from "@/lib/shipping/oto/config"

export const ENABLED_OTO_TEST_CONFIG: OtoConfig = Object.freeze({
  enabled: true,
  mode: "sandbox",
  baseUrl: "https://staging-api.tryoto.com",
  refreshToken: "provider-refresh-secret",
  requestTimeoutMs: 25,
  allowBaseUrlOverride: false,
  productionOverride: false,
  features: Object.freeze({
    checkoutQuotes: false,
    sellerShip: false,
    groupedCheckout: false,
    providerOrderOnCaptured: false,
    heavyBulky: false,
    coldDelivery: false,
    returnShipments: false,
  }),
  product: Object.freeze({
    dynamicSenderOnly: true,
    doorToDoorOnly: true,
    allowedDeliveryTypes: Object.freeze(["toCustomerDoorstep"]) as readonly [
      "toCustomerDoorstep",
    ],
  }),
})

export function otoProviderAddressResponse(
  overrides: Record<string, unknown> = {}
) {
  return {
    success: true,
    data: {
      zipCode: "12325",
      countryShortCode: "SA",
      stateID: 2777018,
      cityID: 1,
      districtID: 2783096,
      secondary: "4593",
      buildingName: "8214",
      streetName: "Wadi Samael",
      districtName: "East Umm Al Hamam",
      shortAddressCode: "RGUC8214",
      cityName: "Riyadh",
      stateName: "Riyadh Province",
      formattedFullAddress:
        "8214, Wadi Samael, 4593, East Umm Al Hamam, 12325, Riyadh, SA",
      lat: "24.69447065",
      lng: "46.65533407",
      countrySettings: { secret: "discard-me" },
      ...overrides,
    },
  }
}

export function jsonResponse(value: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(value), {
    status: 200,
    ...init,
    headers: {
      "content-type": "application/json",
      ...Object.fromEntries(new Headers(init.headers).entries()),
    },
  })
}
