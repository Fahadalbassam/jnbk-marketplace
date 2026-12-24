export const ADDRESS_POLICY_EVIDENCE_VERSION = 1 as const
export const CURRENT_ADDRESS_COLLECTION_NOTICE_VERSION =
  "address-collection-notice-v1" as const
export const CURRENT_BUYER_REPRESENTATION_VERSION =
  "buyer-recipient-representation-v1" as const

export const ADDRESS_POLICY_SOURCE_TRANSPORTS = Object.freeze([
  "WEB",
  "MOBILE",
] as const)

export type AddressPolicySourceTransport =
  (typeof ADDRESS_POLICY_SOURCE_TRANSPORTS)[number]

export class AddressPolicyEvidenceError extends Error {
  readonly code = "POLICY_EVIDENCE_VERSION_UNKNOWN" as const

  constructor() {
    super("POLICY_EVIDENCE_VERSION_UNKNOWN")
    this.name = "AddressPolicyEvidenceError"
  }
}

export type AddressCollectionPolicyEvidenceV1 = Readonly<{
  policyEvidenceVersion: typeof ADDRESS_POLICY_EVIDENCE_VERSION
  collectionNoticeVersion: typeof CURRENT_ADDRESS_COLLECTION_NOTICE_VERSION
  collectionNoticeRecordedAt: Date
  buyerRepresentationVersion: typeof CURRENT_BUYER_REPRESENTATION_VERSION | null
  buyerRepresentationRecordedAt: Date | null
  requestId: string | null
  sourceTransport: AddressPolicySourceTransport
}>

export type RecordAddressCollectionPolicyEvidenceInput = Readonly<{
  purpose: "buyer_destination" | "seller_origin"
  recordedAt: Date
  requestId?: string | null
  sourceTransport: AddressPolicySourceTransport
}>

function validDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function normalizedRequestId(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(trimmed)) {
    throw new AddressPolicyEvidenceError()
  }
  return trimmed
}

/**
 * Records server-selected collection-policy evidence. This is neither marketing
 * consent nor consent given on a recipient's behalf.
 */
export function recordCurrentAddressCollectionPolicyEvidence(
  input: RecordAddressCollectionPolicyEvidenceInput
): AddressCollectionPolicyEvidenceV1 {
  if (
    (input.purpose !== "buyer_destination" &&
      input.purpose !== "seller_origin") ||
    !validDate(input.recordedAt) ||
    !ADDRESS_POLICY_SOURCE_TRANSPORTS.includes(input.sourceTransport)
  ) {
    throw new AddressPolicyEvidenceError()
  }

  const buyerDestination = input.purpose === "buyer_destination"
  return Object.freeze({
    policyEvidenceVersion: ADDRESS_POLICY_EVIDENCE_VERSION,
    collectionNoticeVersion: CURRENT_ADDRESS_COLLECTION_NOTICE_VERSION,
    collectionNoticeRecordedAt: new Date(input.recordedAt.getTime()),
    buyerRepresentationVersion: buyerDestination
      ? CURRENT_BUYER_REPRESENTATION_VERSION
      : null,
    buyerRepresentationRecordedAt: buyerDestination
      ? new Date(input.recordedAt.getTime())
      : null,
    requestId: normalizedRequestId(input.requestId),
    sourceTransport: input.sourceTransport,
  })
}

export function assertCurrentAddressCollectionPolicyEvidence(
  evidence: AddressCollectionPolicyEvidenceV1,
  purpose: "buyer_destination" | "seller_origin"
): void {
  const buyerDestination = purpose === "buyer_destination"
  if (
    evidence.policyEvidenceVersion !== ADDRESS_POLICY_EVIDENCE_VERSION ||
    evidence.collectionNoticeVersion !==
      CURRENT_ADDRESS_COLLECTION_NOTICE_VERSION ||
    !validDate(evidence.collectionNoticeRecordedAt) ||
    !ADDRESS_POLICY_SOURCE_TRANSPORTS.includes(evidence.sourceTransport) ||
    (evidence.requestId !== null &&
      normalizedRequestId(evidence.requestId) !== evidence.requestId) ||
    (buyerDestination &&
      (evidence.buyerRepresentationVersion !==
        CURRENT_BUYER_REPRESENTATION_VERSION ||
        !evidence.buyerRepresentationRecordedAt ||
        !validDate(evidence.buyerRepresentationRecordedAt))) ||
    (!buyerDestination &&
      (evidence.buyerRepresentationVersion !== null ||
        evidence.buyerRepresentationRecordedAt !== null))
  ) {
    throw new AddressPolicyEvidenceError()
  }
}
