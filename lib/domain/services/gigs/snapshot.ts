import { isDeepStrictEqual } from "node:util"

import { JNBK_JSON_CANONICALIZATION_VERSION } from "@/lib/domain/services/gigs/canonical-json"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  formatServiceMoney,
  SIGNED_INT64_MAX,
  type PricingEnvironment,
  type PricingPolicy,
} from "@/lib/domain/services/gigs/money"
import { SERVICE_PUBLICATION_POLICY_VERSION_AUTOMATIC_V1 } from "@/lib/domain/services/gigs/publication-policy"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import {
  normalizeAgreementAuthoritySnapshotV2,
  normalizeBeneficiaryPublicationAuthoritySnapshot,
  normalizeGovernedMediaReference,
  normalizePhoneAuthoritySnapshotV2,
  normalizeProviderTierAuthoritySnapshotV2,
  normalizePublicationMediaFreezeV2,
  normalizePublicationPolicyAuthorityV2,
  normalizeProviderCapabilitySnapshot,
  normalizeProviderPublicSnapshot,
  normalizePublishedReleaseAuthorityV2,
  normalizeReleaseReference,
  normalizeUtcTimestamp,
  normalizeValidationAuthoritySnapshotV2,
} from "@/lib/domain/services/gigs/snapshot-authorities"
import {
  normalizeDraftContent,
  normalizeMoneyAndAssertContentConsistency,
} from "@/lib/domain/services/gigs/snapshot-content"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { normalizeSchemaSnapshot } from "@/lib/domain/services/gigs/snapshot-schema"
import {
  normalizeIdentifier,
  readDataArray,
  readRecord,
  readSafeInteger,
  readString,
} from "@/lib/domain/services/gigs/snapshot-validation"
import type {
  ServiceGigImmutableSnapshot,
  ServiceGigImmutableSnapshotV2,
  ServiceGigPublicationPolicyAuthorityV2,
  ServiceGigPublicationPublicIdentityProjectionV2,
  ServiceGigPublishedReleaseAuthorityV2,
  ServiceGigSnapshotInput,
  ServiceGigSnapshotInputV2,
} from "@/lib/domain/services/gigs/types"

export { createResolvedServiceGigSchemaSnapshot } from "@/lib/domain/services/gigs/snapshot-schema"

export type ServiceGigSnapshotPolicyAuthority = Readonly<{
  environment: PricingEnvironment
  pricingPolicy: PricingPolicy
  pricingScope: Readonly<{
    categoryKey: string
    providerProfileId: string
  }>
}>

export type ServiceGigSnapshotPolicyAuthorityV2 =
  ServiceGigSnapshotPolicyAuthority &
    Readonly<{
      releaseAuthority: ServiceGigPublishedReleaseAuthorityV2
      policyAuthority: ServiceGigPublicationPolicyAuthorityV2
    }>

export function createServiceGigImmutableSnapshot(
  input: ServiceGigSnapshotInput,
  authority: ServiceGigSnapshotPolicyAuthority
): ServiceGigImmutableSnapshot {
  let dataOnlyInput: ServiceGigSnapshotInput
  let dataOnlyAuthority: ServiceGigSnapshotPolicyAuthority
  try {
    dataOnlyInput = cloneAndDeepFreeze(input)
    dataOnlyAuthority = cloneAndDeepFreeze(authority)
  } catch {
    throw new TypeError(
      "Service Gig snapshot input contains unsupported data or timestamp"
    )
  }
  readRecord(
    dataOnlyAuthority,
    ["environment", "pricingPolicy", "pricingScope"],
    [],
    "Snapshot pricing authority"
  )
  readRecord(
    dataOnlyAuthority.pricingScope,
    ["categoryKey", "providerProfileId"],
    [],
    "Snapshot pricing scope"
  )
  if (
    dataOnlyAuthority.environment !== "production" &&
    dataOnlyAuthority.environment !== "development" &&
    dataOnlyAuthority.environment !== "test"
  ) {
    throw new TypeError("Snapshot pricing environment is invalid")
  }
  const data = readRecord(
    dataOnlyInput,
    [
      "serviceId",
      "publicationId",
      "revision",
      "sourceDraftVersion",
      "releaseRefs",
      "resolvedSchemaSnapshot",
      "content",
      "normalizedMoney",
      "mediaBindings",
      "providerPublicSnapshot",
      "providerCapabilitySnapshot",
      "beneficiaryPublicationAuthority",
      "createdAt",
    ],
    [],
    "Service Gig snapshot input"
  )
  const revision = readSafeInteger(data.revision, "Snapshot revision")
  const sourceDraftVersion = readSafeInteger(
    data.sourceDraftVersion,
    "Snapshot source draft version"
  )
  if (revision < 1 || sourceDraftVersion < 1) {
    throw new TypeError("Snapshot version is invalid")
  }
  const releaseRefs = readRecord(
    data.releaseRefs,
    ["taxonomy", "gigSchema", "briefSchema"],
    [],
    "Snapshot release references"
  )
  const schema = normalizeSchemaSnapshot(data.resolvedSchemaSnapshot)
  const content = normalizeDraftContent(data.content, schema)
  const serviceId = normalizeIdentifier(data.serviceId, "Snapshot serviceId")
  const mediaBindings = readDataArray(
    data.mediaBindings,
    "Snapshot media bindings"
  ).map((entry) => normalizeGovernedMediaReference(entry))
  if (
    mediaBindings.length !== content.mediaUploadIds.length ||
    mediaBindings.some(
      (media, index) =>
        media.parentId !== serviceId ||
        media.uploadId !== content.mediaUploadIds[index]
    ) ||
    new Set(mediaBindings.map((media) => media.uploadId)).size !==
      mediaBindings.length
  ) {
    throw new TypeError(
      "Media bindings do not exactly match ordered snapshot content"
    )
  }
  const providerPublicSnapshot = normalizeProviderPublicSnapshot(
    data.providerPublicSnapshot
  )
  const providerCapabilitySnapshot = normalizeProviderCapabilitySnapshot(
    data.providerCapabilitySnapshot
  )
  const beneficiaryPublicationAuthority =
    normalizeBeneficiaryPublicationAuthoritySnapshot(
      data.beneficiaryPublicationAuthority
    )
  const createdAt = normalizeUtcTimestamp(data.createdAt, "Snapshot createdAt")
  if (
    Date.parse(beneficiaryPublicationAuthority.decidedAt) >
    Date.parse(createdAt)
  ) {
    throw new TypeError(
      "Beneficiary publication authority cannot postdate the snapshot"
    )
  }
  if (
    providerPublicSnapshot.providerProfileId !==
    providerCapabilitySnapshot.providerProfileId
  ) {
    throw new TypeError("Provider snapshot identities do not match")
  }
  const pricingScope = {
    command: "submit-publication",
    categoryKey: normalizeIdentifier(
      dataOnlyAuthority.pricingScope.categoryKey,
      "Snapshot pricing scope.categoryKey"
    ),
    providerProfileId: normalizeIdentifier(
      dataOnlyAuthority.pricingScope.providerProfileId,
      "Snapshot pricing scope.providerProfileId"
    ),
  }
  if (
    pricingScope.categoryKey !== schema.category.key ||
    pricingScope.providerProfileId !== providerPublicSnapshot.providerProfileId
  ) {
    throw new TypeError(
      "Snapshot pricing scope does not match category/provider authority"
    )
  }
  const normalizedMoney = normalizeMoneyAndAssertContentConsistency(
    data.normalizedMoney,
    content,
    schema,
    dataOnlyAuthority.pricingPolicy,
    dataOnlyAuthority.environment,
    pricingScope
  )

  const snapshot = cloneAndDeepFreeze<ServiceGigSnapshotInput>({
    serviceId,
    publicationId: normalizeIdentifier(
      data.publicationId,
      "Snapshot publicationId"
    ),
    revision,
    sourceDraftVersion,
    releaseRefs: {
      taxonomy: normalizeReleaseReference(
        releaseRefs.taxonomy,
        "service-taxonomy",
        "Snapshot taxonomy release"
      ),
      gigSchema: normalizeReleaseReference(
        releaseRefs.gigSchema,
        "service-gig-schema",
        "Snapshot Gig schema release"
      ),
      briefSchema:
        releaseRefs.briefSchema === null
          ? null
          : normalizeReleaseReference(
              releaseRefs.briefSchema,
              "service-brief-schema",
              "Snapshot Brief schema release"
            ),
    },
    resolvedSchemaSnapshot: schema,
    content,
    normalizedMoney,
    mediaBindings,
    providerPublicSnapshot,
    providerCapabilitySnapshot,
    beneficiaryPublicationAuthority,
    createdAt,
  })
  const resolvedSchemaSnapshotHash = hashCanonicalJson(
    snapshot.resolvedSchemaSnapshot
  )
  const publicationSnapshotHash = hashCanonicalJson({
    ...snapshot,
    resolvedSchemaSnapshotHash,
  })

  return cloneAndDeepFreeze({
    canonicalizationVersion: JNBK_JSON_CANONICALIZATION_VERSION,
    hashAlgorithm: "sha256",
    resolvedSchemaSnapshotHash,
    publicationSnapshotHash,
    snapshot,
  })
}

const V2_SNAPSHOT_INPUT_KEYS = Object.freeze([
  "serviceId",
  "publicationId",
  "ownerUserId",
  "providerProfileId",
  "revision",
  "sourceDraftVersion",
  "releaseAuthority",
  "resolvedSchemaSnapshot",
  "content",
  "normalizedMoney",
  "startingPrice",
  "policyAuthority",
  "providerPublicSnapshot",
  "providerCapabilitySnapshot",
  "phoneAuthority",
  "agreementAuthority",
  "beneficiaryPublicationAuthority",
  "providerTierAuthority",
  "validationAuthority",
  "orderedMedia",
  "createdAt",
] as const)

const lowercaseUuidV4Pattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const canonicalInt64Pattern = /^(?:0|[1-9][0-9]*)$/u

function normalizeV2Uuid(value: unknown, label: string): string {
  const id = normalizeIdentifier(value, label)
  if (!lowercaseUuidV4Pattern.test(id)) {
    throw new TypeError(`${label} must be a lowercase UUID v4`)
  }
  return id
}

function normalizeCanonicalStoredMoneyV2(
  value: unknown,
  label: string
): ServiceGigSnapshotInputV2["startingPrice"] {
  const data = readRecord(
    value,
    [
      "currencyCode",
      "amountMinor",
      "minorUnitExponent",
      "pricingPolicyVersion",
    ],
    [],
    label
  )
  const currencyCode = readString(data.currencyCode, `${label}.currencyCode`)
  const amountMinor = readString(data.amountMinor, `${label}.amountMinor`)
  const minorUnitExponent = readSafeInteger(
    data.minorUnitExponent,
    `${label}.minorUnitExponent`
  )
  if (
    !/^[A-Z]{3}$/u.test(currencyCode) ||
    !canonicalInt64Pattern.test(amountMinor) ||
    BigInt(amountMinor) > SIGNED_INT64_MAX ||
    minorUnitExponent < 0 ||
    minorUnitExponent > 18
  ) {
    throw new TypeError(`${label} is invalid`)
  }
  return {
    currencyCode,
    amountMinor,
    minorUnitExponent,
    pricingPolicyVersion: normalizeIdentifier(
      data.pricingPolicyVersion,
      `${label}.pricingPolicyVersion`
    ),
  }
}

function createSnapshotConsistencyPricingPolicyV2(
  value: unknown
): PricingPolicy {
  const snapshot = readRecord(
    value,
    V2_SNAPSHOT_INPUT_KEYS,
    [],
    "Service Gig snapshot v2 input"
  )
  const policyAuthority = normalizePublicationPolicyAuthorityV2(
    snapshot.policyAuthority
  )
  const money = readDataArray(
    snapshot.normalizedMoney,
    "Service Gig snapshot v2 normalizedMoney"
  ).map((entry, index) =>
    normalizeCanonicalStoredMoneyV2(
      entry,
      `Service Gig snapshot v2 normalizedMoney[${index}]`
    )
  )
  const exponentByCurrency = new Map<string, number>()
  for (const entry of money) {
    const current = exponentByCurrency.get(entry.currencyCode)
    if (current !== undefined && current !== entry.minorUnitExponent) {
      throw new TypeError("Service Gig snapshot v2 currency exponent drift")
    }
    exponentByCurrency.set(entry.currencyCode, entry.minorUnitExponent)
  }
  return Object.freeze({
    version: policyAuthority.pricingPolicyVersion,
    iso4217MetadataVersion: "snapshot-consistency-v2",
    approvalStatus: "approved",
    compatibleEnvironments: Object.freeze(["test"] as const),
    roundingRule: "reject-inexact",
    currencies: Object.freeze(
      [...exponentByCurrency].map(([currencyCode, minorUnitExponent]) =>
        Object.freeze({
          currencyCode,
          minorUnitExponent,
          minimumMinor: BigInt(0),
          maximumMinor: SIGNED_INT64_MAX,
          allowZero: true,
          allowNegative: false,
        })
      )
    ),
    scopedBounds: Object.freeze([]),
  })
}

function normalizeServiceGigSnapshotInputV2(
  input: unknown,
  pricingAuthority: ServiceGigSnapshotPolicyAuthority,
  expectedAuthorities?: Readonly<{
    releaseAuthority: ServiceGigPublishedReleaseAuthorityV2
    policyAuthority: ServiceGigPublicationPolicyAuthorityV2
  }>
): ServiceGigSnapshotInputV2 {
  const data = readRecord(
    input,
    V2_SNAPSHOT_INPUT_KEYS,
    [],
    "Service Gig snapshot v2 input"
  )
  const revision = readSafeInteger(data.revision, "Snapshot v2 revision")
  const sourceDraftVersion = readSafeInteger(
    data.sourceDraftVersion,
    "Snapshot v2 source draft version"
  )
  if (revision < 1 || sourceDraftVersion < 1) {
    throw new TypeError("Snapshot v2 version is invalid")
  }
  const serviceId = normalizeV2Uuid(data.serviceId, "Snapshot v2 serviceId")
  const publicationId = normalizeV2Uuid(
    data.publicationId,
    "Snapshot v2 publicationId"
  )
  const ownerUserId = normalizeV2Uuid(
    data.ownerUserId,
    "Snapshot v2 ownerUserId"
  )
  const providerProfileId = normalizeV2Uuid(
    data.providerProfileId,
    "Snapshot v2 providerProfileId"
  )
  const releaseAuthority = normalizePublishedReleaseAuthorityV2(
    data.releaseAuthority
  )
  const policyAuthority = normalizePublicationPolicyAuthorityV2(
    data.policyAuthority
  )
  if (
    expectedAuthorities !== undefined &&
    (!isDeepStrictEqual(
      releaseAuthority,
      normalizePublishedReleaseAuthorityV2(expectedAuthorities.releaseAuthority)
    ) ||
      !isDeepStrictEqual(
        policyAuthority,
        normalizePublicationPolicyAuthorityV2(
          expectedAuthorities.policyAuthority
        )
      ))
  ) {
    throw new TypeError("Snapshot v2 server authority does not match input")
  }
  if (
    policyAuthority.pricingPolicyVersion !==
    pricingAuthority.pricingPolicy.version
  ) {
    throw new TypeError("Snapshot v2 pricing policy authority is inconsistent")
  }
  const schema = normalizeSchemaSnapshot(data.resolvedSchemaSnapshot)
  if (schema.pricingPolicyVersion !== policyAuthority.pricingPolicyVersion) {
    throw new TypeError("Snapshot v2 pricing policy does not match schema")
  }
  const content = normalizeDraftContent(data.content, schema)
  const pricingScope = {
    command: "submit-publication",
    categoryKey: normalizeIdentifier(
      pricingAuthority.pricingScope.categoryKey,
      "Snapshot v2 pricing scope.categoryKey"
    ),
    providerProfileId: normalizeV2Uuid(
      pricingAuthority.pricingScope.providerProfileId,
      "Snapshot v2 pricing scope.providerProfileId"
    ),
  }
  if (
    pricingScope.categoryKey !== schema.category.key ||
    pricingScope.providerProfileId !== providerProfileId
  ) {
    throw new TypeError("Snapshot v2 pricing scope is inconsistent")
  }
  const normalizedMoney = normalizeMoneyAndAssertContentConsistency(
    data.normalizedMoney,
    content,
    schema,
    pricingAuthority.pricingPolicy,
    pricingAuthority.environment,
    pricingScope
  )
  const packageMoney = normalizedMoney.slice(0, content.packages.length)
  if (packageMoney.length === 0) {
    throw new TypeError("Snapshot v2 requires a starting price")
  }
  const expectedStartingPrice = packageMoney.reduce((minimum, current) =>
    BigInt(current.amountMinor) < BigInt(minimum.amountMinor)
      ? current
      : minimum
  )
  const startingPrice = normalizeCanonicalStoredMoneyV2(
    data.startingPrice,
    "Snapshot v2 startingPrice"
  )
  if (!isDeepStrictEqual(startingPrice, expectedStartingPrice)) {
    throw new TypeError("Snapshot v2 starting price is inconsistent")
  }
  const providerPublicSnapshot = normalizeProviderPublicSnapshot(
    data.providerPublicSnapshot
  )
  const providerCapabilitySnapshot = normalizeProviderCapabilitySnapshot(
    data.providerCapabilitySnapshot
  )
  if (
    providerPublicSnapshot.providerProfileId !== providerProfileId ||
    providerCapabilitySnapshot.providerProfileId !== providerProfileId ||
    (expectedAuthorities !== undefined &&
      providerCapabilitySnapshot.capabilityPolicyVersion !==
        PROVIDER_CAPABILITY_EVALUATOR_VERSION)
  ) {
    throw new TypeError("Snapshot v2 provider authority is inconsistent")
  }
  const phoneAuthority = normalizePhoneAuthoritySnapshotV2(data.phoneAuthority)
  const agreementAuthority = normalizeAgreementAuthoritySnapshotV2(
    data.agreementAuthority
  )
  const beneficiaryPublicationAuthority =
    normalizeBeneficiaryPublicationAuthoritySnapshot(
      data.beneficiaryPublicationAuthority
    )
  const providerTierAuthority = normalizeProviderTierAuthoritySnapshotV2(
    data.providerTierAuthority
  )
  if (
    expectedAuthorities !== undefined &&
    providerTierAuthority.policyVersion !== PROVIDER_LIMIT_POLICY_VERSION
  ) {
    throw new TypeError("Snapshot v2 provider tier policy is inconsistent")
  }
  const validationAuthority = normalizeValidationAuthoritySnapshotV2(
    data.validationAuthority
  )
  const createdAt = normalizeUtcTimestamp(
    data.createdAt,
    "Snapshot v2 createdAt"
  )
  const evidenceTimes = [
    providerCapabilitySnapshot.decidedAt,
    phoneAuthority.decidedAt,
    agreementAuthority.decidedAt,
    beneficiaryPublicationAuthority.decidedAt,
    providerTierAuthority.decidedAt,
    validationAuthority.validatedAt,
  ]
  if (
    evidenceTimes.some(
      (timestamp) => Date.parse(timestamp) > Date.parse(createdAt)
    )
  ) {
    throw new TypeError("Snapshot v2 authority evidence postdates creation")
  }
  const orderedMedia = readDataArray(
    data.orderedMedia,
    "Snapshot v2 orderedMedia"
  ).map(normalizePublicationMediaFreezeV2)
  if (
    (policyAuthority.publicationPolicyVersion ===
      SERVICE_PUBLICATION_POLICY_VERSION_AUTOMATIC_V1 &&
      orderedMedia.length !== 0) ||
    orderedMedia.length > 10 ||
    orderedMedia.length !== content.mediaUploadIds.length ||
    orderedMedia.some(
      (entry, position) =>
        entry.core.uploadId !== content.mediaUploadIds[position] ||
        entry.core.displayOrder !== position ||
        entry.core.ownerUserId !== ownerUserId ||
        entry.core.resourceId !== serviceId ||
        entry.core.resourceVersion !== 1 ||
        entry.core.subjectId !== publicationId ||
        entry.core.subjectVersion !== revision ||
        entry.parentAuthorityVersion !== sourceDraftVersion ||
        entry.sourceServiceVersion !== sourceDraftVersion
    ) ||
    new Set(orderedMedia.map((entry) => entry.core.uploadId)).size !==
      orderedMedia.length ||
    new Set(orderedMedia.map((entry) => entry.core.referenceId)).size !==
      orderedMedia.length ||
    new Set(orderedMedia.map((entry) => entry.core.publicMediaRef)).size !==
      orderedMedia.length
  ) {
    throw new TypeError(
      "Snapshot v2 media freeze does not exactly match content"
    )
  }

  return cloneAndDeepFreeze({
    serviceId,
    publicationId,
    ownerUserId,
    providerProfileId,
    revision,
    sourceDraftVersion,
    releaseAuthority,
    resolvedSchemaSnapshot: schema,
    content,
    normalizedMoney,
    startingPrice,
    policyAuthority,
    providerPublicSnapshot,
    providerCapabilitySnapshot,
    phoneAuthority,
    agreementAuthority,
    beneficiaryPublicationAuthority,
    providerTierAuthority,
    validationAuthority,
    orderedMedia,
    createdAt,
  })
}

function hashServiceGigPublicationSnapshotV2(
  snapshot: ServiceGigSnapshotInputV2,
  resolvedSchemaSnapshotHash: `sha256:${string}`
) {
  return hashCanonicalJson({
    schemaVersion: 2,
    resolvedSchemaSnapshotHash,
    snapshot,
  })
}

/**
 * Creates only a strict schema-v2 snapshot from separately supplied server
 * authority. It creates no publication, binding, readiness fact, or write.
 */
export function createServiceGigImmutableSnapshotV2(
  input: ServiceGigSnapshotInputV2,
  authority: ServiceGigSnapshotPolicyAuthorityV2
): ServiceGigImmutableSnapshotV2 {
  let dataOnlyInput: ServiceGigSnapshotInputV2
  let dataOnlyAuthority: ServiceGigSnapshotPolicyAuthorityV2
  try {
    dataOnlyInput = cloneAndDeepFreeze(input)
    dataOnlyAuthority = cloneAndDeepFreeze(authority)
  } catch {
    throw new TypeError("Service Gig snapshot v2 contains unsupported data")
  }
  readRecord(
    dataOnlyAuthority,
    [
      "environment",
      "pricingPolicy",
      "pricingScope",
      "releaseAuthority",
      "policyAuthority",
    ],
    [],
    "Snapshot v2 authority"
  )
  readRecord(
    dataOnlyAuthority.pricingScope,
    ["categoryKey", "providerProfileId"],
    [],
    "Snapshot v2 pricing scope"
  )
  if (
    dataOnlyAuthority.environment !== "production" &&
    dataOnlyAuthority.environment !== "development" &&
    dataOnlyAuthority.environment !== "test"
  ) {
    throw new TypeError("Snapshot v2 pricing environment is invalid")
  }
  const snapshot = normalizeServiceGigSnapshotInputV2(
    dataOnlyInput,
    dataOnlyAuthority,
    dataOnlyAuthority
  )
  const resolvedSchemaSnapshotHash = hashCanonicalJson(
    snapshot.resolvedSchemaSnapshot
  )
  return cloneAndDeepFreeze({
    schemaVersion: 2,
    canonicalizationVersion: JNBK_JSON_CANONICALIZATION_VERSION,
    hashAlgorithm: "sha256",
    resolvedSchemaSnapshotHash,
    publicationSnapshotHash: hashServiceGigPublicationSnapshotV2(
      snapshot,
      resolvedSchemaSnapshotHash
    ),
    snapshot,
  })
}

/** Strict historical parser. It verifies v2 but never upgrades v1 or reauthorizes stale facts. */
export function parseServiceGigImmutableSnapshotV2(
  value: unknown
): ServiceGigImmutableSnapshotV2 {
  let dataOnlyValue: unknown
  try {
    dataOnlyValue = cloneAndDeepFreeze(value)
  } catch {
    throw new TypeError("Service Gig immutable snapshot v2 is not data-only")
  }
  const root = readRecord(
    dataOnlyValue,
    [
      "schemaVersion",
      "canonicalizationVersion",
      "hashAlgorithm",
      "resolvedSchemaSnapshotHash",
      "publicationSnapshotHash",
      "snapshot",
    ],
    [],
    "Service Gig immutable snapshot v2"
  )
  if (
    root.schemaVersion !== 2 ||
    root.canonicalizationVersion !== JNBK_JSON_CANONICALIZATION_VERSION ||
    root.hashAlgorithm !== "sha256"
  ) {
    throw new TypeError(
      "Service Gig immutable snapshot v2 authority is invalid"
    )
  }
  const pricingPolicy = createSnapshotConsistencyPricingPolicyV2(root.snapshot)
  const rawSnapshot = readRecord(
    root.snapshot,
    V2_SNAPSHOT_INPUT_KEYS,
    [],
    "Service Gig snapshot v2 input"
  )
  const rawProviderProfileId = normalizeV2Uuid(
    rawSnapshot.providerProfileId,
    "Snapshot v2 providerProfileId"
  )
  const rawSchema = normalizeSchemaSnapshot(rawSnapshot.resolvedSchemaSnapshot)
  const snapshot = normalizeServiceGigSnapshotInputV2(root.snapshot, {
    environment: "test",
    pricingPolicy,
    pricingScope: {
      categoryKey: rawSchema.category.key,
      providerProfileId: rawProviderProfileId,
    },
  })
  if (!isDeepStrictEqual(root.snapshot, snapshot)) {
    throw new TypeError("Service Gig immutable snapshot v2 is not canonical")
  }
  const resolvedSchemaSnapshotHash = hashCanonicalJson(
    snapshot.resolvedSchemaSnapshot
  )
  const publicationSnapshotHash = hashServiceGigPublicationSnapshotV2(
    snapshot,
    resolvedSchemaSnapshotHash
  )
  if (
    root.resolvedSchemaSnapshotHash !== resolvedSchemaSnapshotHash ||
    root.publicationSnapshotHash !== publicationSnapshotHash
  ) {
    throw new TypeError("Service Gig immutable snapshot v2 hash is invalid")
  }
  return cloneAndDeepFreeze({
    schemaVersion: 2,
    canonicalizationVersion: JNBK_JSON_CANONICALIZATION_VERSION,
    hashAlgorithm: "sha256",
    resolvedSchemaSnapshotHash,
    publicationSnapshotHash,
    snapshot,
  })
}

export function isServiceGigImmutableSnapshotV2(
  value: unknown
): value is ServiceGigImmutableSnapshotV2 {
  try {
    parseServiceGigImmutableSnapshotV2(value)
    return true
  } catch {
    return false
  }
}

/**
 * Safe partial public projection. Authority evidence, internal publication and
 * upload identities, hashes, and policy provenance are structurally absent.
 * This is not a T2B6 DTO or public-eligibility proof.
 */
export function projectServiceGigPublicationPublicIdentityV2(
  value: unknown
): ServiceGigPublicationPublicIdentityProjectionV2 {
  const immutable = parseServiceGigImmutableSnapshotV2(value)
  return cloneAndDeepFreeze({
    serviceId: immutable.snapshot.serviceId,
    revision: immutable.snapshot.revision,
    contentLocale: immutable.snapshot.content.contentLocale,
    startingPrice: formatServiceMoney({
      ...immutable.snapshot.startingPrice,
      amountMinor: BigInt(immutable.snapshot.startingPrice.amountMinor),
    }),
    media: immutable.snapshot.orderedMedia.map((entry) => ({
      displayOrder: entry.core.displayOrder,
      altText: entry.core.altText,
      publicMediaRef: entry.core.publicMediaRef,
    })),
  })
}
