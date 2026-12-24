---
title: "Testing Strategy"
status: "SUPERSEDED - SEE docs/08-quality/testing-strategy.md"
owner: "Engineering / QA"
applies_to: "shared"
canonical: false
last_reviewed: "2026-07-24"
---

# Testing strategy

> This earlier planning note is retained for history. The canonical G3 testing
> contract is [JNBK v2 Testing Strategy](../08-quality/testing-strategy.md), and
> the executable slice matrix is the
> [First Vertical Slice Test Plan](../08-quality/first-slice-test-plan.md).

## Evidence levels

All task completion must name one or more evidence levels:

```text
code inspected
local automated tests
local browser/device test
staging test
VM/runtime test
provider sandbox proof
production proof
```

Never report “verified” without naming the level.

## Test layers (planned)

| Layer | Scope |
|---|---|
| Unit | pure domain rules, DTO mappers, authorization helpers |
| Integration | repositories, auth/session, webhooks with mocks |
| API contract | request/response schemas, error codes, auth failures |
| Browser E2E | critical user journeys on web |
| Adversarial security | IDOR, auth bypass, admin boundary, chat room abuse, external-link phishing/PII abuse, legacy peer payment/shipping fail-closed gates, JNBK-owned payment gates, and upload governance |
| Provider sandbox | NeoLeap / Al Rajhi for an approved JNBK-owned product, plus Cloudmersive and Auth0 test tenants — only when explicitly authorized; SmartShip peer fulfillment is historical and inactive |

## Current documentation-gate state

No application test harness exists on `v2/main` yet. This document defines the planned strategy only.

## Reuse testing rule

When UI or behavior is reused from legacy under `REUSE_PRESENTATION_REVIEW_BACKEND`, tests must cover:

- preserved interaction expectations;
- new v2 authorization and DTO wiring;
- regression cases for known legacy security gaps.

## CI expectation (future)

After foundation approval:

- lint
- typecheck
- unit tests
- selective E2E for approved vertical slice

No CI is initialized by the current G1–G2.5 documentation pass.
