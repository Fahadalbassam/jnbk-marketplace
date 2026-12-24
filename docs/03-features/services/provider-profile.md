---
title: "Provider Profile and Portfolio"
status: "ACTIVE MODEL — POLICY GATES IDENTIFIED"
owner: "Services / UX / Trust and Safety"
last_reviewed: "2026-08-05"
---

# Provider profile and portfolio

The public profile DTO contains handle/name, safe avatar, summary, approved skills/categories, languages, general location/time zone where policy permits, availability summary, public gigs, governed portfolio items, review summary when eligible, and accurately scoped readiness badges.

The private/editor DTO may include drafts, contact/verification status, moderation feedback, upload states, availability detail, and readiness checklist. It excludes raw identity evidence, internal risk scores, role grants, and provider secrets.

Portfolio supports governed image/document/video/link records with title, description, role, date/range, skills, and visibility. External link ingestion follows URL, SSRF, phishing, and contact policy; uploads remain private/quarantined until clean and allowed.

**Implementation note (2026-08-05):** Pure provider profile, readiness, capability,
and public/private projection foundations live under `lib/domain/providers/**`,
`lib/db/repositories/provider-profile*.ts`, and `lib/contracts/providers/**`.
Public identity is `publicHandle` only — internal Mongo `_id`, `providerProfileId`,
and owner user IDs are never exposed in the public DTO. Ordinary credentials
project `PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK`. JNBK Verified Provider uses
the separate owner-approved badge contract. Routes and UI remain deferred.

Public contact information is blocked pending `OD-016`. User-generated text uses safe rendering and `dir="auto"`. Profile/gig edits use owner, state/version, rate, strict allowlist, audit for public-impacting changes, and moderation re-review where material.

Readiness, verification, ratings, response time, portfolio, and review labels must describe only what JNBK actually checked. They never imply payment protection, escrow, work quality, delivery verification, licensing, or guaranteed completion.
