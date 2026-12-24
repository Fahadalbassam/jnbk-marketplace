---
title: "Shop Security, Abuse, Privacy, and Retention"
status: "FEATURE-COMPLETE SECURITY SPECIFICATION — MANAGED SHOP"
owner: "Security / Trust and Safety / Privacy / Shop / Legal / Finance"
last_reviewed: "2026-07-29"
---

# Shop security, abuse, privacy, and retention

This contract protects Shop model **`MANAGED_JNBK_COMMERCE`**: persistent cart, seller-grouped checkout, NeoLeap / Al Rajhi payment attempts, authoritative orders, OTO fulfillment, manual refund cases, manual settlement cases, listings, messaging, reviews, moderation, and audit.

It does not authorize public release. Prohibited Items, Review, Evidence and Retention, Paid Placement Disclosure, and Trust Badge Definitions policies require Saudi legal review and named Product, Security, Trust and Safety, Privacy, Finance, and Operations approval before their public surfaces are enabled.

Services external-engagement security is documented under `docs/03-features/services/` and is out of scope here.

## Non-negotiable truth boundary

JNBK records authoritative commerce state from server-side provider confirmation, reconciliation, and governed operator workflows. Clients display projections only.

| Domain | Authoritative source | Client / return URL role |
|---|---|---|
| Payment | NeoLeap / Al Rajhi callback, webhook, inquiry, reconciliation | `UX_ONLY` progress UI; never `captured` |
| Order paid | Backend after payment capture | Poll/read only |
| Shipment | OTO adapter ingestion | Read tracking timeline only |
| Delivery | OTO/backend delivery event | No buyer self-assert |
| Refund | Refund case `executed` + reconciliation | Case status read only |
| Settlement | Settlement case `executed` + reconciliation | Seller read only |

- No client field, query parameter, browser return, or mobile deep link may mark an order paid or finalize a refund/settlement.
- Do not use escrow as an active product claim.
- Do not claim automatic refund, automatic seller payout, guaranteed delivery, or buyer protection beyond approved policy copy.

Managed Shop UI must not present participant-reported payment or delivery as JNBK-verified truth. Historical external-deal artifacts, if retained, remain labeled and read-only.

## Threat model

Material threats include BOLA/IDOR on carts, checkout sessions, orders, and shipments; mass assignment on checkout snapshots; account takeover; session/device replay; unauthorized payment callback or OTO webhook ingestion; cart/checkout price tampering; quote swap after freeze; duplicate payment capture; replayed idempotency keys; fake/stolen/counterfeit/prohibited listings; seller fulfillment fraud; refund/settlement approval bypass; beneficiary PII exfiltration; unauthorized finance operator action; SmartShip revival for new orders; phishing; malicious uploads; report/review brigading; moderation evasion; protected-target/admin abuse; notification leakage; retention drift; and mobile cache/token leakage.

The primary safety failure is presenting client input, return URLs, or participant claims as JNBK-verified commercial or financial truth.

## Authorization and projection matrix

Every protected mutation follows the [security constitution](../../07-security/security-constitution.md): authentication, exact ownership/participation, capability, state/version/expiry, rollout/policy, risk/rate, strict schema, CSRF/origin where applicable, idempotency/replay, atomic concurrency, actor-safe DTO, audit/outbox, and negative authorization tests.

| Resource | Read authority | Mutation authority | Required isolation |
|---|---|---|---|
| public listing | anyone receives only eligible public DTO | owner seller or scoped moderator | no drafts, hidden fields, reports, risk, or storage keys |
| shop cart | owning buyer | owning buyer in `active` state | another user ID or session never grants access |
| checkout session | owning buyer | owning buyer in allowed session state | snapshot version enforced on every step |
| payment attempt | owning buyer; scoped finance/admin | server/provider callback paths only | browser cannot POST capture |
| shop order | buyer, seller (scoped), scoped support | state transitions via server commands only | cross-order ID swap tests required |
| fulfillment group | buyer projection; owning seller; scoped admin | owning seller for package/ready; OTO adapter for ship | seller cannot access another seller's group |
| shipment / tracking | order participants; scoped support | OTO webhook/job ingestion only | no client-created AWB |
| refund case | buyer/seller scoped; finance | finance workflow with approval | dual control on execute |
| settlement case / beneficiary | owning seller (masked); finance | seller submit; finance approve/execute | encrypted beneficiary + HMAC fingerprint |
| conversation/message | exact participants | exact participant under policy | listing access ≠ order access |
| report/review | eligible reporter/reviewer | own submission; scoped moderation | reporter identity not exposed to targets |
| admin/support/finance | scoped role, case, purpose, expiry | exact target/action, reason, step-up | dedicated host; audited reveal |

Public, buyer, seller, finance, support, moderator, security, analytics, and export DTOs are separate explicit allowlists. Reads never serialize raw MongoDB, provider secrets, scanner output, beneficiary plaintext, or full audit documents.

## Managed checkout and payment controls

- **Server-derived cart and seller grouping** — client-supplied seller IDs or group keys are ignored; groups computed from listing ownership/origin.
- **Immutable snapshots** — address revision, package dimensions, selected OTO quote, and line prices frozen before payment attempt; mismatch blocks commit.
- **Amount integrity** — server recalculates totals; client totals are compared and rejected on drift.
- **Payment attempt binding** — one active attempt per checkout session version; duplicate capture idempotent and audited.
- **Provider callbacks** — authenticated, timestamp-bounded, signature-verified, deduplicated; replay does not double-capture.
- **Reconciliation jobs** — repair `pending` attempts; never downgrade `captured` without finance case.
- **UX_ONLY returns** — return/deep-link handlers are read-only plus safe redirect; negative tests required in release gate.

See [payments webhooks ledger](../../07-security/payments-webhooks-ledger.md).

## OTO shipping controls

- Outbound OTO calls use server credentials only; rate limits and circuit breakers apply.
- Quote IDs and selected options bind to checkout snapshot; post-paid changes require approved workflow.
- Webhook ingestion validates sender, maps to fulfillment group, orders transitions, and deduplicates events.
- SmartShip write endpoints inventoried and hard-off for new Shop orders.
- Historical SmartShip reads are bannered and scoped; no mutation shortcuts.

## Refund and settlement controls

- Refund and settlement cases require durable records: calculation, approval, execution reference, reconciliation, audit.
- Execution steps use step-up and dual control per finance policy.
- Beneficiary data encrypted at rest; HMAC fingerprint for lookup; separate reveal audit for operator PII access.
- Operators cannot execute without approved case state; idempotency on execution commands.
- Do not describe provider refund/settlement behavior as guaranteed before runtime proof.

## Identity, contact, and trust labels

- Public identity follows approved profile policy. Internal IDs appear only where operationally necessary.
- Order and shipment views minimize address exposure; full reveal purpose-scoped and audited.
- Verification/trust labels state exactly what JNBK checked. They cannot imply escrow, guaranteed refund, or guaranteed delivery.
- Analytics uses scoped pseudonymous identifiers and must not receive beneficiary data, full addresses, or finance case internals.

## Listings, uploads, and documents

- Uploads are private by default with quarantine, signature/type validation, malware scan, and governed delivery.
- Listing media and seller documents follow the same upload security as other governed surfaces.
- Generated order/receipt PDFs, if offered, are JNBK-system documents from authoritative snapshots, not participant uploads.

## Prohibited Items Policy candidate

Status: `SAUDI_LEGAL_REVIEW_REQUIRED`. This is a release-gated product taxonomy and control flow, not a final statement of Saudi law. Saudi Legal, Product, Trust and Safety, and Operations must approve the exact item list, exceptions, evidence, notice, escalation, and appeal rules before public release.

| Candidate classification | Product behavior before legal approval | Candidate risk families requiring disposition |
|---|---|---|
| `UNCLASSIFIED_BLOCKED` | draft may be saved privately; publish and checkout are denied until classified | new/ambiguous category, missing seller declaration |
| `PROHIBITED_CANDIDATE` | no publication or checkout; quarantined and routed to review | unlawful/dangerous goods; weapons; illicit substances; stolen/counterfeit goods |
| `RESTRICTED_REVIEW_REQUIRED` | deny public release until eligibility and evidence pass | regulated or age-restricted goods |
| `CONDITIONALLY_ALLOWED` | publish/checkout only with approved disclosures and monitoring | ordinary goods with category constraints |
| `ALLOWED_BY_POLICY_VERSION` | ordinary controls still apply | explicitly approved category |

A missing policy classification fails publication and checkout closed. Moderation enforcement cannot create payment or refund truth.

## Reports, blocks, moderation, and appeals

Reports are available from listing, profile, conversation, Order Hub, shipment issue, and review surfaces. Reports bind the reporter's authorized projection; they do not grant broader access. Blocks reduce future interaction under policy without erasing audit/evidence.

Admin/support/finance uses a dedicated host and current authoritative role. Each case access has purpose, field scope, reason, target, expiry, rate, step-up where required, and access/export audit. Appeals review JNBK enforcement only; they cannot force a provider callback or verify external activity.

## Retention and privacy architecture

Exact durations remain open for Saudi legal approval under `OD-019`. **Pending duration does not mean indefinite retention.** Each class requires a configured approved duration before release.

| Retention class | Purpose and minimum access | Duration status |
|---|---|---|
| cart and checkout snapshots | commerce integrity, dispute support | `PENDING_OD-019_SAUDI_LEGAL` |
| payment attempts and reconciliation | financial audit | `PENDING_OD-019_SAUDI_LEGAL` |
| orders and fulfillment records | buyer/seller history, support | `PENDING_OD-019_SAUDI_LEGAL` |
| OTO/shipment telemetry | tracking and delivery evidence | `PENDING_OD-019_SAUDI_LEGAL` |
| refund and settlement cases | finance accountability | `PENDING_OD-019_SAUDI_LEGAL` |
| beneficiary records | seller payout eligibility | `PENDING_OD-019_SAUDI_LEGAL` |
| messages | inquiry communication | `PENDING_OD-019_SAUDI_LEGAL` |
| report/moderation evidence | policy enforcement | `PENDING_OD-019_SAUDI_LEGAL` |
| audit/security records | access accountability | `PENDING_OD-019_SAUDI_LEGAL` |
| legal holds | documented legal basis | case-specific legal approval |
| mobile caches | safe offline projection only | shortest practical TTL; purge on logout |

Deletion jobs are idempotent and cover primary rows, indexes, caches, derivatives, and expired signed URLs per approved erasure mechanics. Legal hold overrides only matching deletion.

## Historical and monetization isolation

Legacy SmartShip writes, trust-only peer checkout routes, and client-finalized payment paths are inventoried and absent or hard-off. Probing returns stable non-success without existence leakage. Retained legacy records are `HISTORICAL_READ_ONLY` with a persistent banner.

JNBK-owned monetization (boosts, placements, credits, subscriptions), if later approved, uses separate namespaces, credentials, and ledgers. It cannot attach to managed Shop order payment or alter order state.

## Required evidence

Release requires adversarial cases in [Shop test cases](test-cases.md) and the shared [security test matrix](../../07-security/security-test-matrix.md), including cart/checkout IDOR, snapshot tampering, payment callback replay, UX_ONLY return negative tests, OTO webhook forgery, quote-swap attempts, duplicate capture, refund/settlement approval bypass, beneficiary reveal audit, SmartShip revival probes, upload malware, notification privacy, retention/deletion/hold, admin purpose/appeal, web/mobile parity, and finance dual-control.

See [listing lifecycle](listing-lifecycle.md), [managed cart/checkout/payment](cart-checkout-payment.md), [refunds and disputes](refunds-returns-disputes.md), and [roles and capabilities](roles-and-capabilities.md).
