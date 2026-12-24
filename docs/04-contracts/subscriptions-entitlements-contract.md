---
title: "Subscriptions and Entitlements Contract"
status: "TECHNICAL CANDIDATE — COMMERCIAL ACTIVATION DEFERRED"
owner: "Monetization / Engineering"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---


# Principle

Business logic asks for a feature or limit, never a marketing plan name.

This is a technical contract only. It does not approve selling subscriptions, activate a billing provider, select plans/prices, or authorize recurring charges. Those commercial decisions remain blocked by `OD-011` in the owner decision register.

Bad:

```ts
if (user.plan === "pro") { ... }
```

Correct conceptual API:

```ts
await entitlements.assert(userId, "listing.publish")
const limit = await entitlements.limit(userId, "listing.active_limit")
```

# Data model

## `feature_definitions`

```text
code (immutable)
type: boolean | integer | decimal | duration | enum
unit
behavior when absent
public description keys
```

## `plan_definitions`

Candidate marketing identity and catalogue metadata if subscriptions are approved.

## `plan_versions`

Immutable feature/limit snapshot if an approved plan is sold to a customer.

## `subscriptions`

```text
subjectType: user | organization
subjectId
planVersionId
status
effectiveFrom
effectiveUntil
renewalAt
graceUntil
billingProvider
providerCustomerId
providerSubscriptionId
```

## `entitlement_grants`

Plan-derived, add-on, trial, promotional or audited admin grants with start/end and source.

## `usage_counters`

Period-scoped consumption with atomic update strategy.

## `billing_events`

Idempotent provider event ledger, reconciliation status and redacted payload summary.

# Effective entitlement resolution

1. Confirm feature rollout is enabled.
2. Load active subscription plan version.
3. Merge active add-ons/trials/promotional/admin grants according to precedence.
4. Apply explicit restrictions or suspensions.
5. Compare usage to limit.

6. Return a stable decision object with reason and upgrade metadata.

# Decision DTO

```json
{
  "feature": "listing.active_limit",
  "allowed": false,
  "limit": 10,
  "used": 10,
  "reason": "LIMIT_REACHED",
  "effectiveUntil": null,
  "upgradeOfferCode": "seller_plus"
}
```

# Security and operations

- Entitlement writes are server-only.
- Billing callback/return is not trusted without provider reconciliation.
- Admin overrides require reason, actor, expiry and audit event.
- Expired grants are ignored deterministically.
- Plan-version changes never retroactively mutate historical customer contracts unless an explicit migration is approved.
