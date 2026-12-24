---
title: "Services Pages and Actions Matrix — External Artifacts (Historical)"
status: "HISTORICAL_SUPPLEMENTAL — NOT CANONICAL FOR MANAGED SERVICES"
owner: "Product / Services / Security"
applies_to: "services"
canonical: false
last_reviewed: "2026-08-04"
---

# Services pages and actions matrix — external artifacts (historical)

> **Supersession:** This document preserves the pre-2026-08-04 external-engagement
> action specification for **historical reference and optional phased external
> artifacts only**. It is **not** canonical for managed Services.
>
> **Current canonical matrix:**
> [pages-actions-matrix.md](pages-actions-matrix.md)

## Scope

External inquiry, brief, proposal, external engagement workspace, external
payment schedule, external payment link, and `participant_reported_complete`
action families applied when Services was `TRUST_DISCOVERY_EXTERNAL_ENGAGEMENTS`.

Those families must not be presented as the primary funding path for managed Gigs.

## Historical action families (summary)

| Family | Historical purpose | Managed replacement |
|---|---|---|
| Inquiry/brief/proposal | Discovery → external terms | Package selection / custom offer → checkout session |
| External engagement workspace | Participant communication | Managed engagement after `captured` |
| External payment schedule | Participant-authored payment references | Managed checkout + payment attempt |
| External payment links | Off-platform payment handles | NeoLeap/Al Rajhi payment attempt |
| `participant_reported_complete` | Participant-reported closure | Delivery accept / auto-accept / dispute states |
| `SV-ACT-019` blocked managed routes | Fail-closed historical guard | `SV-MGT-ACT-*` managed routes when implemented |

## When external artifacts may still apply

- Non-binding Shop external offers/auctions (`OD-003`, `OD-004`) creating external deal workspaces.
- Phased inquiry flows that **convert** to managed checkout — acceptance must create a checkout session, never mark paid.
- Safety evidence and moderation cases that reference historical external workspaces.

## Normative historical references

- [external deal workspace](../shared/external-deal-workspace.md) — scoped to external artifacts
- [external payment schedule](../shared/external-payment-schedule.md) — superseded for managed funding
- [inquiries, briefs, proposals](inquiries-briefs-proposals.md) — supplemental conversion/historical
- [requirements, milestones, deliverables](requirements-milestones-deliverables.md) — communication evidence supplemental

Full historical `SV-ACT-001`–`SV-ACT-101` external matrix body is retained in repository history at commit prior to D0.1 if granular row-level reference is required.
