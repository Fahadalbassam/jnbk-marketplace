---
title: "Services Overview"
status: "MANAGED COMMERCE — 2026-08-04"
owner: "Product / Services"
applies_to: "web, mobile, server, admin"
canonical: true
last_reviewed: "2026-08-25"
---

# Services overview

The owner-approved Services model is **`MANAGED_JNBK_COMMERCE`** for the initial
release: fixed pricing, 1–3 packages with extras, and custom offers.

Fixed-unit pricing is not initial-enabled. Existing policy/schema support is not
feature enablement; the mode remains lane-stopped until a governed `unitKey`
catalogue and explicit commercial enablement exist.

Prior **`TRUST_DISCOVERY_EXTERNAL_ENGAGEMENTS`** payment statements are **superseded** for managed engagements. Historical external-engagement documentation remains as superseded reference only.

The approved target product provides:

- service and provider discovery;
- provider onboarding with automatic activation (`OD-042`: phone verification gates publication, not activation);
- automatic Gig creation, publication, and edits after server validation;
- managed client checkout and NeoLeap/Al Rajhi payment (capture at checkout);
- delivery, revision, acceptance, and dispute workflow;
- manual refund cases and manual provider settlement;
- notifications, admin recovery, support, reactive enforcement, and audit.

Milestones, hourly billing, retainers, subscriptions, recurring charges, and paid consultations remain **separately phased** but use JNBK payment truth when enabled.

Milestone-like scope or checkpoint metadata, if introduced before a separately
approved commercial milestone phase, is non-financial and must not imply
escrow, funded milestones, or milestone-payment release.

## Current implementation boundary — `7c1d0252`

As of commit `7c1d02526995f068a45ff56222e45b37ea32202f`
(`feat(providers): add service provider profile editor`),
committed and pushed to `origin/v2/main`, the implemented Dashboard/Services
workspace includes provider-onboarding foundation (automatic activation,
Agreement authority), permanent active Provider profile read/edit authority,
Service Provider profile editor (EN/AR/phone browser proof), My Services, private
Gig creation/resume/editing, governed category, fixed/package pricing, package
features, add-ons and description authoring, and the responsive management
foundation.

It does not yet implement governed media, publication, managed checkout/payment,
or the managed engagement lifecycle. Settlement beneficiary publication gate,
shared financial core, and provider integrations remain unimplemented.
Payment truth must come from server confirmation, inquiry, webhook or
reconciliation; a browser return is UX only. There is no user wallet or escrow
claim, and captured provider proceeds remain an internal pending liability until
eligibility and audited manual settlement.

## Governed Service fulfillment modes (V1)

V1 target enum (`OD-045`): **`DIGITAL`**, **`REMOTE_SESSION`**, **`ONSITE`**,
**`PHYSICAL_SHIPMENT`**, **`HYBRID`**.

Physical logistics for `PHYSICAL_SHIPMENT` and `HYBRID` use an optional
`PhysicalFulfillment` aggregate/binding — not Shop parcel state copied into
every ServiceEngagement. OTO integrates after shared financial core for these
modes only (`OD-044`).

## Locked provider publication order

1. `P1` — production-grade Authentica phone send/verify runtime (**publication gate**).
2. `P2` — versioned Provider Agreement acceptance.
3. `P3` — governed Service upload/media binding after `PR-UPLOAD` review.
4. `P4` — Service publication commands/routes and authoritative preflight.
5. `P5` — real browser E2E: provider onboarding → first Gig → phone/agreement/
   media gates → explicit publication.

Phone verification gates publication (`service.publish`), not provider activation
(`OD-042`). See services-v2-closeout-tracker.

After P5, managed Services checkout/payment/engagement continues in separately
approved phases. Shop remains managed commerce and is paused by writer order,
not rejected.

## Managed engagement flow

```text
discover provider or Gig
→ select package or accept custom offer
→ client checkout and payment attempt
→ backend-confirmed captured
→ provider delivery event (immutable record)
→ client accept / request revision / open dispute (72 hours)
→ reminder 24 hours before auto-accept
→ auto-accept if no response
→ eligibility + holds satisfied
→ READY_TO_TRANSFER → operator records manual settlement
```

See [managed service engagement lifecycle](managed-service-engagement-lifecycle.md).

## What JNBK does not provide

- user wallet or stored-value balance;
- escrow or funds held until delivery at the gateway;
- automatic provider payout (manual settlement cases only);
- guarantee of provider quality or delivery outcome;
- VAT tax invoices before registration.

## Provider onboarding and limits

Phone verification (Authentica) gates **publication** (`service.publish`), not
provider activation (`OD-042`). Onboarding completes automatically after server
readiness — no ordinary manual approval.

Standard limits: 2 active Gigs, 1 private draft, 1 public portfolio item, 5 work-experience, 5 education, 5 credential entries, 20 skills, 10 languages.

[JNBK Verified Provider](credentials-verified-provider.md): 5 active Gigs, 4 private drafts, 5 portfolio items.

## Discovery and browse

Development browse surfaces remain fixture-backed until public DTO routes ship. Production renders no fixture records.

Service cards must not expose external-payment or off-platform checkout for managed Gigs when managed checkout is active.

## Reuse posture

Legacy Services browse/detail, provider/profile/portfolio, brief and gig wizards, proposal/inbox UI, and dashboard tables are `REUSE_PRESENTATION_REVIEW_BACKEND`. Remove external-payment-only assumptions for managed engagements.

The business boundary is in the Product Contract.

## Superseded documentation

- [external payment schedule](../shared/external-payment-schedule.md) — superseded for managed Service funding
- [inquiries, briefs, proposals](inquiries-briefs-proposals.md) — external workspace portions superseded for primary managed path; may remain for phased inquiry flows
