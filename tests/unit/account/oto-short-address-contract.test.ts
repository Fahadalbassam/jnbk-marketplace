import { describe, expect, it } from "vitest"

import {
  OTO_SHORT_ADDRESS_RESPONSE_MAX_BYTES,
  normalizeOtoShortAddressCode,
  parseOtoShortAddressRawResponse,
  projectOtoShortAddressResponse,
} from "@/lib/account/addresses/oto-short-address-contract"

function documentedResponse(overrides: Record<string, unknown> = {}) {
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
      state: { id: 2777018, name: "Riyadh Province", shortCode: "RYD" },
      city: { id: 1, name: "Riyadh" },
      district: { id: 2783096, name: "East Umm Al Hamam" },
      country: {
        id: 1,
        shortCode: "SA",
        countrySettings: {
          featureBreakdownJSON: "sensitive provider configuration",
          bankTransferReceiverAccount: "must-not-survive",
          referralAvailable: true,
        },
      },
      arbitraryProviderMetadata: { token: "must-not-survive" },
      ...overrides,
    },
  }
}

describe("OTO short-address response contract", () => {
  it.each([
    [" rguc8214 ", "RGUC8214"],
    ["RGUC8214", "RGUC8214"],
    ["RGU8214", null],
    ["RGUC821", null],
    ["RGUC-8214", null],
    ["ŘGUC8214", null],
    ["RGUC٨٢١٤", null],
    ["ＲGUC8214", null],
  ])("normalizes %j deterministically", (input, expected) => {
    expect(normalizeOtoShortAddressCode(input)).toBe(expected)
  })

  it("projects only allowlisted address facts from the documented response", () => {
    const result = projectOtoShortAddressResponse(
      documentedResponse(),
      " rguc8214 "
    )
    expect(result.classification).toBe("RESOLVED")
    if (result.classification !== "RESOLVED") return

    expect(result.value).toMatchObject({
      provider: "OTO",
      normalizedShortAddressCode: "RGUC8214",
      countryCode: "SA",
      region: {
        providerId: 2777018,
        name: "Riyadh Province",
        providerShortCode: "RYD",
      },
      city: { providerId: 1, name: "Riyadh" },
      district: { providerId: 2783096, name: "East Umm Al Hamam" },
      nationalAddress: {
        buildingNumber: "8214",
        additionalNumber: "4593",
        postalCode: "12325",
      },
      coordinates: { latitude: 24.69447065, longitude: 46.65533407 },
    })
    expect(JSON.stringify(result.value)).not.toMatch(
      /countrySettings|featureBreakdown|bankTransfer|referral|token|arbitrary/i
    )
  })

  it("discards a large nested country-settings payload from the projection", () => {
    const result = projectOtoShortAddressResponse(
      documentedResponse({
        country: {
          shortCode: "SA",
          countrySettings: {
            featureBreakdownJSON: "x".repeat(64 * 1024),
            bankTransferReceiverAccount: "must-not-survive",
            paymentConfiguration: { secret: "must-not-survive" },
          },
        },
      }),
      "RGUC8214"
    )
    expect(result.classification).toBe("RESOLVED")
    if (result.classification !== "RESOLVED") return
    expect(JSON.stringify(result.value)).not.toMatch(
      /countrySettings|featureBreakdown|bankTransfer|paymentConfiguration|secret/i
    )
  })

  it("rejects a returned short code that does not match the request", () => {
    expect(
      projectOtoShortAddressResponse(
        documentedResponse({ shortAddressCode: "RHOD3474" }),
        "RGUC8214"
      ).classification
    ).toBe("SHORT_ADDRESS_MISMATCH")
  })

  it("enforces the JNBK response-size limit before JSON parsing", () => {
    const oversized = "x".repeat(OTO_SHORT_ADDRESS_RESPONSE_MAX_BYTES + 1)
    expect(
      parseOtoShortAddressRawResponse(oversized, "RGUC8214").classification
    ).toBe("RESPONSE_TOO_LARGE")
  })

  it("classifies malformed JSON and ambiguous provider failures safely", () => {
    expect(
      parseOtoShortAddressRawResponse("{", "RGUC8214").classification
    ).toBe("MALFORMED")
    expect(
      projectOtoShortAddressResponse(
        { success: false, message: "request rejected" },
        "RGUC8214"
      ).classification
    ).toBe("CONTRACT_INVALID")
  })

  it.each([
    [{ success: false, message: "address not found" }, "NOT_FOUND"],
    [{ success: false, otoErrorCode: 429 }, "RATE_LIMITED"],
    [{ success: false, message: "request timeout" }, "TIMEOUT"],
    [{ success: false, message: "service unavailable" }, "UNAVAILABLE"],
  ] as const)("classifies finite provider failure %j", (response, expected) => {
    expect(
      projectOtoShortAddressResponse(response, "RGUC8214").classification
    ).toBe(expected)
  })

  it.each([
    ["missing data", { success: true }],
    ["missing city", documentedResponse({ cityName: "", city: null })],
    [
      "missing district",
      documentedResponse({ districtName: "", district: null }),
    ],
    ["missing building", documentedResponse({ buildingName: "" })],
    ["missing street", documentedResponse({ streetName: "" })],
    ["missing additional number", documentedResponse({ secondary: "" })],
    ["missing postal code", documentedResponse({ zipCode: "" })],
    ["non-SA country", documentedResponse({ countryShortCode: "AE" })],
    ["invalid provider id", documentedResponse({ cityID: -1 })],
    [
      "missing city provider id",
      documentedResponse({ cityID: undefined, city: null }),
    ],
    [
      "missing district provider id",
      documentedResponse({ districtID: undefined, district: null }),
    ],
    ["unpaired coordinates", documentedResponse({ lng: null })],
    ["invalid coordinates", documentedResponse({ lat: "91" })],
  ])("rejects %s", (_name, response) => {
    expect(
      projectOtoShortAddressResponse(response, "RGUC8214").classification
    ).toBe("CONTRACT_INVALID")
  })

  it("accepts coordinates only when both are absent or both are valid", () => {
    const result = projectOtoShortAddressResponse(
      documentedResponse({ lat: null, lng: null }),
      "RGUC8214"
    )
    expect(result.classification).toBe("RESOLVED")
    if (result.classification === "RESOLVED") {
      expect(result.value.coordinates).toBeNull()
    }
  })
})
