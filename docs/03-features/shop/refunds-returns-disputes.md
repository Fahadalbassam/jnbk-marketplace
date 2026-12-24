---
title: "Shop Refunds, Returns, and Disputes"
status: "ACTIVE MANAGED-OPERATIONS BOUNDARY"
owner: "Trust and Safety / Legal / Operations / Finance"
last_reviewed: "2026-07-29"
---

# Refunds, returns, and disputes

Managed physical Shop refunds use classification **`MANUAL_JNBK_OPERATIONS`**. JNBK executes Shop buyer refunds through governed **refund cases** with calculation, approval, manual execution reference, reconciliation, and immutable audit. There is no automatic refund execution in W1.

Do not call the model escrow. Public claims for guaranteed or instant refunds remain gated until runtime proof.

## Refund case lifecycle

```text
draft
-> calculation_pending
-> approval_pending
-> approved
-> execution_pending
-> executed
-> reconciled
```

Terminal paths: `rejected`, `cancelled`. Refund case state is separate from order and shipment state. An order may be `delivered` while a refund case is open.

| Stage | Requirement |
|---|---|
| Open | Buyer, seller, support, or policy trigger with linked order/payment attempt |
| Calculation | Eligible amount from immutable order/payment snapshots and commercial policy |
| Approval | Step-up and dual control per finance policy |
| Execution | Manual provider execution with external reference recorded |
| Reconciliation | Backend confirms refund against provider inquiry/reconciliation |
| Audit | Actor, reason, version, idempotency key, and safe snapshot on every transition |

Refund UI shows case status from server truth. Browser or app return from a payment provider does not close a refund case.

## Returns and physical goods

Return logistics for managed Shop orders follow approved operations policy:

- return eligibility rules tied to order state, category, and delivery confirmation;
- buyer may receive return instructions through Order Hub or support;
- seller coordination and goods receipt may be recorded as case notes;
- refund case calculation may depend on return receipt confirmation when policy requires.

JNBK does not promise a specific return carrier in W1 unless proven through OTO-backed flows. Participant-arranged returns outside managed policy are support-handled, not authoritative shipment truth.

## Disputes and moderation

Platform disputes for managed Shop orders combine:

- **commerce dispute signals** — non-delivery, wrong item, damaged goods, policy violations linked to an order ID;
- **moderation lifecycle** — triage, evidence review, account/content actions;
- **refund case linkage** when finance approves monetary remedy.

```text
reported -> triage -> awaiting_information | under_review
under_review -> refund_case_opened | content_action | account_action | no_platform_violation | escalated
-> appeal_if_allowed -> closed
```

Moderation outcomes do not silently execute refunds. A separate refund case with approval is required for monetary remedy.

## What JNBK does

- intake buyer/seller reports from listings, Order Hub, and conversations where authorized;
- preserve purpose-bound messages, order snapshots, shipment evidence, and moderation records under retention/legal-hold policy;
- warn, restrict, suspend, take down content, and record appeal outcomes;
- operate manual refund cases with finance controls;
- give participants actor-safe case status without exposing another person's private evidence or internal risk signals.

## What JNBK does not claim in W1

- automatic refund on delivery failure or buyer request;
- guaranteed buyer protection beyond approved policy copy;
- chargeback outcome prediction;
- instant reversal of bank transfers.

Provider refund behavior is not guaranteed before sandbox, staging, and production evidence.

## Seller settlement interaction

Refund cases may reduce seller settlement eligibility for affected orders. Settlement cases are separate records; see [roles and capabilities](roles-and-capabilities.md). Settlement transfer is also **`MANUAL_JNBK_OPERATIONS`**.

## Historical records

Pre-pivot marketplace refund/return records and external-deal moderation cases may remain **`HISTORICAL_READ_ONLY`**. Provider refund, payout clawback, and legacy marketplace return mutations remain disabled.

Evidence is private, purpose-bound, malware-scanned, case/actor authorized, redacted where appropriate, and governed by `OD-019`. Reveal/export requires explicit scope, purpose, step-up where required, expiry, rate control, and audit.

See Product Contract, [order fulfillment](order-fulfillment.md), and [security specification](security-abuse-privacy.md).
