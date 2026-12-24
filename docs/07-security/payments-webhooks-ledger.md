---
title: "JNBK Payments, Webhooks, and Ledger Security"
status: "MANAGED COMMERCE — 2026-08-04"
owner: "Security / Finance Architecture"
applies_to: "managed Shop, managed Services, JNBK-owned monetization"
canonical: true
last_reviewed: "2026-08-25"
---

# Payments, webhooks, and ledger security

## Authoritative scope

NeoLeap / Al Rajhi processes **managed Shop and managed Service** buyer/client payments and, when approved, JNBK-owned monetization (boosts, placement, subscriptions).

Managed commerce:

- buyer/client pays JNBK at checkout;
- purchase **captured at checkout** (not authorization-held-until-delivery);
- seller/provider proceeds recorded as **pending liability** until eligibility;
- manual refund and manual settlement cases with audit;
- ordinary refunds reach `READY_TO_EXECUTE`; ordinary settlement reaches `READY_TO_TRANSFER` without mandatory approval (`OD-035`–`OD-037`);
- **no user wallet**; **no stored-value balance**; **no escrow claim**.

JNBK-owned monetization (non-transaction products) remains `DEFERRED_PENDING_SPECIFICATION` for catalog details.

Historical peer payment/refund/payout routes must be absent or fail closed.

## Payment attempt contract

The server creates an attempt from authenticated purchaser, merchant context, immutable checkout snapshots, server price (integer halalas), currency (SAR), purpose (shop_order | service_engagement | jnbk_product), commercial/fee-policy version, expiry, and idempotency key.

The client cannot submit authoritative amount, merchant reference, success, capture, refund, or entitlement state.

Browser return displays `pending` and triggers server reconciliation only. Finalization requires authenticated provider webhook/callback or server inquiry bound to expected merchant, reference, attempt, purchaser, amount, currency, purpose, and status.

## Truth and finalization

An atomic/idempotent finalizer records provider evidence, ledger entries (capture, pending liability, fees), order/engagement outcome, and notification intent exactly once or recovers safely.

External payment links, participant-authored schedules, and off-platform handles are **never** inputs to managed checkout finalization.

## Webhooks

- Verify sender/signature/timestamp/secret before business processing.
- Enforce method/content type/body limit, route-specific rate, replay window, unique event ID.
- Store redacted evidence; duplicates return original safe result.
- Handle delayed/out-of-order events through transition table and reconciliation queue.
- Reject events bound to superseded peer-only purposes without managed contract.

## Ledger

Ledger entries are append-only, currency-safe (halalas), linked to provider event and attempt, uniquely idempotent. Corrections are compensating entries.

Record:

- customer collection (capture);
- platform fee accrual;
- payment-processing allocation;
- seller/provider pending liability;
- refund/chargeback adjustments;
- settlement transfer (manual execution reference).

Reconciliation compares provider settlements, refunds, chargebacks, pending liabilities, and transfers; discrepancies create exception, hold, alert, and auditable resolution.

## Refunds

Refund cases initially. Preferred: original NeoLeap/Al Rajhi transaction.
Policy-eligible ordinary refunds reach `READY_TO_EXECUTE` without mandatory
approval. Provider `PROCESSING` is non-final (`OD-038`). Refund IBAN only after
`REFUND_DESTINATION_REQUIRED`. Do not claim active refund API until runtime proof.

Decision and provider execution remain separate states with finance scope,
idempotency, ledger treatment, and audit. Browser/mobile return is UX only.

## Settlement / payout

Manual seller/provider settlement cases. Backend determines `READY_TO_TRANSFER`
eligibility; operator records manual bank transfer. No user-triggered withdrawal.
No transfer before eligibility. Beneficiary controls per [beneficiary IBAN policy](../03-features/shared/beneficiary-iban-policy.md). ACTIVE beneficiary required before fee-bearing publication.

## External payment-widget abuse controls (external artifacts only)

Where external deal workspaces or historical artifacts expose participant payment references: enforce authorization, bounded schema, visible host, interstitial, SSRF/redirect defense, rate limits, report/block, and `Not verified by JNBK` copy. These widgets create **no** managed payment attempt.

## Secret and data handling

Least privilege, environment separation, rotation, redaction. Do not store card data. Finance/admin DTOs masked.

## Tests

Amount/currency/purpose substitution; browser-return spoof; forged webhook; duplicate/out-of-order events; concurrent finalization; idempotency mismatch; inquiry outage; partial ledger failure; refund double-spend guard; settlement before eligibility; beneficiary step-up bypass; reconciliation mismatch; legacy peer routes fail closed; managed Service checkout binding; fee-policy snapshot immutability.

Supersedes 2026-07-24 scope that reserved NeoLeap for JNBK-owned revenue only.
