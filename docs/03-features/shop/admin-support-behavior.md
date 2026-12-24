---
title: "Shop Admin and Support Behavior"
status: "ACTIVE PRODUCT CONTRACT - IMPLEMENTATION NOT VERIFIED"
owner: "Operations / Support / Security / Trust and Safety"
last_reviewed: "2026-07-24"
---

# Shop admin and support behavior

Admin surfaces use the dedicated host, Cloudflare Access, Auth0, authoritative scoped roles, target/action policy, risk/rate controls, and immutable audit. The public host cannot serve admin APIs.

| Queue | Safe active capabilities |
|---|---|
| listings / prohibited items | filter, inspect safe evidence, restrict/takedown/restore with current version and reason |
| users and sellers | review scoped identity/risk/moderation evidence; warn, restrict, suspend, recover, and handle appeals |
| reports | assign, triage, request information, apply policy action, close, and expose an actor-safe outcome |
| external-deal safety | inspect redacted participant-bound summary/message/link evidence for a case; moderate content/account; preserve evidence |
| uploads | scan/quarantine status, purpose-bound preview, audited override only under policy |
| feature/configuration | operate external-deal/widget safety gates without bypassing authorization |
| JNBK-owned monetization | only after a separate product is approved; scoped attempt/entitlement/reconciliation support |
| historical managed records | authorized read-only support and retention; no new peer commerce mutation |

PII and message/deal evidence are masked or excluded by default. Reveal/export requires case purpose, exact fields and target, current role, step-up where required, expiry, rate control, redaction, and audit. Search and exports must resist enumeration and bulk exfiltration.

Support may document a participant's allegation or reported outcome, but cannot label an external peer deal paid, shipped, delivered, refunded, escrow-protected, or guaranteed by JNBK. Direct database edits and unqualified **mark paid**, **mark delivered**, **issue refund**, or **release payout** are prohibited peer-deal behaviors.

Legacy payment, shipment, refund, payout, and ledger screens may remain only as clearly labeled `HISTORICAL_READ_ONLY` evidence. New mutations remain absent or fail closed. JNBK-owned monetization operations, if later approved, use separate routes, roles, data, and labels.

See the [authorization matrix](../../07-security/authorization-ownership-matrix.md) and [external-deal reports specification](refunds-returns-disputes.md).
