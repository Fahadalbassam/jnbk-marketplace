---
title: "Service Listing Lifecycle"
status: "MANAGED COMMERCE — CURRENT TARGET; 286F020B PRIVATE DRAFTS"
owner: "Services / Trust and Safety"
last_reviewed: "2026-08-21"
---

# Service listing lifecycle

The Product Contract and ADR-0005 supersede the former external-only lifecycle.
At `286f020b`, only the private-draft portion is implemented; governed media is
`P3`, publication is `P4`, and managed checkout/payment/engagement follows in
separately approved phases.

```text
draft → publication_preflight → published ↔ paused
draft/published/paused → archived → relisted_draft
any visible state → restricted/taken_down
```

Create/edit requires provider capability, ownership, current version, strict fields, category/skill validity, and rate/entitlement policy. Publication additionally requires governed media, provider readiness, complete scope/options/deliverables/timing/revisions/exclusions, every authoritative preflight gate, and an explicit owner command. An eligible submission activates an immutable publication automatically after those gates pass; reactive moderation and suppression remain separate audited commands.

Initial enabled commercial modes are fixed pricing, one-to-three packages with
extras, and custom offers; these feed managed checkout when that phase exists.
Fixed-unit remains disabled until a governed `unitKey` catalogue and explicit
commercial enablement exist. Captured provider proceeds are an internal pending
liability until eligibility and audited manual transfer. A Gig must not claim a
user wallet, escrow, guaranteed completion, automatic payout, or an unearned
refund entitlement.

Edits never rewrite immutable publication, checkout or engagement snapshots.
Pause/archive blocks new checkout or offers as policy defines while preserving
participant access to existing managed engagements, messages, evidence, reports
and cases. Admin restrictions use reasons, audit, appeal and safe treatment of
active engagements.
