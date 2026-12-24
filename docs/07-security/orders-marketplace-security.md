---
title: "External Deal and Historical Marketplace Security"
status: "SPECIFIED - PRODUCT SCOPE CORRECTED; TARGET PROOF REQUIRED"
owner: "Security / Marketplace Architecture"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# External deal and historical marketplace security

## Authoritative scope

Shop and Services are trust, discovery, messaging, negotiation, and external-deal/engagement domains. JNBK does not process peer payment, hold escrow, create peer shipments, verify external payment or delivery, execute peer refunds, or pay sellers/providers from peer funds.

Historical cart, checkout, managed order, payment, refund, payout, and SmartShip/OTO/Fastlo routes must be absent or fail closed. Their legacy controls and tests remain valuable only as threat evidence, historical-record protections, and migration/removal guards; they do not authorize a managed-commerce implementation.

## Active command rule

External-deal and engagement commands include the authenticated actor, server-resolved participants, target listing/service/conversation, expected state/version, validated payload, idempotency key where duplicate communication artifacts are possible, request ID, and policy version. The server reloads ownership, participation, block/restriction, moderation, listing/service visibility, entitlement, and evidence-retention truth. Conditional atomic updates prevent stale clients and double transitions.

Client-supplied price, payment, delivery, completion, or status text is participant-reported content only. It never becomes JNBK payment, shipment, delivery, refund, payout, escrow, or protection truth.

## Protected active families

| Family | Required guards |
|---|---|
| listing/service | owner capability; readiness/moderation; valid draft/publish/pause/archive/relist state; immutable snapshots where an external-deal summary cites prior terms |
| saves/watchlist | collection owner; referenced item visibility; no cart or checkout semantics |
| inquiry/proposal | conversation participants; target visibility; strict price/package/message schema; version/expiry; replay-safe outcome |
| external deal/engagement | recorded participants; actor-specific transition; safe DTO; no authoritative financial or shipping state |
| requirement/deliverable/revision | participant/action role; child-parent binding; allowed communication lifecycle; governed attachments; no funding gate |
| payment/delivery information widget | participant; exact conversation/deal parent; URL/contact schema; phishing/abuse policy; prominent `Not verified by JNBK` label; no provider call or ledger entry |
| report/block/moderation case | eligible actor or scoped operator; target relationship; evidence governance; retention; operator scope; audit |
| review | qualifying participant relationship under the approved eligibility policy; one-per-side/window/anti-sybil/moderation |

## Core invariants

- User A cannot access user B's external deal, engagement, conversation, participant-only summary, contact information, evidence, report, attachment, or realtime room.
- A seller/provider sees only workspaces in which that actor is a recorded participant and only the minimum necessary counterparty data.
- A resource child ID is always verified against the authorized parent.
- Deal/proposal transitions and evidence snapshots are idempotent or race-safe where duplicate effects are possible.
- A report, hold, block, or moderation restriction prevents conflicting participant actions according to a named policy. Admin override uses a specific exception command, reason, step-up where applicable, and audit, not direct database mutation.
- History is append-only and actor-safe. It may preserve what participants reported, but UI and APIs must label external payment/delivery/completion claims as participant-reported and `Not verified by JNBK`.

## Historical managed-route containment

| Historical surface | Required v2 posture |
|---|---|
| cart / peer checkout / Buy Now | route and mutation absent, removed, or stable non-success; no feature flag revives it |
| peer payment attempt or result | no buyer-to-seller or client-to-provider provider session; browser input cannot create payment truth |
| SmartShip / OTO / Fastlo quote, create, tracking, webhook mutation | no peer shipment creation or authoritative tracking; secrets/config isolated or removed; deprecated routes inventoried and monitored until removal |
| marketplace refund | JNBK never executes a refund for external peer payment; legacy mutation fails closed |
| seller/provider payout, wallet, peer ledger | no active beneficiary or transfer path; legacy mutation fails closed |
| historical managed record | read-only, participant-scoped, minimum-PII DTO; no pay/ship/refund/payout/admin mutation |

If historical provider events must temporarily be ingested solely to preserve old records, sender authentication, event deduplication, allowed historical transition mapping, payload caps, redaction, and manual exception handling remain mandatory. Such ingestion cannot create a new peer transaction.

## External payment and delivery widget safety

Accept only reviewed `https` links and bounded display metadata; reject credentials, active content, unsafe schemes, obfuscated hosts, and schema smuggling. Show the destination host before navigation, apply safe external-link attributes, rate-limit repeated sharing, detect/report suspicious patterns, and provide report/block actions. Link classification is heuristic abuse defense, not payment validation. Every widget and deal summary must state that payment and delivery are user-arranged and `Not verified by JNBK`.

## Services external boundary

An accepted proposal may create an `external_engagement`, not a paid or funded order. Requirements, deliverables, revisions, calls, and participant-reported completion are communication/evidence artifacts. JNBK does not confirm external money, guarantee completion, execute a refund, or calculate provider payout.

## Tests

Cross-user/counterparty IDOR and BOLA; list/detail projection leakage; child-parent swaps; capability without ownership or participation; stale version/state race; double submit; duplicate idempotency key with a different body; proposal expiry/accept race; non-participant evidence or attachment access; report/block conflict; external-link unsafe scheme, redirect, lookalike-host, obfuscation, and spam abuse; missing `Not verified by JNBK` copy; participant-reported state rendered as platform truth; every legacy cart/checkout/payment/refund/payout/shipment route absent or fail closed; deprecated configuration cannot revive a route; historical record mutation denied; admin override without scope/reason/audit denied; and mobile stale/offline replay.
