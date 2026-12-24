---
title: "Managed Commerce Settlement Policy"
status: "OWNER-APPROVED — 2026-08-25 CORRECTED"
owner: "Product / Finance / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-25"
---

# Managed commerce settlement policy

Seller and provider proceeds are **internal pending liabilities** until the
backend deterministically determines eligibility. Settlement transfer is
**manual** — the operator performs the external bank transfer and records it in
the Admin Console. No user wallet; no user-triggered withdrawal; no automatic
payout; no escrow.

Ordinary deterministic settlement does **not** require maker/checker, separate
human approval, or mandatory `APPROVED` state (`OD-035`, `OD-036`). Exceptional
cases may become `ADMIN_REVIEW_REQUIRED`.

## Canonical ordinary progression

```text
CAPTURED payment
→ internal PendingLiability
→ fulfillment/completion truth
→ applicable settlement/refund window (versioned domain/category policy)
→ no active refund/dispute/chargeback/security/reconciliation blocker
→ READY_TO_TRANSFER
```

`READY_TO_TRANSFER` means the system has automatically determined that the
amount is eligible for the operator to transfer. It does **not** mean bank
transfer occurred, money was automatically paid out, JNBK has a user wallet, or
funds are escrowed.

## Shop seller settlement

### Eligibility

```text
OTO DELIVERED (or equivalent fulfillment truth)
+ applicable return/refund window expired per versioned category policy
+ payment reconciled
+ no return/refund/dispute/chargeback/fraud/admin hold
→ READY_TO_TRANSFER
```

Settlement timing is driven by a **versioned domain/category policy** (`OD-041`).
Owner operational preference: use a two-day settlement delay where the
applicable legal/category return/refund policy permits it. Mandatory Saudi rights
and category-specific policy remain authoritative.

The former generic seven-day launch default is **superseded** where it
conflicts with `OD-041`. Do not invent legal entitlement wording.

### Operator execution batching

Per `OD-029` (coexists with `READY_TO_TRANSFER`):

- Scheduled batch: **Wednesday**, Asia/Riyadh timezone.
- Normal minimum transfer: **SAR 100**; lower balances roll forward.
- Admin may transfer an already-`READY_TO_TRANSFER` case early.

Batching is operator execution convention **after** eligibility, not a readiness
approval gate.

### Case requirements

Every recorded transfer requires at minimum: durable case, eligible-order
calculation, immutable `BeneficiaryVersion` snapshot, gross, JNBK fee, shipping
pass-through where applicable, adjustments, net, bank transfer reference,
transfer timestamp, governed proof where used, reconciliation, and audit history.

## Service provider settlement

### Eligibility

```text
provider delivery submitted
→ client accept / revision / dispute window (72 hours)
→ reminder at 24 hours before auto-accept
→ auto-accept if no client response
→ no active dispute/refund/fraud/admin hold
→ READY_TO_TRANSFER
```

A dispute **freezes** settlement and preserves evidence.

### Operator execution batching

Same Wednesday Asia/Riyadh batch and SAR 100 minimum as Shop unless a future
policy version differentiates (`OD-029`).

## Beneficiary requirements

An **ACTIVE** settlement beneficiary is required before the first fee-bearing
Listing or Service can be published. Beneficiary identity/version/readiness
authority must exist before fee-bearing publication; the full SettlementTask/
ledger system does not.

Settlement beneficiary must satisfy [beneficiary and IBAN policy](beneficiary-iban-policy.md):

- Saudi IBAN normalization (MOD-97, bank-code detection);
- encrypted and versioned storage;
- HMAC fingerprint;
- masked DTO;
- beneficiary name;
- verified phone;
- recent step-up authentication;
- rate limit and cooling period;
- security notification and audit.

Do not overwrite a verified beneficiary in place — create a superseding version.
Beneficiary change requires strong fresh step-up, notification, bounded security
controls, and versioned truth with no in-place historical overwrite.

## Fee policy snapshot

Every order and engagement records `feePolicyVersion` at checkout. Settlement calculations use the snapshotted policy.

## Public claims

Do not claim automatic payout, instant settlement, or escrow. Settlement processing language is permitted only with operational proof.

See [unit economics and fee policy](unit-economics-fee-policy.md) and [state machines](../../04-contracts/state-machines.md).
