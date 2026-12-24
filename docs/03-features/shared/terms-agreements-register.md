---
title: "Terms and Agreements Register"
status: "OWNER-APPROVED STRUCTURE — CONSUMER PROSE DEFERRED"
owner: "Product / Legal"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-04"
---

# Terms and agreements register

Version and hash every accepted document. Final consumer legal prose is deferred to PR-TERMS-CONSUMER.

## Required versioned agreements

| Document key | Scope |
|---|---|
| Platform Terms | All users |
| Privacy Notice | All users |
| Buyer Terms | Shop buyers |
| Seller Agreement | Shop sellers |
| Provider Agreement | Service providers |
| Shop shipping/return/refund policy | Managed Shop |
| Service delivery/revision/acceptance/dispute policy | Managed Services |
| Settlement Agreement | Sellers and providers receiving settlement |
| Credential consent and declaration | Provider credential submissions |
| Category-specific declarations | Regulated or `ENABLED_SELF_DECLARED` categories |
| On-site service safety/location terms | Where applicable |

## Acceptance evidence

Each acceptance record includes:

- `principalId`
- `documentKey`
- `documentVersion`
- `documentHash`
- `locale`
- `flow`
- `acceptedAt`
- `requestId`

A checkbox is evidence of agreement; it does not eliminate JNBK's operational responsibilities for platform functions JNBK controls.

## Responsibility allocation (document exactly)

Do not use blanket claims that JNBK has no responsibility.

| Role | Responsibilities |
|---|---|
| Seller | Accurate listing, lawful product, packaging, origin, timely handover to carrier |
| Buyer | Accurate destination, availability, timely return action |
| Carrier | Physical transport |
| JNBK (Shop) | Payment, OTO arrangement, state visibility, support, refund cases, settlement, records, audit |
| Provider | Truthful scope, lawful service, quality, delivery submission |
| Client | Accurate requirements, cooperation, timely accept/revision/dispute response |
| JNBK (Services) | Managed payment, engagement workflow, dispute record, refund and settlement operations |

JNBK does not guarantee carrier times or provider quality, but remains responsible for platform operations it controls.

## IBAN declarations

IBAN entry includes ownership/authorization declaration, accuracy confirmation, change notification, and settlement/refund consequences.

## Release gate

Public release of legal surfaces requires Saudi legal review. Track as production confirmation, not D0 blocker.
