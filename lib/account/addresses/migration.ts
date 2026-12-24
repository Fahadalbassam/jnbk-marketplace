import { z } from "zod"

import {
  ADDRESS_CAPTURE_SOURCES,
  canonicalLocationSchema,
} from "@/lib/domain/addresses/canonical-location"
import {
  isNationalAddressConsistentWithLocation,
  nationalAddressSchema,
} from "@/lib/domain/addresses/national-address"

export const LEGACY_ADDRESS_MIGRATION_CLASSIFICATIONS = Object.freeze([
  "MIGRATABLE_EXACT",
  "RECONFIRM_REQUIRED",
  "DEFAULT_REPAIR_REQUIRED",
  "DUPLICATE_DEFAULT_CONFLICT",
  "INVALID_OWNER_OR_PURPOSE",
  "INVALID_LEGACY_STATE",
  "CORRUPT_OR_UNCLASSIFIED",
] as const)

export type LegacyAddressMigrationClassification =
  (typeof LEGACY_ADDRESS_MIGRATION_CLASSIFICATIONS)[number]

export const LEGACY_ADDRESS_MIGRATION_REASON_CODES = Object.freeze([
  "EXACT_STRUCTURED_CAPTURE_PRESENT",
  "LEGACY_FREE_TEXT_REQUIRES_RECONFIRMATION",
  "EXTERNAL_VERIFICATION_NOT_INFERRED",
  "COMMERCE_READINESS_DISABLED",
  "NO_DEFAULT_REQUIRES_DETERMINISTIC_REPAIR",
  "MULTIPLE_ACTIVE_DEFAULTS",
  "OWNER_OR_PURPOSE_INVALID",
  "STATE_INVALID",
  "ROW_SHAPE_CORRUPT",
] as const)

export type LegacyAddressMigrationReasonCode =
  (typeof LEGACY_ADDRESS_MIGRATION_REASON_CODES)[number]

export const ORDINARY_ADDRESS_V1_PRODUCTION_POLICY =
  "RECONFIRM_REQUIRED" as const
export const ORDINARY_ADDRESS_V1_AUTO_READY_V2 = false as const
export const ORDINARY_ADDRESS_V1_AUTO_NONREADY_V2 = false as const

const exactCandidateSchema = z
  .object({
    captureSource: z.enum(ADDRESS_CAPTURE_SOURCES),
    location: canonicalLocationSchema,
    nationalAddress: nationalAddressSchema,
    locationRevision: z.string().min(1).max(120),
  })
  .strict()
  .superRefine((candidate, context) => {
    if (
      !isNationalAddressConsistentWithLocation(
        candidate.location,
        candidate.nationalAddress
      )
    ) {
      context.addIssue({
        code: "custom",
        path: ["nationalAddress"],
        message: "Structured location keys do not match.",
      })
    }
  })

type ClassifiedCandidate = {
  readonly index: number
  readonly opaqueId: string
  readonly ownerUserId: string | null
  readonly purpose: "buyer_destination" | "seller_origin" | null
  readonly state: "active" | "superseded" | "deleted" | null
  readonly isDefault: boolean
  readonly createdAtMillis: number | null
  readonly reservedStructuredEvidenceCandidate: boolean
  classification: LegacyAddressMigrationClassification
  reasonCodes: LegacyAddressMigrationReasonCode[]
}

export type LegacyAddressMigrationPlanItem = Readonly<{
  opaqueId: string
  classification: LegacyAddressMigrationClassification
  reasonCodes: readonly LegacyAddressMigrationReasonCode[]
  productionClassification: typeof ORDINARY_ADDRESS_V1_PRODUCTION_POLICY
  productionApplyEligible: false
  reservedStructuredEvidenceCandidate: boolean
}>

export type LegacyAddressMigrationPlan = Readonly<{
  planVersion: "operational-address-v2-plan-v1"
  total: number
  counts: Readonly<Record<LegacyAddressMigrationClassification, number>>
  items: readonly LegacyAddressMigrationPlanItem[]
  containsRawPii: false
  applySupported: false
  productionV1Policy: typeof ORDINARY_ADDRESS_V1_PRODUCTION_POLICY
  productionApplyEligible: false
  reservedStructuredEvidenceCandidates: number
}>

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

function objectRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function opaqueIdFor(
  row: Record<string, unknown> | null,
  index: number
): string {
  return typeof row?._id === "string" && OPAQUE_ID.test(row._id)
    ? row._id
    : `legacy-row-${index + 1}`
}

function parseOrderingTimestamp(value: unknown): number | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.getTime() : null
  }
  if (typeof value !== "string") return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value
    ? date.getTime()
    : null
}

function classifyCandidate(value: unknown, index: number): ClassifiedCandidate {
  const row = objectRecord(value)
  const opaqueId = opaqueIdFor(row, index)
  if (!row) {
    return {
      index,
      opaqueId,
      ownerUserId: null,
      purpose: null,
      state: null,
      isDefault: false,
      createdAtMillis: null,
      reservedStructuredEvidenceCandidate: false,
      classification: "CORRUPT_OR_UNCLASSIFIED",
      reasonCodes: ["ROW_SHAPE_CORRUPT"],
    }
  }

  const ownerUserId =
    typeof row.ownerUserId === "string" && UUID_V4.test(row.ownerUserId)
      ? row.ownerUserId
      : null
  const purpose =
    row.purpose === "buyer_destination" || row.purpose === "seller_origin"
      ? row.purpose
      : null
  const state =
    row.state === "active" ||
    row.state === "superseded" ||
    row.state === "deleted"
      ? row.state
      : null
  const isDefault = row.isDefault === true
  const createdAtMillis = parseOrderingTimestamp(row.createdAt)
  const updatedAtMillis = parseOrderingTimestamp(row.updatedAt)

  if (!ownerUserId || !purpose) {
    return {
      index,
      opaqueId,
      ownerUserId,
      purpose,
      state,
      isDefault,
      createdAtMillis,
      reservedStructuredEvidenceCandidate: false,
      classification: "INVALID_OWNER_OR_PURPOSE",
      reasonCodes: ["OWNER_OR_PURPOSE_INVALID"],
    }
  }
  if (!state) {
    return {
      index,
      opaqueId,
      ownerUserId,
      purpose,
      state,
      isDefault,
      createdAtMillis,
      reservedStructuredEvidenceCandidate: false,
      classification: "INVALID_LEGACY_STATE",
      reasonCodes: ["STATE_INVALID"],
    }
  }
  if (
    typeof row._id !== "string" ||
    !OPAQUE_ID.test(row._id) ||
    typeof row.isDefault !== "boolean" ||
    typeof row.version !== "number" ||
    !Number.isSafeInteger(row.version) ||
    row.version < 1 ||
    createdAtMillis === null ||
    updatedAtMillis === null ||
    createdAtMillis > updatedAtMillis
  ) {
    return {
      index,
      opaqueId,
      ownerUserId,
      purpose,
      state,
      isDefault,
      createdAtMillis,
      reservedStructuredEvidenceCandidate: false,
      classification: "CORRUPT_OR_UNCLASSIFIED",
      reasonCodes: ["ROW_SHAPE_CORRUPT"],
    }
  }

  const exact = exactCandidateSchema.safeParse(row.operationalCandidate).success
  return {
    index,
    opaqueId,
    ownerUserId,
    purpose,
    state,
    isDefault,
    createdAtMillis,
    reservedStructuredEvidenceCandidate: exact,
    classification: exact ? "MIGRATABLE_EXACT" : "RECONFIRM_REQUIRED",
    reasonCodes: exact
      ? [
          "EXACT_STRUCTURED_CAPTURE_PRESENT",
          "EXTERNAL_VERIFICATION_NOT_INFERRED",
          "COMMERCE_READINESS_DISABLED",
        ]
      : [
          "LEGACY_FREE_TEXT_REQUIRES_RECONFIRMATION",
          "COMMERCE_READINESS_DISABLED",
        ],
  }
}

function groupKey(candidate: ClassifiedCandidate): string | null {
  return candidate.ownerUserId &&
    candidate.purpose &&
    candidate.state === "active"
    ? `${candidate.ownerUserId}:${candidate.purpose}`
    : null
}

function applyDefaultClassification(candidates: ClassifiedCandidate[]): void {
  const groups = new Map<string, ClassifiedCandidate[]>()
  for (const candidate of candidates) {
    const key = groupKey(candidate)
    if (!key || candidate.classification === "CORRUPT_OR_UNCLASSIFIED") continue
    const group = groups.get(key) ?? []
    group.push(candidate)
    groups.set(key, group)
  }

  for (const group of groups.values()) {
    const defaults = group.filter((candidate) => candidate.isDefault)
    if (defaults.length > 1) {
      for (const candidate of defaults) {
        candidate.classification = "DUPLICATE_DEFAULT_CONFLICT"
        candidate.reasonCodes = [
          "MULTIPLE_ACTIVE_DEFAULTS",
          "COMMERCE_READINESS_DISABLED",
        ]
      }
      continue
    }
    if (defaults.length === 0) {
      const selected = [...group].sort(
        (left, right) =>
          (left.createdAtMillis ?? Number.MAX_SAFE_INTEGER) -
            (right.createdAtMillis ?? Number.MAX_SAFE_INTEGER) ||
          left.opaqueId.localeCompare(right.opaqueId)
      )[0]
      if (selected) {
        selected.classification = "DEFAULT_REPAIR_REQUIRED"
        selected.reasonCodes = [
          "NO_DEFAULT_REQUIRES_DETERMINISTIC_REPAIR",
          "COMMERCE_READINESS_DISABLED",
        ]
      }
    }
  }
}

export function planLegacyAddressV2Migration(
  rows: readonly unknown[]
): LegacyAddressMigrationPlan {
  const candidates = rows.map(classifyCandidate)
  applyDefaultClassification(candidates)
  const counts = Object.fromEntries(
    LEGACY_ADDRESS_MIGRATION_CLASSIFICATIONS.map((classification) => [
      classification,
      candidates.filter(
        (candidate) => candidate.classification === classification
      ).length,
    ])
  ) as Record<LegacyAddressMigrationClassification, number>

  return Object.freeze({
    planVersion: "operational-address-v2-plan-v1",
    total: candidates.length,
    counts: Object.freeze(counts),
    items: Object.freeze(
      candidates.map((candidate) =>
        Object.freeze({
          opaqueId: candidate.opaqueId,
          classification: candidate.classification,
          reasonCodes: Object.freeze([...candidate.reasonCodes]),
          productionClassification: ORDINARY_ADDRESS_V1_PRODUCTION_POLICY,
          productionApplyEligible: false,
          reservedStructuredEvidenceCandidate:
            candidate.reservedStructuredEvidenceCandidate,
        })
      )
    ),
    containsRawPii: false,
    applySupported: false,
    productionV1Policy: ORDINARY_ADDRESS_V1_PRODUCTION_POLICY,
    productionApplyEligible: false,
    reservedStructuredEvidenceCandidates: candidates.filter(
      (candidate) => candidate.reservedStructuredEvidenceCandidate
    ).length,
  })
}
