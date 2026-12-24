---
title: "Services Inquiries, Briefs, Pricing Modes, and Proposals"
status: "HISTORICAL_SUPPLEMENTAL — CONVERSION INPUTS ONLY"
owner: "Services / Messaging / Product / Legal / Trust and Safety"
applies_to: "services"
canonical: false
last_reviewed: "2026-08-04"
---

# Services inquiries, briefs, pricing modes, and proposals (supplemental)

> **Canonical managed path:** [pages-actions-matrix.md](pages-actions-matrix.md),
> [managed service engagement lifecycle](managed-service-engagement-lifecycle.md).
>
> This document describes **optional conversion inputs** (inquiry, brief, custom
> proposal) that may precede managed checkout. It is **not** the primary funding
> contract for managed Gigs.

## Managed conversion rules (normative)

When inquiry/brief/proposal flows are enabled as supplemental:

1. **Package selection** on a published Gig creates a **checkout session** directly.
2. **Custom offer acceptance** creates a **checkout session** — never `paid`/`captured`.
3. **External payment schedules and links** are not authoritative for managed engagements.
4. **Backend-confirmed capture** activates the managed engagement.
5. Phased hourly/milestone/retainer modes remain disabled until separately specified.

Primary managed actions: `SV-MGT-ACT-010`–`017` in [pages-actions-matrix.md](pages-actions-matrix.md).

## Historical external specification (below)

The body below retains the pre-managed external-engagement specification for
historical reference and external-artifact scoping. Do not treat normative
external-payment language as current managed truth.

## Shared command invariants

Every create, edit, submit, respond, revise, withdraw, decline, accept, expire, close, report, or block command requires:

- an authenticated internal principal and the named capability;
- ownership or current participant binding, including parent-child binding;
- an eligible current state and expected resource version;
- a strict field allowlist, normalized money/date/time-zone values, and governed files;
- server-time expiry, atomic transition, an action-specific idempotency key, and replay-safe response;
- actor-safe DTOs, participant-minimum notifications, immutable audit, and named multi-key rate limits;
- re-evaluation of block, moderation, risk, provider readiness, and brief/service eligibility; and
- the same API outcome and truth labels on web and mobile.

A conflict returns the current safe state and a stable non-retryable or reconcile-first error. It must not create a second proposal or engagement. Support may explain or moderate platform records but cannot accept terms for a participant or determine that external payment, work, delivery, refund, or completion occurred.

## Inquiries

### Fields and visibility

An inquiry contains `inquiryId`, client, eligible provider and optional service/package snapshot, objective, scope summary, expected output, timing/time zone, location or remote preference, participant-entered budget guidance, pricing-mode interest, requirements summary, governed attachments, conversation binding, expiry, state, version, and audit metadata.

The inquiry is private to its client, addressed provider, purpose-scoped moderators, and the bound conversation. Public pages, analytics, notification previews, and competing providers receive no inquiry text, budget, attachments, contact data, or participant identity beyond their minimum authorized projection.

### Lifecycle and both-side rules

```text
draft
→ sent
→ provider_responded
→ proposal_requested | conversation_only
→ converted_to_proposal | closed

sent/provider_responded/proposal_requested
→ client_withdrawn | provider_declined | expired | reported | blocked
```

| Actor | Available actions | Availability and effect |
|---|---|---|
| client | create/edit draft; send; clarify; withdraw; close; report; block | Drafts are owner-only. Sent content is immutable; clarification is a new attributed event. Withdrawal stops new proposal creation from that inquiry but does not erase messages or change external obligations. |
| provider | respond; request clarification; decline; create proposal; report; block | Only while currently eligible and not blocked/restricted. Decline may use an allowlisted reason and does not expose internal risk or availability detail. |
| system | expire; suppress notifications; preserve evidence | Server time expires unanswered inquiries at the policy window. Expiry is a communication state only. |
| moderator | restrict content/account; preserve or remove platform content; decide appeal | Case scope, reason, evidence, least privilege, audit, and retention policy are mandatory. Moderators cannot author a participant response. |

Sending is idempotent and creates or reuses one authorized conversation. Client withdrawal and provider proposal submission racing against each other produce one server-ordered outcome; an already-created proposal remains separately visible and explicitly attributable. Report or block stops future direct interaction according to safety policy without silently deleting evidence or revealing who reported whom.

## Briefs

### Lifecycle

```text
draft → open ↔ paused
open/paused → closed | expired | reported | restricted
open → proposal_selected
closed/expired → reopened_draft
```

Only the client owner may create, edit, publish, pause, close, or reopen a brief. `reopened_draft` receives a new version and requires republish; it does not revive expired or withdrawn proposals. A brief with submitted proposals may not materially change scope, budget guidance, timing, visibility, or eligibility in place. Material edits create a new brief version, preserve the prior snapshot for existing providers, and notify affected participants.

### Brief contract

A publishable brief defines:

- objective, scope, exclusions, expected outputs, acceptance discussion points, and known dependencies;
- required skills/category, location or remote mode, target dates/time zone, and accessibility/language needs;
- pricing-mode preferences and participant-entered budget range/currency;
- initial requirements and which details are deferred to a private engagement;
- allowed proposal revisions, desired response expiry, cancellation expectations, and optional call preference;
- visibility: `public_discovery`, `eligible_providers`, or `invite_only`;
- governed attachments, contact-information treatment, reporting controls, and version.

`public_discovery` uses a minimized client projection and never exposes direct contact, payment links, documents, precise location, private requirements, or internal trust/risk data. `eligible_providers` and `invite_only` are authorization filters, not secret URLs. Providers cannot see competing proposals, proposal counts that enable inference, or another provider's invite state.

Closing or expiry stops new proposals, preserves already-submitted proposal snapshots according to policy, and sends generic participant-safe notifications. Reopen creates a new draft; it does not reset report, block, moderation, rate-limit, or audit history.

## Approved Services pricing modes

All modes below are **price references supplied by participants**. Currency is an ISO 4217 code allowed by policy; decimal scale and rounding are server-defined. Every UI and exported summary says:

> Calculated from participant-entered terms. Not verified by JNBK.

| Mode | Provider terms | Client selection and scope | Revisions / expected delivery | Requirements / exclusions / cancellation | External payment schedule |
|---|---|---|---|---|---|
| Basic / Standard / Premium package | Provider publishes up to three versioned comparison options with line items, quantity/units, price reference, inclusions, exclusions, support window, and availability | Client selects one option as a proposal input; selection is not purchase or inventory reservation. Provider may customize only through a new proposal version. | Each tier states included revision count or `not_included`, delivery estimate and start dependency | Package lists client inputs, third-party costs, usage rights, expiry, reschedule/cancellation terms | Default one scheduled entry or a disclosed deposit/installment template; no JNBK guarantee |
| Fixed project quote | One total for a bounded statement of work, with line-item explanation and quote validity | Client accepts only the current complete quote version | Explicit included revisions, target start and expected delivery | Required inputs, assumptions, exclusions, change-request rule, withdrawal/cancellation terms | One entry, or deposit plus dated installments whose total reconciles to the quote |
| Hourly-rate reference | Rate, currency, billing unit, minimum increment, cap if any, time-report method, and excluded costs | Client acknowledges a rate/cap reference; no time is purchased through JNBK | Revisions are either included work time or separately scoped; estimates are non-guaranteed participant terms | Start prerequisites, availability window, pause/stop notice, cancellation and cap-change rules | Participant-authored estimated entries; work/time reports never become JNBK-verified hours or amount due |
| Daily-rate reference | Rate, hours/day definition, full/partial-day rule, minimum days, travel/expense treatment, and cap | Client acknowledges estimated days and date window | Revision handling and delivery estimate reference booked participant days, not JNBK reservations | Location, availability, inputs, expenses, cancellation/reschedule notice | One or more date-referenced entries; attendance is participant reported, not JNBK verified |
| Consultation | Duration, channel/location, preparation, reschedule/no-show terms, outputs, and single-session or bundle reference | Client chooses an offered duration/window and proposes a time; JNBK does not confirm payment | Follow-up/revision entitlement and expected notes/output timing are explicit | Pre-call questions, prerequisites, recording consent, reschedule/cancellation terms | One entry per session or bundle; Zoom system state does not confirm performance or payment |
| Retainer | Service period, capacity/reference hours, response expectations, rollover rule, renewal proposal rule, and included outputs | Client acknowledges a fixed term; no JNBK auto-renewal or subscription is created | Per-period revision/support terms and delivery cadence | Request process, unused-capacity treatment, termination notice, exclusions | Recurring participant-authored entries with stable IDs; each period remains separately acknowledgeable |
| Custom proposal | Provider composes line items, quantities/units, discounts, provider-supplied tax, schedule, scope, and assumptions | Client may request revision, accept, reject, or let expire; only provider issues a revised provider proposal | Explicit revision allowance, checkpoints, expected delivery and dependencies | Complete requirements, exclusions, IP/license terms, change and cancellation rules | Any valid schedule shape; links remain private and are governed separately |
| Deposit plus installments | Deposit reference and remaining dated/trigger-referenced installments; deposit does not reserve capacity through JNBK | Client accepts the entire proposal/schedule version, not an isolated "pay" action | Scope/revisions/delivery cannot depend on a JNBK-funded state | External cancellation/refund terms are participant terms only and JNBK does not execute them | Entries use `scheduled` and participant-reported acknowledgement states; never `funded`, `paid`, or `released` |
| Milestone-style external schedule | Each schedule entry references a collaboration checkpoint, amount, due description/date, and evidence expectations | Client accepts the proposal snapshot; checkpoint acknowledgement is separate from payment acknowledgement | Each checkpoint defines output and revision communication without JNBK quality acceptance | Dependencies, exclusions, change/cancellation treatment and dispute path are explicit | Not escrow and not milestone funding; schedule state cannot unlock work, payout, completion, or review automatically |

Pricing modes may be combined only when their terms are not contradictory. For example, a fixed quote may use a deposit/installment schedule, and a retainer may contain consultation sessions. The proposal stores one primary mode plus explicit modifiers. No package, retainer, or schedule creates a JNBK subscription or uses JNBK-owned monetization entitlements.

## Deterministic proposal calculations

Proposals may contain line items with stable ID, description, quantity, unit label, unit amount in integer minor units, and ordering. Calculations use arbitrary-precision decimal arithmetic, the pinned currency metadata version, and one `ROUND_HALF_UP` operation per line to the currency minor unit. The shared calculation contract is:

```text
line_amount = ROUND_HALF_UP_TO_MINOR_UNIT(quantity × unit_amount)
subtotal = sum(line_amount)
discount_total = sum(valid participant-entered discounts)
pre_tax_total = subtotal - discount_total
  + participant_entered_delivery_travel_or_expense
reference_total = pre_tax_total + provider_entered_tax
scheduled_total = sum(non_cancelled, non_waived schedule entry amounts)
deposit_total = sum(current active DEPOSIT entry amounts)
installment_total = sum(current active INSTALLMENT entry amounts)
milestone_reference_total = sum(current active MILESTONE_REFERENCE entry amounts)
acknowledged_amount = sum(current-version mutually_acknowledged entry amounts)
remaining_scheduled_amount = max(scheduled_total - acknowledged_amount, 0)
```

The client and server use the same versioned decimal/rounding specification, while the server result is authoritative for the displayed calculation. Negative quantities, invalid scale, mixed currencies in one total, discount overrun, overflow, duplicate IDs, and schedule mismatch are rejected. Provider-entered tax is displayed with provider attribution; client or other non-provider tax mutation is denied. JNBK does not calculate or certify Saudi tax compliance. A schedule-total mismatch blocks acceptance unless the proposal explicitly labels the difference as an unscheduled participant-entered amount and policy permits it.

## Proposals

### Lifecycle

```text
draft
→ submitted
→ revision_requested
→ revised
→ accepted
→ external engagement workspace

submitted/revised/revision_requested
→ rejected | provider_withdrawn | client_withdrawn_request | expired | reported | blocked
```

`client_withdrawn_request` closes the client's request context; it does not rewrite a still-valid provider proposal unless policy and current state permit the proposal to expire or be withdrawn. A provider owns proposal drafts and revisions. The client may request a revision with structured issues but cannot edit provider terms. Every submission/revision is an immutable numbered snapshot; prior versions remain participant-visible and audit-retained.

### Required proposal snapshot

A proposal contains:

- stable proposal ID, brief/inquiry/service/package references and immutable source snapshots;
- provider and client participant IDs with masked/minimum identity projections;
- primary pricing mode, currency, line items, discounts, participant-entered delivery/expense amounts, provider-entered tax amount, calculated breakdown, and version;
- scope, exclusions, assumptions, expected deliverables, requirements, dependencies, revision allowance, change-request rule, expected start/delivery, time zone, and validity/expiry;
- cancellation, reschedule, external refund, intellectual-property/license, confidentiality, and third-party-cost terms as participant-authored text;
- a versioned external payment schedule; external payment links are omitted from public/competing views and, when enabled, shared only under the [payment-link policy](../shared/external-payment-link-policy.md);
- governed statement-of-work/quotation/other attachment references, moderation state, audit metadata, and the external-arrangement disclaimers.

JNBK-generated previews and exports follow the [reference-document taxonomy](../shared/reference-document-taxonomy.md). Provider-uploaded quotations, invoices, receipts, payment confirmations, or contracts remain participant-supplied documents with explicit issuer; they do not become JNBK-issued documents or proof accepted by JNBK.

### Both-side decision rules

| Action | Actor | Available when | Cancellation, expiry, conflict, and consequence |
|---|---|---|---|
| submit | provider | eligible draft, current source and provider readiness | Atomic and idempotent; starts server-time expiry; private client notification contains no sensitive terms |
| request revision | client | current submitted/revised proposal before expiry | Creates an attributed request; does not alter terms, schedule, or expiry unless a new version says so |
| revise | provider | current revision request or editable submitted proposal | Creates a new immutable version; material amount/schedule/link/recipient changes invalidate prior acknowledgements |
| withdraw | provider | submitted/revised and not accepted | Stops acceptance; preserves history; generic reason notification; no external cancellation/refund assertion |
| reject | client | current submitted/revised and not expired | Final for that version; a later proposal requires an explicit new participant action |
| accept | client | current version, unexpired, unblocked, eligible brief/inquiry | Exactly one accepted outcome and one workspace. Replays return the same result. Acceptance creates no payment, checkout, order, shipment, refund, payout, inventory/capacity reservation, or JNBK protection. |
| report/block | either participant | any policy-eligible state | Safety controls may freeze platform interaction and preserve evidence; they do not adjudicate the external arrangement |
| expire | system | authoritative server time reaches expiry | No late accept; an in-flight accept/expire race is atomically ordered and audited |
| moderate/appeal | scoped operator / affected participant | report, restriction, or policy decision exists | Reason, notice where safe, bounded appeal, least-privilege evidence access, and audit required; operator cannot accept/revise terms |

Acceptance snapshots the agreed proposal and creates or reuses one external engagement using an idempotent compound key. Any incompatible concurrent proposals are transitioned according to the brief policy and receive privacy-minimized notices. The new workspace begins at `proposed` or `acknowledged` according to the [workspace lifecycle](requirements-milestones-deliverables.md); it never begins at `paid`, `funded`, `delivered`, or `completed`.

## Notifications, reports, and parity

- In-app, email, and push notifications name the communication event and safe actor projection, not price, contact details, payment link, requirements, evidence, or report reason in the preview.
- Opening a deep link re-authenticates and re-authorizes the current resource; notification possession grants nothing.
- Rate-limit, expiry, rejection, withdrawal, block, and moderation messages reveal no hidden eligibility, competing proposal, risk, or reporter identity.
- Web and mobile expose the same available-action descriptors from the server. Mobile offline drafts may be local-encrypted per policy, but submission always revalidates current state/version and uses the same action ID.
- Every state has loading, empty, stale/reconcile, error, policy-blocked, rate-limited, and success treatment in Arabic/RTL and English/LTR.

## Release gates

Public release requires approved External Engagement, External Payment Information, Review, Contact Information, Evidence and Retention, Prohibited Services, Paid Placement Disclosure, and Trust Badge Definitions policies. All require Saudi legal review. Exact retention periods remain open under `OD-019`; external payment schedule policy under `OD-020`; document terminology, issuer, and tax responsibility under `OD-021`; and payment-link eligibility under `OD-022`. Provider readiness/verification and JNBK-owned monetization remain separately gated and cannot change the external-only commercial truth.
