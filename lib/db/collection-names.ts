import "server-only"

import { ReservedCollectionError } from "@/lib/db/errors"

export const COLLECTION_CATEGORIES = [
  "active_core",
  "active_security_governance",
  "inactive_reserved_monetization",
] as const

export type CollectionCategory = (typeof COLLECTION_CATEGORIES)[number]

export const COLLECTION_NAMES = [
  "users",
  "identity_links",
  "profiles",
  "sessions",
  "mobile_device_sessions",
  "capability_grants",
  "role_assignments",
  "listings",
  "services",
  "service_publications",
  "service_publication_fences",
  "client_briefs",
  "client_brief_submissions",
  "provider_profiles",
  "provider_restrictions",
  "saved_resources",
  "conversations",
  "conversation_participants",
  "messages",
  "external_workspaces",
  "offers",
  "checkout_sessions",
  "bids",
  "proposals",
  "payment_schedules",
  "participant_acknowledgements",
  "reference_documents",
  "notifications",
  "addresses",
  "address_provider_bindings",
  "seller_settlement_beneficiaries",
  "notification_preferences",
  "auth_callback_idempotency",
  "unsafe_command_idempotency",
  "phone_verification_challenges",
  "phone_verification_evidence",
  "provider_agreement_versions",
  "provider_agreement_acceptances",
  "uploads",
  "upload_decisions",
  "upload_deletion_receipts",
  "upload_references",
  "upload_holds",
  "upload_governance_work",
  "reports",
  "moderation_cases",
  "audit_events",
  "rate_limit_state",
  "feature_definitions",
  "feature_flags",
  "account_security_events",
  "plan_definitions",
  "plan_versions",
  "subscriptions",
  "entitlement_grants",
  "usage_counters",
  "billing_events",
] as const

export type CollectionName = (typeof COLLECTION_NAMES)[number]

export type CollectionRegistryEntry = Readonly<{
  name: CollectionName
  category: CollectionCategory
  writesEnabled: boolean
}>

const CORE_COLLECTIONS = [
  "users",
  "identity_links",
  "profiles",
  "sessions",
  "mobile_device_sessions",
  "capability_grants",
  "role_assignments",
  "listings",
  "services",
  "service_publications",
  "service_publication_fences",
  "client_briefs",
  "client_brief_submissions",
  "provider_profiles",
  "provider_restrictions",
  "saved_resources",
  "conversations",
  "conversation_participants",
  "messages",
  "external_workspaces",
  "offers",
  "checkout_sessions",
  "bids",
  "proposals",
  "payment_schedules",
  "participant_acknowledgements",
  "reference_documents",
  "notifications",
  "addresses",
  "address_provider_bindings",
  "seller_settlement_beneficiaries",
  "notification_preferences",
  "auth_callback_idempotency",
  "unsafe_command_idempotency",
] as const satisfies readonly CollectionName[]

const SECURITY_GOVERNANCE_COLLECTIONS = [
  "uploads",
  "upload_decisions",
  "upload_deletion_receipts",
  "upload_references",
  "upload_holds",
  "upload_governance_work",
  "reports",
  "moderation_cases",
  "audit_events",
  "rate_limit_state",
  "feature_definitions",
  "feature_flags",
  "account_security_events",
  "phone_verification_challenges",
  "phone_verification_evidence",
  "provider_agreement_versions",
  "provider_agreement_acceptances",
] as const satisfies readonly CollectionName[]

const RESERVED_MONETIZATION_COLLECTIONS = [
  "plan_definitions",
  "plan_versions",
  "subscriptions",
  "entitlement_grants",
  "usage_counters",
  "billing_events",
] as const satisfies readonly CollectionName[]

function entry(
  name: CollectionName,
  category: CollectionCategory,
  writesEnabled: boolean
): CollectionRegistryEntry {
  return Object.freeze({ name, category, writesEnabled })
}

export const COLLECTION_REGISTRY: Readonly<
  Record<CollectionName, CollectionRegistryEntry>
> = Object.freeze(
  Object.fromEntries(
    [
      ...CORE_COLLECTIONS.map((name) => entry(name, "active_core", true)),
      ...SECURITY_GOVERNANCE_COLLECTIONS.map((name) =>
        entry(name, "active_security_governance", true)
      ),
      ...RESERVED_MONETIZATION_COLLECTIONS.map((name) =>
        entry(name, "inactive_reserved_monetization", false)
      ),
    ].map((item) => [item.name, item])
  ) as Record<CollectionName, CollectionRegistryEntry>
)

export const RESERVED_MONETIZATION_COLLECTION_NAMES =
  RESERVED_MONETIZATION_COLLECTIONS

export function isCollectionName(value: string): value is CollectionName {
  return (COLLECTION_NAMES as readonly string[]).includes(value)
}

export function assertWritableCollection(name: CollectionName): void {
  const entry = COLLECTION_REGISTRY[name]
  if (!entry.writesEnabled) {
    throw new ReservedCollectionError(name)
  }
}

export function getCollectionEntry(
  name: CollectionName
): CollectionRegistryEntry {
  return COLLECTION_REGISTRY[name]
}
