---
title: "JNBK Account and Capability Architecture vNext Research"
status: "PROPOSAL — VNEXT — INERT — NOT RUNTIME — NOT PUBLISHED — NOT MOBILE-ACTIVE"
owner: "Product / Identity / Security / Architecture"
last_reviewed: "2026-08-02"
---

# JNBK account and capability architecture vNext

> **PROPOSAL · VNEXT · INERT · NOT RUNTIME · NOT PUBLISHED · NOT MOBILE-ACTIVE**

This document is an inert architecture proposal. It changes no authentication,
authorization, account, database, API, UI, or mobile behavior.

## Finding

JNBK should model buyer/client, seller, provider, and staff access as scoped,
revocable capabilities over one account identity, not as one permanent user
role. A person may buy goods, commission a service, sell eligible products,
and provide eligible services at different times. Admin authority is separate,
explicit, narrow, and never inferred from a consumer capability.

## Current evidence

- Exact Auth0-to-internal-principal resolution exists in
  `lib/auth/principal-resolution.ts`.
- `lib/auth/auth-types.ts` carries the internal principal and account state but
  no active commerce/provider/admin grants.
- SVC01A2 implements initial settlement beneficiary `NONE -> VERIFIED` create
  in uncommitted code (`OWNER_ATTESTED_STRUCTURAL_V1`,
  `bankOwnershipVerified=false`); `A2_RUNTIME_ACTIVATION` is
  `BLOCKED_PENDING_INDEX_VERIFY`. Legacy placeholder gates were retired.
- Owner-scoped profile, address, notification-preference, and settlement
  beneficiary repositories/routes exist under `lib/db/repositories/` and
  `app/api/v1/account/`.
- A beneficiary record beginning `PENDING_VERIFICATION` is setup data, not bank
  verification, payment, payout, or settlement execution.
- `capability_grants` and `role_assignments` are declared names only;
  `app/api/v1/me/route.ts` returns no active capability hints.
- Favorites, orders, service workspaces, durable notifications, inbox, blocks,
  reports, support, device sessions, and privacy operations are documented or
  named but have no current operation backend.
- Legacy `accountType`, URL segments, UI navigation, Auth0 claims, and old role
  checks are quarantined evidence and cannot authorize v2 actions.

## Identity, capability, and evidence separation

```text
Auth0 identity proof
  -> exact internal principal
  -> enabled account and session policy
  -> scoped capability evaluation
  -> resource ownership/participation and lifecycle evaluation
  -> category/compliance/readiness evaluation
  -> allow or deny + immutable decision audit
```

| Concept | Purpose | Must not imply |
|---|---|---|
| Principal | Exact authenticated internal user and account state | Seller/provider/admin authority |
| Capability definition | Stable action family and policy version | Grant to a user |
| Capability grant | Scoped, effective, revocable permission | Ownership of every resource in that domain |
| Readiness/evidence | Facts required before exercising a capability | Permanent role or public verification |
| Resource relationship | Owner, participant, assignee, reviewer, or subject | Broad domain permission |
| Public trust label | Minimal derived statement with definition/version | Financial safety, quality, or universal verification |

## Proposed capability grant

Each grant records:

- opaque `grantId`, `userId`, stable `capabilityCode`, and policy version;
- `scopeType` and `scopeId` where applicable;
- status (`pending`, `active`, `suspended`, `revoked`, `expired`);
- effective and expiry timestamps;
- required verification/readiness snapshot references;
- issuer/approver, reason code, source case, and immutable audit correlation;
- monotonic version and revocation history; and
- public-label eligibility separately from private authorization.

The evaluator also receives the exact action, resource type/ID, owner and
participants, lifecycle state/version, category release, compliance class,
delivery/engagement mode, account restrictions, required step-up, and current
risk result. Any missing, stale, unrecognized, or contradictory fact denies.

## Capability families

These names are proposal inputs, not current runtime codes.

| Family | Examples | Scope |
|---|---|---|
| Base buyer/client | `shop.cart.manage`, `shop.order.read-own`, `service.inquiry.create`, `service.brief.manage-own` | Own account/resources |
| Seller | `shop.listing.manage-own`, `shop.order.fulfill-own`, `shop.store.manage-own` | Eligible store/listing/order |
| Provider | `service.gig.manage-own`, `service.proposal.submit`, `service.workspace.participate` | Approved categories and owned/participant resources |
| Shared trust | `favorite.manage-own`, `message.participate`, `report.submit`, `review.submit-eligible` | Exact subject/interaction |
| Support | `support.case.read-assigned`, `support.case.respond` | Assigned queue/case only |
| Moderation | `admin.moderation.review`, `admin.restriction.apply` | Policy/queue/target class |
| Finance operations | `admin.refund.approve`, `admin.settlement.execute`, `admin.reconciliation.resolve` | Case-specific, step-up and dual control |
| Taxonomy operations | `admin.taxonomy.review`, `admin.taxonomy.release` | Proposal/release; release approval separated |

Grant possession never bypasses ownership, participation, state, compliance,
rate/risk, protected-target, or step-up checks.

## Account capability map

| Surface | Shared account fact | Domain-specific authority | State |
|---|---|---|---|
| Buyer/client identity | Principal, locale, account state | Cart/order or brief/workspace participation | Base identity implemented; domain backends missing |
| Seller onboarding | Profile, identity, addresses, beneficiary setup | Store, listing category eligibility, fulfillment readiness | Proposal only |
| Provider onboarding | Profile, identity, contact readiness | Category, delivery mode, evidence and regulated-scope readiness | Proposal only |
| Saved addresses | Owner-scoped address records | Checkout snapshots or on-site service location policy | Account route implemented; downstream use absent |
| Beneficiary/payout | Encrypted owner-scoped beneficiary record | Managed Shop settlement eligibility and case | SVC01A2 initial create in uncommitted code; runtime blocked pending index verify; A3/SVC01B deferred |
| Verification | Evidence metadata and private references | Seller/provider/category-specific requirements | Proposal only |
| Sessions/devices | Session inventory, revoke, risk and step-up | High-risk action enforcement | Partial authentication only |
| Privacy | Preference, consent, export/deletion/correction cases | Domain retention/legal holds | Proposal/documented |
| Notifications | Locale/channel preferences | Recipient-minimal domain outbox delivery | Preferences implemented; delivery absent |
| Inbox | Participant identity and blocks | Shop/service conversation membership | Missing |
| Favorites/watchlists | Private saved-resource collection | Listing/Gig visibility and deletion policy | Missing |
| Orders | Buyer/seller relationship | Managed Shop order state and projections | Missing |
| Service workspaces | Client/provider relationship | External engagement participation | Missing |
| Reviews | Internal identity | Versioned interaction eligibility | Missing |
| Disputes/reports/support | Subject/reporter identity | Case access, assignment and evidence purpose | Missing |
| Restrictions | Account status and reason-safe projection | Domain/category/action-specific denial | Partial account state; operations missing |

## Onboarding state

```text
account active
  -> seller application -> evidence submitted -> reviewed -> seller-ready
  -> provider application -> category/evidence submitted -> reviewed -> provider-ready

any readiness -> suspended | expired | revoked -> remediation -> reviewed
```

Seller/provider readiness is recomputed from current evidence, account state,
category release, compliance policy, operational coverage, and restrictions.
It is not a sticky boolean. Adding a regulated category creates a new scoped
review; it does not broaden an existing grant.

## Security and privacy invariants

1. Resolve exact internal principal before every protected action.
2. Derive actor ID, owner, participants, and scopes on the server.
3. Do not accept roles, capability hints, owner IDs, review eligibility, or
   verification labels from the client.
4. Sensitive mutations require current session policy and configured step-up;
   absence fails closed.
5. Encrypt high-risk fields, separate searchable fingerprints, minimize DTOs,
   and purpose-scope all admin PII access.
6. Use expected version, idempotency key, immutable audit, and transactional
   outbox for every durable capability or restriction mutation.
7. Public trust labels include definition, evidence scope, verifier, status,
   and expiry where safe; they never reveal documents or identifiers.
8. Revocation immediately blocks new actions and schedules projection/cache
   invalidation without deleting historical audit.
9. Blocks prevent new direct contact and are enforced across inbox, offers,
   briefs, workspaces, notifications, and discovery recommendations.
10. Export/deletion requests preserve legal holds and third-party rights while
    minimizing retained personal data.

## Mobile and internationalization

Web and mobile consume one capability-aware API. Mobile navigation and cached
state never establish permission. Responses return actor-safe available-action
descriptors and version/retry information; clients refetch after resume,
authentication change, restriction, or deep link. Capability labels and user
copy are localized with EN/AR parity and logical RTL/LTR layout, while IDs and
authorization codes remain locale-independent.

## Recommendation

`KEEP` the exact-principal and fail-closed account foundation. `REFINE` current
account routes as shared facts. `REBUILD` capability grants/evaluation,
seller/provider readiness, session/device operations, inbox, saved items,
restrictions, privacy cases, and domain projections. `REJECT` legacy permanent
roles and client-visible authorization as authority.

No capability in this proposal is active or granted.
