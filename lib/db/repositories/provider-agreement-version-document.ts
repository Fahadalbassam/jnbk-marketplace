import "server-only"

import {
  isProviderAgreementVersionAuthority,
  type ProviderAgreementContentByLocale,
  type ProviderAgreementPublicationState,
  type ProviderAgreementVersionAuthority,
} from "@/lib/domain/providers/provider-agreement"

export type ProviderAgreementVersionDocument = Readonly<
  ProviderAgreementVersionAuthority & {
    _id: string
    createdAt: Date
  }
>

export const PROVIDER_AGREEMENT_VERSION_PROJECTION = {
  _id: 1,
  agreementKey: 1,
  version: 1,
  publicationState: 1,
  effectiveAt: 1,
  contentByLocale: 1,
  contentHash: 1,
  createdAt: 1,
} as const satisfies Record<keyof ProviderAgreementVersionDocument, 1>

export function isProviderAgreementVersionDocument(
  value: unknown
): value is ProviderAgreementVersionDocument {
  if (typeof value !== "object" || value === null) return false
  const document = value as Partial<ProviderAgreementVersionDocument>
  return (
    typeof document._id === "string" &&
    document._id.length > 0 &&
    document._id.length <= 128 &&
    document.createdAt instanceof Date &&
    Number.isFinite(document.createdAt.getTime()) &&
    isProviderAgreementVersionAuthority(value)
  )
}

export type CreateProviderAgreementVersionInput = Readonly<{
  _id: string
  agreementKey: ProviderAgreementVersionDocument["agreementKey"]
  version: string
  publicationState: ProviderAgreementPublicationState
  effectiveAt: Date
  contentByLocale: ProviderAgreementContentByLocale
  contentHash: string
  createdAt: Date
}>
