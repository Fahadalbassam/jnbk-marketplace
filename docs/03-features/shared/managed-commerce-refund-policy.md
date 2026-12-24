---
title: "Managed Commerce Refund Policy"
status: "OWNER-APPROVED — 2026-08-25 CORRECTED"
owner: "Product / Finance / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-25"
---

# Managed commerce refund policy

Refunds for managed Shop orders and Service engagements are executed through
durable refund cases with operator-triggered provider execution, reconciliation,
and audit. Browser/mobile payment return does **not** determine refund truth.

Ordinary policy-eligible refunds do **not** require a separate human approver
(`OD-037`). Exceptional/disputed cases may become `ADMIN_REVIEW_REQUIRED`
(`OD-036`).

Do not claim refund functionality is active until runtime/provider evidence proves it.

## Ordinary deterministic progression

```text
policy eligible
→ READY_TO_EXECUTE
→ operator triggers NeoLeap/Al Rajhi refund from sensitive Admin refund case
→ PROCESSING (provider state — NOT final success)
→ inquiry/webhook/reconciliation or equivalent authoritative confirmation
→ terminal reconciled result
```

`PROCESSING` is **not** terminal success (`OD-038`). Do not equate request
acceptance or `PROCESSING` with refunded.

Manual bank transfer is an exceptional fallback **only** when:

- original-rail refund is unavailable; or
- original-rail refund has conclusively failed.

No double refund.

## Preferred refund rail

**Original NeoLeap/Al Rajhi payment transaction** is the preferred refund destination.

The Al Rajhi Merchant Integration Guide documents refund action code 2 and refund states. Treat guide documentation as specification only until sandbox/staging/production proof exists.

## Manual bank transfer (exception)

Manual bank transfer is permitted only when:

- original-rail refund is unavailable; or
- original-rail refund has conclusively failed.

## Refund IBAN collection

Do **not** require refund IBAN at checkout.

Collect refund IBAN only after state `REFUND_DESTINATION_REQUIRED`.

Required controls:

- authenticated claimant;
- IBAN validation;
- beneficiary name;
- accuracy declaration;
- immutable beneficiary snapshot;
- transfer reference (when manual fallback used);
- proof and reconciliation;
- double-refund/chargeback guard.

Exceptional cases may require `ADMIN_REVIEW_REQUIRED` before execution.

## Refund case states

See [state machines](../../04-contracts/state-machines.md) — refund case machine.

## Shop returns

Return/refund cases integrate with OTO delivery truth and versioned category return/refund policy. Category policies may define safer rules.

## Service disputes

An active dispute freezes settlement and preserves delivery evidence. Refund cases may proceed under policy when eligible without mandatory approval for ordinary cases.

## Fee and liability adjustments

Refund processing must adjust platform fee, payment-processing allocation, and pending seller/provider liability per snapshotted `feePolicyVersion`.

Conservative PG refund processing cost input: SAR 1 where applicable (modeling).

## Public claims

Permitted when code inspected: "Refund request under review."

Prohibited without proof: "Automatic refund"; "Money-back guarantee"; "Instant refund."

See public claims register.
