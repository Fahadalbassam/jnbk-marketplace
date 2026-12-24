import { z } from "zod"

export const OTO_SHORT_ADDRESS_CONTRACT_VERSION =
  "oto-short-address-v1" as const

/** JNBK-owned defensive limit; OTO does not document a response-size limit. */
export const OTO_SHORT_ADDRESS_RESPONSE_MAX_BYTES = 128 * 1024

export const OTO_SHORT_ADDRESS_RESULT_CLASSIFICATIONS = Object.freeze([
  "RESOLVED",
  "MALFORMED",
  "NOT_FOUND",
  "RATE_LIMITED",
  "UNAVAILABLE",
  "TIMEOUT",
  "RESPONSE_TOO_LARGE",
  "CONTRACT_INVALID",
  "SHORT_ADDRESS_MISMATCH",
] as const)

export type OtoShortAddressResultClassification =
  (typeof OTO_SHORT_ADDRESS_RESULT_CLASSIFICATIONS)[number]

const providerIdSchema = z.number().int().positive().safe()
const nameSchema = z.string().trim().min(1).max(160)

const providerRegionSchema = z
  .object({
    providerId: providerIdSchema.optional(),
    name: nameSchema.optional(),
    providerShortCode: z.string().trim().min(1).max(20).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.providerId !== undefined ||
      value.name !== undefined ||
      value.providerShortCode !== undefined,
    "At least one region fact is required."
  )

const providerCitySchema = z
  .object({
    providerId: providerIdSchema,
    name: nameSchema,
  })
  .strict()

const providerDistrictSchema = z
  .object({
    providerId: providerIdSchema,
    name: nameSchema,
  })
  .strict()

const resolvedNationalAddressSchema = z
  .object({
    buildingNumber: z.string().regex(/^[0-9]{4}$/),
    street: z.string().trim().min(1).max(240),
    additionalNumber: z.string().regex(/^[0-9]{4}$/),
    postalCode: z.string().regex(/^[0-9]{5}$/),
    formattedAddress: z.string().trim().min(1).max(1_000),
  })
  .strict()

const resolvedCoordinatesSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict()

export const otoShortAddressProjectionSchema = z
  .object({
    provider: z.literal("OTO"),
    contractVersion: z.literal(OTO_SHORT_ADDRESS_CONTRACT_VERSION),
    normalizedShortAddressCode: z.string().regex(/^[A-Z]{4}[0-9]{4}$/),
    countryCode: z.literal("SA"),
    region: providerRegionSchema.optional(),
    city: providerCitySchema,
    district: providerDistrictSchema,
    nationalAddress: resolvedNationalAddressSchema,
    coordinates: resolvedCoordinatesSchema.nullable(),
  })
  .strict()

export type OtoShortAddressProjection = Readonly<
  z.infer<typeof otoShortAddressProjectionSchema>
>

export type OtoShortAddressResolutionResult =
  | Readonly<{
      classification: "RESOLVED"
      value: OtoShortAddressProjection
    }>
  | Readonly<{
      classification: Exclude<OtoShortAddressResultClassification, "RESOLVED">
    }>

type UnknownRecord = Record<string, unknown>

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested)
    }
  }
  return value
}

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

function failure(
  classification: Exclude<OtoShortAddressResultClassification, "RESOLVED">
): OtoShortAddressResolutionResult {
  return Object.freeze({ classification })
}

export function normalizeOtoShortAddressCode(value: string): string | null {
  const normalized = value.trim().toUpperCase()
  return /^[A-Z]{4}[0-9]{4}$/.test(normalized) ? normalized : null
}

function readRequiredString(record: UnknownRecord, key: string): string | null {
  const value = record[key]
  return typeof value === "string" && value.trim() ? value.trim() : null
}

function readOptionalString(
  record: UnknownRecord,
  key: string
): string | undefined {
  return readRequiredString(record, key) ?? undefined
}

function readProviderId(
  record: UnknownRecord,
  key: string
): number | undefined | null {
  const value = record[key]
  if (value === undefined) return undefined
  if (value === null || value === "") return null
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[0-9]+$/.test(value.trim())
        ? Number(value)
        : Number.NaN
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

function readProviderIdFromSources(
  data: UnknownRecord,
  key: string,
  nested: UnknownRecord | null
): number | undefined | null {
  const direct = readProviderId(data, key)
  return direct === undefined && nested ? readProviderId(nested, "id") : direct
}

function readCoordinate(value: unknown): number | undefined | null {
  if (value === undefined || value === null || value === "") return undefined
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN
  return Number.isFinite(parsed) ? parsed : null
}

function classifyProviderFailure(
  value: UnknownRecord
): OtoShortAddressResolutionResult {
  const diagnostic = [
    value.otoErrorCode,
    value.otoErrorMessage,
    value.errorMsg,
    value.message,
    value.status,
  ]
    .filter((entry): entry is string | number =>
      ["string", "number"].includes(typeof entry)
    )
    .join(" ")
    .toLowerCase()

  if (/not[ _-]?found|no address|unknown short/.test(diagnostic)) {
    return failure("NOT_FOUND")
  }
  if (/rate|too many|429/.test(diagnostic)) {
    return failure("RATE_LIMITED")
  }
  if (/timed?[ _-]?out|timeout|504/.test(diagnostic)) {
    return failure("TIMEOUT")
  }
  if (/unavailable|temporar|service|internal|50[023]/.test(diagnostic)) {
    return failure("UNAVAILABLE")
  }
  return failure("CONTRACT_INVALID")
}

export function projectOtoShortAddressResponse(
  unknownValue: unknown,
  expectedShortAddressCode: string
): OtoShortAddressResolutionResult {
  const normalizedExpected = normalizeOtoShortAddressCode(
    expectedShortAddressCode
  )
  if (!normalizedExpected) return failure("MALFORMED")
  if (!isRecord(unknownValue)) return failure("CONTRACT_INVALID")
  if (unknownValue.success !== true) {
    return classifyProviderFailure(unknownValue)
  }
  if (!isRecord(unknownValue.data)) return failure("CONTRACT_INVALID")

  const data = unknownValue.data
  const returnedCode = readRequiredString(data, "shortAddressCode")
  if (!returnedCode) {
    return failure("CONTRACT_INVALID")
  }
  const normalizedReturned = normalizeOtoShortAddressCode(returnedCode)
  if (!normalizedReturned) return failure("CONTRACT_INVALID")
  if (normalizedReturned !== normalizedExpected) {
    return failure("SHORT_ADDRESS_MISMATCH")
  }

  const nestedCountry = isRecord(data.country) ? data.country : null
  const countryCode =
    readOptionalString(data, "countryShortCode") ??
    (nestedCountry ? readOptionalString(nestedCountry, "shortCode") : undefined)
  if (countryCode?.toUpperCase() !== "SA") {
    return failure("CONTRACT_INVALID")
  }

  const state = isRecord(data.state) ? data.state : null
  const city = isRecord(data.city) ? data.city : null
  const district = isRecord(data.district) ? data.district : null
  const stateId = readProviderIdFromSources(data, "stateID", state)
  const cityId = readProviderIdFromSources(data, "cityID", city)
  const districtId = readProviderIdFromSources(data, "districtID", district)
  if (
    stateId === null ||
    cityId === null ||
    cityId === undefined ||
    districtId === null ||
    districtId === undefined
  ) {
    return failure("CONTRACT_INVALID")
  }

  const cityName =
    readOptionalString(data, "cityName") ??
    (city ? readOptionalString(city, "name") : undefined)
  const districtName =
    readOptionalString(data, "districtName") ??
    (district ? readOptionalString(district, "name") : undefined)
  if (!cityName || !districtName) return failure("CONTRACT_INVALID")

  const latitude = readCoordinate(data.lat)
  const longitude = readCoordinate(data.lng)
  if (
    latitude === null ||
    longitude === null ||
    (latitude === undefined) !== (longitude === undefined)
  ) {
    return failure("CONTRACT_INVALID")
  }

  const regionName =
    readOptionalString(data, "stateName") ??
    (state ? readOptionalString(state, "name") : undefined)
  const regionShortCode = state
    ? readOptionalString(state, "shortCode")
    : undefined
  const region =
    stateId !== undefined ||
    regionName !== undefined ||
    regionShortCode !== undefined
      ? {
          ...(stateId !== undefined ? { providerId: stateId } : {}),
          ...(regionName !== undefined ? { name: regionName } : {}),
          ...(regionShortCode !== undefined
            ? { providerShortCode: regionShortCode }
            : {}),
        }
      : undefined

  const candidate = {
    provider: "OTO" as const,
    contractVersion: OTO_SHORT_ADDRESS_CONTRACT_VERSION,
    normalizedShortAddressCode: normalizedExpected,
    countryCode: "SA" as const,
    ...(region ? { region } : {}),
    city: {
      providerId: cityId,
      name: cityName,
    },
    district: {
      providerId: districtId,
      name: districtName,
    },
    nationalAddress: {
      buildingNumber: readRequiredString(data, "buildingName"),
      street: readRequiredString(data, "streetName"),
      additionalNumber: readRequiredString(data, "secondary"),
      postalCode: readRequiredString(data, "zipCode"),
      formattedAddress: readRequiredString(data, "formattedFullAddress"),
    },
    coordinates:
      latitude === undefined || longitude === undefined
        ? null
        : { latitude, longitude },
  }

  const parsed = otoShortAddressProjectionSchema.safeParse(candidate)
  if (!parsed.success) return failure("CONTRACT_INVALID")
  return Object.freeze({
    classification: "RESOLVED",
    value: deepFreeze(parsed.data),
  })
}

export function parseOtoShortAddressRawResponse(
  rawJsonText: string,
  expectedShortAddressCode: string
): OtoShortAddressResolutionResult {
  const normalizedExpected = normalizeOtoShortAddressCode(
    expectedShortAddressCode
  )
  if (!normalizedExpected) return failure("MALFORMED")
  if (
    new TextEncoder().encode(rawJsonText).byteLength >
    OTO_SHORT_ADDRESS_RESPONSE_MAX_BYTES
  ) {
    return failure("RESPONSE_TOO_LARGE")
  }

  let value: unknown
  try {
    value = JSON.parse(rawJsonText)
  } catch {
    return failure("MALFORMED")
  }
  return projectOtoShortAddressResponse(value, normalizedExpected)
}
