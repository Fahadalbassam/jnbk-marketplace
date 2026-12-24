---
title: "Services External Engagement Workspace and Collaboration"
status: "HISTORICAL_SUPPLEMENTAL — COMMUNICATION EVIDENCE"
owner: "Services / Collaboration / Trust and Safety / Calls / Security"
applies_to: "services"
canonical: false
last_reviewed: "2026-08-04"
---

# Services workspace collaboration (supplemental)

> **Canonical managed delivery truth:**
> [managed service engagement lifecycle](managed-service-engagement-lifecycle.md),
> [state machines](../../04-contracts/state-machines.md).
>
> Managed **payment, delivery acceptance, refund, and settlement** truth come from
> managed state machines — not from participant-reported schedule/deliverable
> statements alone.

## Managed engagements

For purchased managed engagements:

- Requirements, deliverables, revisions, and Zoom calls are **communication/evidence** adjuncts.
- **Delivery submission, accept, revision, dispute, refund case, and settlement** use `SV-MGT-ACT-020`–`035`.
- `participant_reported_complete` is **not** the primary terminal outcome.
- External payment schedule entries must not mark paid or release settlement.

## Historical external workspace specification (below)

The body below describes the superseded external-engagement workspace model.
Retain for historical reference and optional external-artifact phases only.

## Workspace aggregate and truth

Each `external_engagement` contains:

- immutable audit/reference ID, current version, creation source, timestamps, and participant IDs;
- accepted proposal and service/package snapshots, pricing mode, scope, exclusions, requirements, deliverables, revisions, expected delivery, cancellation terms, line items, and calculated reference totals;
- participant-visible revision history and actor-attributed acknowledgement history;
- private messages, governed attachments/evidence, document issuer/truth classification, and scan state;
- collaboration requirements, checkpoints, deliverables, revision requests, and Zoom call references;
- external payment schedule and private participant-authorized payment-link versions;
- participant reports, blocks, moderation restrictions, case/evidence references, and appeals;
- close/archive/reopen and review-eligibility projections; and
- an `availableActions` list computed for the current actor and platform.

Every amount or external-payment state displays, without tooltip dependency:

> External payment information supplied by participants. JNBK did not process or independently verify this payment.

Every calculated amount displays:

> Calculated from participant-entered terms. Not verified by JNBK.

Participant documents, deliverables, acknowledgements, call state, and `participant_reported_complete` remain participant/system-attributed facts. They are not JNBK proof of payment, work quality, delivery, legal acceptance, refund, or completion.

## Lifecycle

```text
draft
→ proposed
→ revised
→ acknowledged
→ active
→ participant_reported_complete

draft/proposed/revised → withdrawn | declined | expired
acknowledged/active/participant_reported_complete
→ cancelled | disputed | reported | blocked
any non-deleted state → archived
archived → reopened
```

### Transition rules

| Transition/action | Client authority | Provider authority | State, conflict, and notification rule |
|---|---|---|---|
| propose workspace terms | Create after accepted proposal or invite provider to acknowledge imported terms | View and acknowledge or request revision | One immutable source snapshot; private notice; no checkout/order/payment side effect |
| revise terms | Request structured change | Issue revised provider-authored scope/commercial version; client may also propose a collaboration-only change | Material price, due date, recipient, or payment-link changes create new versions and invalidate affected acknowledgements |
| acknowledge | Acknowledge current provider proposal/workspace version | Acknowledge client-authored requirements and client-proposed collaboration changes | Only own acknowledgement is writable; two required acknowledgements permit `active`; acknowledgement is not signature/proof unless future legal policy expressly says so |
| withdraw/decline | Withdraw own pending request or decline provider revision | Withdraw own pending proposal/revision or decline client revision | Available only before the superseding version is mutually acknowledged; preserves history and does not cancel external obligations |
| activate | Acknowledge current version | Acknowledge current version | Atomic transition after required acknowledgements; no payment prerequisite and no `funded` state |
| report complete | Record own `participant_reported_complete` statement | Record own `participant_reported_complete` statement | Statements remain separate. Matching reports may produce a mutually reported presentation, never unqualified `completed`; conflicts open disagreement choices |
| cancel/close | Record own request to end platform collaboration | Record own request to end platform collaboration | One-sided cancellation remains attributed; mutual close may close the workspace. Neither action refunds or terminates an external contract through JNBK. |
| dispute/report/block | Open safety path, attach governed evidence, block counterpart | Same | Conflicting reports coexist; moderation may restrict platform use but cannot rewrite external facts |
| archive/reopen | Archive own view; request participant-visible archive/close or reopen | Same | Personal archive affects only actor navigation. Shared archive preserves records. Reopen requires both participants where the relationship permits, or scoped support for a case; it increments the lifecycle epoch/version and restores only policy-eligible communication actions. |
| appeal moderation | Appeal an eligible platform decision | Same | Bounded window, reason, safe notice, independent scoped review, and audit; external commercial disputes remain outside JNBK adjudication |

The server atomically orders simultaneous accept/withdraw, acknowledge/revise, close/reopen, and report-complete/cancel commands using expected version and idempotency. The losing action receives current safe state; no last-write-wins overwrite is allowed. Blocking immediately removes message/call/link actions as policy requires but preserves report/evidence access and does not reveal the blocker beyond safe policy copy.

Expiry applies only to proposed/revised terms and pending invitations. Active workspace collaboration records do not silently expire. Policy jobs may archive inactive workspaces only after notice and retention checks; legal hold overrides deletion, not authorization.

## Requirements

A requirement is a client-authored structured communication with stable ID, title, description, category, priority, due/reference date, response expectation, sensitive-data warning, governed attachments, version, actor/time, and state:

```text
draft → shared
shared → acknowledged | clarification_requested | superseded | cancelled | disputed
clarification_requested → answered → acknowledged | superseded
```

- The client creates, edits drafts, shares, answers provider questions, supersedes, or cancels an owned requirement.
- The provider may acknowledge or request clarification; it cannot edit client text.
- A material answer or file replacement creates a new version and invalidates the provider's prior acknowledgement of that requirement.
- Sensitive credentials, card data, OTPs, prohibited personal data, malware, or content outside the engagement purpose are rejected or quarantined.
- Deadline reminders are communication aids, not breach findings. An overdue requirement never changes payment, completion, review, or moderation state automatically.

## Collaboration checkpoints

Historical "milestone" presentation is repurposed only as a **collaboration checkpoint**:

```text
planned → active → evidence_shared
evidence_shared → participant_acknowledged | revision_requested
planned/active/evidence_shared/revision_requested
→ cancelled | disputed
```

A checkpoint contains stable ID, title, scope/output description, target date/time zone, dependencies, linked requirements, linked deliverables, evidence expectation, responsible participant, status, version, and history. It may reference an external payment schedule entry, but the two state machines are independent.

- Either participant may propose a checkpoint when the current workspace terms allow it; the counterpart acknowledges the new version before it becomes active.
- The provider shares checkpoint evidence/deliverables. The client may acknowledge receipt of the shared artifact or request a revision.
- `participant_acknowledged` means the named participant acknowledged the checkpoint communication. It does not mean JNBK accepted quality, verified delivery, or confirmed payment.
- Cancellation and rescheduling are new attributed versions. They never waive, refund, collect, or release external money through JNBK.
- A schedule entry becoming `participant_reported_received`, `mutually_acknowledged`, `overdue_by_schedule`, `disputed`, `waived`, or `cancelled` cannot automatically activate, accept, reject, or complete a checkpoint.

No active field is named `fundedAmount`, `escrow`, `amountReleased`, `providerReceivable`, `payout`, or `paidMilestone`. Any linked amount is projected from the shared schedule with participant attribution and the required payment disclaimer.

## Deliverables and revisions

### Deliverable contract

A deliverable has stable ID, creator, engagement/checkpoint parent, title, participant description, governed file/link references, content hash where policy permits, version, shared timestamp, replacement relationship, scan/moderation state, acknowledgement history, revision history, retention class, and audit metadata.

```text
draft → shared
shared → participant_acknowledged | revision_requested | disputed | withdrawn
revision_requested → revised_version_shared
revised_version_shared → participant_acknowledged | revision_requested | disputed
```

`shared` means a participant made an artifact available in the workspace. `participant_acknowledged` means the named participant acknowledged access/receipt of that version. Neither state is `delivered`, `accepted`, `approved`, or `completed` by JNBK.

The provider may create drafts, share an eligible version, respond to a revision request, or withdraw a version before client acknowledgement if policy permits. The client may acknowledge the exact version, request a revision within the proposal allowance, or dispute/report. The client cannot replace provider content; the provider cannot record the client's acknowledgement.

Download or preview requires current participation or assigned case purpose, exact parent binding, an allowed clean scan state, non-expired delivery grant, and retention eligibility. Signed URLs are short-lived, single-purpose, and do not expose storage keys. Replacement does not erase prior participant-visible/audit versions unless an approved deletion policy requires content purge while retaining minimum tombstone metadata.

### Revision contract

A revision request includes stable ID, exact deliverable version, requester, structured change list, reason, proposal revision allowance reference, requested date, optional evidence, state, response, version, and history:

```text
requested → provider_responded → revised_version_shared
requested/provider_responded → withdrawn | declined_as_out_of_scope | disputed | cancelled
```

- The client requests or withdraws its own eligible revision; the provider responds, shares a new deliverable version, or marks a request out of scope with reason.
- The system may display remaining included revision references but does not adjudicate quality or automatically charge for extra work.
- A request beyond recorded terms becomes a proposed scope change, requiring participant acknowledgement and, if money/dates change, a versioned schedule update.
- Conflicting out-of-scope/dispute statements remain attributed. Moderation handles conduct/content safety, not commercial adjudication.

## Zoom calls

```text
proposed → scheduled ↔ rescheduled → joinable → ended
proposed/scheduled/rescheduled/joinable → cancelled | no_show | provider_error
```

| Action | Both-side and state rule | Security/privacy rule | Truth consequence |
|---|---|---|---|
| propose/schedule | Either participant proposes; counterpart acknowledgement is required when the accepted terms do not pre-authorize scheduling | Validate time, time zone, duration, availability disclosure, rate, and block/moderation state | A scheduled call is not a booking paid through JNBK |
| reschedule/cancel | Actor supplies reason; changes version and sends privacy-minimized notice; race uses server order | Revoke old join grants and calendar tokens | Does not cancel/refund the external engagement |
| join | Current participant only during bounded join window | Short-lived single-call credential; Zoom/provider token never reaches client; browser WSS/Origin and native device-bound auth enforced | Join/attendance is meeting-system/participant state only |
| end/no-show/provider error | Authenticated callback or bounded participant report, deduplicated and attributed | Verify callback, redact provider payload, audit recovery | Never changes deliverable, payment, completion, or review truth automatically |
| recording/transcript | Disabled by default unless an approved consent, purpose, access, and retention policy enables it | Explicit all-party notice/consent, governed storage, access audit, deletion/hold | Recording is evidence only, not JNBK quality verification |

## External payment schedule and links

An engagement may have multiple schedule entries and at most one current external payment link per entry. The canonical fields and states are defined in the [external payment schedule](../shared/external-payment-schedule.md):

```text
scheduled
→ participant_reported_sent | participant_reported_received
participant_reported_sent + participant_reported_received
→ mutually_acknowledged

scheduled/participant_reported_sent/participant_reported_received/mutually_acknowledged
→ overdue_by_schedule | disputed | waived | cancelled
```

### Both-side acknowledgement rules

- The designated payer (normally the client) may report that it sent an external payment and attach governed evidence. This does not set `paid`.
- The designated recipient (normally the provider) may report that it received an external payment and attach governed evidence. This does not set `paid`.
- Each participant may acknowledge or dispute the other participant's exact current-version report. `mutually_acknowledged` requires the configured complementary statements on the same schedule-entry version.
- A provider cannot author a client-sent report; a client cannot author a provider-received report. Support and admins cannot author either.
- Changing amount, currency, due date, recipient, quantity/unit reference, or payment link creates a new version, invalidates prior acknowledgement for the changed version, and displays the history.
- `overdue_by_schedule` is a date comparison against participant-entered terms, not debt collection, default, or JNBK finding.
- `waived` and `cancelled` require actor attribution and the policy-defined counterpart acknowledgement; they do not prove refund or debt release.
- Conflicting payment statements set or retain `disputed`, preserve both accounts and evidence, suppress misleading reminders, and expose reporting/appeal paths. JNBK does not decide that money moved.

Links are never public by default, never automatic redirects, and never payment confirmation. Only the current schedule entry's designated recipient may create, change, or remove its one current structured link when the feature and policy allow it. The other current workspace participant may view, explicitly navigate through the interstitial, acknowledge the exact version, or report it; no participant may use ordinary chat as a bypass. Canonicalization, safe `https` scheme, visible destination hostname, redirect/private-network/SSRF defenses, phishing/lookalike analysis, interstitial warning, QR/image scanning, link-version audit, low rate limits, report/block, and no card-data collection are mandatory.

## Evidence, reports, close/reopen, and reviews

### Evidence and reports

Evidence is purpose-bound to collaboration or a case, issuer-attributed, quarantined until allowed scan, encrypted/private, accessed through short-lived grants, logged, and retained under its configured class. Participants may report fraud, harassment, prohibited services, phishing/payment links, identity misuse, non-performance claims, privacy violations, or document abuse. A report does not expose the reporter or evidence to the counterpart except through an approved notice/appeal process.

Conflicting completion, payment, requirement, checkpoint, delivery, call, cancellation, or other participant reports remain side-by-side with actor/time/version. A moderator may remove prohibited content, restrict platform access, preserve evidence, and record a reasoned platform safety outcome. A moderator may not convert a statement into verified payment/delivery/completion, issue a peer refund, collect money, or direct a provider payout.

### Close, archive, and reopen

- Either participant may record `participant_reported_complete`; the UI must never shorten it to unqualified `completed`.
- A mutual close is permitted after policy-defined participant acknowledgements or an explicit mutual close request. A unilateral close request remains attributed and may move the workspace to cancelled/disputed/reported according to the other participant's response.
- Closing disables new ordinary collaboration mutations but preserves reports, appeals, evidence access, exports, and policy-defined late acknowledgement/review actions.
- Personal archive changes only the actor's navigation. Shared archive is a server state with notice and retention checks. It is not deletion.
- Reopen requires an eligible closed/archived workspace, both current participants where the relationship permits (or scoped support for a case), reason, expected version, block/moderation checks, and policy window. It creates a new lifecycle epoch and terms version and restores only eligible communication actions; it cannot revive an expired payment link or old acknowledgement.

### Reviews

Review eligibility follows the [shared review policy](../shared/review-eligibility.md) and must be based on approved interaction evidence, not assumed payment. A call ending, file sharing, schedule acknowledgement, or one participant's `participant_reported_complete` cannot independently prove a completed transaction. Reviews display the interaction basis honestly, resist sybil/retaliation/duplicate abuse, permit moderation and appeal, and use the same eligibility on web and mobile.

## Documents and exports

JNBK may generate an External Engagement Summary, External Payment Schedule, Amount Breakdown, Participant Acknowledgement, or Engagement Closure Summary. Each export includes participant attribution, issuer/truth class, current version, timestamp, immutable reference ID, source snapshot IDs, and disclaimers. It is not a tax invoice, receipt, proof of payment, escrow record, proof of delivery, contract guarantee, or JNBK guarantee.

Provider/client uploads may be classified as quotation, invoice, receipt, payment confirmation, delivery document, statement of work, or contract. The participant remains the issuer. Upload scanning and a JNBK wrapper/reference ID do not convert it into a JNBK-issued document or make its contents verified.

## Web/mobile parity and release gates

Server DTOs provide the same states, versions, truth labels, and `availableActions` to web and mobile. Responsive tables may become cards/sheets but cannot hide actor attribution, version, due date/time zone, issuer, evidence state, disclaimer, conflict, or safety actions. Offline mobile mutation queues must re-authorize and reconcile current state; stale commands cannot overwrite newer terms. Push previews contain no price, link, evidence, requirement, report, or contact content.

Release requires Saudi legal review of External Engagement, External Payment Information, Review, Contact Information, Evidence and Retention, Prohibited Services, Paid Placement Disclosure, and Trust Badge Definitions policies. Exact retention durations remain open under `OD-019`; schedule policy under `OD-020`; document terminology/issuer/tax responsibility under `OD-021`; and payment-link eligibility under `OD-022`. No policy gate can enable managed client-to-provider payment, escrow, integrated delivery, peer refund, provider payout, or authoritative financial state.
