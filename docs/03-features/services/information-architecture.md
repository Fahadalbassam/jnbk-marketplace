---
title: "Services Information Architecture"
status: "MANAGED COMMERCE — CURRENT TARGET; 286F020B PRE-PUBLICATION"
owner: "Services / UX"
last_reviewed: "2026-08-21"
---

# Services information architecture

The Product Contract and ADR-0005 supersede this document's prior
external-only product model. Initial Services are `MANAGED_JNBK_COMMERCE`. At
`286f020b`, provider onboarding and private governed Gig authoring are
implemented; publication, managed checkout/payment and managed engagement are
owner-approved but unimplemented.

```text
Services
├─ Discover
│  ├─ landing, search/results, skills/categories, service detail
│  ├─ provider discovery, profile, portfolio
│  └─ saved services/providers and trust/safety guidance
├─ Buy and engage
│  ├─ package/fixed selection or accepted custom offer
│  ├─ managed checkout and server-confirmed payment
│  ├─ managed engagement, requirements, delivery, revisions, and acceptance
│  ├─ disputes, manual refunds, and settlement-status projections
│  └─ messages, calls, reports, blocks, moderation, and eligible reviews
├─ Provide
│  ├─ onboarding/readiness, profile, skills, portfolio, availability
│  ├─ gig drafts and create/edit/publish/pause/archive
│  ├─ offers, messages, engagements, delivery, revisions, and calls
│  └─ governed listing, engagement, and settlement-status projections
└─ Operate safely
   ├─ provider readiness and gig/brief/content moderation
   ├─ reports, blocks, managed-engagement safety, and evidence access
   ├─ Zoom diagnostics, provider risk, and taxonomy
   └─ reviews only under the approved eligibility policy
```

Candidate public routes are `/services`, `/services/search`, `/services/skills/[slug]`, `/services/[serviceId]`, `/providers`, `/providers/[handle]`, `/providers/[handle]/portfolio`, and `/services/trust-safety`.

Authenticated client/provider work is under `/dashboard/services`; shared conversation, call, and engagement detail may use stable resource routes. Admin exists only under the dedicated, host-gated `/admin/services` family. Query and deep-link state is validated and never carries authorization truth.

The managed portions of this target architecture do not exist at `286f020b` and
must not be represented by fake routes or actions. Payment truth comes from
NeoLeap/Al Rajhi server confirmation, inquiry, webhook and reconciliation;
browser return is UX only. There is no user wallet or escrow claim. Captured
provider proceeds remain an internal pending liability until eligibility and an
audited manual transfer. Historical external-engagement presentation is
supplemental only and cannot replace managed checkout or engagement truth.
