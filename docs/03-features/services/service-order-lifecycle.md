---
title: "Services External Engagement Lifecycle (Historical)"
status: "HISTORICAL_SUPPLEMENTAL — SUPERSEDED EXTERNAL SERVICES MODEL"
owner: "Services / Architecture"
applies_to: "services"
canonical: false
last_reviewed: "2026-08-04"
---

# Services external engagement lifecycle (historical)

> **Supersession:** The **primary** initial Services lifecycle is
> [managed service engagement lifecycle](managed-service-engagement-lifecycle.md).
> This file is retained for documentation-link compatibility only.

Filename `service-order-lifecycle.md` is historical. Do not use this document as
current product truth for managed Gigs.

## Historical external path (reference only)

```text
proposal_accepted → awaiting_requirements → active
→ deliverable_shared ↔ revision_requested
→ participant_reported_complete | cancelled | disputed/reported
→ closed
```

Clients and providers **historically** arranged payment outside JNBK on this
path. That model is **superseded** for managed fixed/package/custom-offer releases.

## Current managed path (summary)

```text
checkout → payment attempt → backend-confirmed captured → active
→ delivery_submitted → accept / revision / dispute (72h)
→ accepted → eligibility → manual settlement
```

See [managed service engagement lifecycle](managed-service-engagement-lifecycle.md) and [state machines](../../04-contracts/state-machines.md).

## Reuse note

Order Hub presentation may be reused for **managed engagement hub** UI after
connecting to managed state machines — not as external-only workspace truth.
