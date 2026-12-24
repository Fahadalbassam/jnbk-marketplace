---
title: "Participant Acknowledgements Contract"
status: "OWNER-DIRECTED SPECIFICATION - LEGAL AND RELEASE GATES OPEN"
owner: "Product / Legal / Trust and Safety / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Participant acknowledgements

A participant acknowledgement is an immutable, actor-attributed statement about
an exact version of information in a Shop External Deal Workspace or Services
External Engagement Workspace. It records what the authenticated participant
explicitly said in JNBK; it does not make the underlying peer fact true or
independently verified.

JNBK does not use acknowledgement to provide escrow, process or confirm
payment, prove delivery, accept work for a participant, guarantee quality,
issue a refund, release a payout or certify contractual/legal effect.

## Required truth notice

The acknowledgement control, result, history and exported
`Participant Acknowledgement` all display:

> This records the named participant's statement about the referenced version.
> JNBK did not independently verify the external payment, delivery, document,
> performance or outcome.

Payment statements also display:

> External payment information supplied by participants.
> JNBK did not process or independently verify this payment.

`acknowledged` means **explicitly stated by the attributed participant account**,
not JNBK-confirmed. It is not an electronic signature or legal acceptance
unless a later Saudi legal review explicitly defines that separate capability
and its identity, consent, evidence, revocation and signature requirements.

## Statement taxonomy

Each acknowledgement uses exactly one bounded statement code and approved
localized statement template.

| Statement code | Authorized actor | Exact meaning | Does not mean |
|---|---|---|---|
| `TERMS_VERSION_ACKNOWLEDGED` | either current participant, for self | actor explicitly acknowledges viewing the exact workspace terms version and records their own statement about it | JNBK contract guarantee, payment obligation or legal advice |
| `SCHEDULE_VERSION_ACKNOWLEDGED` | either current participant, for self | actor explicitly acknowledges the exact participant-entered external schedule version | paid, funded, debt certified or JNBK collection |
| `PAYMENT_LINK_VERSION_ACKNOWLEDGED` | non-author counterparty | actor confirms the exact displayed hostname/link version was shown with the warning | destination/recipient verified, safe or payment made |
| `PAYMENT_SENT_REPORTED` | designated payer only | payer reports that they sent the entry amount outside JNBK | JNBK processed, bank confirmed or recipient received |
| `PAYMENT_RECEIVED_REPORTED` | designated recipient only | recipient reports that they received the entry amount outside JNBK | JNBK verified, settled, tax receipt issued or performance complete |
| `ENTRY_WAIVER_ACKNOWLEDGED` | payer after recipient proposes current waiver | payer acknowledges the participant-authored waiver version | JNBK discharged a debt or adjudicated rights |
| `ENTRY_CANCELLATION_ACKNOWLEDGED` | current participant under schedule rules | actor acknowledges the exact schedule-entry cancellation version | external transfer reversed/refunded |
| `PARTICIPANT_DOCUMENT_RECEIVED` | intended participant recipient | actor reports that the exact governed document version was available to them | document authentic, accepted, tax compliant or proof |
| `REQUIREMENT_VERSION_ACKNOWLEDGED` | Services provider | provider acknowledges receiving the exact requirement version | scope acceptance unless separately and explicitly recorded |
| `DELIVERABLE_RECEIVED_ACKNOWLEDGED` | Services client | client reports receiving access to the exact shared deliverable version | quality acceptance, delivery verified, payment owed or completion |
| `REVISION_RESPONSE_ACKNOWLEDGED` | Services participant receiving response | actor acknowledges viewing the exact revision response | revision accepted as satisfactory |
| `HANDOFF_NOTE_ACKNOWLEDGED` | Shop participant | actor acknowledges viewing the exact participant handoff/delivery note | shipped or delivered |
| `PARTICIPANT_REPORTED_COMPLETE` | either participant, for self | actor reports their view that the interaction is complete | other participant agrees or JNBK verifies completion |
| `WORKSPACE_CANCELLATION_ACKNOWLEDGED` | either participant under lifecycle rules | actor acknowledges the current JNBK-workspace cancellation statement | external contract/payment cancelled, reversed or refunded |
| `DISPUTE_RESOLUTION_STATEMENT` | either participant, for self | actor records their own statement about a participant-resolved conflict version | JNBK adjudication or court/arbitration outcome |

Message read receipts, presence, typing, link/card display, link navigation, QR
scan, document download, file OCR, notification open, call join/end, due-date
passage, admin case action, browser return and provider page content are not
participant acknowledgements.

## Record schema

| Field | Requirement |
|---|---|
| `acknowledgementId` | opaque stable ID; never reused |
| `referenceId` | human-safe, non-authorizing reference |
| `statementCode` | exact allowlisted code above |
| `statementText` / `locale` | exact approved text shown to the actor and its locale |
| `statementPolicyVersion` / `disclaimerVersion` | consent/disclosure evidence |
| `actorParticipantId` / `actorRole` | server-derived internal user and workspace role |
| `counterpartyParticipantId` | server-derived other party where relevant; private |
| `workspaceId` / `workspaceEpoch` | authorized parent and reopen epoch |
| `targetType` / `targetId` | terms, schedule, entry, link, document, requirement, deliverable, revision, handoff, completion or cancellation target |
| `targetVersion` / `targetDigest` | immutable exact content/version acknowledged |
| `parentVersionSet` | workspace/schedule/entry/link/document versions validated by the command |
| `recordedAt` | authoritative server time |
| `clientType` | `WEB` or `MOBILE`; not an authorization source |
| `sessionAssurance` | bounded assurance/step-up result; no raw identity token |
| `idempotencyKeyRef` / `correlationId` | replay and traceability metadata |
| `evidenceRefs` | optional governed participant evidence; never required as JNBK proof |
| `acknowledgementState` | `CURRENT`, `SUPERSEDED`, `CORRECTED_BY_ACTOR`, `DISPUTED`, `RESTRICTED`, `DELETED_METADATA_ONLY` or `LEGAL_HELD` |
| `supersedesAcknowledgementId` | immutable correction/supersession relation |
| `createdAt` | same authoritative creation instant as `recordedAt` |

The record contains the target digest and version, not an editable copy of the
target. The governed source snapshot remains available according to retention
and legal hold. Display identity uses the actor-safe current/historical name
policy while immutable internal attribution remains protected.

## Explicit action and consent design

An acknowledgement requires a dedicated, accessible, unchecked confirmation
control. Immediately before submission, the UI shows:

- statement text in the chosen language;
- target title, version and material fields;
- actor role and which statement will be attributed to them;
- applicable amount/currency, due date, visible payment-link hostname or
  document issuer classification where relevant;
- consequences inside JNBK, including any transition or invalidation; and
- the persistent non-verification notice.

The primary action uses exact language such as **Acknowledge this terms
version**, **Report sent outside JNBK**, **Report received outside JNBK** or
**Report my interaction complete**. Ambiguous labels such as **Pay**, **Paid**,
**Accept all**, **Done**, **Delivered**, **Settle** or **Complete order** are
forbidden.

No acknowledgement may be:

- preselected, bundled with unrelated terms, inferred from continued use or
  hidden behind a general save/send button;
- created by a background job, timeout, read receipt, AI/OCR classifier,
  moderator, support operator or the counterparty;
- submitted offline and later replayed without fresh authorization/version
  checks; or
- accepted when the statement copy, target snapshot or required disclaimer
  fails to load.

Payment sent/received, waiver/cancellation and participant-complete statements
require an extra review step and current session/risk checks. Product/Security
may require recent authentication or step-up for risk-triggered cases; that
gate cannot change the truth classification.

## Authorization and state rules

Every create/correct/dispute command enforces:

1. current authenticated internal identity;
2. exact workspace participation and required actor role;
3. target loaded through the authorized parent;
4. allowed workspace/child state and exact expected versions;
5. feature, policy, restriction, risk and rate gates;
6. strict statement-specific schema with no client actor/role/state override;
7. actor-specific safe response DTO;
8. immutable audit plus notification outbox as required; and
9. actor/command/target-scoped idempotency.

Only the actor can create or correct their own statement. Current relationship
and policy determine whether they may add a new statement after block,
restriction or archive; safe read, dispute/report, export and legal rights may
remain. An admin cannot impersonate a participant even with a feature flag or
database/admin-console shortcut.

## Mutual acknowledgement derivation

`mutually_acknowledged` is a derived communication state, not a third statement.
It exists only when:

- both distinct current participants have a current eligible acknowledgement;
- both acknowledgement records target the identical immutable type, ID,
  version and digest;
- neither statement is superseded, corrected away, disputed or restricted;
- the parent version set is still current; and
- server policy permits derivation for that statement type.

Acknowledgements for different terms, schedule, entry or link versions never
combine. One participant submitting twice never counts as both sides. Admin,
moderation, import, historical-order state and JNBK-owned billing records cannot
fill a missing participant statement.

For external payment entries, the
[schedule contract](external-payment-schedule.md) derives
`mutually_acknowledged` only from the designated payer's current
`PAYMENT_SENT_REPORTED` and designated recipient's current
`PAYMENT_RECEIVED_REPORTED` for the exact entry version. The label remains
**Participant-mutually-acknowledged - not verified by JNBK**.

## Material changes and supersession

The following always supersede affected current acknowledgements:

- terms price, currency, quantity, scope, exclusions, delivery/handoff,
  expected timing, revision allowance or participant cancellation terms;
- schedule amount, currency, due date, payer, recipient, link, quantity/unit,
  checkpoint, method category or current participant document;
- any payment-link scheme, host, port, path, query/token, redirect destination,
  author/recipient or version;
- any acknowledged requirement, deliverable, revision, document, handoff or
  closure content/version;
- participant-role or workspace-epoch change; or
- statement/disclaimer policy text whose legal/product effect changes.

Supersession never deletes the old record. The UI marks it **Superseded by a
newer version** and requires a fresh explicit action. Non-material presentation
changes use a narrow server allowlist and audit event; the client cannot classify
its own change as non-material.

An actor who believes their statement was wrong uses **Correct my statement**.
That creates a new attributed correction referencing the old record and reason.
It does not backdate, erase or transfer attribution. Product copy must avoid
claiming that a correction changes external legal rights; Saudi legal review is
required.

## Conflicts, disputes and moderation

- A participant can dispute the other party's statement or report unauthorized
  account use. Both statements remain separately visible with actor-safe
  conflict labels.
- A dispute does not automatically choose the earlier/later statement, infer a
  refund, or allow JNBK to decide payment/delivery/performance truth.
- Trust and Safety may quarantine unsafe text/evidence, restrict actions,
  preserve records, investigate account compromise and decide platform-policy
  outcomes.
- A confirmed account-security incident may mark a statement `RESTRICTED` and
  show that its platform provenance is contested. The original bytes/event
  remain immutable under case/retention rules; the moderator does not rewrite
  it as another participant's statement.
- Appeals challenge platform restrictions, authenticity-of-account-use
  handling or moderation decisions. They do not adjudicate the external
  commercial dispute.
- Blocking stops new contact and applicable acknowledgement prompts while
  preserving safe report/case/export access. It does not delete prior
  statements or automatically create cancellation.

## Reference documents

An authorized participant may export an immutable `Participant
Acknowledgement` under the
[Reference Document Taxonomy](reference-document-taxonomy.md). It includes:

- title, truth classification, reference ID and document version;
- statement code/text/locale and statement/disclaimer policy versions;
- participant role/display attribution;
- target type/reference/version/digest;
- authoritative server time and supersession/conflict status; and
- the required disclaimer.

The export is a JNBK-rendered reference to an attributed participant action. It
is not a tax invoice, receipt, proof of payment/delivery, escrow record,
electronic-signature certificate, identity guarantee or JNBK guarantee.
Document generation/download never creates another acknowledgement.

## Version, idempotency, ordering and audit

The command carries all expected parent/target versions and a high-entropy
idempotency key scoped to actor, statement code and target. The server performs
a conditional validation/write and appends the acknowledgement, derived-state
event, audit record and notification outbox as one race-safe unit.

Same key and canonical payload returns the original record. Same key with a
different statement/target fails. Stale target versions return
`VERSION_CONFLICT` and require the user to review the new version; the client
must never silently retry. Server time orders statements; client clock and
offline draft time are display telemetry only.

Audit stores actor, role, workspace/target references and versions, statement
code and policy/disclaimer version, prior/result derived state, risk/assurance
result, idempotency/correlation ID, server time, correction/dispute reason code
and notification outcome. General logs/analytics exclude statement narrative,
raw URL, document/evidence content, private identity/contact data and payment
details.

## Privacy and notifications

Acknowledgements are private to current authorized participants and
purpose-scoped case operators. Public listings, services, profiles, search,
reviews and structured data expose no acknowledgement existence, amount,
document/link detail or counterparty identity.

Participant notifications use safe copy such as **A participant acknowledged a
workspace update** or **A participant reported a schedule update**. Lock-screen,
push and email previews omit exact statement, amount, currency, due date,
hostname/URL, document title/content, evidence, conflict reason and private
identity. Opening always reauthorizes participation and current visibility.

Counterparties do not receive internal risk/assurance values, reporter identity
or moderation-only reason codes. Analytics may count statement type and latency
using opaque IDs; it cannot label peer money paid, revenue, funded, refunded or
verified complete.

## Retention, export and deletion

Acknowledgements, target snapshots, documents, evidence, disputes/moderation
cases, audit/security records and mobile caches are separate configurable
classes. Purpose limitation, access audit, deletion jobs, legal-hold overlays,
participant export/delete workflows, backup/derivative handling and minimum
integrity metadata are mandatory.

Exact durations remain open under `OD-019`; external-payment schedule
acknowledgement thresholds and release policy remain open under `OD-020`; and
document terminology/issuer treatment for acknowledgement exports remains open
under `OD-021`. See the
owner decision register. An
acknowledgement cannot be retained indefinitely merely because it may be
useful. A legal hold is scoped and reviewed, preserves only covered material,
and never changes the truth classification. Where erasure applies, content and
participant-facing access are removed while only approved minimum non-content
audit/integrity facts remain.

## Review eligibility boundary

An acknowledgement is a possible JNBK-observed interaction signal, not
transaction verification. Terms/schedule/link/document/payment/completion
acknowledgement by itself does not automatically publish or guarantee review
eligibility. The exact qualifying relationship, time/risk gates and disclosure
come only from the
[Review Eligibility Contract](review-eligibility.md). Uploaded receipts,
amounts and external-payment acknowledgements are never required as eligibility
proof.

## Web and mobile parity

Responsive web and native mobile show the same statement, target/material
fields, attribution, warning, versions, supersession/conflict state and
available commands. Arabic/RTL layout preserves timeline and actor direction;
user content uses safe direction handling. Accessibility exposes the statement
and disclaimer before the confirmation control and announces the server result.

Mobile acknowledgements require an online request with current device/session,
participation, versions and policy copy. Local drafts contain no authoritative
timestamp or state. Deep links and push opens reauthorize the target; background
resume refreshes membership, block/restriction, target version and disclaimer
before display. Logout, device revoke and retention expiry purge protected
caches.

## Release and legal gates

Saudi legal review must approve the exact acknowledgement terminology, consent
flow, correction/withdrawal effect, evidentiary wording, attribution/display
identity, reference export, retention/legal hold and the distinction from
electronic signatures. The External Payment Information, External Deal,
External Engagement, Offers, External Auction, Review, Contact Information and
Evidence and Retention policies must be approved before relevant statements
activate.

Security, Privacy, Trust and Safety and Operations must approve authorization,
session assurance, account-compromise handling, rate limits, disputes,
moderation/appeals, audit access and mobile behavior. This specification is not
legal advice and claims no Saudi legal approval.

## Required negative and adversarial tests

Test at minimum:

1. unauthenticated/non-participant/removed participant, wrong actor role,
   cross-workspace and child-parent target swap;
2. client-supplied actor/role/time/state, counterparty/admin/background job
   impersonation and mass assignment;
3. prechecked/bundled/ambiguous consent, missing statement/disclaimer, message
   read, link/QR click, download/OCR, call end, notification open or timeout
   creating acknowledgement;
4. payer/recipient role reversal, one actor submitting both sides, different
   versions/digests deriving mutual acknowledgement, and an uploaded receipt or
   browser return setting payment state;
5. material terms/schedule/link/document/deliverable change without
   supersession and fresh confirmation;
6. stale version, duplicate/reused idempotency key, parallel correction/new
   version, reordered realtime event and offline mobile replay;
7. correction deleting/backdating/transferring the original statement or
   moderator rewriting participant truth;
8. conflicting statements collapsed into one JNBK truth, dispute promising
   refund/adjudication, or block silently creating cancellation;
9. acknowledgement/PDF/public review/notification using unqualified `paid`,
   `funded`, `delivered`, `accepted`, `refunded`, `protected` or `completed`;
10. public DTO, notification, log, analytics, error, export or cache leaking raw
    URL, amount, document/evidence, conflict reason or private identity;
11. retention deletion/legal-hold/export race, cached/signed export after
    revocation and admin evidence access without purpose/audit;
12. web/mobile copy, actor direction, RTL, accessibility or target-version
    mismatch; and
13. any acknowledgement creating checkout, payment/shipping provider call,
    peer ledger, refund, payout, escrow, financing, entitlement or JNBK-owned
    invoice/receipt.
