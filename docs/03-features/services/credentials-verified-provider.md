---
title: "Credentials and JNBK Verified Provider"
status: "OWNER-APPROVED — 2026-08-04"
owner: "Services / Trust and Safety"
applies_to: "web, mobile, server, admin"
canonical: true
last_reviewed: "2026-08-04"
---

# Credentials and JNBK Verified Provider

## Ordinary profile certifications

Ordinary profile certifications are **self-declared**.

Public status label: **`PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK`**

JNBK does **not** certify professional skill, competence, licensing, treatment quality, or regulatory eligibility by default.

Do not represent unreviewed professional certificates as JNBK verified.

`ENABLED_SELF_DECLARED` taxonomy categories may display provider-submitted credentials with an explicit not-verified-by-JNBK statement.

## Paid badge: JNBK Verified Provider

| Field | Value |
|---|---|
| Price | SAR 20 |
| Payment timing | After admin approval only |
| Payment guarantees approval | **Never** |

### Flow

```text
application
→ private evidence upload
→ admin reviews exact qualifying evidence
→ approval
→ provider pays JNBK-owned verification fee
→ badge activation
→ renewal reminders
→ expired/revoked when evidence expires or is invalidated
```

### Badge validity

Earliest reviewed-document expiry, **maximum one year**.

### Badge copy

Must identify **only what JNBK actually reviewed**, e.g.:

- `Credential verified`
- `Professional license verified`

Must **not** imply skill, service quality, payment protection, or guaranteed performance.

Mandatory regulated-category evidence **cannot** be bypassed by badge payment.

## Entitlements when active

- 5 active Gigs (vs 2 standard)
- 4 private drafts (vs 1)
- 5 public portfolio items (vs 1)

## Admin operations

Review decisions require scoped role, safe evidence view, reason, current state, audit, and appeal/recovery path.

Badge evidence is purpose-limited and not publicly exposed.

## Supersedes

Prior open `OD-013` candidate tiers are partially resolved by this badge definition. Seller verification tiers (`OD-014`) remain open for Shop.
