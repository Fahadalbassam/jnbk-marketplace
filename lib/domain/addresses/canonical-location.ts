import { z } from "zod"

export const SAUDI_COUNTRY_CODE = "SA" as const
export const SAUDI_LOCATION_CATALOG_SOURCE = "JNBK_SA_LOCATION_CATALOG" as const

export const ADDRESS_CAPTURE_SOURCES = Object.freeze([
  "MANUAL",
  "SHORT_ADDRESS",
  "MAP_SELECTION",
  "LOCATION_SUGGESTION",
  "LEGACY_MIGRATION",
] as const)

export type AddressCaptureSource = (typeof ADDRESS_CAPTURE_SOURCES)[number]

export const locationKeySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/)

export const catalogRevisionSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/)

export const addressCaptureSourceSchema = z.enum(ADDRESS_CAPTURE_SOURCES)

export const canonicalLocationSchema = z
  .object({
    countryCode: z.literal(SAUDI_COUNTRY_CODE),
    regionKey: locationKeySchema,
    cityKey: locationKeySchema,
    districtKey: locationKeySchema,
    catalogSource: z.literal(SAUDI_LOCATION_CATALOG_SOURCE),
    catalogRevision: catalogRevisionSchema,
  })
  .strict()

export const coordinateProvenanceSchema = z
  .object({
    source: addressCaptureSourceSchema,
  })
  .strict()

export const addressCoordinatesSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    provenance: coordinateProvenanceSchema,
  })
  .strict()

export type CanonicalLocation = z.infer<typeof canonicalLocationSchema>
export type AddressCoordinates = z.infer<typeof addressCoordinatesSchema>
export type CoordinateProvenance = z.infer<typeof coordinateProvenanceSchema>
