---
title: "Provider Onboarding"
status: "OWNER-APPROVED — 2026-08-04"
owner: "Services / Trust and Safety"
applies_to: "web, mobile, server, admin"
canonical: true
last_reviewed: "2026-08-23"
---

# Provider onboarding

Phone verification (Authentica) is **not** part of provider onboarding or activation.
It is an **account-wide publication prerequisite** for `service.publish` and future
Shop listing publish.

Onboarding completes **automatically** after mandatory requirements pass and the
current Provider Agreement is accepted. The server transitions the provider profile
from `draft` to `active` without a manual activation step:

- required profile fields (provider type, category, service type, delivery mode,
  location when on-site/hybrid, public title/summary, skills, languages,
  availability, first private Gig draft);
- current agreement acceptance;

`service.publish` remains separate and requires an **active** profile, current
agreement acceptance, verified account phone, and current readiness
(`publishEligible`).

## Provider Agreement authority

Provider Agreement acceptance is a versioned authority, not a mutable profile
flag. The server resolves the current owner-approved version and binds
immutable acceptance evidence to the authenticated owner, provider candidate,
agreement key, version, and canonical content hash. A later current version
requires a new acceptance; prior evidence is retained as history and never
silently carried forward. The legal content itself remains owner-controlled;
this contract does not authorise or invent Provider Agreement terms.

If no canonical owner-approved version is available, readiness fails closed and
the provider cannot be treated as agreement-ready. Agreement acceptance is
separate from profile activation and `service.publish`.

**P2C UI shell (2026-08-23):** the onboarding journey includes a technical
Provider Agreement surface wired to the P2A routes. In development,
Provider Agreement v1 is registered, current, and can be accepted for the
test owner. Agreement evidence remains an independent legal authority; during
the initial final onboarding command the server atomically consumes accepted
current Agreement plus readiness truth to activate. Future active-provider
reacceptance does not reactivate or reopen onboarding.

**Automatic activation (P2D1):** no ordinary manual onboarding approval.

## Canonical onboarding steps

1. Introduction and provider rules
2. Individual/business declaration
3. Category and service type (from available taxonomy states; a service type is
   required only for categories whose published Gig schema requires one)
4. Delivery mode and location/service area
5. Public title and summary
6. Skills and languages
7. Work experience *(optional)*
8. Education *(optional)*
9. Certifications/licenses *(optional; self-declared unless regulated category requires more)*
10. Portfolio *(optional)*
11. Availability
12. First private Gig draft
13. Versioned terms and declarations (Provider Agreement)

Phone verification happens outside onboarding (account security/settings) and gates
publication only.

Reuse mature JNBKsa presentation concepts surgically (`ProviderOnboardingWizard`, dashboard profile, portfolio). Do not copy monolithic implementation or duplicate onboarding state machines.

## Publication model

- **Gig creation:** automatic
- **Gig publication:** automatic after server validation
- **Gig edits:** automatic after server validation
- **Availability:** editable immediately

No default manual Gig moderation. JNBK retains **reactive enforcement** for prohibited content, fraud, impersonation, abuse, unsafe or unlawful content, policy violations, and valid reports.

## Standard provider limits

| Resource | Limit |
|---|---|
| Active Gigs | 2 |
| Private drafts | 1 (additional) |
| Public portfolio items | 1 |
| Work experience entries | 5 |
| Education entries | 5 |
| Credential entries | 5 |
| Skills | 20 |
| Languages | 10 |

## JNBK Verified Provider limits

See [credentials verified provider](credentials-verified-provider.md): 5 active Gigs, 4 private drafts, 5 portfolio items.

## Server ownership

The server owns step completion and readiness. The client cannot mass-assign provider status, verification, risk, roles, entitlements, or approval.

Sensitive evidence is private and separate from public badges/copy.

## Draft profile writes (server)

After `POST /api/v1/providers/onboarding/start`, a draft owner may update
sections through finite PUT routes. All routes require `expectedVersion`
compare-and-set, an active `services.provider` grant, an owned draft profile
with `publicVisibility=false`, and an available provider restriction record.

| Route | Mutates |
| --- | --- |
| `PUT /api/v1/providers/onboarding/work-focus` | provider type, categories, delivery mode, service-type scopes |
| `PUT /api/v1/providers/onboarding/professional-profile` | title, summary, skills, languages |
| `PUT /api/v1/providers/onboarding/background` | work experience, education, credentials, text portfolio |
| `PUT /api/v1/providers/onboarding/availability` | availability summary (text only) |

Background sections are optional and never block activation readiness.
Credentials entered through background are self-submitted profile content and are
not verified by JNBK. Portfolio writes are text metadata only — no file upload.

The `category_service_type` readiness step is **category-aware**. It is
satisfied when at least one category is selected and every selected category
whose published Gig schema sets `serviceType.required = true` carries exactly
one valid service-type scope. A provider working only in optional-service-type
categories completes the step with no scopes at all; before this change the
blanket "at least one service type" rule made the step unreachable through the
active API. `GET /api/v1/providers/onboarding` returns the localized
`serviceTypeRequirements` the owner needs to satisfy it.

See provider onboarding core mutations
and provider onboarding secondary mutations.

**Circular-gate prevention:** the first private Gig draft is allowed while
onboarding is incomplete. `services.provider` does not require `service.publish`.
Full Gig publication still requires later release, pricing, retention, upload,
and policy gates outside PR-PROVIDER.

## Public profile sections

About, Services, Portfolio, Work experience, Education, Credentials, Reviews, Skills, Languages, Availability and public service area.

Private identifiers and raw credential documents are never public by default.

## Regulated categories

Regulated categories may require category-specific evidence before publication regardless of ordinary automatic flow.

## Historical note

Prior candidate state `pending_review` as default onboarding gate is superseded by automatic completion model.
