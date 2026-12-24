---
title: "External Payment Schedule and Amount Calculation Contract"
status: "SUPERSEDED FOR MANAGED SERVICES — EXTERNAL ARTIFACTS ONLY"
owner: "Product / Shop / Services / Finance Architecture / Security"
applies_to: "shared"
canonical: false
last_reviewed: "2026-08-04"
---

> **Supersession (2026-08-04):** Managed Service engagements use JNBK checkout
> and NeoLeap/Al Rajhi payment per the Product Contract.
> This document applies only to **external deal/engagement artifacts** where
> participant-authored payment schedules remain permitted. Do not use as current
> truth for managed Gig checkout.

# External payment schedule and amount calculation

This contract defines participant-entered payment schedules and deterministic
amount breakdowns for Shop External Deal Workspaces and Services External
Engagement Workspaces. It is an informational communication feature inside the
[shared workspace](external-deal-workspace.md), not checkout, a payment request
from JNBK, escrow, lending, BNPL, a receivable ledger or proof that money moved.

Every schedule state and every schedule export must display, without requiring
expansion:

> External payment information supplied by participants.
> JNBK did not process or independently verify this payment.

The API truth classification is always
`PARTICIPANT_SUPPLIED_NOT_VERIFIED_BY_JNBK`. No peer entry may be stored or
rendered as `paid`, `captured`, `funded`, `settled`, `refunded`, `protected`,
`in_escrow`, `amount_due_to_jnbk` or `jnbk_payment_confirmed`.

## Supported arrangements

| Arrangement | Entry use | Boundary |
|---|---|---|
| single external amount | one `STANDARD` entry | participant-arranged payment outside JNBK |
| deposit plus remainder | one `DEPOSIT` and one or more `INSTALLMENT` entries | deposit is an allocation label, not money held or guaranteed |
| installments | ordered `INSTALLMENT` entries | schedule dates are participant-entered expectations |
| Services milestone-style schedule | `MILESTONE_REFERENCE` entries linked to checkpoint/scope references | never funded milestones, escrow or release-to-provider state |
| consultation/session | one or more `CONSULTATION` entries | time or session reference is informational |
| retainer | recurring-looking `RETAINER_PERIOD` entries created explicitly | no automatic billing, subscription debit or renewal by JNBK |
| hourly/daily reference | entries with quantity/unit reference and current agreed cap | no metering, time certification or automatic invoice by JNBK |

JNBK does not initiate recurring transfers. Each retainer period or installment
is an explicit current schedule entry. Changes require the version rules below.

## Aggregate schema

| Field | Requirement |
|---|---|
| `scheduleId` | stable opaque ID bound to one authorized workspace |
| `workspaceId` / `domain` | server-bound parent and `SHOP` or `SERVICES` |
| `scheduleVersion` | monotonic version for entry order, coverage and calculation changes |
| `currency` | one ISO 4217 currency for the schedule; cross-currency totals are not aggregated |
| `currencyMetadataVersion` | pinned minor-unit/exponent table used for calculation |
| `coverageMode` | `COMPLETE_REFERENCE_TOTAL` or `PARTIAL_REFERENCE_TOTAL` |
| `entryOrder` | ordered stable entry IDs; server validates uniqueness |
| `calculationPolicyVersion` | pinned deterministic rules and fixture version |
| `termsVersion` | exact workspace terms version this schedule allocates |
| `createdBy` / `createdAt` / `updatedAt` | participant attribution and server time |
| `policyVersion` / `disclaimerVersion` | policy and notice accepted/displayed |
| `versionHistory` | immutable material revisions and supersession references |

`COMPLETE_REFERENCE_TOTAL` requires the active schedule total to equal the
current reference total before participants can acknowledge the schedule.
`PARTIAL_REFERENCE_TOTAL` permits a lower allocation but visibly shows the
unallocated reference amount. An active schedule total above the reference
total is a validation error, not a warning that can be clicked through.

## Entry schema

Each entry contains:

| Field | Requirement |
|---|---|
| `entryId` | stable opaque ID that survives entry revisions |
| `entryVersion` | monotonic version; prior versions are immutable |
| `entryType` | `STANDARD`, `DEPOSIT`, `INSTALLMENT`, `MILESTONE_REFERENCE`, `CONSULTATION`, `RETAINER_PERIOD`, `HOURLY_REFERENCE`, `DAILY_REFERENCE` or `OTHER_REFERENCE` |
| `title` | required bounded participant text |
| `description` | optional bounded participant text; sanitized and not interpreted as JNBK terms |
| `amountMinor` / `currency` | non-negative integer minor units and the schedule currency |
| `quantity` / `unitReference` | optional canonical decimal quantity and allowlisted/display unit where applicable |
| `dueAt` | optional ISO 8601 instant normalized to UTC; original time zone retained for display |
| `payerParticipantId` | server-validated current participant |
| `recipientParticipantId` | server-validated other current participant; never JNBK |
| `externalMethodCategory` | participant-selected bounded category, not a provider or account verification |
| `externalPaymentLinkRef` | zero or one current private governed link reference |
| `participantDocumentRef` | zero or more seller/provider document references under the [document taxonomy](reference-document-taxonomy.md) |
| `participantReportedSentAt` | nullable server-recorded time of the payer's explicit report |
| `participantReportedReceivedAt` | nullable server-recorded time of the recipient's explicit report |
| `evidenceRefs` | governed participant-supplied attachment references, not proof accepted by JNBK |
| `disputeStatus` | `NONE`, `OPEN`, `UNDER_REVIEW`, `PARTICIPANT_RESOLVED` or `MODERATION_CLOSED`; no financial adjudication |
| `entryState` | one of the states defined below |
| `acknowledgementVersionRefs` | exact-version participant statements |
| `waiverOrCancellationReason` | bounded attributed text where applicable |
| `createdBy` / `createdAt` / `updatedAt` | server-derived audit metadata |
| `policyVersion` / `disclaimerVersion` | policy and copy in force for the action |
| `supersedesEntryVersion` | prior immutable version for a material revision |

Suggested external method categories are
`BANK_TRANSFER_OUTSIDE_JNBK`, `EXTERNAL_PAYMENT_PAGE`,
`CASH_OR_IN_PERSON`, `OTHER_PARTICIPANT_ARRANGED` and
`NOT_SPECIFIED`. The category does not verify the link, institution, account,
recipient, eligibility, amount or payment. JNBK collects no card number, CVV,
bank credential, OTP, PIN, full account credential or payment-provider login.

## Entry states

The only active peer schedule states are:

```text
scheduled
participant_reported_sent
participant_reported_received
mutually_acknowledged
overdue_by_schedule
disputed
waived
cancelled
```

| State | Derivation and display meaning |
|---|---|
| `scheduled` | current version exists and no stronger current-version signal applies |
| `participant_reported_sent` | designated payer explicitly reports sending outside JNBK; payer attribution and non-verification notice are visible |
| `participant_reported_received` | designated recipient explicitly reports receiving outside JNBK; recipient attribution and non-verification notice are visible |
| `mutually_acknowledged` | designated payer's sent report and designated recipient's received report both target the exact current entry version; still not independently verified |
| `overdue_by_schedule` | server time is after `dueAt` and no sent/received/mutual/waived/cancelled/disputed state takes precedence; it is a calendar comparison, not a debt or default finding |
| `disputed` | an authorized participant opened a conflict on the current version; underlying attributed reports remain available |
| `waived` | intended recipient records that the schedule reference is waived and the payer explicitly acknowledges the current waiver version, unless legal policy later approves a narrower rule |
| `cancelled` | both participants acknowledge cancellation, or the creator cancels before counterparty acknowledgement and before any sent/received report |

State precedence is:

```text
cancelled / waived
-> disputed
-> mutually_acknowledged
-> participant_reported_received
-> participant_reported_sent
-> overdue_by_schedule
-> scheduled
```

The state is server-derived from the current immutable entry version, current
actor-attributed statements, due time and restriction state. Evidence,
document upload, link visit, QR scan, message text, browser return, provider
page content or admin action cannot set it.

### Actor and transition rules

| Action | Authorized actor | Preconditions | Result |
|---|---|---|---|
| create entry | participant with current terms-edit permission | authorized workspace; editable state; expected versions; currency/total valid | new stable entry ID and `scheduled` |
| revise material field | participant with terms-edit permission | current entry/schedule/workspace versions | immutable new entry version; affected acknowledgements superseded |
| reorder or change coverage | participant with terms-edit permission | current schedule version | new schedule version and recomputed totals |
| report sent | designated payer only | current entry version; not cancelled/waived; explicit confirmation | attributed sent statement |
| report received | designated recipient only | current entry version; not cancelled/waived; explicit confirmation | attributed received statement |
| correct own report | original reporting actor only | current permission; explicit reason | new superseding statement; original retained; derived state recalculated |
| dispute | either current participant | exact entry/version; reason; optional governed evidence | `disputed`; case/report controls offered |
| record participant resolution | both participants on the same dispute resolution version | no blocking moderation rule | preserves history and recomputes state; not JNBK adjudication |
| waive | designated recipient proposes; payer acknowledges | current version; no unresolved report conflict | `waived` communication state |
| cancel | both participants, or creator under the limited pre-acknowledgement rule | current version; no conflicting later mutation | `cancelled` communication state |

A blocked or restricted participant keeps safe read/report/export rights as
policy permits but cannot use schedule commands as a contact or harassment
channel. Moderators can quarantine content or links and decide platform-safety
cases; they cannot mark an entry sent, received, mutually acknowledged, waived
or cancelled on behalf of a participant.

## Material-change and acknowledgement invalidation

Changing any of the following creates a new immutable entry version and
invalidates all prior current acknowledgements:

- amount or currency;
- due date/time or time zone interpretation;
- payer, recipient or participant role;
- external method category;
- external payment link or any link version;
- quantity, unit reference or linked checkpoint/scope affecting the amount;
- participant document represented as the current quotation/invoice/receipt;
- waiver/cancellation terms; or
- any field the server classifies as material under the recorded policy
  version.

The stable `entryId` remains the same, while `entryVersion` increments and the
old report/acknowledgement references remain readable in history. The current
state returns to `scheduled` unless an allowed current-version action creates a
different state. Copy-only changes may be classified non-material only by an
explicit allowlist and still create an audit event.

Changing any active entry amount, adding/removing an entry, changing currency,
coverage mode or calculation inputs also increments `scheduleVersion` and may
invalidate schedule-level and workspace-terms acknowledgement.

## Deterministic money and total calculation

### Representation and rounding

1. Currency uses an ISO 4217 code and a pinned
   `currencyMetadataVersion`. Amounts persist as integers in that currency's
   minor unit. Floating-point arithmetic is prohibited.
2. Quantity is a canonical non-negative decimal string, with an allowlisted
   unit and at most three fractional digits unless a stricter domain rule
   applies. Exponent notation, locale separators, `NaN`, infinity and negative
   zero are rejected.
3. Computation uses arbitrary-precision decimal arithmetic. Each line result
   rounds once to the currency minor unit with `ROUND_HALF_UP`; inputs and
   results must pass shared server/web/mobile golden fixtures.
4. Values must remain within configured per-line, per-workspace and aggregate
   bounds. Overflow, unsupported currency metadata or mixed currency fails
   closed.

### Terms breakdown

For each current line item:

```text
lineAmountMinor =
  ROUND_HALF_UP_TO_MINOR_UNIT(unitAmountMinor * quantity)

lineItemSubtotalMinor =
  SUM(lineAmountMinor)
```

Each current discount has a stable ID, participant attribution, type
`FIXED_AMOUNT` or `SUBTOTAL_PERCENTAGE`, bounded target, value and canonical
derived amount:

```text
discountAmountMinor[i] =
  fixed participant-entered amount
  OR ROUND_HALF_UP_TO_MINOR_UNIT(
       lineItemSubtotalMinor * discountRateBasisPoints[i] / 10000
     )

discountTotalMinor =
  SUM(discountAmountMinor[i])

referenceTotalMinor =
  lineItemSubtotalMinor
  - discountTotalMinor
  + participantSuppliedDeliveryAmountMinor
  + sellerOrProviderSuppliedTaxAmountMinor
```

Rules:

- each input is non-negative;
- `discountTotalMinor <= lineItemSubtotalMinor`;
- a percentage discount uses integer basis points from `0` through `10000`,
  applies to the undiscounted line-item subtotal, and persists both rate,
  basis and derived amount;
- a line-specific reduction is represented in the line's canonical amount or a
  separately versioned line-discount component under the same single-rounding
  fixture; clients cannot choose a different order of operations;
- delivery amount is supplied by participants and attributed;
- tax amount is supplied by the seller/provider and attributed; JNBK does not
  derive a Saudi tax rate, determine taxability, validate registration or
  certify compliance;
- the canonical server response returns every component, formula version,
  rounding mode and total; clients may preview but replace it with server truth;
- negative totals are rejected rather than converted to a credit/refund; and
- multi-currency line items require separate breakdowns and schedules. JNBK
  never displays an exchange-rate aggregate.

Every breakdown shows:

> Calculated from participant-entered terms. Not verified by JNBK.

### Schedule totals

Deposit, installment and milestone-style entries allocate the reference total;
they are not added again to it.

```text
activeScheduledAmountMinor =
  SUM(current entry amount where state is not waived or cancelled)

participantReportedSentAmountMinor =
  SUM(current entry amount with a current-version designated-payer sent report)

participantReportedReceivedAmountMinor =
  SUM(current entry amount with a current-version designated-recipient received report)

participantMutuallyAcknowledgedAmountMinor =
  SUM(current entry amount where state is mutually_acknowledged)

remainingScheduledAmountMinor =
  MAX(
    0,
    activeScheduledAmountMinor
    - participantMutuallyAcknowledgedAmountMinor
  )

depositTotalMinor =
  SUM(current active DEPOSIT entries)

installmentTotalMinor =
  SUM(current active INSTALLMENT entries)

milestoneReferenceTotalMinor =
  SUM(current active MILESTONE_REFERENCE entries)
```

The UI labels these values **Participant-reported sent amount**,
**Participant-reported received amount**,
**Participant-mutually-acknowledged amount** and **Remaining scheduled amount**,
never **amount paid** or **balance due**. Sent/received totals include matching
current-version statements even when the derived entry is mutually
acknowledged; they are separate participant-report views, not additive money.
A disputed amount remains in `activeScheduledAmountMinor` and is also shown
separately as `disputedScheduledAmountMinor`; JNBK does not decide whether it is
owed. Waived/cancelled amounts remain visible in history but are excluded from
current allocation totals.

## Links, documents and evidence

- An entry has at most one current `externalPaymentLinkRef`; a workspace may
  have many entries and therefore many current links.
- Link creation, change, display, navigation, QR extraction, reports and
  retention follow the
  [External Payment Link Policy](external-payment-link-policy.md).
- Seller/provider quotations, invoices, receipts and participant payment
  confirmations are governed attachments under the
  [Reference Document Taxonomy](reference-document-taxonomy.md). Their contents
  do not set an entry state.
- Evidence is optional participant content. Uploads remain quarantined until
  clean/allowed and are delivered only after current parent participation,
  governance and retention checks.
- JNBK never asks participants to upload card data, bank credentials, OTPs,
  PINs or full account secrets. Detected sensitive authentication/payment data
  is blocked or redacted according to policy and creates a safety event.

## Version, idempotency and audit

Every unsafe command carries expected workspace, schedule and entry versions,
plus a high-entropy idempotency key scoped to actor/command/entry. Conditional
write, acknowledgement/report record, audit event and notification outbox are
one race-safe unit. Same key and same canonical payload returns the original
result. Same key with a different payload fails. Concurrent sent/received
reports may both succeed only against the same current version and derive one
ordered state.

Audit records include actor and participant role, workspace/schedule/entry
references, prior and result versions/states, material field digests,
attributed statement, reason, server time, policy/disclaimer/calculation
versions, idempotency/correlation ID, risk decision and notification outcome.
General logs and analytics exclude raw URL, bank/payment handle, document
content, evidence, private contact detail and participant narrative.

## Authorization, privacy, notifications and moderation

- Every schedule/entry read and mutation resolves the authorized workspace
  parent and current participant. IDs, a prior notification, an exported PDF
  or a link token never grant schedule access.
- Public listing, service, profile, search, review and structured-data
  projections expose no schedule existence, amount, due date, state, link,
  document or counterparty identity.
- Rate limits combine actor, workspace, entry, device/session, network and
  repeated recipient/host/evidence signals. Limits are shared across HTTP and
  Socket.IO and do not reset on reconnect.
- Notifications say **External schedule updated** or **A participant reported
  a schedule update**. Lock-screen, email and push previews omit amount, state,
  due date, payment method, destination, URL, evidence and dispute text.
- A risk or moderation decision may block navigation, quarantine a link or
  attachment, suppress unsafe text, restrict a participant and preserve
  evidence. It cannot validate a recipient or payment or rewrite an attributed
  report.
- Appeals address platform restrictions or content decisions only. They do not
  adjudicate debt, payment, refund or contractual performance.

## Retention and legal hold

Schedule versions, link versions, acknowledgements, participant documents,
evidence, disputes, moderation records and security/audit records are separate
retention classes. Purpose limitation, participant access, deletion jobs,
legal-hold overlays, access auditing, export/delete workflows, derivative and
backup handling, and mobile-cache expiry are mandatory.

Exact durations remain open under `OD-019`; allowed schedule methods,
currency/amount constraints, overdue presentation, disputes, acknowledgement
thresholds and release eligibility remain open under `OD-020`; document
terminology/issuer/tax responsibility remains open under `OD-021`; and payment
link eligibility remains open under `OD-022`. All require the applicable owner,
Security and Saudi legal/tax approvals in the
owner decision register. A
hold preserves only the scoped material and minimum integrity metadata; it does
not make an external payment verified.

## Web and mobile parity

Web responsive and native mobile use the same canonical calculation fixtures,
currency metadata, states, warnings, actor labels, expected versions and
idempotency behavior. Mobile cannot report sent/received, acknowledge, waive,
cancel, dispute or open an external link while offline. It may compose a draft,
but online submission must reauthorize participation and refresh all parent and
child versions.

Due-date formatting uses the viewer's locale/time zone while preserving the
participant-entered zone and canonical UTC instant. Accessibility exposes the
state, attribution and disclaimer to screen readers before the action control.
Arabic/RTL layout does not reverse arithmetic signs, currency semantics,
timeline ordering or payer/recipient meaning.

## Release gates

Activation requires:

- Saudi legal review of the External Payment Information Policy, External Deal
  Policy, External Engagement Policy, Offers Policy, External Auction Policy,
  participant acknowledgement effect, waiver/cancellation wording, evidence
  and retention, and document/tax terminology;
- Security and Trust and Safety approval of authorization, phishing, contact
  information, upload, moderation, rate and retention controls;
- Product approval of supported currencies, amount/quantity caps, entry types,
  coverage modes and exact public copy;
- Operations approval of abuse thresholds, appeals, scanner/link-risk failure
  modes and legal-hold/export/delete workflows; and
- shared calculation fixtures passing on server, web and mobile.

This specification is not legal advice and does not claim Saudi legal or tax
approval.

## Required negative and adversarial tests

Test at minimum:

1. non-participant, child-parent ID swap, removed participant and public DTO
   access to schedule/entry/link/document/evidence;
2. mixed currencies, unknown currency exponent, float/locale/scientific input,
   precision boundary, overflow, negative values, discount over subtotal,
   rounding fixtures and web/mobile mismatch;
3. schedule over-allocation, invalid complete/partial coverage, deposit or
   installment double-counting and disputed/waived/cancelled total treatment;
4. actor spoofing: recipient reports sent, payer reports received, admin reports
   either, or one participant acknowledges for the other;
5. stale entry/schedule/workspace version, duplicate/reused idempotency key,
   concurrent material edit and report, reordered Socket.IO event and clock
   skew around `dueAt`;
6. amount, due date, payer/recipient, quantity, document or link change without
   acknowledgement invalidation;
7. uploaded receipt, QR/link visit, browser return, message text or file OCR
   attempts to set a schedule state;
8. any state, total, API field, PDF, notification or analytics event represented
   as JNBK-verified paid/funded/settled/refunded truth;
9. unsafe link, redirect, SSRF, homograph, phishing, QR and external-host rate
   evasion;
10. pending/error/malware scan delivery, document/evidence cross-entry swap,
    signed-URL replay and retention/legal-hold race;
11. notification, logs, analytics, errors and exports leaking raw URL, account
    detail, amount, evidence, dispute text or hidden participant data;
12. offline/replayed mobile acknowledgement or report and revoked device/member
    after background/resume; and
13. any schedule action creating a peer checkout, payment provider call,
    financial ledger, shipment, refund, payout, credit, loan, BNPL or JNBK
    entitlement.
