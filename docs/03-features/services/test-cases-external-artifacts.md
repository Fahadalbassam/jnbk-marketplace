---
title: "Services Test Cases — External Artifacts (Historical)"
status: "HISTORICAL_SUPPLEMENTAL — NOT CANONICAL FOR MANAGED SERVICES"
owner: "QA / Security / Services"
applies_to: "services"
canonical: false
last_reviewed: "2026-08-04"
---

# Services test cases — external artifacts (historical)

> **Supersession:** Pre-2026-08-04 external-engagement test cases (`SV-TC-SCHED-*`,
> `SV-TC-LINK-*`, `participant_reported_complete` truth tests, and
> `SV-TC-HIST-001` requiring managed checkout to remain absent) applied to the
> superseded trust/discovery model.
>
> **Current canonical tests:** [test-cases.md](test-cases.md)

## Managed checkout must not remain absent

Tests that required service checkout, managed orders, refunds, or settlements to
stay **`HISTORICAL_NOT_ACTIVE`** are **invalid for the managed initial release**.
They apply only when probing **external-artifact-only** surfaces that must not
substitute for managed funding.

## Historical test families (reference)

| Family | Historical focus | Managed replacement tests |
|---|---|---|
| `SV-TC-SCHED-*` | External payment schedule | `SV-MGT-TC-001`–`008` checkout/payment |
| `SV-TC-LINK-*` | External payment links | Managed payment attempt + link non-authority |
| `SV-TC-ENG-004` | `participant_reported_complete` | `SV-MGT-TC-010`–`015` delivery/accept |
| `SV-TC-HIST-001` | Managed routes absent | Inverted — managed routes specified; external must not bypass |
| Pricing-mode external-only | Off-platform terms | Package/custom-offer snapshots at checkout |

Granular historical test rows are retained in repository history before D0.1 for audit traceability.

## External-artifact probes (still valid)

When external deal workspaces or supplemental inquiry flows exist:

- External schedule entries must not create JNBK receivables or mark `paid`.
- External links must not auto-redirect or confirm payment.
- External artifacts must not bypass managed checkout for published managed Gigs.

See [pages-actions-matrix-external-artifacts.md](pages-actions-matrix-external-artifacts.md).
