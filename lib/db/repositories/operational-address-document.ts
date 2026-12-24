import "server-only"

import { timingSafeEqual } from "node:crypto"

import { z } from "zod"

import {
  recordCurrentAddressCollectionPolicyEvidence,
  type RecordAddressCollectionPolicyEvidenceInput,
} from "@/lib/account/addresses/policy-evidence"
import {
  ADDRESS_RETENTION_POLICY_V1,
  ADDRESS_RETENTION_POLICY_VERSION,
  addCalendarMonthsUtc,
} from "@/lib/account/addresses/retention"
import {
  ADDRESS_READINESS_POLICY_VERSION,
  OPERATIONAL_ADDRESS_PURPOSES,
  OPERATIONAL_ADDRESS_SCHEMA_VERSION,
  OPERATIONAL_ADDRESS_STATES,
  canonicalSaudiAddressPhoneSchema,
  maskOperationalAddressPhone,
  type OperationalAddressV2,
} from "@/lib/account/addresses/types"
import {
  ADDRESS_CAPTURE_SOURCES,
  addressCoordinatesSchema,
  canonicalLocationSchema,
} from "@/lib/domain/addresses/canonical-location"
import {
  ADDRESS_VERIFICATION_STATES,
  isNationalAddressConsistentWithLocation,
  nationalAddressSchema,
} from "@/lib/domain/addresses/national-address"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  FieldProtectionError,
  decryptFieldValueWithContext,
  encryptFieldValueWithContext,
  fingerprintFieldValueWithContext,
  type FieldEncryptionContext,
  type FieldEncryptionEnvelopeV1,
} from "@/lib/security/field-encryption"

export const OPERATIONAL_ADDRESS_DOCUMENT_KIND =
  "JNBK_OPERATIONAL_ADDRESS" as const
export const OPERATIONAL_ADDRESS_PII_ENVELOPE_VERSION = 1 as const
export const OPERATIONAL_ADDRESS_PHONE_DIGEST_VERSION = 1 as const
export const OPERATIONAL_ADDRESS_PHONE_DIGEST_DOMAIN =
  "jnbk:operational-address:canonical-phone" as const

export const OPERATIONAL_ADDRESS_STATE_CHANGE_REASON_CODES = Object.freeze([
  "OWNER_DELETION",
  "REPLACEMENT_SUPERSESSION",
  "RETENTION_EXPIRY",
  "ACCOUNT_DELETION",
  "MIGRATION_POLICY_TRANSITION",
  "ADMINISTRATIVE_POLICY_TRANSITION",
] as const)

export type OperationalAddressStateChangeReasonCode =
  (typeof OPERATIONAL_ADDRESS_STATE_CHANGE_REASON_CODES)[number]

export const OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS = Object.freeze({
  labelCharacters: 80,
  contactNameCharacters: 120,
  streetCharacters: 240,
  formattedAddressCharacters: 1000,
  unitOrLine2Characters: 200,
  deliveryInstructionsCharacters: 500,
  coordinateJsonBytes: 256,
})

const DELETED_STATE_CHANGE_REASONS =
  new Set<OperationalAddressStateChangeReasonCode>([
    "OWNER_DELETION",
    "RETENTION_EXPIRY",
    "ACCOUNT_DELETION",
    "MIGRATION_POLICY_TRANSITION",
    "ADMINISTRATIVE_POLICY_TRANSITION",
  ])

const SUPERSEDED_STATE_CHANGE_REASONS =
  new Set<OperationalAddressStateChangeReasonCode>([
    "REPLACEMENT_SUPERSESSION",
    "MIGRATION_POLICY_TRANSITION",
    "ADMINISTRATIVE_POLICY_TRANSITION",
  ])

export const OPERATIONAL_ADDRESS_DOCUMENT_FAILURE_CODES = Object.freeze([
  "UNSUPPORTED_SCHEMA_VERSION",
  "PII_ENVELOPE_INVALID",
  "DECRYPTION_FAILED",
] as const)

export type OperationalAddressDocumentFailureCode =
  (typeof OPERATIONAL_ADDRESS_DOCUMENT_FAILURE_CODES)[number]

export class OperationalAddressDocumentError extends Error {
  constructor(readonly code: OperationalAddressDocumentFailureCode) {
    super(code)
    this.name = "OperationalAddressDocumentError"
  }
}

const envelopeSchema = z
  .object({
    format: z.literal("jnbk-field-v1"),
    keyVersion: z.literal(1),
    iv: z.string().min(1),
    ciphertext: z.string().min(1),
    tag: z.string().min(1),
  })
  .strict()

const nullableEnvelopeSchema = envelopeSchema.nullable()

export const encryptedOperationalAddressPiiSchema = z
  .object({
    envelopeVersion: z.literal(OPERATIONAL_ADDRESS_PII_ENVELOPE_VERSION),
    label: envelopeSchema,
    contactName: envelopeSchema,
    canonicalSaudiPhone: envelopeSchema,
    shortAddressCode: nullableEnvelopeSchema,
    buildingNumber: nullableEnvelopeSchema,
    street: nullableEnvelopeSchema,
    additionalNumber: nullableEnvelopeSchema,
    postalCode: nullableEnvelopeSchema,
    formattedAddress: nullableEnvelopeSchema,
    unitOrLine2: nullableEnvelopeSchema,
    deliveryInstructions: nullableEnvelopeSchema,
    exactCoordinates: nullableEnvelopeSchema,
  })
  .strict()

export type EncryptedOperationalAddressPiiV1 = Readonly<
  z.infer<typeof encryptedOperationalAddressPiiSchema>
>

export const operationalAddressDocumentV2Schema = z
  .object({
    _id: z.string().min(1),
    documentKind: z.literal(OPERATIONAL_ADDRESS_DOCUMENT_KIND),
    schemaVersion: z.literal(OPERATIONAL_ADDRESS_SCHEMA_VERSION),
    version: z.number().int().positive().safe(),
    ownerUserId: z.string().uuid(),
    purpose: z.enum(OPERATIONAL_ADDRESS_PURPOSES),
    state: z.enum(OPERATIONAL_ADDRESS_STATES),
    isDefault: z.boolean(),
    addressVersion: z.number().int().positive(),
    locationRevision: z.string().min(1),
    readinessPolicyVersion: z.literal(ADDRESS_READINESS_POLICY_VERSION),
    countryCode: z.literal("SA"),
    regionKey: z.string().min(1),
    cityKey: z.string().min(1),
    districtKey: z.string().min(1),
    catalogSource: z.literal("JNBK_SA_LOCATION_CATALOG"),
    catalogRevision: z.string().min(1),
    verificationState: z.enum(ADDRESS_VERIFICATION_STATES),
    captureSource: z.enum(ADDRESS_CAPTURE_SOURCES),
    encryptedPii: encryptedOperationalAddressPiiSchema,
    canonicalPhoneDigest: z.string().regex(/^[a-f0-9]{64}$/),
    canonicalPhoneDigestVersion: z.literal(
      OPERATIONAL_ADDRESS_PHONE_DIGEST_VERSION
    ),
    canonicalPhoneDigestDomain: z.literal(
      OPERATIONAL_ADDRESS_PHONE_DIGEST_DOMAIN
    ),
    createdAt: z.date(),
    updatedAt: z.date(),
    lastOwnerEditedAt: z.date(),
    lastPurposeUseAt: z.date().nullable(),
    reconfirmRequiredAt: z.date(),
    selectionDisabledAt: z.date().nullable(),
    stateChangedAt: z.date().nullable(),
    stateChangeReasonCode: z
      .enum(OPERATIONAL_ADDRESS_STATE_CHANGE_REASON_CODES)
      .nullable(),
    precisePiiPurgeAfter: z.date().nullable(),
    tombstonePurgeAfter: z.date().nullable(),
    retentionPolicyVersion: z.literal(ADDRESS_RETENTION_POLICY_VERSION),
    policyEvidenceVersion: z.literal(1),
    collectionNoticeVersion: z.literal("address-collection-notice-v1"),
    collectionNoticeRecordedAt: z.date(),
    buyerRepresentationVersion: z
      .literal("buyer-recipient-representation-v1")
      .nullable(),
    buyerRepresentationRecordedAt: z.date().nullable(),
    collectionNoticeRequestId: z.string().nullable(),
    collectionNoticeSourceTransport: z.enum(["WEB", "MOBILE"]),
  })
  .strict()
  .superRefine((document, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message })
    const created = document.createdAt.getTime()
    const updated = document.updatedAt.getTime()
    const ownerEdited = document.lastOwnerEditedAt.getTime()
    const lastUse = document.lastPurposeUseAt?.getTime() ?? null
    const notice = document.collectionNoticeRecordedAt.getTime()
    const buyerRecorded =
      document.buyerRepresentationRecordedAt?.getTime() ?? null
    const reconfirm = document.reconfirmRequiredAt.getTime()
    const reference = Math.max(ownerEdited, lastUse ?? ownerEdited)

    if (created > updated) {
      issue("updatedAt", "Document update cannot predate creation.")
    }
    if (ownerEdited < created || ownerEdited > updated) {
      issue("lastOwnerEditedAt", "Owner edit must be within the timeline.")
    }
    if (lastUse !== null && (lastUse < created || lastUse > updated)) {
      issue("lastPurposeUseAt", "Purpose use must be within the timeline.")
    }
    if (notice < created || notice > updated) {
      issue(
        "collectionNoticeRecordedAt",
        "Collection notice must be within the timeline."
      )
    }
    if (reconfirm <= reference) {
      issue(
        "reconfirmRequiredAt",
        "Reconfirmation must follow the retention reference."
      )
    }

    const buyer = document.purpose === "buyer_destination"
    if (
      buyer !== (document.buyerRepresentationVersion !== null) ||
      buyer !== (document.buyerRepresentationRecordedAt !== null)
    ) {
      issue(
        "buyerRepresentationVersion",
        "Buyer representation evidence does not match purpose."
      )
    }
    if (
      buyerRecorded !== null &&
      (buyerRecorded < created || buyerRecorded > updated)
    ) {
      issue(
        "buyerRepresentationRecordedAt",
        "Buyer representation must be within the timeline."
      )
    }

    const transition = document.stateChangedAt?.getTime() ?? null
    const precisePurge = document.precisePiiPurgeAfter?.getTime() ?? null
    const tombstonePurge = document.tombstonePurgeAfter?.getTime() ?? null
    if (document.state === "active") {
      if (
        transition !== null ||
        document.stateChangeReasonCode !== null ||
        precisePurge !== null ||
        tombstonePurge !== null
      ) {
        issue(
          "stateChangedAt",
          "Active addresses cannot retain lifecycle or purge evidence."
        )
      }
    } else {
      if (
        transition === null ||
        document.stateChangeReasonCode === null ||
        precisePurge === null ||
        tombstonePurge === null
      ) {
        issue(
          "stateChangedAt",
          "Inactive addresses require lifecycle evidence and purge deadlines."
        )
      }
      if (document.isDefault) {
        issue("isDefault", "Inactive addresses cannot be default.")
      }
      if (
        transition !== null &&
        (transition < created || transition > updated)
      ) {
        issue("stateChangedAt", "State transition must be within the timeline.")
      }
      if (
        transition !== null &&
        precisePurge !== null &&
        precisePurge <= transition
      ) {
        issue(
          "precisePiiPurgeAfter",
          "Precise PII purge must follow the state transition."
        )
      }
      if (
        transition !== null &&
        tombstonePurge !== null &&
        tombstonePurge <= transition
      ) {
        issue(
          "tombstonePurgeAfter",
          "Tombstone purge must follow the state transition."
        )
      }
      if (
        precisePurge !== null &&
        tombstonePurge !== null &&
        precisePurge > tombstonePurge
      ) {
        issue(
          "precisePiiPurgeAfter",
          "Precise PII must purge no later than the tombstone."
        )
      }
      const allowedReasons =
        document.state === "deleted"
          ? DELETED_STATE_CHANGE_REASONS
          : SUPERSEDED_STATE_CHANGE_REASONS
      if (
        document.stateChangeReasonCode !== null &&
        !allowedReasons.has(document.stateChangeReasonCode)
      ) {
        issue(
          "stateChangeReasonCode",
          "State change reason does not match the inactive state."
        )
      }
    }

    const selectionMustBeDisabled =
      document.state !== "active" ||
      document.verificationState === "NEEDS_RECONFIRMATION" ||
      document.verificationState === "REVOKED_OR_STALE" ||
      reconfirm <= updated
    const disabledAt = document.selectionDisabledAt?.getTime() ?? null
    if (selectionMustBeDisabled !== (disabledAt !== null)) {
      issue(
        "selectionDisabledAt",
        "Selection disablement evidence does not match state and policy."
      )
    }
    if (disabledAt !== null && (disabledAt < created || disabledAt > updated)) {
      issue(
        "selectionDisabledAt",
        "Selection disablement must be within the timeline."
      )
    }
  })

export type OperationalAddressDocumentV2 = Readonly<
  Omit<
    z.infer<typeof operationalAddressDocumentV2Schema>,
    "ownerUserId" | "encryptedPii"
  > & {
    ownerUserId: InternalUserId
    encryptedPii: EncryptedOperationalAddressPiiV1
  }
>

export type OperationalAddressPiiInput = Readonly<{
  label: string
  formattedAddress?: string | null
  unitOrLine2?: string | null
  deliveryInstructions?: string | null
}>

export type CreateOperationalAddressDocumentV2Input = Readonly<{
  address: OperationalAddressV2
  version: number
  pii: OperationalAddressPiiInput
  lastOwnerEditedAt: Date
  lastPurposeUseAt: Date | null
  stateChangedAt: Date | null
  stateChangeReasonCode: OperationalAddressStateChangeReasonCode | null
  collectionEvidence: RecordAddressCollectionPolicyEvidenceInput
}>

export type OwnerPrivateOperationalAddressV2 = Readonly<{
  addressId: string
  purpose: OperationalAddressV2["purpose"]
  label: string
  contact: Readonly<{
    name: string
    canonicalSaudiPhone: string
    maskedPhone: string
  }>
  nationalAddress:
    | Readonly<{ mode: "SHORT_ADDRESS"; shortAddressCode: string }>
    | Readonly<{
        mode: "FULL_NATIONAL_ADDRESS"
        buildingNumber: string
        street: string
        additionalNumber: string
        districtKey: string
        cityKey: string
        postalCode: string
      }>
  formattedAddress: string | null
  unitOrLine2: string | null
  deliveryInstructions: string | null
  coordinates: OperationalAddressV2["coordinates"]
  location: OperationalAddressV2["location"]
  state: OperationalAddressV2["state"]
  isDefault: boolean
  version: number
  addressVersion: number
  locationRevision: string
  readinessPolicyVersion: typeof ADDRESS_READINESS_POLICY_VERSION
  verificationState: OperationalAddressV2["verificationState"]
  createdAt: string
  updatedAt: string
  reconfirmationState: "CURRENT" | "RECONFIRM_REQUIRED" | "NOT_ACTIVE"
}>

export type OtoResolutionOperationalAddressFacts = Readonly<{
  addressId: string
  ownerUserId: InternalUserId
  resourceVersion: number
  addressVersion: number
  locationRevision: string
  purpose: OperationalAddressV2["purpose"]
  state: OperationalAddressV2["state"]
  verificationState: OperationalAddressV2["verificationState"]
  shortAddressCode: string | null
  location: OperationalAddressV2["location"]
  retentionPolicyVersion: typeof ADDRESS_RETENTION_POLICY_VERSION
  lastOwnerEditedAt: Date
  lastPurposeUseAt: Date | null
  selectionDisabledAt: Date | null
}>

function validDate(value: Date | null): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function boundedRequiredText(value: string, maximum: number): boolean {
  return value.trim().length > 0 && value.length <= maximum
}

function boundedOptionalText(
  value: string | null | undefined,
  maximum: number
): boolean {
  return (
    value === null ||
    value === undefined ||
    (value.trim().length > 0 && value.length <= maximum)
  )
}

function coordinateJsonWithinLimit(value: string | null): boolean {
  return (
    value === null ||
    Buffer.byteLength(value, "utf8") <=
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.coordinateJsonBytes
  )
}

export function assertOperationalAddressCanonicalPhoneIntegrity(
  document: OperationalAddressDocumentV2,
  canonicalSaudiPhone: string
): void {
  if (
    document.canonicalPhoneDigestDomain !==
      OPERATIONAL_ADDRESS_PHONE_DIGEST_DOMAIN ||
    document.canonicalPhoneDigestVersion !==
      OPERATIONAL_ADDRESS_PHONE_DIGEST_VERSION ||
    !canonicalSaudiAddressPhoneSchema.safeParse(canonicalSaudiPhone).success
  ) {
    throw new OperationalAddressDocumentError("DECRYPTION_FAILED")
  }
  const recomputed = fingerprintFieldValueWithContext(canonicalSaudiPhone, {
    domain: document.canonicalPhoneDigestDomain,
    digestVersion: document.canonicalPhoneDigestVersion,
  })
  const persistedBytes = Buffer.from(document.canonicalPhoneDigest, "hex")
  const recomputedBytes = Buffer.from(recomputed, "hex")
  if (
    persistedBytes.length !== recomputedBytes.length ||
    !timingSafeEqual(persistedBytes, recomputedBytes)
  ) {
    throw new OperationalAddressDocumentError("DECRYPTION_FAILED")
  }
}

function assertDecryptedPiiBounds(
  input: Readonly<{
    label: string
    contactName: string
    street: string | null
    formattedAddress: string | null
    unitOrLine2: string | null
    deliveryInstructions: string | null
    coordinateJson: string | null
  }>
): void {
  if (
    !boundedRequiredText(
      input.label,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.labelCharacters
    ) ||
    !boundedRequiredText(
      input.contactName,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.contactNameCharacters
    ) ||
    !boundedOptionalText(
      input.street,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.streetCharacters
    ) ||
    !boundedOptionalText(
      input.formattedAddress,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.formattedAddressCharacters
    ) ||
    !boundedOptionalText(
      input.unitOrLine2,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.unitOrLine2Characters
    ) ||
    !boundedOptionalText(
      input.deliveryInstructions,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.deliveryInstructionsCharacters
    ) ||
    !coordinateJsonWithinLimit(input.coordinateJson)
  ) {
    throw new OperationalAddressDocumentError("DECRYPTION_FAILED")
  }
}

function contextFor(
  address: Readonly<{
    addressId: string
    ownerUserId: string
    purpose: OperationalAddressV2["purpose"]
    addressVersion: number
  }>,
  fieldPurpose: string
): FieldEncryptionContext {
  return Object.freeze({
    documentKind: OPERATIONAL_ADDRESS_DOCUMENT_KIND,
    schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
    addressId: address.addressId,
    ownerUserId: address.ownerUserId,
    purpose: address.purpose,
    addressVersion: address.addressVersion,
    fieldPurpose,
  })
}

function encryptNullable(
  value: string | null | undefined,
  address: OperationalAddressV2,
  fieldPurpose: string
): FieldEncryptionEnvelopeV1 | null {
  return value === null || value === undefined
    ? null
    : encryptFieldValueWithContext(value, contextFor(address, fieldPurpose))
}

function decryptNullable(
  value: FieldEncryptionEnvelopeV1 | null,
  document: OperationalAddressDocumentV2,
  fieldPurpose: string
): string | null {
  return value === null
    ? null
    : decryptFieldValueWithContext(
        value,
        contextFor(
          {
            addressId: document._id,
            ownerUserId: document.ownerUserId,
            purpose: document.purpose,
            addressVersion: document.addressVersion,
          },
          fieldPurpose
        )
      )
}

function parseIsoDate(value: string): Date {
  const parsed = new Date(value)
  if (!validDate(parsed) || parsed.toISOString() !== value) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }
  return parsed
}

function assertPersistenceInput(
  input: CreateOperationalAddressDocumentV2Input
): void {
  const { address } = input
  const coordinateJson =
    address.coordinates === null ? null : JSON.stringify(address.coordinates)
  const stateReasonAllowed =
    address.state === "active"
      ? input.stateChangeReasonCode === null
      : input.stateChangeReasonCode !== null &&
        (address.state === "deleted"
          ? DELETED_STATE_CHANGE_REASONS.has(input.stateChangeReasonCode)
          : SUPERSEDED_STATE_CHANGE_REASONS.has(input.stateChangeReasonCode))
  if (address.schemaVersion !== OPERATIONAL_ADDRESS_SCHEMA_VERSION) {
    throw new OperationalAddressDocumentError("UNSUPPORTED_SCHEMA_VERSION")
  }
  if (
    !canonicalLocationSchema.safeParse(address.location).success ||
    !nationalAddressSchema.safeParse(address.nationalAddress).success ||
    !isNationalAddressConsistentWithLocation(
      address.location,
      address.nationalAddress
    ) ||
    (address.coordinates !== null &&
      !addressCoordinatesSchema.safeParse(address.coordinates).success) ||
    !canonicalSaudiAddressPhoneSchema.safeParse(
      address.contact.canonicalSaudiPhone
    ).success ||
    address.contact.maskedPhone !==
      maskOperationalAddressPhone(address.contact.canonicalSaudiPhone) ||
    !boundedRequiredText(
      address.contact.name,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.contactNameCharacters
    ) ||
    (address.nationalAddress.mode === "FULL_NATIONAL_ADDRESS" &&
      !boundedRequiredText(
        address.nationalAddress.street,
        OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.streetCharacters
      )) ||
    address.readinessPolicyVersion !== ADDRESS_READINESS_POLICY_VERSION ||
    !Number.isSafeInteger(address.addressVersion) ||
    address.addressVersion < 1 ||
    !Number.isSafeInteger(input.version) ||
    input.version < 1 ||
    !boundedRequiredText(
      input.pii.label,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.labelCharacters
    ) ||
    !boundedOptionalText(
      input.pii.formattedAddress,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.formattedAddressCharacters
    ) ||
    !boundedOptionalText(
      input.pii.unitOrLine2,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.unitOrLine2Characters
    ) ||
    !boundedOptionalText(
      input.pii.deliveryInstructions,
      OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.deliveryInstructionsCharacters
    ) ||
    !coordinateJsonWithinLimit(coordinateJson) ||
    !validDate(input.lastOwnerEditedAt) ||
    (input.lastPurposeUseAt !== null && !validDate(input.lastPurposeUseAt)) ||
    (address.state === "active" && input.stateChangedAt !== null) ||
    (address.state !== "active" && !validDate(input.stateChangedAt)) ||
    (address.state !== "active" && address.isDefault) ||
    !stateReasonAllowed
  ) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }
}

export function createOperationalAddressDocumentV2(
  input: CreateOperationalAddressDocumentV2Input
): OperationalAddressDocumentV2 {
  assertPersistenceInput(input)
  const { address } = input
  const createdAt = parseIsoDate(address.createdAt)
  const updatedAt = parseIsoDate(address.updatedAt)
  if (
    createdAt.getTime() > updatedAt.getTime() ||
    input.lastOwnerEditedAt.getTime() > updatedAt.getTime() ||
    input.lastOwnerEditedAt.getTime() < createdAt.getTime() ||
    (input.lastPurposeUseAt !== null &&
      (input.lastPurposeUseAt.getTime() > updatedAt.getTime() ||
        input.lastPurposeUseAt.getTime() < createdAt.getTime())) ||
    (input.stateChangedAt !== null &&
      (input.stateChangedAt.getTime() > updatedAt.getTime() ||
        input.stateChangedAt.getTime() < createdAt.getTime()))
  ) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }
  const evidence = recordCurrentAddressCollectionPolicyEvidence(
    input.collectionEvidence
  )
  if (input.collectionEvidence.purpose !== address.purpose) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }
  if (
    evidence.collectionNoticeRecordedAt.getTime() < createdAt.getTime() ||
    evidence.collectionNoticeRecordedAt.getTime() > updatedAt.getTime() ||
    (evidence.buyerRepresentationRecordedAt !== null &&
      (evidence.buyerRepresentationRecordedAt.getTime() < createdAt.getTime() ||
        evidence.buyerRepresentationRecordedAt.getTime() > updatedAt.getTime()))
  ) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }

  const full =
    address.nationalAddress.mode === "FULL_NATIONAL_ADDRESS"
      ? address.nationalAddress
      : null
  const short =
    address.nationalAddress.mode === "SHORT_ADDRESS"
      ? address.nationalAddress
      : null
  const encryptedPii: EncryptedOperationalAddressPiiV1 = Object.freeze({
    envelopeVersion: OPERATIONAL_ADDRESS_PII_ENVELOPE_VERSION,
    label: encryptFieldValueWithContext(
      input.pii.label,
      contextFor(address, "label")
    ),
    contactName: encryptFieldValueWithContext(
      address.contact.name,
      contextFor(address, "contact-name")
    ),
    canonicalSaudiPhone: encryptFieldValueWithContext(
      address.contact.canonicalSaudiPhone,
      contextFor(address, "canonical-saudi-phone")
    ),
    shortAddressCode: encryptNullable(
      short?.shortAddressCode,
      address,
      "short-address-code"
    ),
    buildingNumber: encryptNullable(
      full?.buildingNumber,
      address,
      "building-number"
    ),
    street: encryptNullable(full?.street, address, "street"),
    additionalNumber: encryptNullable(
      full?.additionalNumber,
      address,
      "additional-number"
    ),
    postalCode: encryptNullable(full?.postalCode, address, "postal-code"),
    formattedAddress: encryptNullable(
      input.pii.formattedAddress,
      address,
      "formatted-address"
    ),
    unitOrLine2: encryptNullable(
      input.pii.unitOrLine2,
      address,
      "unit-or-line2"
    ),
    deliveryInstructions: encryptNullable(
      input.pii.deliveryInstructions,
      address,
      "delivery-instructions"
    ),
    exactCoordinates: encryptNullable(
      address.coordinates === null ? null : JSON.stringify(address.coordinates),
      address,
      "exact-coordinates"
    ),
  })

  const referenceAt =
    input.lastPurposeUseAt &&
    input.lastPurposeUseAt.getTime() > input.lastOwnerEditedAt.getTime()
      ? input.lastPurposeUseAt
      : input.lastOwnerEditedAt
  const reconfirmRequiredAt = addCalendarMonthsUtc(
    referenceAt,
    ADDRESS_RETENTION_POLICY_V1.activeSavedAddress.reconfirmAfterCalendarMonths
  )
  const stateChangedAt = input.stateChangedAt
  const precisePiiPurgeAfter = stateChangedAt
    ? new Date(
        stateChangedAt.getTime() +
          ADDRESS_RETENTION_POLICY_V1.deletedOrSupersededAddress
            .precisePiiPurgeWithinDays *
            24 *
            60 *
            60 *
            1000
      )
    : null
  const tombstonePurgeAfter = stateChangedAt
    ? addCalendarMonthsUtc(
        stateChangedAt,
        ADDRESS_RETENTION_POLICY_V1.deletedOrSupersededAddress
          .tombstoneCalendarMonths
      )
    : null
  const selectionDisabledAt =
    address.state !== "active"
      ? new Date(stateChangedAt!.getTime())
      : address.verificationState === "NEEDS_RECONFIRMATION" ||
          address.verificationState === "REVOKED_OR_STALE"
        ? new Date(updatedAt.getTime())
        : reconfirmRequiredAt.getTime() <= updatedAt.getTime()
          ? new Date(reconfirmRequiredAt.getTime())
          : null

  const document = {
    _id: address.addressId,
    documentKind: OPERATIONAL_ADDRESS_DOCUMENT_KIND,
    schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
    version: input.version,
    ownerUserId: address.ownerUserId,
    purpose: address.purpose,
    state: address.state,
    isDefault: address.isDefault,
    addressVersion: address.addressVersion,
    locationRevision: address.locationRevision,
    readinessPolicyVersion: address.readinessPolicyVersion,
    countryCode: address.location.countryCode,
    regionKey: address.location.regionKey,
    cityKey: address.location.cityKey,
    districtKey: address.location.districtKey,
    catalogSource: address.location.catalogSource,
    catalogRevision: address.location.catalogRevision,
    verificationState: address.verificationState,
    captureSource: address.captureSource,
    encryptedPii,
    canonicalPhoneDigest: fingerprintFieldValueWithContext(
      address.contact.canonicalSaudiPhone,
      {
        domain: OPERATIONAL_ADDRESS_PHONE_DIGEST_DOMAIN,
        digestVersion: OPERATIONAL_ADDRESS_PHONE_DIGEST_VERSION,
      }
    ),
    canonicalPhoneDigestVersion: OPERATIONAL_ADDRESS_PHONE_DIGEST_VERSION,
    canonicalPhoneDigestDomain: OPERATIONAL_ADDRESS_PHONE_DIGEST_DOMAIN,
    createdAt,
    updatedAt,
    lastOwnerEditedAt: new Date(input.lastOwnerEditedAt.getTime()),
    lastPurposeUseAt: input.lastPurposeUseAt
      ? new Date(input.lastPurposeUseAt.getTime())
      : null,
    reconfirmRequiredAt,
    selectionDisabledAt,
    stateChangedAt: stateChangedAt ? new Date(stateChangedAt.getTime()) : null,
    stateChangeReasonCode: input.stateChangeReasonCode,
    precisePiiPurgeAfter,
    tombstonePurgeAfter,
    retentionPolicyVersion: ADDRESS_RETENTION_POLICY_VERSION,
    policyEvidenceVersion: evidence.policyEvidenceVersion,
    collectionNoticeVersion: evidence.collectionNoticeVersion,
    collectionNoticeRecordedAt: evidence.collectionNoticeRecordedAt,
    buyerRepresentationVersion: evidence.buyerRepresentationVersion,
    buyerRepresentationRecordedAt: evidence.buyerRepresentationRecordedAt,
    collectionNoticeRequestId: evidence.requestId,
    collectionNoticeSourceTransport: evidence.sourceTransport,
  }
  const parsed = operationalAddressDocumentV2Schema.safeParse(document)
  if (!parsed.success) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }
  return Object.freeze(document) as OperationalAddressDocumentV2
}

export function parseOperationalAddressDocumentV2(
  value: unknown
): OperationalAddressDocumentV2 {
  if (
    typeof value !== "object" ||
    value === null ||
    (value as { schemaVersion?: unknown }).schemaVersion !==
      OPERATIONAL_ADDRESS_SCHEMA_VERSION
  ) {
    throw new OperationalAddressDocumentError("UNSUPPORTED_SCHEMA_VERSION")
  }
  const parsed = operationalAddressDocumentV2Schema.safeParse(value)
  if (!parsed.success) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }
  return parsed.data as OperationalAddressDocumentV2
}

export function toOwnerPrivateOperationalAddressV2(
  value: unknown,
  evaluatedAt: Date,
  expectedOwnerUserId: string
): OwnerPrivateOperationalAddressV2 {
  const document = parseOperationalAddressDocumentV2(value)
  if (!validDate(evaluatedAt) || document.ownerUserId !== expectedOwnerUserId) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }

  try {
    const canonicalSaudiPhone = decryptFieldValueWithContext(
      document.encryptedPii.canonicalSaudiPhone,
      contextFor(
        {
          addressId: document._id,
          ownerUserId: document.ownerUserId,
          purpose: document.purpose,
          addressVersion: document.addressVersion,
        },
        "canonical-saudi-phone"
      )
    )
    assertOperationalAddressCanonicalPhoneIntegrity(
      document,
      canonicalSaudiPhone
    )
    const label = decryptFieldValueWithContext(
      document.encryptedPii.label,
      contextFor(
        {
          addressId: document._id,
          ownerUserId: document.ownerUserId,
          purpose: document.purpose,
          addressVersion: document.addressVersion,
        },
        "label"
      )
    )
    const contactName = decryptFieldValueWithContext(
      document.encryptedPii.contactName,
      contextFor(
        {
          addressId: document._id,
          ownerUserId: document.ownerUserId,
          purpose: document.purpose,
          addressVersion: document.addressVersion,
        },
        "contact-name"
      )
    )
    const shortAddressCode = decryptNullable(
      document.encryptedPii.shortAddressCode,
      document,
      "short-address-code"
    )
    const buildingNumber = decryptNullable(
      document.encryptedPii.buildingNumber,
      document,
      "building-number"
    )
    const street = decryptNullable(
      document.encryptedPii.street,
      document,
      "street"
    )
    const additionalNumber = decryptNullable(
      document.encryptedPii.additionalNumber,
      document,
      "additional-number"
    )
    const postalCode = decryptNullable(
      document.encryptedPii.postalCode,
      document,
      "postal-code"
    )
    const formattedAddress = decryptNullable(
      document.encryptedPii.formattedAddress,
      document,
      "formatted-address"
    )
    const unitOrLine2 = decryptNullable(
      document.encryptedPii.unitOrLine2,
      document,
      "unit-or-line2"
    )
    const deliveryInstructions = decryptNullable(
      document.encryptedPii.deliveryInstructions,
      document,
      "delivery-instructions"
    )
    const coordinateJson = decryptNullable(
      document.encryptedPii.exactCoordinates,
      document,
      "exact-coordinates"
    )
    assertDecryptedPiiBounds({
      label,
      contactName,
      street,
      formattedAddress,
      unitOrLine2,
      deliveryInstructions,
      coordinateJson,
    })
    const coordinates = coordinateJson
      ? addressCoordinatesSchema.parse(JSON.parse(coordinateJson))
      : null

    const fullNationalAddressFields = [
      buildingNumber,
      street,
      additionalNumber,
      postalCode,
    ]
    if (
      (shortAddressCode !== null &&
        fullNationalAddressFields.some((field) => field !== null)) ||
      (shortAddressCode === null &&
        fullNationalAddressFields.some((field) => field === null))
    ) {
      throw new OperationalAddressDocumentError("DECRYPTION_FAILED")
    }

    const nationalAddress = shortAddressCode
      ? ({ mode: "SHORT_ADDRESS", shortAddressCode } as const)
      : ({
          mode: "FULL_NATIONAL_ADDRESS",
          buildingNumber: buildingNumber!,
          street: street!,
          additionalNumber: additionalNumber!,
          districtKey: document.districtKey,
          cityKey: document.cityKey,
          postalCode: postalCode!,
        } as const)
    if (!nationalAddressSchema.safeParse(nationalAddress).success) {
      throw new OperationalAddressDocumentError("DECRYPTION_FAILED")
    }

    const reconfirmationState =
      document.state !== "active"
        ? "NOT_ACTIVE"
        : evaluatedAt.getTime() >= document.reconfirmRequiredAt.getTime() ||
            document.selectionDisabledAt !== null
          ? "RECONFIRM_REQUIRED"
          : "CURRENT"

    return Object.freeze({
      addressId: document._id,
      purpose: document.purpose,
      label,
      contact: Object.freeze({
        name: contactName,
        canonicalSaudiPhone,
        maskedPhone: maskOperationalAddressPhone(canonicalSaudiPhone),
      }),
      nationalAddress,
      formattedAddress,
      unitOrLine2,
      deliveryInstructions,
      coordinates,
      location: Object.freeze({
        countryCode: document.countryCode,
        regionKey: document.regionKey,
        cityKey: document.cityKey,
        districtKey: document.districtKey,
        catalogSource: document.catalogSource,
        catalogRevision: document.catalogRevision,
      }),
      state: document.state,
      isDefault: document.isDefault,
      version: document.version,
      addressVersion: document.addressVersion,
      locationRevision: document.locationRevision,
      readinessPolicyVersion: document.readinessPolicyVersion,
      verificationState: document.verificationState,
      createdAt: document.createdAt.toISOString(),
      updatedAt: document.updatedAt.toISOString(),
      reconfirmationState,
    })
  } catch (error) {
    if (
      error instanceof OperationalAddressDocumentError ||
      (error instanceof FieldProtectionError &&
        error.code === "ENCRYPTION_CONFIGURATION_INVALID")
    ) {
      throw error
    }
    throw new OperationalAddressDocumentError("DECRYPTION_FAILED")
  }
}

/** Decrypts only the short code required by the OTO resolution command. */
export function toOtoResolutionOperationalAddressFacts(
  value: unknown,
  expectedOwnerUserId: InternalUserId
): OtoResolutionOperationalAddressFacts {
  const document = parseOperationalAddressDocumentV2(value)
  if (document.ownerUserId !== expectedOwnerUserId) {
    throw new OperationalAddressDocumentError("PII_ENVELOPE_INVALID")
  }

  try {
    const shortAddressCode = decryptNullable(
      document.encryptedPii.shortAddressCode,
      document,
      "short-address-code"
    )
    return Object.freeze({
      addressId: document._id,
      ownerUserId: document.ownerUserId,
      resourceVersion: document.version,
      addressVersion: document.addressVersion,
      locationRevision: document.locationRevision,
      purpose: document.purpose,
      state: document.state,
      verificationState: document.verificationState,
      shortAddressCode,
      location: Object.freeze({
        countryCode: document.countryCode,
        regionKey: document.regionKey,
        cityKey: document.cityKey,
        districtKey: document.districtKey,
        catalogSource: document.catalogSource,
        catalogRevision: document.catalogRevision,
      }),
      retentionPolicyVersion: document.retentionPolicyVersion,
      lastOwnerEditedAt: new Date(document.lastOwnerEditedAt.getTime()),
      lastPurposeUseAt: document.lastPurposeUseAt
        ? new Date(document.lastPurposeUseAt.getTime())
        : null,
      selectionDisabledAt: document.selectionDisabledAt
        ? new Date(document.selectionDisabledAt.getTime())
        : null,
    })
  } catch (error) {
    if (error instanceof OperationalAddressDocumentError) throw error
    throw new OperationalAddressDocumentError("DECRYPTION_FAILED")
  }
}
