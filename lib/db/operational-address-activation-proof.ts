import "server-only"

import type { Db, Document } from "mongodb"

import {
  evaluateOperationalAddressCoexistence,
  type OperationalAddressCoexistenceFacts,
  type OperationalAddressCoexistenceState,
} from "@/lib/account/addresses/coexistence"
import { OPERATIONAL_ADDRESS_SCHEMA_VERSION } from "@/lib/account/addresses/types"
import { INDEX_MANIFEST, type IndexDefinition } from "@/lib/db/index-manifest"
import { isUuidV4 } from "@/lib/db/object-id"

export const OPERATIONAL_ADDRESS_INVENTORY_COUNTER_NAMES = Object.freeze([
  "TOTAL_V1",
  "ACTIVE_V1",
  "DEFAULT_V1",
  "TOTAL_V2",
  "ACTIVE_V2",
  "DEFAULT_V2",
  "OWNER_PURPOSE_COLLISION_GROUPS",
  "DUPLICATE_DEFAULT_GROUPS",
  "ZERO_DEFAULT_ACTIVE_GROUPS",
  "CORRUPT_V1_ROWS",
  "CORRUPT_V2_ROWS",
  "CORRUPT_ROWS",
  "RESERVED_STRUCTURED_EVIDENCE_CANDIDATES",
  "RECONFIRM_REQUIRED",
  "LEGACY_ACTIVE_PLAINTEXT_ROWS",
  "V1_ONLY_GROUPS",
  "V2_ONLY_GROUPS",
  "V1_AND_V2_GROUPS",
  "CORRUPT_GROUPS",
] as const)

export type OperationalAddressInventoryCounterName =
  (typeof OPERATIONAL_ADDRESS_INVENTORY_COUNTER_NAMES)[number]

export type OperationalAddressInventoryCounters = Readonly<
  Record<OperationalAddressInventoryCounterName, number>
>

export type SanitizedAddressInventoryRow = Readonly<{
  schemaFamily: "V1" | "V2" | "UNKNOWN"
  ownerUserId: unknown
  purpose: unknown
  state: unknown
  isDefault: unknown
  version: unknown
  addressVersion: unknown
  documentKind: unknown
  createdAt: unknown
  updatedAt: unknown
  reservedStructuredEvidenceCandidate: boolean
  familyShapeValid: boolean
}>

export type OperationalAddressInventoryProof = Readonly<{
  status: "PROVEN"
  counters: OperationalAddressInventoryCounters
  coexistenceStatus: "SAFE" | "CONSTRAINED" | "BLOCKED"
  observedCoexistenceStates: readonly OperationalAddressCoexistenceState[]
  containsRawPii: false
  containsIdentifiers: false
}>

export type OperationalAddressDecisionCase =
  | "CASE_A_NO_LEGACY_DATA"
  | "CASE_B_CLEAN_LEGACY_RECONFIRMATION_REQUIRED"
  | "CASE_C_DATA_REMEDIATION_REQUIRED"

type Purpose = "buyer_destination" | "seller_origin"
type AddressState = "active" | "superseded" | "deleted"

type GroupFacts = {
  activeV1Count: number
  activeV1DefaultCount: number
  activeV2Count: number
  activeV2DefaultCount: number
  corruptRowCount: number
  retiredLegacyRowCount: number
  inactiveV2RowCount: number
}

function validPurpose(value: unknown): value is Purpose {
  return value === "buyer_destination" || value === "seller_origin"
}

function validState(value: unknown): value is AddressState {
  return value === "active" || value === "superseded" || value === "deleted"
}

function validPositiveInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function commonRowShapeValid(row: SanitizedAddressInventoryRow): boolean {
  return (
    typeof row.ownerUserId === "string" &&
    isUuidV4(row.ownerUserId) &&
    validPurpose(row.purpose) &&
    validState(row.state) &&
    typeof row.isDefault === "boolean" &&
    validPositiveInteger(row.version) &&
    validDate(row.createdAt) &&
    validDate(row.updatedAt) &&
    row.createdAt.getTime() <= row.updatedAt.getTime() &&
    (row.state === "active" || row.isDefault === false)
  )
}

function rowShapeValid(row: SanitizedAddressInventoryRow): boolean {
  if (!commonRowShapeValid(row) || row.familyShapeValid !== true) return false
  if (row.schemaFamily === "V1") return true
  if (row.schemaFamily !== "V2") return false
  return (
    row.documentKind === "JNBK_OPERATIONAL_ADDRESS" &&
    validPositiveInteger(row.addressVersion)
  )
}

function emptyGroup(): GroupFacts {
  return {
    activeV1Count: 0,
    activeV1DefaultCount: 0,
    activeV2Count: 0,
    activeV2DefaultCount: 0,
    corruptRowCount: 0,
    retiredLegacyRowCount: 0,
    inactiveV2RowCount: 0,
  }
}

function groupKey(row: SanitizedAddressInventoryRow): string | null {
  return typeof row.ownerUserId === "string" &&
    isUuidV4(row.ownerUserId) &&
    validPurpose(row.purpose)
    ? `${row.ownerUserId}:${row.purpose}`
    : null
}

function createCounters(): Record<
  OperationalAddressInventoryCounterName,
  number
> {
  return Object.fromEntries(
    OPERATIONAL_ADDRESS_INVENTORY_COUNTER_NAMES.map((name) => [name, 0])
  ) as Record<OperationalAddressInventoryCounterName, number>
}

export function evaluateOperationalAddressInventory(
  rows: readonly SanitizedAddressInventoryRow[]
): OperationalAddressInventoryProof {
  const counters = createCounters()
  const groups = new Map<string, GroupFacts>()

  for (const row of rows) {
    const valid = rowShapeValid(row)
    if (row.schemaFamily === "V1") {
      counters.TOTAL_V1 += 1
      if (row.state === "active") {
        counters.ACTIVE_V1 += 1
        counters.LEGACY_ACTIVE_PLAINTEXT_ROWS += 1
        if (row.isDefault === true) counters.DEFAULT_V1 += 1
        if (valid) counters.RECONFIRM_REQUIRED += 1
      }
      if (row.reservedStructuredEvidenceCandidate) {
        counters.RESERVED_STRUCTURED_EVIDENCE_CANDIDATES += 1
      }
      if (!valid) counters.CORRUPT_V1_ROWS += 1
    } else if (row.schemaFamily === "V2") {
      counters.TOTAL_V2 += 1
      if (row.state === "active") {
        counters.ACTIVE_V2 += 1
        if (row.isDefault === true) counters.DEFAULT_V2 += 1
      }
      if (!valid) counters.CORRUPT_V2_ROWS += 1
    }

    if (!valid || row.schemaFamily === "UNKNOWN") counters.CORRUPT_ROWS += 1

    const key = groupKey(row)
    if (!key) continue
    const group = groups.get(key) ?? emptyGroup()
    if (!valid || row.schemaFamily === "UNKNOWN") group.corruptRowCount += 1
    if (row.schemaFamily === "V1") {
      if (row.state === "active") {
        group.activeV1Count += 1
        if (row.isDefault === true) group.activeV1DefaultCount += 1
      } else if (validState(row.state)) {
        group.retiredLegacyRowCount += 1
      }
    } else if (row.schemaFamily === "V2") {
      if (row.state === "active") {
        group.activeV2Count += 1
        if (row.isDefault === true) group.activeV2DefaultCount += 1
      } else if (validState(row.state)) {
        group.inactiveV2RowCount += 1
      }
    }
    groups.set(key, group)
  }

  const states = new Set<OperationalAddressCoexistenceState>()
  let coexistenceStatus: OperationalAddressInventoryProof["coexistenceStatus"] =
    "SAFE"
  for (const group of groups.values()) {
    const result = evaluateOperationalAddressCoexistence(
      group satisfies OperationalAddressCoexistenceFacts
    )
    states.add(result.state)
    if (group.activeV1Count > 0 && group.activeV2Count > 0) {
      counters.OWNER_PURPOSE_COLLISION_GROUPS += 1
    }
    if (group.activeV1DefaultCount + group.activeV2DefaultCount > 1) {
      counters.DUPLICATE_DEFAULT_GROUPS += 1
    }
    if (
      group.activeV1Count + group.activeV2Count > 0 &&
      group.activeV1DefaultCount + group.activeV2DefaultCount === 0
    ) {
      counters.ZERO_DEFAULT_ACTIVE_GROUPS += 1
    }
    if (result.state === "V1_ONLY") counters.V1_ONLY_GROUPS += 1
    if (result.state === "V2_ONLY") counters.V2_ONLY_GROUPS += 1
    if (result.state === "V1_AND_V2") counters.V1_AND_V2_GROUPS += 1
    if (result.state === "CORRUPT") counters.CORRUPT_GROUPS += 1

    if (result.state === "CORRUPT" || result.state === "V1_AND_V2") {
      coexistenceStatus = "BLOCKED"
    } else if (result.state === "V1_ONLY" && coexistenceStatus === "SAFE") {
      coexistenceStatus = "CONSTRAINED"
    }
  }

  if (counters.CORRUPT_ROWS > 0) coexistenceStatus = "BLOCKED"

  return Object.freeze({
    status: "PROVEN",
    counters: Object.freeze(counters),
    coexistenceStatus,
    observedCoexistenceStates: Object.freeze([...states].sort()),
    containsRawPii: false,
    containsIdentifiers: false,
  })
}

export function evaluateOperationalAddressDecisionCase(
  inventory: OperationalAddressInventoryProof
): OperationalAddressDecisionCase {
  const counters = inventory.counters
  if (
    counters.CORRUPT_ROWS > 0 ||
    counters.DUPLICATE_DEFAULT_GROUPS > 0 ||
    counters.ZERO_DEFAULT_ACTIVE_GROUPS > 0 ||
    counters.OWNER_PURPOSE_COLLISION_GROUPS > 0
  ) {
    return "CASE_C_DATA_REMEDIATION_REQUIRED"
  }
  return counters.TOTAL_V1 === 0
    ? "CASE_A_NO_LEGACY_DATA"
    : "CASE_B_CLEAN_LEGACY_RECONFIRMATION_REQUIRED"
}

export const OPERATIONAL_ADDRESS_REQUIRED_INDEX_NAMES = Object.freeze([
  "uq_addresses_owner_purpose_default",
  "ix_addresses_owner_purpose_state",
  "ix_addresses_v2_owner_purpose_state_default",
  "ix_addresses_v2_owner_purpose_state_created",
  "ix_addresses_v2_reconfirm_required",
  "ix_addresses_v2_precise_pii_purge",
  "ix_addresses_v2_tombstone_purge",
] as const)

export const OPERATIONAL_ADDRESS_V2_REQUIRED_INDEX_NAMES = Object.freeze(
  OPERATIONAL_ADDRESS_REQUIRED_INDEX_NAMES.filter((name) =>
    name.startsWith("ix_addresses_v2_")
  )
)

export type OperationalAddressRequiredIndexName =
  (typeof OPERATIONAL_ADDRESS_REQUIRED_INDEX_NAMES)[number]

export type OperationalAddressRuntimeIndexMetadata = Readonly<{
  name: string
  keys: Readonly<Record<string, number>>
  unique?: boolean
  partialFilterExpression?: Readonly<Record<string, unknown>>
  collation?: Readonly<Record<string, unknown>>
  sparse?: boolean
}>

export const OPERATIONAL_ADDRESS_INDEX_PROOF_REASON_CODES = Object.freeze([
  "REQUIRED_INDEX_MISSING",
  "REQUIRED_INDEX_DUPLICATED",
  "REQUIRED_INDEX_KEYS_MISMATCH",
  "REQUIRED_INDEX_UNIQUE_MISMATCH",
  "REQUIRED_INDEX_PARTIAL_FILTER_MISMATCH",
  "REQUIRED_INDEX_COLLATION_MISMATCH",
  "REQUIRED_INDEX_SPARSE_MISMATCH",
  "UNEXPECTED_ADDRESS_INDEX",
] as const)

export type OperationalAddressIndexProofReasonCode =
  (typeof OPERATIONAL_ADDRESS_INDEX_PROOF_REASON_CODES)[number]

export type OperationalAddressIndexItemProof = Readonly<{
  name: OperationalAddressRequiredIndexName
  status: "EXACT" | "MISSING" | "MISMATCH"
  reasonCodes: readonly OperationalAddressIndexProofReasonCode[]
}>

export type OperationalAddressIndexProof = Readonly<{
  status: "EXACT" | "NOT_EXACT"
  globalUniqueDefaultIndex: "EXACT" | "MISSING" | "MISMATCH"
  baselineAddressIndexes: "EXACT" | "MISSING_OR_MISMATCH"
  v2RequiredIndexes: "EXACT" | "MISSING_OR_MISMATCH"
  unexpectedAddressIndexes: "NONE" | "PRESENT"
  reasonCodes: readonly OperationalAddressIndexProofReasonCode[]
  items: readonly OperationalAddressIndexItemProof[]
}>

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(",")}]`
  }
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`)
    .join(",")}}`
}

function serializeExactKeys(keys: Readonly<Record<string, number>>): string {
  return `{${Object.entries(keys)
    .map(([key, value]) => `${JSON.stringify(key)}:${value}`)
    .join(",")}}`
}

function requiredManifestIndex(name: OperationalAddressRequiredIndexName) {
  const definition = INDEX_MANIFEST.find((item) => item.name === name)
  if (!definition) throw new Error("Operational address index manifest invalid")
  return definition
}

function evaluateIndexItem(
  name: OperationalAddressRequiredIndexName,
  runtime: readonly OperationalAddressRuntimeIndexMetadata[]
): OperationalAddressIndexItemProof {
  const desired = requiredManifestIndex(name)
  const found = runtime.filter((item) => item.name === name)
  if (found.length === 0) {
    return Object.freeze({
      name,
      status: "MISSING",
      reasonCodes: Object.freeze(["REQUIRED_INDEX_MISSING"] as const),
    })
  }
  const reasons: OperationalAddressIndexProofReasonCode[] = []
  if (found.length !== 1) reasons.push("REQUIRED_INDEX_DUPLICATED")
  const current = found[0]!
  if (serializeExactKeys(desired.keys) !== serializeExactKeys(current.keys)) {
    reasons.push("REQUIRED_INDEX_KEYS_MISMATCH")
  }
  if (Boolean(desired.unique) !== Boolean(current.unique)) {
    reasons.push("REQUIRED_INDEX_UNIQUE_MISMATCH")
  }
  if (
    stableSerialize(desired.partialFilterExpression ?? null) !==
    stableSerialize(current.partialFilterExpression ?? null)
  ) {
    reasons.push("REQUIRED_INDEX_PARTIAL_FILTER_MISMATCH")
  }
  if (stableSerialize(current.collation ?? null) !== stableSerialize(null)) {
    reasons.push("REQUIRED_INDEX_COLLATION_MISMATCH")
  }
  if (Boolean(desired.sparse) !== Boolean(current.sparse)) {
    reasons.push("REQUIRED_INDEX_SPARSE_MISMATCH")
  }
  return Object.freeze({
    name,
    status: reasons.length === 0 ? "EXACT" : "MISMATCH",
    reasonCodes: Object.freeze(reasons),
  })
}

export function evaluateOperationalAddressIndexProof(
  runtime: readonly OperationalAddressRuntimeIndexMetadata[]
): OperationalAddressIndexProof {
  const items = OPERATIONAL_ADDRESS_REQUIRED_INDEX_NAMES.map((name) =>
    evaluateIndexItem(name, runtime)
  )
  const exact = (name: OperationalAddressRequiredIndexName) =>
    items.find((item) => item.name === name)?.status === "EXACT"
  const allowedNames = new Set(
    INDEX_MANIFEST.filter((item) => item.collection === "addresses").map(
      (item) => item.name
    )
  )
  const unexpectedPresent = runtime.some(
    (item) => item.name !== "_id_" && !allowedNames.has(item.name)
  )
  const globalExact = exact("uq_addresses_owner_purpose_default")
  const globalStatus = items.find(
    (item) => item.name === "uq_addresses_owner_purpose_default"
  )!.status
  const baselineExact =
    exact("ix_addresses_owner_purpose_state") && !unexpectedPresent
  const v2Exact = OPERATIONAL_ADDRESS_V2_REQUIRED_INDEX_NAMES.every((name) =>
    exact(name)
  )
  return Object.freeze({
    status: globalExact && baselineExact && v2Exact ? "EXACT" : "NOT_EXACT",
    globalUniqueDefaultIndex: globalStatus,
    baselineAddressIndexes: baselineExact ? "EXACT" : "MISSING_OR_MISMATCH",
    v2RequiredIndexes: v2Exact ? "EXACT" : "MISSING_OR_MISMATCH",
    unexpectedAddressIndexes: unexpectedPresent ? "PRESENT" : "NONE",
    reasonCodes: Object.freeze(
      unexpectedPresent
        ? (["UNEXPECTED_ADDRESS_INDEX"] as const)
        : ([] as const)
    ),
    items: Object.freeze(items),
  })
}

export const MONGO_TRANSACTION_CAPABILITY_REQUIREMENTS = Object.freeze([
  "SESSIONS_SUPPORTED",
  "TRANSACTIONS_SUPPORTED",
  "SNAPSHOT_READ_CONCERN_ACCEPTED",
  "MAJORITY_WRITE_CONCERN_ACCEPTED",
  "PRIMARY_READ_PREFERENCE_ENFORCED",
  "UNKNOWN_COMMIT_FAILS_CLOSED",
] as const)

export type ProofFactStatus = "PROVEN" | "NOT_PROVEN"

export type MongoTransactionCapabilityFacts = Readonly<
  Record<
    (typeof MONGO_TRANSACTION_CAPABILITY_REQUIREMENTS)[number],
    ProofFactStatus
  >
>

export type MongoTransactionCapabilityProof = Readonly<{
  status: ProofFactStatus
  missingRequirements: readonly (typeof MONGO_TRANSACTION_CAPABILITY_REQUIREMENTS)[number][]
  mutationExecuted: false
}>

export function evaluateMongoTransactionCapabilityProof(
  facts: MongoTransactionCapabilityFacts
): MongoTransactionCapabilityProof {
  const missing = MONGO_TRANSACTION_CAPABILITY_REQUIREMENTS.filter(
    (requirement) => facts[requirement] !== "PROVEN"
  )
  return Object.freeze({
    status: missing.length === 0 ? "PROVEN" : "NOT_PROVEN",
    missingRequirements: Object.freeze(missing),
    mutationExecuted: false,
  })
}

export const OPERATIONAL_ADDRESS_CONFIG_PROOF_FIELDS = Object.freeze([
  "FIELD_ENCRYPTION_KEY",
  "FIELD_HMAC_KEY",
  "RETENTION",
  "BACKUP_RETENTION",
] as const)

export type OperationalAddressConfigStatus =
  "CONFIGURED_VALID" | "MISSING" | "INVALID"

export type OperationalAddressConfigProof = Readonly<
  Record<
    (typeof OPERATIONAL_ADDRESS_CONFIG_PROOF_FIELDS)[number],
    OperationalAddressConfigStatus
  >
>

export const OPERATIONAL_ADDRESS_ACTIVATION_GATE_NAMES = Object.freeze([
  "DATABASE_INVENTORY_PROVEN",
  "NO_CORRUPT_ROWS",
  "NO_DUPLICATE_DEFAULT_GROUPS",
  "NO_ZERO_DEFAULT_ACTIVE_GROUPS",
  "COEXISTENCE_POLICY_SAFE",
  "GLOBAL_UNIQUE_DEFAULT_INDEX_EXACT",
  "BASELINE_ADDRESS_INDEXES_EXACT",
  "V2_REQUIRED_INDEXES_EXACT",
  "MONGO_TRANSACTION_CAPABILITY_PROVEN",
  "FIELD_ENCRYPTION_CONFIG_PROVEN",
  "FIELD_HMAC_CONFIG_PROVEN",
  "RETENTION_POLICY_CONFIG_PROVEN",
  "BACKUP_RETENTION_CONFIG_PROVEN",
  "V1_WRITE_FREEZE_READY",
  "V2_FEATURE_FLAG_READY",
] as const)

export type OperationalAddressActivationGateName =
  (typeof OPERATIONAL_ADDRESS_ACTIVATION_GATE_NAMES)[number]

export type OperationalAddressActivationGateFacts = Readonly<
  Record<OperationalAddressActivationGateName, ProofFactStatus>
>

export type OperationalAddressActivationReasonCode =
  `${OperationalAddressActivationGateName}_NOT_PROVEN`

export type OperationalAddressActivationResult = Readonly<{
  status: "READY" | "NOT_READY"
  reasonCodes: readonly OperationalAddressActivationReasonCode[]
}>

export function evaluateOperationalAddressRouteActivation(
  facts: OperationalAddressActivationGateFacts
): OperationalAddressActivationResult {
  const reasonCodes = OPERATIONAL_ADDRESS_ACTIVATION_GATE_NAMES.filter(
    (name) => facts[name] !== "PROVEN"
  ).map(
    (name) => `${name}_NOT_PROVEN` as OperationalAddressActivationReasonCode
  )
  return Object.freeze({
    status: reasonCodes.length === 0 ? "READY" : "NOT_READY",
    reasonCodes: Object.freeze(reasonCodes),
  })
}

export function buildOperationalAddressActivationGateFacts(input: {
  inventory: OperationalAddressInventoryProof
  indexes: OperationalAddressIndexProof
  transactionCapability: MongoTransactionCapabilityProof
  config: OperationalAddressConfigProof
  v1WriteFreeze: ProofFactStatus
  v2FeatureFlag: ProofFactStatus
}): OperationalAddressActivationGateFacts {
  const counters = input.inventory.counters
  return Object.freeze({
    DATABASE_INVENTORY_PROVEN:
      input.inventory.status === "PROVEN" ? "PROVEN" : "NOT_PROVEN",
    NO_CORRUPT_ROWS: counters.CORRUPT_ROWS === 0 ? "PROVEN" : "NOT_PROVEN",
    NO_DUPLICATE_DEFAULT_GROUPS:
      counters.DUPLICATE_DEFAULT_GROUPS === 0 ? "PROVEN" : "NOT_PROVEN",
    NO_ZERO_DEFAULT_ACTIVE_GROUPS:
      counters.ZERO_DEFAULT_ACTIVE_GROUPS === 0 ? "PROVEN" : "NOT_PROVEN",
    COEXISTENCE_POLICY_SAFE:
      input.inventory.coexistenceStatus === "SAFE" ? "PROVEN" : "NOT_PROVEN",
    GLOBAL_UNIQUE_DEFAULT_INDEX_EXACT:
      input.indexes.globalUniqueDefaultIndex === "EXACT"
        ? "PROVEN"
        : "NOT_PROVEN",
    BASELINE_ADDRESS_INDEXES_EXACT:
      input.indexes.baselineAddressIndexes === "EXACT"
        ? "PROVEN"
        : "NOT_PROVEN",
    V2_REQUIRED_INDEXES_EXACT:
      input.indexes.v2RequiredIndexes === "EXACT" ? "PROVEN" : "NOT_PROVEN",
    MONGO_TRANSACTION_CAPABILITY_PROVEN: input.transactionCapability.status,
    FIELD_ENCRYPTION_CONFIG_PROVEN:
      input.config.FIELD_ENCRYPTION_KEY === "CONFIGURED_VALID"
        ? "PROVEN"
        : "NOT_PROVEN",
    FIELD_HMAC_CONFIG_PROVEN:
      input.config.FIELD_HMAC_KEY === "CONFIGURED_VALID"
        ? "PROVEN"
        : "NOT_PROVEN",
    RETENTION_POLICY_CONFIG_PROVEN:
      input.config.RETENTION === "CONFIGURED_VALID" ? "PROVEN" : "NOT_PROVEN",
    BACKUP_RETENTION_CONFIG_PROVEN:
      input.config.BACKUP_RETENTION === "CONFIGURED_VALID"
        ? "PROVEN"
        : "NOT_PROVEN",
    V1_WRITE_FREEZE_READY: input.v1WriteFreeze,
    V2_FEATURE_FLAG_READY: input.v2FeatureFlag,
  })
}

const SANITIZED_ADDRESS_FACTS_PIPELINE: Document[] = [
  {
    $project: {
      _id: 0,
      schemaFamily: {
        $switch: {
          branches: [
            {
              case: { $eq: [{ $type: "$schemaVersion" }, "missing"] },
              then: "V1",
            },
            {
              case: {
                $eq: ["$schemaVersion", OPERATIONAL_ADDRESS_SCHEMA_VERSION],
              },
              then: "V2",
            },
          ],
          default: "UNKNOWN",
        },
      },
      ownerUserId: 1,
      purpose: 1,
      state: 1,
      isDefault: 1,
      version: 1,
      addressVersion: 1,
      documentKind: 1,
      createdAt: 1,
      updatedAt: 1,
      reservedStructuredEvidenceCandidate: {
        $eq: [{ $type: "$operationalCandidate" }, "object"],
      },
      familyShapeValid: {
        $switch: {
          branches: [
            {
              case: { $eq: [{ $type: "$schemaVersion" }, "missing"] },
              then: {
                $and: [
                  { $eq: [{ $type: "$label" }, "string"] },
                  { $eq: [{ $type: "$recipientName" }, "string"] },
                  { $eq: [{ $type: "$phone" }, "string"] },
                  { $eq: [{ $type: "$line1" }, "string"] },
                  { $in: [{ $type: "$line2" }, ["string", "null"]] },
                  { $eq: [{ $type: "$district" }, "string"] },
                  { $eq: [{ $type: "$city" }, "string"] },
                  {
                    $in: [{ $type: "$postalCode" }, ["string", "null"]],
                  },
                  { $eq: ["$country", "SA"] },
                ],
              },
            },
            {
              case: {
                $eq: ["$schemaVersion", OPERATIONAL_ADDRESS_SCHEMA_VERSION],
              },
              then: {
                $and: [
                  { $eq: [{ $type: "$encryptedPii" }, "object"] },
                  {
                    $eq: [{ $type: "$canonicalPhoneDigest" }, "string"],
                  },
                  { $eq: ["$countryCode", "SA"] },
                  { $eq: [{ $type: "$regionKey" }, "string"] },
                  { $eq: [{ $type: "$cityKey" }, "string"] },
                  { $eq: [{ $type: "$districtKey" }, "string"] },
                  { $eq: [{ $type: "$verificationState" }, "string"] },
                  { $eq: [{ $type: "$captureSource" }, "string"] },
                  { $eq: [{ $type: "$reconfirmRequiredAt" }, "date"] },
                  { $eq: [{ $type: "$retentionPolicyVersion" }, "string"] },
                ],
              },
            },
          ],
          default: false,
        },
      },
    },
  },
]

async function readSanitizedInventoryRows(
  db: Db
): Promise<readonly SanitizedAddressInventoryRow[]> {
  return db
    .collection("addresses")
    .aggregate<SanitizedAddressInventoryRow>(SANITIZED_ADDRESS_FACTS_PIPELINE)
    .toArray()
}

async function readRuntimeAddressIndexes(
  db: Db
): Promise<readonly OperationalAddressRuntimeIndexMetadata[]> {
  const indexes = await db.collection("addresses").listIndexes().toArray()
  return indexes
    .filter((item): item is typeof item & { name: string } =>
      Boolean(item.name)
    )
    .map((item) =>
      Object.freeze({
        name: item.name,
        keys: item.key as Readonly<Record<string, number>>,
        unique: item.unique,
        partialFilterExpression: item.partialFilterExpression as
          Readonly<Record<string, unknown>> | undefined,
        collation: item.collation as
          Readonly<Record<string, unknown>> | undefined,
        sparse: item.sparse,
      })
    )
}

export type OperationalAddressDatabaseActivationProof = Readonly<{
  collectionStatus: "EXISTS" | "ABSENT"
  inventory: OperationalAddressInventoryProof
  indexes: OperationalAddressIndexProof
  databaseMutationPerformed: false
}>

export async function readOperationalAddressDatabaseActivationProof(
  db: Db
): Promise<OperationalAddressDatabaseActivationProof> {
  const collectionExists = await db
    .listCollections({ name: "addresses" }, { nameOnly: true })
    .hasNext()
  if (!collectionExists) {
    return Object.freeze({
      collectionStatus: "ABSENT",
      inventory: evaluateOperationalAddressInventory([]),
      indexes: evaluateOperationalAddressIndexProof([]),
      databaseMutationPerformed: false,
    })
  }

  const [rows, indexes] = await Promise.all([
    readSanitizedInventoryRows(db),
    readRuntimeAddressIndexes(db),
  ])
  return Object.freeze({
    collectionStatus: "EXISTS",
    inventory: evaluateOperationalAddressInventory(rows),
    indexes: evaluateOperationalAddressIndexProof(indexes),
    databaseMutationPerformed: false,
  })
}

export function getOperationalAddressRequiredIndexManifest(): readonly IndexDefinition[] {
  return Object.freeze(
    OPERATIONAL_ADDRESS_REQUIRED_INDEX_NAMES.map(requiredManifestIndex)
  )
}
