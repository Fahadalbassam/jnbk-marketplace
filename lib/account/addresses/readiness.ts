import {
  OTO_RESOLUTION_BINDING_REASON_CODES,
  evaluateCurrentOtoResolutionBinding,
  type CurrentOtoResolutionPolicy,
  type OtoAddressResolutionBindingV1,
} from "@/lib/account/addresses/provider-binding"
import {
  ADDRESS_READINESS_POLICY_VERSION,
  OPERATIONAL_ADDRESS_SCHEMA_VERSION,
  isCanonicalSaudiAddressPhone,
  maskOperationalAddressPhone,
  type OperationalAddressPurpose,
  type OperationalAddressV2,
} from "@/lib/account/addresses/types"
import {
  addressCoordinatesSchema,
  canonicalLocationSchema,
  type CanonicalLocation,
} from "@/lib/domain/addresses/canonical-location"
import {
  isNationalAddressConsistentWithLocation,
  nationalAddressSchema,
} from "@/lib/domain/addresses/national-address"

export const ADDRESS_READINESS_REASON_CODES = Object.freeze([
  "SCHEMA_VERSION_UNSUPPORTED",
  "OWNER_MISMATCH",
  "PURPOSE_MISMATCH",
  "ADDRESS_NOT_ACTIVE",
  "ADDRESS_VERSION_MISMATCH",
  "LOCATION_REVISION_MISMATCH",
  "READINESS_POLICY_VERSION_MISMATCH",
  "CATALOG_SOURCE_MISMATCH",
  "CATALOG_REVISION_MISMATCH",
  "ADDRESS_NEEDS_RECONFIRMATION",
  "ADDRESS_REVOKED_OR_STALE",
  "ADDRESS_STRUCTURE_INVALID",
  "ADDRESS_MODE_NOT_SUPPORTED_BY_ALPHA_POLICY",
  ...OTO_RESOLUTION_BINDING_REASON_CODES,
  "CONTACT_NAME_INVALID",
  "CONTACT_PHONE_INVALID",
  "SELLER_ACCOUNT_NOT_ENABLED",
  "PHONE_EVIDENCE_MISSING",
  "PHONE_EVIDENCE_OWNER_MISMATCH",
  "PHONE_EVIDENCE_PURPOSE_MISMATCH",
  "PHONE_EVIDENCE_SOURCE_INVALID",
  "PHONE_EVIDENCE_NOT_CURRENT",
  "PHONE_EVIDENCE_POLICY_MISMATCH",
  "PHONE_EVIDENCE_TIMESTAMP_INVALID",
  "PHONE_EVIDENCE_EXPIRED",
  "ORIGIN_PHONE_DIGEST_MISMATCH",
] as const)

export type AddressReadinessReasonCode =
  (typeof ADDRESS_READINESS_REASON_CODES)[number]

export type AddressReadinessReason = Readonly<{
  code: AddressReadinessReasonCode
}>

export type AddressReadinessResult = Readonly<{
  readyForCommerce: boolean
  policyVersion: typeof ADDRESS_READINESS_POLICY_VERSION
  reasons: readonly AddressReadinessReason[]
}>

export type BuyerDestinationReadinessInput = Readonly<{
  address: OperationalAddressV2
  expectedOwnerUserId: string
  expectedAddressVersion: number
  expectedLocationRevision: string
  currentCatalog: Pick<CanonicalLocation, "catalogSource" | "catalogRevision">
  otoResolutionBinding: OtoAddressResolutionBindingV1 | null
  currentOtoResolutionPolicy: CurrentOtoResolutionPolicy
  evaluatedAt: string
}>

export type AccountPrimaryPhoneEvidenceFacts = Readonly<{
  ownerUserId: string
  purpose: "ACCOUNT_PRIMARY_PHONE"
  source: "authentica"
  status: "CURRENT" | "SUPERSEDED" | "REVOKED" | "EXPIRED"
  canonicalPhoneDigest: string
  phoneDigestVersion: number
  evidenceVersion: number
  verifiedAt: string
  expiresAt: string | null
}>

export type CurrentPhoneEvidencePolicy = Readonly<{
  purpose: "ACCOUNT_PRIMARY_PHONE"
  phoneDigestVersion: number
  evidenceVersion: number
}>

export type SellerOriginReadinessInput = BuyerDestinationReadinessInput &
  Readonly<{
    sellerUserId: string
    sellerAccountEnabled: boolean
    originPhoneDigest: string
    currentPhoneEvidence: AccountPrimaryPhoneEvidenceFacts | null
    currentPhoneEvidencePolicy: CurrentPhoneEvidencePolicy
  }>

function reason(code: AddressReadinessReasonCode): AddressReadinessReason {
  return Object.freeze({ code })
}

function result(
  reasons: readonly AddressReadinessReason[]
): AddressReadinessResult {
  const frozenReasons = Object.freeze([
    ...new Map(reasons.map((entry) => [entry.code, entry])).values(),
  ])
  return Object.freeze({
    readyForCommerce: frozenReasons.length === 0,
    policyVersion: ADDRESS_READINESS_POLICY_VERSION,
    reasons: frozenReasons,
  })
}

function evaluateCommonReadiness(
  input: BuyerDestinationReadinessInput,
  expectedPurpose: OperationalAddressPurpose
): AddressReadinessReason[] {
  const { address } = input
  const reasons: AddressReadinessReason[] = []

  if (address.schemaVersion !== OPERATIONAL_ADDRESS_SCHEMA_VERSION) {
    reasons.push(reason("SCHEMA_VERSION_UNSUPPORTED"))
  }
  if (address.ownerUserId !== input.expectedOwnerUserId) {
    reasons.push(reason("OWNER_MISMATCH"))
  }
  if (address.purpose !== expectedPurpose) {
    reasons.push(reason("PURPOSE_MISMATCH"))
  }
  if (address.state !== "active") {
    reasons.push(reason("ADDRESS_NOT_ACTIVE"))
  }
  if (address.addressVersion !== input.expectedAddressVersion) {
    reasons.push(reason("ADDRESS_VERSION_MISMATCH"))
  }
  if (address.locationRevision !== input.expectedLocationRevision) {
    reasons.push(reason("LOCATION_REVISION_MISMATCH"))
  }
  if (address.readinessPolicyVersion !== ADDRESS_READINESS_POLICY_VERSION) {
    reasons.push(reason("READINESS_POLICY_VERSION_MISMATCH"))
  }
  if (address.location.catalogSource !== input.currentCatalog.catalogSource) {
    reasons.push(reason("CATALOG_SOURCE_MISMATCH"))
  }
  if (
    address.location.catalogRevision !== input.currentCatalog.catalogRevision
  ) {
    reasons.push(reason("CATALOG_REVISION_MISMATCH"))
  }
  if (address.verificationState === "NEEDS_RECONFIRMATION") {
    reasons.push(reason("ADDRESS_NEEDS_RECONFIRMATION"))
  } else if (address.verificationState === "REVOKED_OR_STALE") {
    reasons.push(reason("ADDRESS_REVOKED_OR_STALE"))
  } else if (
    address.verificationState !== "STRUCTURE_VALID" &&
    address.verificationState !== "SPL_VERIFIED"
  ) {
    reasons.push(reason("ADDRESS_STRUCTURE_INVALID"))
  }

  if (address.nationalAddress.mode !== "SHORT_ADDRESS") {
    reasons.push(reason("ADDRESS_MODE_NOT_SUPPORTED_BY_ALPHA_POLICY"))
  } else {
    const otoResolution = evaluateCurrentOtoResolutionBinding({
      binding: input.otoResolutionBinding,
      address: {
        addressId: address.addressId,
        addressVersion: address.addressVersion,
        locationRevision: address.locationRevision,
        shortAddressCode: address.nationalAddress.shortAddressCode,
        canonicalLocation: address.location,
      },
      currentPolicy: input.currentOtoResolutionPolicy,
      evaluatedAt: input.evaluatedAt,
    })
    reasons.push(...otoResolution.reasons.map(({ code }) => reason(code)))
  }

  const locationValid = canonicalLocationSchema.safeParse(
    address.location
  ).success
  const nationalAddressValid = nationalAddressSchema.safeParse(
    address.nationalAddress
  ).success
  const coordinatesValid =
    address.coordinates === null ||
    addressCoordinatesSchema.safeParse(address.coordinates).success
  if (
    !locationValid ||
    !nationalAddressValid ||
    !coordinatesValid ||
    !isNationalAddressConsistentWithLocation(
      address.location,
      address.nationalAddress
    )
  ) {
    reasons.push(reason("ADDRESS_STRUCTURE_INVALID"))
  }
  if (
    address.contact.name.trim().length === 0 ||
    address.contact.name.length > 120
  ) {
    reasons.push(reason("CONTACT_NAME_INVALID"))
  }
  if (
    !isCanonicalSaudiAddressPhone(address.contact.canonicalSaudiPhone) ||
    address.contact.maskedPhone !==
      maskOperationalAddressPhone(address.contact.canonicalSaudiPhone)
  ) {
    reasons.push(reason("CONTACT_PHONE_INVALID"))
  }

  return reasons
}

export function evaluateBuyerDestinationReadiness(
  input: BuyerDestinationReadinessInput
): AddressReadinessResult {
  return result(evaluateCommonReadiness(input, "buyer_destination"))
}

export function evaluateSellerOriginReadiness(
  input: SellerOriginReadinessInput
): AddressReadinessResult {
  const reasons = evaluateCommonReadiness(input, "seller_origin")
  const evidence = input.currentPhoneEvidence

  if (input.sellerUserId !== input.expectedOwnerUserId) {
    reasons.push(reason("OWNER_MISMATCH"))
  }
  if (!input.sellerAccountEnabled) {
    reasons.push(reason("SELLER_ACCOUNT_NOT_ENABLED"))
  }
  if (!evidence) {
    reasons.push(reason("PHONE_EVIDENCE_MISSING"))
    return result(reasons)
  }
  if (evidence.ownerUserId !== input.sellerUserId) {
    reasons.push(reason("PHONE_EVIDENCE_OWNER_MISMATCH"))
  }
  if (evidence.purpose !== input.currentPhoneEvidencePolicy.purpose) {
    reasons.push(reason("PHONE_EVIDENCE_PURPOSE_MISMATCH"))
  }
  if (evidence.source !== "authentica") {
    reasons.push(reason("PHONE_EVIDENCE_SOURCE_INVALID"))
  }
  if (evidence.status !== "CURRENT") {
    reasons.push(reason("PHONE_EVIDENCE_NOT_CURRENT"))
  }
  if (
    evidence.phoneDigestVersion !==
      input.currentPhoneEvidencePolicy.phoneDigestVersion ||
    evidence.evidenceVersion !==
      input.currentPhoneEvidencePolicy.evidenceVersion
  ) {
    reasons.push(reason("PHONE_EVIDENCE_POLICY_MISMATCH"))
  }

  const evaluatedAt = Date.parse(input.evaluatedAt)
  const verifiedAt = Date.parse(evidence.verifiedAt)
  if (
    !Number.isFinite(evaluatedAt) ||
    !Number.isFinite(verifiedAt) ||
    verifiedAt > evaluatedAt
  ) {
    reasons.push(reason("PHONE_EVIDENCE_TIMESTAMP_INVALID"))
  }
  if (evidence.expiresAt !== null) {
    const expiresAt = Date.parse(evidence.expiresAt)
    if (!Number.isFinite(expiresAt) || !Number.isFinite(evaluatedAt)) {
      reasons.push(reason("PHONE_EVIDENCE_TIMESTAMP_INVALID"))
    } else if (expiresAt <= evaluatedAt) {
      reasons.push(reason("PHONE_EVIDENCE_EXPIRED"))
    }
  }
  if (input.originPhoneDigest !== evidence.canonicalPhoneDigest) {
    reasons.push(reason("ORIGIN_PHONE_DIGEST_MISMATCH"))
  }

  return result(reasons)
}
