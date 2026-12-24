import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import type { Locale } from "@/lib/i18n/locales"

export type ProviderAgreementAcceptanceEvidenceDocument = Readonly<{
  _id: string
  schemaVersion: 1
  acceptanceId: string
  ownerUserId: InternalUserId
  providerCandidateId: string
  agreementKey: "PROVIDER_AGREEMENT"
  agreementVersion: string
  agreementContentHash: string
  acceptedAt: Date
  localePresented: Locale | null
  requestId: string
  correlationId: string
  networkDigest: string | null
  createdAt: Date
}>

export const PROVIDER_AGREEMENT_ACCEPTANCE_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  acceptanceId: 1,
  ownerUserId: 1,
  providerCandidateId: 1,
  agreementKey: 1,
  agreementVersion: 1,
  agreementContentHash: 1,
  acceptedAt: 1,
  localePresented: 1,
  requestId: 1,
  correlationId: 1,
  networkDigest: 1,
  createdAt: 1,
} as const satisfies Record<
  keyof ProviderAgreementAcceptanceEvidenceDocument,
  1
>

export type ProviderAgreementAcceptanceLookup = Readonly<{
  ownerUserId: InternalUserId
  providerCandidateId: string
  agreementKey: "PROVIDER_AGREEMENT"
  agreementVersion: string
  agreementContentHash: string
}>
