---
title: "Managed Service Engagement Lifecycle"
status: "OWNER-APPROVED — 2026-08-04"
owner: "Services / Domain Architecture"
applies_to: "web, mobile, server, admin"
canonical: true
last_reviewed: "2026-08-25"
---

# Managed service engagement lifecycle

Applies to managed fixed/package/custom-offer engagements with governed
fulfillment modes (`DIGITAL`, `REMOTE_SESSION`, `ONSITE`, `PHYSICAL_SHIPMENT`,
`HYBRID` per `OD-045`). Milestones, hourly, retainers, subscriptions, and paid
consultations use separate phased machines when enabled.

Payment, engagement, delivery, refund, and settlement are **separate state machines**. See [state machines](../../04-contracts/state-machines.md).

## Checkout and payment

```text
client selects package or custom offer
→ checkout session with immutable snapshots
→ payment attempt (NeoLeap / Al Rajhi)
→ backend-confirmed captured
→ engagement active
```

Purchase is **captured at checkout**. Provider proceeds recorded as pending liability.

## Provider delivery

Provider submits a **durable immutable delivery event** including:

- engagement ID;
- provider ID;
- package/custom-offer snapshot;
- scope and requirements snapshots;
- governed files and file hashes;
- repository commit/release identifiers where applicable;
- provider note;
- revision number;
- submitted timestamp;
- client deadline;
- audit events.

## Client response window

Client has **72 hours** to:

- accept;
- request an allowed revision; or
- open a dispute.

Send reminder **24 hours** before auto-accept.

**No response:** auto-accept.

## Settlement eligibility

When no active dispute/refund/fraud/admin hold:

```text
delivery accepted (explicit or auto)
→ provider proceeds READY_TO_TRANSFER
→ operator records manual settlement transfer
```

A dispute **freezes** settlement and preserves evidence.

See [managed commerce settlement policy](../shared/managed-commerce-settlement-policy.md).

## Refunds

Manual refund cases. Policy-eligible ordinary refunds reach `READY_TO_EXECUTE`.
Preferred original payment rail. See [managed commerce refund policy](../shared/managed-commerce-refund-policy.md).

## Revisions

Revision policy is governed by package/custom-offer snapshot and category policy. Revision requests within the client window do not reset auto-accept unless policy specifies.

## Supersedes

Prior external-engagement-only lifecycle as the primary Services funding path. [service-order-lifecycle.md](service-order-lifecycle.md) historical managed order references remain superseded by this document for initial release.

## P5D implemented unpaid handoff

Custom-offer acceptance now binds exactly one immutable unpaid checkout snapshot
in a transaction with commercial and conversation evidence. Checkout starts in
`draft`; expiry/cancellation never reopen the accepted revision. The browser
clearly reports unavailable payment, fees, tax and final payable total. No
capture, pending liability, active engagement, work/delivery clock or settlement
is created by acceptance. The broader lifecycle above remains the governed
future execution path. See [the finite P5D contract](../../04-contracts/managed-service-offers.md).
