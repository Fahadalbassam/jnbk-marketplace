---
title: "JNBK Services Feature Architecture vNext Research"
status: "PROPOSAL — VNEXT — INERT — NOT RUNTIME — NOT PUBLISHED — NOT MOBILE-ACTIVE"
owner: "Product / Services / Architecture / Trust and Safety / Operations"
last_reviewed: "2026-08-02"
---

# JNBK Services feature architecture vNext

> **PROPOSAL · VNEXT · INERT · NOT RUNTIME · NOT PUBLISHED · NOT MOBILE-ACTIVE**

This research proposal changes no runtime, database, API, canonical taxonomy,
provider integration, UI, or mobile contract.

## Product boundary

Services remains `TRUST_DISCOVERY_EXTERNAL_ENGAGEMENTS`. JNBK may support
discovery, provider evidence, public Gigs, inquiries, briefs, proposals, custom
offers, participant-authored engagement terms, collaboration checkpoints,
deliverables, revisions, calls, reports, and policy-eligible reviews. Initially,
clients and providers arrange payment and performance outside JNBK.

The words `funded`, `captured`, `paid`, `released`, `escrow`, `payout`, `refund`,
and `verified complete` are not active Services truth. A milestone is a
collaboration checkpoint, not a funded milestone. A price is a participant
reference, not an amount payable to JNBK.

## Current and historical evidence

| Capability | Current state and evidence | Legacy evidence | Security state | Reuse and recommendation |
|---|---|---|---|---|
| Gig, packages, extras, publication lifecycle | `IMPLEMENTED` only as the persistence-free domain in `lib/domain/services/gigs/` and `lib/contracts/service-gig-commands.ts`; browse/detail remains fixture-gated | Legacy gig routes and wizards in `JNBKsa` | Strong pure validation boundary; no actor authorization, persistence, upload, or route | `KEEP` T2B1 domain; add persistence only through separately authorized T2B2+ |
| Provider profile, skills, portfolio, readiness | Generic profile repository plus public development fixtures; provider authority is `MISSING` | Provider dashboards/profile/portfolio routes | No provider capability evaluator, evidence vault, or public/private DTO authority | Refine presentation; `REBUILD` provider backend |
| Inquiry, brief, proposal, custom offer | `DOCUMENTED/MISSING`; contracts in `docs/03-features/services/inquiries-briefs-proposals.md` | Legacy briefs/proposals/inbox | No participant membership, version, expiry, or attribution enforcement | `REBUILD` from current contracts, not legacy authority |
| Workspace, requirements, checkpoints, deliverables, revisions | `DOCUMENTED/MISSING`; collection names are not repositories | Legacy service orders/workrooms | No participant visibility, upload governance, or statement attribution | Refine presentation; `REBUILD` external workspace |
| Consultations, availability, Zoom | `DOCUMENTED/MISSING`; no booking, calendar, meeting, token, or webhook runtime | Legacy consultation and Zoom routes | No double-booking prevention, provider credential isolation, consent, or recovery | `DEFER` paid lane; `REBUILD` only after gates |
| Hourly, fixed, retainer, subscription | Documented pricing references; no managed money | Legacy service-order funding and subscription assumptions | No time/payment/completion authority | Keep as external engagement terms; reject managed money reuse |
| Reviews, disputes, refunds | Policy documents or manifest names only | Legacy review/report/refund surfaces | No eligibility evaluator, case operations, or external-money authority | `REBUILD` reviews/reports; reject peer refund execution |

The current candidate taxonomy has ten roots, 68 selectable leaves, and 700
records called skills. Those records already mix 478 topics, 133 tools, 41
platforms, 28 frameworks, 19 programming languages, and one runtime. vNext must
separate these ontology layers rather than turning tools into browse categories.

## Aggregate model

| Aggregate | Owns | Truth boundary |
|---|---|---|
| Gig | provider, immutable taxonomy/schema release, content, package/extras, publication lifecycle | T2B1 pure domain is the foundation; no persistence is implied here |
| Provider capability | scoped provider grant, readiness, evidence requirements, restrictions | Separate from generic account identity and from public trust labels |
| Provider evidence | type, issuer, scope, status, issue/expiry, registry check, private document reference | Public DTO exposes derived label only; never raw credential data |
| Availability | provider time zone, bounded windows, capacity, blackout, version | Self-declared unless separately verified; existing engagements survive closure |
| Inquiry | client/provider thread, question, bounded context, lifecycle | Does not create commercial terms |
| Brief | client-authored need, visibility/invitation policy, requirements, expiry | Private by default; no payment or provider selection truth |
| Proposal/custom offer | immutable authored terms, snapshot, expiry, revisions, decision | Acceptance creates external engagement terms only |
| Consultation booking | type, provider, client, slot, requirements, lifecycle, meeting reference | Free and paid variants have different gates |
| External engagement | participants, accepted terms snapshot, collaboration state, statements | JNBK does not verify external money, delivery, or completion |
| Checkpoint/deliverable/revision | participant-authored request, submission, response, evidence, version | Independent of payment truth |
| Time report | provider-authored interval, client response, cap, dispute state | Never described as verified hours |
| Report/review | policy eligibility, content, moderation, appeal and audit | Review label states evidence source and limits |

## Gig packages and extras

The existing maximum of three packages and 20 extras is a safe candidate bound.
Each package snapshot includes name, scope/features, delivery estimate, revision
allowance, price reference in integer minor units, category/schema release,
and explicit exclusions. Extras are optional, compatible, bounded increments to
scope, quantity, delivery, or price reference. An extra cannot silently replace
a package invariant or add a prohibited/regulatory service.

Package comparison is presentation over the immutable Gig revision. A later
custom offer may reference the Gig but must snapshot its own complete terms;
it cannot depend on mutable listing text.

## Brief, proposal, and custom-offer lifecycle

```text
brief draft -> published -> invited/receiving -> closed | expired | withdrawn
proposal draft -> submitted -> revised/countered -> accepted
                              -> declined | withdrawn | expired | superseded
custom offer draft -> submitted -> revised/countered -> accepted
                                  -> declined | withdrawn | expired | superseded
accepted -> exactly one external engagement snapshot
```

Every mutation derives actor and resource access on the server, requires
expected version and a stable idempotency key, writes immutable revision/audit
and an outbox event, and returns an actor-safe projection. Acceptance never
creates checkout, an order, funded milestone, recurring charge, payout, or
refund. Terms materially changed after acceptance require a new revision and
both-side acknowledgement.

## Engagement models

| Model | Proposed JNBK representation | Explicit non-truth |
|---|---|---|
| Package | Pre-scoped Gig package plus selected extras | Purchase or payment |
| Fixed | Total external price reference and scope | Funded contract |
| Fixed unit | Unit, quantity/cap, rate reference, reconciliation statements | Metered billing |
| Hourly | Rate reference, weekly cap, participant time reports, pause/end | Verified time or automatic charge |
| Milestone | Ordered collaboration checkpoints, deliverables, revisions, participant decisions | Funding, release, escrow |
| Consultation | Free lead qualification or separately gated paid booking | Project acceptance or verified outcome |
| Retainer | Recurring availability/scope terms, period and notice | Subscription billing |
| Subscription | Repeating external scope cycles and independent participant statements | Automatic renewal/collection |

The API and UI must use `participant-reported`, `reference`, `acknowledged`, and
`not verified by JNBK` where confusion is possible.

## Free consultation

```text
request -> offered-slot -> booked -> started -> ended
request | offered-slot | booked -> cancelled | expired
booked -> rescheduled
ended -> optional custom-offer draft
```

- Purpose is bounded lead qualification, not unpaid delivery of the full Gig.
- Duration, booking horizon, notice, reschedule count, provider capacity, and
  client/provider anti-spam quotas are policy-controlled.
- Availability is server-authoritative and versioned; booking uses a CAS slot
  hold to prevent double booking.
- There is no payment, refund, or no-show charge.
- Meeting links are participant-minimal and issued near the session.
- Conversion to a project creates a separate custom offer; the call never
  silently changes engagement state.

## Paid consultation

```text
draft -> published -> slot-held -> payment-pending -> booked
booked -> started -> ended -> summary-submitted -> closed
slot-held | payment-pending | booked -> cancelled | expired | rescheduled
booked -> no-show-reported -> reviewed/resolved
```

This model is `DEFER` until JNBK has an approved Services payment product,
backend money truth, cancellation/refund rules, meeting operations, tax and
invoice decisions, dispute operations, and public claims. The state names are a
future architecture map, not current capabilities. Browser or mobile payment
return remains UX-only. Meeting attendance is evidence, not proof of advice
quality or conversion to a project.

## Availability, portfolios, evidence, and reviews

- Availability has time zone, validity range, booking notice, capacity, and
  blackout windows. Mark it provider-declared. Turning off availability blocks
  new work but does not erase existing commitments.
- Portfolio items record ownership/permission, provenance (`self-authored`,
  `client-authorized`, or `interaction-linked`), media rights, disclosure,
  moderation, and withdrawal. Public display never implies JNBK verified the
  work unless a precise evidence label says so.
- Skills, tools, platforms, languages, specializations, industries, and
  credentials are distinct registries. Provider selection records proficiency
  and evidence separately from the vocabulary item.
- Reviews require a versioned eligibility grant based on an approved JNBK
  interaction. External completion is participant-attributed. Public metrics
  disclose window, denominator, exclusions, and method and cannot reproduce a
  competitor's proprietary score.

## Checkpoints, deliverables, revisions, and time reports

```text
checkpoint proposed -> acknowledged -> in-progress -> submitted
submitted -> approved | revision-requested | disputed | cancelled
revision-requested -> in-progress
```

The active vocabulary must not include `funded` or `released`. A deliverable
contains immutable author/time/version, governed files, declared scope, and a
participant statement. Approval means the client acknowledged the submission;
it is not JNBK-verified quality, external payment, or waiver of legal rights.

Time reports use provider-authored intervals, bounded weekly caps, overlap
checks, client response, dispute, and immutable edits. JNBK may show arithmetic
over participant references but does not claim external charge or settlement.

## Security, media, and regulated-service controls

Every action evaluates exact principal, account state, capability grant,
provider readiness, participant membership, category/release, compliance gate,
delivery mode, engagement model, lifecycle state, expected version, idempotency,
risk/rate policy, and audit/outbox obligations.

Provider evidence requires a private vault and status machine:

```text
self-asserted -> submitted -> verified | rejected
verified -> expired | revoked | superseded
```

Raw licenses, identity documents, health data, precise location, private
messages, payment links, and moderation evidence never enter public DTOs,
notifications, analytics, or search. Uploads require quarantine, type/size
allowlists, malware scanning, derivative generation, signed delivery,
retention, legal hold, and purpose-scoped access. Zoom or another meeting
provider requires server-held credentials, webhook verification, consent,
recording policy, deletion/revocation, and provider-error recovery.

Regulated claims are default-deny by category, delivery mode, engagement model,
geography, provider/facility evidence, and license scope. The detailed Saudi
gate matrix is in
[regulated services launch gates](jnbk-regulated-services-launch-gates.md).

## Mobile and API compatibility

The current mobile fixture remains unchanged and vNext is not mobile-active.
Future mobile/web clients consume the same versioned APIs and actor-safe action
descriptors. They must use stable keys rather than labels, refetch on resume,
honor authoritative server time, handle version conflicts, avoid offline
mutation replay for acceptance/booking, and never call payment or meeting
providers directly.

## Official marketplace source register

Every row records `SOURCE`, `SOURCE_TYPE`, `ACCESS_DATE`, `OBSERVED_PATTERN`,
`JNBK_RELEVANCE`, and `DO_NOT_COPY_NOTE`. Access date is 2026-08-02.

| Source | Source type | Observed pattern | JNBK relevance | Do-not-copy note |
|---|---|---|---|---|
| [Fiverr packages](https://help.fiverr.com/hc/en-us/articles/360010559138-What-are-packages) | Official first-party help | Tiered bundles combine scope, revisions, price, and delivery; extras are optional | Validates JNBK's bounded package-plus-extras model | Do not copy tier wording, fields, limits, or UI |
| [Fiverr custom offers](https://help.fiverr.com/hc/en-us/articles/360010559198-Creating-and-managing-custom-offers) | Official first-party help | Personalized offers can expire/withdraw and vary by engagement form | Supports immutable offer revisions and explicit lifecycle | Do not copy eligibility, time limits, money behavior, or UI |
| [Fiverr briefs](https://help.fiverr.com/hc/en-us/articles/4415601609361-Post-a-project-brief-get-tailored-offers-for-your-project) | Official first-party help | Structured briefs and tailored offers are distinct artifacts | Supports separate brief, invitation, and proposal privacy | Do not copy AI matching, limits, language, or scoring |
| [Fiverr paid consultations](https://help.fiverr.com/hc/en-us/articles/29455100328081-Paid-video-consultations) | Official first-party help | Eligible providers expose fixed-duration paid slots, calls, summaries, cancellation, and review | Identifies the contracts a future paid lane needs | Do not copy eligibility, provider, payment, or cancellation rules |
| [Fiverr availability](https://help.fiverr.com/hc/en-us/articles/360015529197-Setting-Your-Availability) | Official first-party help | Future unavailability changes new-work discovery while existing work remains | Supports versioned availability distinct from commitments | Do not copy ranking behavior or time rules |
| [Upwork Project Catalog](https://support.upwork.com/hc/en-us/articles/10408677826963-What-is-Project-Catalog-on-Upwork) and [project creation](https://support.upwork.com/hc/en-us/articles/360057397533-How-to-create-a-project-in-Project-Catalog) | Official first-party help | Pre-scoped services carry tiers, add-ons, requirements, revisions, and capacity | Supports Gig/schema/facet applicability | Do not copy purchase/workroom behavior or limits |
| [Upwork proposals](https://support.upwork.com/hc/en-us/articles/211062998-How-to-submit-a-proposal-on-Upwork) | Official first-party help | Proposals include terms, duration, samples, and credentials | Supports complete versioned proposal snapshots | Do not copy Connects, ranking, or eligibility rules |
| [Upwork consultations](https://support.upwork.com/hc/en-us/articles/4411762251411-How-to-purchase-and-manage-a-consultation-on-Upwork) | Official first-party help | Booking, prerequisites, reschedule/cancel/no-show, follow-up, and project conversion are distinct | Supports separate booking, attendance, deliverable, and conversion states | Do not copy payment protection, refunds, or provider mechanics |
| [Upwork fixed versus hourly](https://support.upwork.com/hc/en-us/articles/17931377993107--Decide-between-hourly-and-fixed-price-contract), [milestones](https://support.upwork.com/hc/en-us/articles/211068218-How-to-use-milestones-in-fixed-price-jobs), and [recurring weekly payments](https://support.upwork.com/hc/en-us/articles/45819532067219-How-to-set-up-a-recurring-weekly-payment-for-your-freelancer) | Official first-party help | Hourly caps, fixed checkpoints, and recurring arrangements have different operational contracts | Supports engagement-model facets while preserving JNBK's external-money boundary | Do not copy escrow, billing, protection, timing, or dispute rules |
| [Upwork profile guidance](https://support.upwork.com/hc/en-us/articles/360016144974-How-to-enhance-your-freelancer-profile) and [availability badge](https://support.upwork.com/hc/en-us/articles/17935107001107--About-the-Availability-Badge) | Official first-party help | Portfolio, skills, languages, credentials, availability, and metrics are distinct signals | Supports typed evidence and plainly scoped metrics | Do not copy paid badges, scoring, ranking, or trust language |

## Proposed implementation sequence

1. Preserve and integrate the T2B1 pure Gig domain through the separately
   authorized persistence milestone.
2. Establish provider capability/evidence and immutable taxonomy release gates.
3. Build inquiries, briefs, proposals, custom offers, and messaging.
4. Build external engagement workspaces, checkpoints, deliverables, revisions,
   time reports, reports, and policy-eligible reviews.
5. Add free consultation only after availability, anti-spam, safety, and meeting
   operations are proven.
6. Keep paid consultation and all managed Services money deferred until a new
   product contract explicitly authorizes them.

No step in this document is release authorization.
