---
title: "External Deal and Engagement Workspace Contract"
status: "HISTORICAL_SUPPLEMENTAL — EXTERNAL ARTIFACTS ONLY"
owner: "Product / Shop / Services / Trust and Safety / Security"
applies_to: "shared"
canonical: false
last_reviewed: "2026-08-04"
---

> **Supersession (2026-08-04):** Shop managed checkout uses
> `MANAGED_JNBK_COMMERCE`. Services managed engagements use the same for initial
> release. This workspace contract applies to **external deal/engagement
> artifacts** only (`OD-003`, `OD-004`), not managed checkout.

# External deal and engagement workspace

This is the shared contract for the Shop **External Deal Workspace** and the
Services **External Engagement Workspace** where participant-authored external
arrangements are recorded:

- Shop external offers/auctions create communication workspaces only.
- Services external inquiry/proposal paths (phased) create communication workspaces only.
- Managed Shop checkout and managed Service checkout use separate commerce flows per product contract.
- JNBK records participant communications and participant-entered terms for external artifacts. It does not replace managed payment truth.
- Managed checkout, payment, refund, settlement, and OTO shipping use `MANAGED_JNBK_COMMERCE` machines.

No workspace field, transition, notification, export, review, moderator action
or analytics event may create a peer order, reserve inventory for payment,
collect money, fund a milestone, book a shipment, execute a refund, release a
payout, or represent a peer outcome as JNBK truth.

## Domain labels and invariant copy

| Domain | Public noun | Participants | Source snapshot | Completion wording |
|---|---|---|---|---|
| Shop | External Deal Workspace | buyer and seller | listing plus accepted offer or seller-accepted bid proposal | `participant_reported_complete` |
| Services | External Engagement Workspace | client and provider | inquiry/brief, service/package and accepted proposal | `participant_reported_complete` |

Every workspace, schedule, amount breakdown, participant acknowledgement and
reference export displays this persistent truth notice:

> Terms, payment, delivery and outcome information is supplied by participants.
> JNBK did not process or independently verify the transaction.

Context-specific labels add **User-arranged payment**, **User-arranged delivery
or handoff**, and **Participant-reported - not verified by JNBK**. They cannot
be hidden in a tooltip, collapsed section or terms-only link.

## Aggregate and immutable identity

A workspace is a private, participant-bound communication aggregate. Its
immutable identity fields are:

| Field | Contract |
|---|---|
| `workspaceId` | opaque stable ID; never reused |
| `referenceId` | immutable human-safe support/reference ID, non-sequential and non-authorizing |
| `domain` | `SHOP` or `SERVICES`; immutable |
| `participantIds` | exactly the server-resolved parties for v2; role attribution is immutable after activation |
| `conversationId` | authorized parent conversation; possession does not grant access |
| `sourceType` / `sourceId` | listing plus offer/bid, or inquiry/brief plus proposal |
| `sourceSnapshotId` | immutable accepted source revision |
| `createdBy` / `createdAt` | server-derived actor and time |
| `workspaceVersion` | monotonically increasing optimistic-concurrency version |
| `policyVersion` / `disclaimerVersion` | policy and copy accepted for the relevant action |
| `auditReference` | append-only audit stream reference, not exposed as an enumerable object key |

Seller/provider public display data may refresh for presentation, but the
participant IDs and accepted source snapshot never mutate. A deleted, paused,
archived or moderated source remains represented by a minimum retained
snapshot, subject to retention and legal hold. It is never silently replaced
with the current listing, service, package, offer or proposal.

## Required workspace sections

All sections use actor-specific projections and a stable revision history.

| Section | Required content and boundary |
|---|---|
| Source snapshot | Shop listing or Services proposal/package/brief fields as accepted, source version, timestamp and attribution |
| Participants | minimum display identity, workspace role and applicable trust-label definitions; no unrelated private profile or masked-auction identity leak |
| Proposal history | accepted offer/bid proposal or Services proposal plus immutable revisions and expiry/withdrawal facts |
| Terms | agreed price reference, currency, quantity or unit basis, scope, exclusions, expected timing, revision allowance and participant cancellation terms |
| Amount breakdown | versioned line items, participant-entered discount and delivery amount, plus seller/provider-entered tax amount; calculated under the [payment schedule contract](external-payment-schedule.md) |
| Arrangement | Shop pickup/delivery preference or Services requirements, deliverables, revisions and calls; informational and participant-authored |
| External payment schedule | zero or more private, versioned entries; never a JNBK receivable, ledger or collection instruction |
| Attachments and evidence | governed references with author, purpose, scan state, access and retention metadata |
| Messages | authorized conversation projection; no notification or export may widen membership |
| Acknowledgements | explicit statements governed by the [participant acknowledgement contract](participant-acknowledgements.md) |
| Reports and blocks | participant safety actions, conflict indicators and actor-safe case status; no promised financial remedy |
| Revision history | immutable terms/schedule/link/acknowledgement revisions with actor, reason, server time and supersession |
| Review eligibility | policy-derived interaction eligibility from the [review contract](review-eligibility.md), never proof of payment or completion |
| Closure | each participant's attributed report and communication-state outcome; no unqualified `completed`, `paid`, `delivered` or `refunded` |

## Shared lifecycle

The lifecycle describes the JNBK communication artifact only.

```text
draft -> proposed <-> revised -> acknowledged -> active
active -> participant_reported_complete

draft/proposed/revised -> withdrawn | declined | expired
acknowledged/active/participant_reported_complete
  -> cancelled | disputed | reported | blocked | archived
archived -> reopened
disputed/reported/blocked -> archived
```

`reported` and `blocked` can also be modeled as restrictions/overlays when the
workspace must preserve its underlying communication state. The API returns
both `lifecycleState` and active `restrictionStates`; a single display status
must not erase participant reports or case history.

| State | Meaning | Allowed actors and conditions |
|---|---|---|
| `draft` | private terms are being composed and have not been sent | initiating participant; no counterparty acknowledgement |
| `proposed` | a version was explicitly sent to the counterparty | proposer; current participation, source and version |
| `revised` | a participant supplied a replacement terms version | either participant while revision is allowed; prior version remains immutable |
| `acknowledged` | both participants explicitly acknowledged the exact same terms version | server-derived from two valid acknowledgements; no automatic acknowledgement |
| `active` | participants chose to use the acknowledged workspace for coordination | either participant requests activation; current mutual terms acknowledgement required |
| `participant_reported_complete` | at least one participant says their interaction is complete | actor-attributed statement; disagreement remains visible; not JNBK verification |
| `withdrawn` | proposer withdrew an unacknowledged version | proposing participant before mutual acknowledgement |
| `declined` | recipient declined the current proposal | recipient before mutual acknowledgement |
| `expired` | current proposal expiry passed by server time | server-derived; a new proposal/version is required |
| `cancelled` | one or both participants report that this JNBK workspace is no longer active | attributed cancellation; it does not cancel or reverse an external arrangement |
| `disputed` | a participant opened a conflicting-outcome or safety dispute | either participant; underlying reports remain attributed |
| `reported` | a trust-and-safety report affects the workspace | reporter plus case system; reporter identity is protected per policy |
| `blocked` | block/restriction policy disables applicable interaction | participant or trust-and-safety action; existing evidence remains governed |
| `archived` | hidden from the default active list, read-only except allowed safety/export/reopen actions | participant after close/cancel/report outcome, or retention/moderation policy |
| `reopened` | a prior archived workspace is restored as a communication artifact | both participants where relationship permits, or scoped support for a case; it returns through a new revision/acknowledgement |

### Transition rules

1. The server validates identity, capability, participation, current state,
   expected version, restriction/risk gates, rate policy, strict schema and
   idempotency key in one race-safe command.
2. Acceptance of a Shop offer/bid proposal or Services proposal creates at most
   one workspace for the accepted source revision. A replay returns the same
   `workspaceId`; a different payload under the same key is
   `IDEMPOTENCY_CONFLICT`.
3. `acknowledged` is derived only when both current participants acknowledge
   the same immutable terms hash and version. A message read, link visit,
   attachment download, call join or notification tap is never acknowledgement.
4. Activating, closing, cancelling, archiving or reopening changes only the
   JNBK communication artifact. It has no external legal, payment, shipment,
   delivery, refund or payout side effect.
5. `participant_reported_complete` stores a report for each actor. One report
   cannot overwrite the other; incompatible reports render a visible conflict.
6. A material terms revision after acknowledgement supersedes that version,
   returns the workspace to `revised`, invalidates derived mutual
   acknowledgement, and requires both participants to acknowledge again.
7. Reopening never edits history. It creates a new workspace lifecycle epoch
   and proposed terms version. Existing reports, documents and audit references
   retain their original epoch.
8. Moderation may restrict visibility, remove unsafe content, quarantine an
   attachment or link, preserve evidence and limit accounts. It cannot author,
   edit or confirm a participant's external transaction statement.

## Terms, line items and totals

The workspace stores amounts as reference terms, never as an amount payable to
JNBK. A terms version includes:

- one ISO 4217 currency per breakdown;
- line item ID, title, description, quantity, unit reference, unit amount and
  calculated line amount;
- one or more participant-entered fixed or subtotal-percentage discounts, each
  with stable ID, attribution and derived amount;
- participant-entered delivery/handoff amount, where applicable;
- seller/provider-entered tax amount and attribution;
- reference total and calculation-policy version;
- optional deposit/installment/milestone-style allocation through the external
  payment schedule; and
- scope, exclusions and external cancellation terms.

Client preview and server calculation use the deterministic rules in
[External Payment Schedule](external-payment-schedule.md). The server result is
canonical and both clients display:

> Calculated from participant-entered terms. Not verified by JNBK.

JNBK does not calculate or certify Saudi tax compliance. A seller/provider-entered
tax amount does not make any JNBK-generated peer reference document a tax
invoice.

## Domain-specific content

### Shop

The Shop projection includes the listing snapshot, accepted private-offer
history or seller-accepted external auction proposal, agreed price reference,
quantity, line items, discount, user-arranged pickup/delivery notes and
participant evidence. Offer or bid acceptance never creates checkout,
inventory payment reservation, shipment, buyer protection or enforceable
payment rights from JNBK.

Listing edits after workspace creation do not mutate the snapshot. The current
listing may be closed, paused, archived or moderated independently. Any
availability or handoff report remains seller/participant-attributed.

See [Shop private offers and auctions](../shop/private-offers-and-auctions.md)
and [listing lifecycle](../shop/listing-lifecycle.md).

### Services

The Services projection includes the accepted proposal snapshot, selected
package/pricing mode, scope, exclusions, requirements, checkpoints,
deliverables, revision allowance and events, Zoom call references, external
schedule, participant acknowledgements and evidence.

Checkpoint amounts are participant-entered allocation references only.
Requirements are `shared`; deliverables are `shared`; a client may
`acknowledge_received` or request revision. Those states do not mean funded,
paid, quality accepted, delivered or completed by JNBK.

See [Services proposals](../services/inquiries-briefs-proposals.md) and
[requirements, milestones and deliverables](../services/requirements-milestones-deliverables.md).

## Participant actions

All actions are available on web and mobile through the same versioned command
contract. Domain role names do not grant cross-workspace access.

| Action | Buyer/client | Seller/provider | Availability and consequence |
|---|---|---|---|
| read workspace | recorded participant | recorded participant | actor-specific DTO; restricted/retained views follow policy |
| propose or revise terms | yes | yes | allowed states only; new immutable version; re-acknowledgement after material change |
| acknowledge terms | yes, for self | yes, for self | exact version/hash and explicit confirmation |
| activate | request | request | only after mutual acknowledgement |
| manage line items/schedule | according to current terms edit role | according to current terms edit role | strict parent binding; material change invalidates acknowledgement |
| share attachment/evidence | yes | yes | purpose-bound upload, scan and participant visibility |
| add requirements | Services client; Shop arrangement note | provider may respond | communication only |
| share deliverable | may share supporting evidence | Services provider; Shop seller may share handoff evidence | `shared`, not verified delivered |
| request revision | Services client under recorded allowance; either party may request terms revision | provider may respond or propose scope change | no automatic entitlement or refund |
| schedule/join call | Services participant | Services participant | exact meeting participation and short-lived credential |
| report own outcome | yes | yes | separately attributed; conflict is preserved |
| withdraw/decline/cancel | actor/state-specific | actor/state-specific | JNBK artifact only; no external reversal |
| report/block | yes | yes | immediate safety effects per policy; no financial remedy promise |
| archive/reopen | according to lifecycle | according to lifecycle | new epoch/version on reopen |
| request export/delete | own rights and policy | own rights and policy | other participant, legal hold and minimum audit rights are evaluated |

## Conflicting reports and disputes

- The API preserves `actorId`, role, statement code, target version, evidence
  references and server timestamp for every report.
- Contradictory payment, receipt, handoff, delivery, scope or completion reports
  are displayed side by side as participant statements. JNBK does not pick a
  financial or logistics truth.
- Opening a dispute pauses risky optional actions and can pause review
  publication, but never promises arbitration, refund or recovery of funds.
- Trust and Safety may decide platform-policy outcomes: content removal,
  warning, feature restriction, suspension, evidence preservation or case
  closure. The outcome must say it is a platform safety decision.
- Appeals challenge moderation outcomes, not an external payment or contractual
  fact. Appeal access is actor-safe and all decisions are audited.

## Version, idempotency and ordering

Every mutation carries:

- `expectedWorkspaceVersion`;
- a client-generated high-entropy `idempotencyKey` scoped to actor, command and
  workspace;
- exact child ID/version for schedule entries, links, documents,
  acknowledgements, deliverables and reports; and
- a server-issued command timestamp/correlation ID in the response.

The repository performs a conditional state/version update and appends the
event/outbox record atomically. The same actor/key/payload returns the original
result without duplicate revision, notification or export. Key reuse with a
different command or payload fails. Stale versions return a safe
`VERSION_CONFLICT` plus a refresh hint, never an automatic replay. Server time
orders authoritative lifecycle events; client time is display metadata only.

## Authorization, privacy and realtime

- Current internal identity plus exact stored participation is mandatory on
  every read, mutation, attachment delivery, export, Socket.IO join/event and
  notification.
- Child resources are loaded through the authorized workspace. Valid child IDs
  cannot be rebound across workspaces.
- Public listing/service pages expose no workspace, participant, offer,
  schedule, link, attachment, acknowledgement, report or review-eligibility
  detail.
- Participant DTOs minimize contact information, evidence metadata, internal
  risk signals and other-side private profile data. Masked auction identities
  stay masked outside the resulting buyer/seller workspace.
- Socket.IO uses short-lived tickets and revalidates participation, lifecycle,
  block/restriction and device/session state under the
  [realtime security contract](../../07-security/realtime-chat-security.md).
- Push, email and lock-screen notifications use safe text such as **Workspace
  updated**. They do not expose amount, URL/hostname, evidence, dispute text,
  contact details or the other participant's private identity.
- External links follow the
  [External Payment Link Policy](external-payment-link-policy.md); attachments
  and exports remain private, scan-gated and short-lived.

## Audit and analytics

Audit events record actor, role/capability, workspace and child reference,
command, source and result state/version, material before/after fields or
digests, reason/purpose, policy/disclaimer version, idempotency/correlation ID,
server time, notification-outbox result and moderation context. Sensitive
values, message bodies, raw URLs, evidence content and private contact data are
redacted from general logs.

Analytics may count workspace starts, revision/acknowledgement latency, active
workspaces, participant reports, reports/blocks and feature reliability using
opaque IDs and allowlisted metadata. It must not emit peer GMV, revenue,
earnings, paid amount, shipment, refund, payout or verified completion.

## Retention, export and deletion

Data classes are independently configurable:

| Class | Examples | Required behavior |
|---|---|---|
| ordinary communication | messages and low-risk arrangement notes | purpose-limited lifecycle and deletion job |
| workspace core | identities, snapshots, revisions and state events | participant access; version preservation; configurable expiry |
| private links | link versions, risk decisions and reports | participant-only; revoked delivery; minimum abuse/audit record |
| acknowledgements | statement versions and supersession | immutable attribution; no silent rewrite |
| participant documents | invoices, receipts, deliverables and evidence | scan/governance, purpose access, derivatives deletion |
| moderation case | reports, case evidence and decisions | assigned role/purpose, appeal and hold handling |
| audit/security | authorization denials and sensitive commands | restricted access and integrity protection |
| mobile cache | workspace DTOs, thumbnails and files | encrypted where sensitive, bounded TTL, logout/revocation purge |

Exact durations remain open for Saudi legal approval under `OD-019` in the
owner decision register.
Indefinite default retention is prohibited. A legal hold is a scoped overlay
with authority, reason, custodian, start/review/end dates and audit; it overrides
ordinary deletion only for the held material. Export/delete workflows evaluate
both participants' rights, ongoing cases, legal holds, backups, derivatives and
minimum non-content audit records.

## Web and mobile parity

Web responsive and native mobile surfaces expose the same lifecycle values,
versions, participant attribution, warnings and available commands. Tables may
become cards, but no amount, due date, attribution, conflict, policy warning or
action consequence is lost. Mobile deep links reauthorize the workspace and
child at open time; push payload possession is insufficient.

Offline mobile may save a local draft with its base version. It cannot activate,
acknowledge, report payment/receipt/completion, follow an external link, publish
a review or mutate evidence until online authorization and current-version
validation succeed. Background/resume refreshes membership, restrictions and
link/document governance before showing sensitive content.

## Moderation and release gates

Before public release, Product, Security, Trust and Safety, Operations, Privacy
and Saudi legal review must approve the External Deal Policy, External
Engagement Policy, Offers Policy, External Auction Policy, External Payment
Information Policy, Review Policy, Contact Information Policy, Evidence and
Retention Policy, Prohibited Items Policy, Prohibited Services Policy, Paid
Placement Disclosure Policy and Trust Badge Definitions. These are policy
requirements, not legal advice or a claim of legal approval.

Open release gates include exact retention periods (`OD-019`), external payment
schedule policy (`OD-020`), document terminology/issuer/tax responsibility
(`OD-021`), payment-link eligibility (`OD-022`), public/contact sharing rules
(`OD-016`), review activation parameters (`OD-018`), seller/provider
verification tiers and all separate JNBK-owned subscriptions or boosts. See the
owner decision register. No
open gate permits managed peer commerce.

## Required negative and adversarial tests

At minimum, test:

1. unauthenticated, non-participant, removed participant and cross-workspace
   reads/mutations/exports/Socket.IO joins fail without enumeration;
2. listing, proposal, conversation, workspace and child-ID swapping fails;
3. stale version, accept/create race, duplicate idempotency key, reordered
   realtime event and notification retry produce one ordered result;
4. offer/proposal acceptance creates one workspace and no cart, order, payment
   attempt, reservation, shipment, refund, payout, ledger or entitlement;
5. material terms/schedule/link changes invalidate affected acknowledgements;
6. one participant's report cannot become the other participant's or JNBK's
   report, and conflicting reports remain visible;
7. UI/API/export/notifications never use unqualified `paid`, `funded`,
   `shipped`, `delivered`, `refunded`, `payout`, `escrow`, `protected` or
   `completed` for the peer interaction;
8. attachment scan pending/error/rejected, expired retention, legal hold,
   signed-URL replay and child-parent swap fail safely;
9. malicious URL, QR, redirect, SSRF, homograph, bidi/Unicode and phishing
   cases follow the external-link policy;
10. block/report/moderation and appeal enforce actor-safe visibility without
    editing participant truth or promising a financial remedy;
11. review eligibility cannot be created by payment link click, uploaded
    receipt, external amount, one-sided completion report, admin override or
    historical managed order;
12. notification, analytics, audit, error and cache projections leak no raw
    URL, payment/contact data, evidence, competing proposal or hidden identity;
13. web and mobile return the same authorized states/actions and reject stale
    offline replay; and
14. every historical peer checkout/payment/shipping/refund/payout route remains
    absent or returns a stable fail-closed response with no side effect.

These tests supplement the
[security test matrix](../../07-security/security-test-matrix.md). Passing
documentation review is not runtime evidence or release approval.
