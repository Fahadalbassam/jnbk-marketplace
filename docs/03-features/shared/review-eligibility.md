---
title: "Cross-Domain Review Eligibility Contract"
status: "POLICY-GATED CANDIDATE - OD-018 AND SAUDI LEGAL REVIEW OPEN"
owner: "Product / Trust and Safety / Legal / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Review eligibility

Reviews describe a participant's experience with another participant or the
advertised item/service after a JNBK-observed interaction. They are not
**verified purchase**, **verified client**, **paid**, **delivered** or
**completed** reviews because peer payment, delivery and performance occur
outside JNBK.

The candidate activation basis is an acknowledged
[external workspace](external-deal-workspace.md) plus a minimum anti-sybil
interaction threshold. Exact windows, thresholds, visibility and appeal
parameters remain open under `OD-018` in the
owner decision register and
require Saudi legal review.

Every eligible/published review and aggregate context displays:

> Based on a JNBK-documented interaction. External payment, delivery and
> completion were not verified by JNBK.

No receipt, invoice, payment link, payment schedule amount, participant payment
report or historical managed order is required or accepted as JNBK transaction
proof.

## Review subjects and both-side eligibility

| Domain and reviewer | Candidate subject | Public/private posture | Qualifying relationship |
|---|---|---|---|
| Shop buyer participant | seller; source listing/item experience where policy permits | seller/listing review may be public after moderation | buyer and seller are exact participants in the qualifying Shop workspace |
| Shop seller participant | buyer conduct as counterparty | counterparty-conduct visibility requires explicit Privacy/Review Policy approval; never exposes private buyer profile by default | same exact Shop workspace |
| Services client participant | provider; source service/package experience | provider/service review may be public after moderation | client and provider are exact participants in the qualifying Services workspace |
| Services provider participant | client conduct as counterparty | counterparty-conduct visibility requires explicit Privacy/Review Policy approval; never exposes private client profile by default | same exact Services workspace |

One composite submission may contain an actor rating and source item/service
rating only when the policy defines both subjects. It still consumes one
eligibility grant per reviewer, workspace and subject. Seller/provider reviews
of buyers/clients must not become a public blacklist or expose inferred
transaction, payment, location, identity or contact data.

Self-review, same-internal-user review, review of a non-counterparty, review of a
competing proposal/bid participant, and review transferred from another
workspace are always ineligible.

## Eligibility states

```text
not_eligible -> pending_interaction -> eligible -> used
pending_interaction/eligible -> paused_case | revoked
eligible -> expired
paused_case -> eligible | revoked | expired
```

| State | Meaning |
|---|---|
| `not_eligible` | no qualifying current relationship or a permanent exclusion applies |
| `pending_interaction` | exact workspace relationship exists but acknowledgement, interaction-age or anti-sybil threshold is incomplete |
| `eligible` | current server policy grants one bounded review opportunity for a specific reviewer/workspace/subject |
| `used` | the grant created a review; later edits use the review version contract and cannot create another review |
| `paused_case` | publication/submission is temporarily paused for a scoped open safety, account-integrity or moderation case |
| `expired` | the configured review window ended by server time |
| `revoked` | the relationship was voided for platform abuse, wrong binding or policy disqualification; reason and appeal path are actor-safe |

Eligibility is a server-derived grant, not a boolean supplied by web/mobile or
stored on a reviewable profile as permanent truth.

## Candidate eligibility algorithm

The server may issue `eligible` only if all mandatory conditions hold:

1. **Exact participants:** reviewer and subject are the distinct current or
   policy-recognized historical participants of one authorized workspace.
2. **Exact subject binding:** seller/provider and listing/service/package
   subjects match the immutable source snapshot; IDs cannot be substituted.
3. **Acknowledged relationship:** both participants explicitly acknowledged
   the same qualifying terms version under the
   [Participant Acknowledgement Contract](participant-acknowledgements.md), and
   the workspace reached `active`.
4. **Minimum interaction:** both accounts produced the configured minimum
   allowlisted JNBK-observed, participant-authored interaction after that
   acknowledgement and the configured minimum interaction age has elapsed.
5. **No excluded origin:** the relationship was not created only from a draft,
   rejected/declined/withdrawn/expired proposal, voided auction bid, test/admin
   seed, imported legacy managed order or JNBK-owned monetization purchase.
6. **Integrity/risk:** reviewer account, subject account and relationship pass
   current account-state, abuse, duplicate, linked-account, collusion and
   platform-integrity gates.
7. **Case policy:** no current hold requires `paused_case`; a participant's
   unilateral block alone cannot erase already-earned eligibility.
8. **Window:** server time is inside the configured earliest/latest submission
   window.
9. **Uniqueness:** no prior non-deleted eligibility consumption exists for the
   exact reviewer/workspace/subject tuple.
10. **Policy gate:** Review Policy version, domain rollout and legal approval
    are effective.

Allowed minimum-interaction signals may include bounded participant messages,
Shop arrangement-note acknowledgement, Services requirement/checkpoint/
deliverable/revision activity or authorized call coordination. The policy
counts presence of interaction, not message content or money.

The following never satisfy or accelerate the threshold:

- an external payment link create/view/click, QR scan or browser return;
- a schedule amount/due date or sent/received/mutual payment report;
- an uploaded quotation, invoice, receipt, payment confirmation, delivery
  document or contract;
- one-sided or mutual `participant_reported_complete`;
- listing/service price, tax, delivery amount or GMV inference;
- a JNBK-owned boost/subscription/payment;
- a historical managed checkout/order/payment/shipment/refund;
- admin/manual assertion without qualifying JNBK event evidence; or
- notification delivery/open, page view, save/watchlist or analytics event.

Participant completion reports can provide review invitation timing only after
the independent eligibility conditions are met. They are not transaction proof.

## Parameter registry

Exact values remain unset until `OD-018` and Saudi legal approval. They must be
versioned configuration, not environment-variable folklore or client logic:

| Parameter | Required decision |
|---|---|
| `minimumInteractionAge` | earliest time after qualifying mutual terms acknowledgement |
| `minimumInteractionSignalsByRole` | allowlisted count/type for each participant without inspecting private content |
| `reviewWindowLength` | latest submission/edit period |
| `reviewSubjectsByDomain` | seller/listing/buyer and provider/service/client combinations |
| `counterpartyReviewVisibility` | public, subject-only, trust-signal aggregate or deferred |
| `ratingDimensions` | allowed experience dimensions and labels |
| `casePauseRules` | which case states pause submission/publication and maximum review cadence |
| `riskThresholds` | account age, verification tier, linked-account/collusion and rate policy |
| `editAndRemovalWindow` | participant correction/deletion behavior, subject to retention/hold |
| `invitationCadence` | minimal, non-coercive notification count and cooldown |
| `appealSLA` | eligibility/moderation appeal process and owner |

Missing, ambiguous, expired or unapproved configuration fails closed for new
eligibility. Existing reviews follow the recorded policy version and current
moderation/legal restrictions.

## Eligibility grant schema

| Field | Requirement |
|---|---|
| `eligibilityId` | opaque stable ID; private and non-authorizing |
| `reviewerParticipantId` / `reviewerRole` | server-derived reviewer |
| `subjectType` / `subjectId` | exact seller/listing/buyer/provider/service/client subject |
| `workspaceId` / `workspaceEpoch` | qualifying authorized relationship |
| `sourceSnapshotId` | immutable listing/service/proposal source binding |
| `qualifyingTermsVersion` / `termsDigest` | exact mutual acknowledgement target |
| `basisCode` | `ACKNOWLEDGED_JNBK_INTERACTION`, never transaction/payment verification |
| `basisEventRefs` | minimum allowlisted opaque event references; no message/document content |
| `state` / `reasonCode` | eligibility state and actor-safe reason |
| `eligibleAt` / `expiresAt` | server-derived window |
| `policyVersion` / `disclosureVersion` | effective Review Policy and public disclosure |
| `riskDecisionRef` | restricted risk result reference, not exposed publicly |
| `consumedByReviewId` / `consumedAt` | one-time use binding |
| `version` | optimistic-concurrency version |
| `createdAt` / `updatedAt` | server times |

An eligibility read returns only grants belonging to the current reviewer and
minimum subject context. The review subject cannot enumerate pending reviewer
grants. Public DTOs expose only the disclosure on an actually published review.

## Review creation and lifecycle

```text
draft -> submitted -> published
submitted/published -> under_review
draft/submitted/published -> withdrawn
under_review -> published | restricted | removed
restricted/removed -> published on successful appeal
published -> superseded by edit
```

Review text/rating versions are immutable and linked by supersession. A
participant may draft locally, but server submission atomically validates and
consumes the eligibility grant. A replay returns the same review. A parallel
attempt cannot create two reviews.

| Action | Actor | Required behavior |
|---|---|---|
| list own eligibility | reviewer | actor-owned grants only; safe reason and expiry |
| create review | eligible reviewer | exact unconsumed grant, current version/window/risk, strict rating/text schema |
| edit review | original reviewer | allowed window/state, expected review version; immutable new version |
| withdraw/request deletion | original reviewer | policy/retention/hold evaluation; public removal where allowed |
| report review | authenticated eligible viewer/subject | bounded reason, dedupe/rate and optional governed evidence |
| respond | review subject if policy enables | one bounded response/version; no private disclosure or retaliation |
| moderate | scoped reviewer | assigned policy/case, actor-safe DTO, reason and audit |
| appeal | reviewer or subject as affected | exact decision, bounded grounds/evidence, independent scoped review |

The published label must say **JNBK-documented interaction**, never **Verified
purchase**, **Verified order**, **Verified booking**, **Paid client**, **Payment
confirmed** or **Completed by JNBK**.

## Content, ratings and privacy

Reviews and responses must not disclose:

- payment link/hostname, bank/payment handle, amount, tax, schedule state or
  claimed external payment status;
- private messages, proposal/offer/bid amounts, counteroffers, masked auction
  identities, contact details, address/location or meeting credentials;
- participant document/evidence contents or report/moderation details;
- sensitive personal data, credentials, OTP/PIN/CVV/card/bank data;
- defamatory threats, harassment, extortion, doxxing, prohibited content or
  incentives conditioned on review change/removal; or
- unsupported JNBK guarantee, protection, verification or refund claims.

Public reviewer identity uses the approved public display projection and
privacy policy; it never reveals the workspace/reference ID. A review subject
can know which direct counterparty submitted a review only under the approved
Review/Privacy Policy and receives no hidden identity, device, risk or contact
data.

Rating dimensions should describe observable interaction such as communication,
description/scope clarity and coordination. Avoid dimensions named **payment
success**, **verified delivery**, **funded milestone** or **completed order**.
Aggregates include only current publishable reviews, publish sample size and
the same interaction-not-verification disclosure. Suppressed/restricted
reviews and risk signals cannot leak through count/differencing.

## Conflicts, disputes, blocks and retaliation

- A participant can report or block at any time without waiting for review
  eligibility. Reviews are not the safety/dispute channel.
- An open case may pause submission/publication only under a defined,
  time-bounded and viewpoint-neutral policy. It cannot automatically suppress a
  negative review because the subject filed a report.
- A unilateral external-payment, delivery or completion disagreement is not
  proof that either review is false. Moderation evaluates review-policy content
  and platform integrity, not the external debt/performance dispute.
- Blocking cannot be used by the subject to revoke an already qualifying
  relationship. The reviewer uses a no-contact review flow; notifications and
  responses respect block policy.
- Review solicitation, discounts, threats, retaliation, coordinated review
  rings, account farms, reciprocal-rating patterns and repeated create/archive
  workspaces are abuse signals.
- Moderators may restrict/remove content, suspend review capability, preserve
  evidence and take account action. They cannot convert a review into verified
  transaction truth or promise an external refund/remedy.
- Appeals provide actor-safe reason, evidence submission and audit. Eligibility
  is restored only by re-evaluating qualifying JNBK evidence under the recorded
  policy, never by uploading external payment proof.

## Authorization, version, idempotency and rate controls

Every eligibility/review command enforces identity, capability, exact
reviewer/workspace/subject relationship, state and expected versions, rollout,
risk/case gates, named multi-key rate policy, strict schema/unknown-field
rejection, actor-specific DTO, audit and idempotency.

Eligibility is calculated server-side. Client-supplied `eligible`, reviewer ID,
subject ID, workspace ID, interaction count, completion/payment state, rating
aggregate or moderation state is ignored/rejected. Child resources are loaded
through the exact authorized grant/review parent.

Create consumes the grant and writes the review/audit/notification outbox in one
conditional unit. The key is scoped to reviewer, grant and command. Same
key/payload returns the original; another payload fails. Edits and moderation
commands use separate keys and expected versions. Server time controls windows.

Limits combine account, role, subject, workspace, device/session, trusted
network, text/media similarity, linked-account/collusion signals, reports,
moderator and global budgets. Reconnect, endpoint aliases, account farms,
network rotation and create-withdraw cycles cannot reset all limits. Risk
friction never grants eligibility.

## Notifications, audit and analytics

Eligibility invitation copy says **You can review a JNBK-documented
interaction** and includes the non-verification disclosure in the authenticated
surface. Push/email previews omit the subject where sensitive, workspace,
amount, item/scope details, completion/payment claims, review draft, report
reason and moderation evidence.

Subjects receive minimal publication/report/moderation notices under block and
safety policy. They do not receive eligibility timing before publication or
internal risk/reporter information.

Audit records eligibility policy/version, actor, workspace/source/subject
references, basis event IDs, state/version, window, risk/case reason reference,
grant consumption, review/moderation versions, idempotency/correlation ID and
server time. Content lives in the governed review record, not general logs.

Analytics may count eligibility funnel, submission, ratings, moderation and
appeal outcomes using opaque IDs and allowlisted attributes. It must not infer
GMV, paid conversion, delivery, refund, provider earnings or transaction
completion. JNBK-owned paid placement cannot alter eligibility, ranking weight
or moderation priority without an independently approved, disclosed policy;
paying JNBK never buys a positive review or review removal.

## Retention, export and deletion

Eligibility basis references, reviews/versions, responses, reports, moderation
and appeals, evidence, audit/security records and mobile caches are separate
retention classes. Purpose limitation, access auditing, deletion jobs,
legal-hold overlay, reviewer/subject export-delete rights, derivative/search/
aggregate updates and cache/backup handling are mandatory.

Exact durations remain open under `OD-019` and require Saudi legal approval.
Removing public review content updates aggregates/search and revokes cached
delivery while retaining only policy-approved minimum case/integrity metadata.
A legal hold is scoped, justified, reviewed and audited; it does not keep a
review public or make its external facts verified.

## Web and mobile parity

Responsive web and native mobile show the same eligibility reason, subject,
window, disclosure, rating dimensions, content rules, moderation state and
actions. Tables may become cards without dropping expiration, attribution,
restriction or appeal information.

Mobile deep links and notifications reauthorize the eligibility/review and
refresh policy, block/case, risk and version state. Offline drafts are allowed
without an authoritative grant reservation, but submission/edit/report/appeal
requires an online current-version command. Logout, device revocation,
restriction, expiry and deletion purge protected caches. Arabic/RTL and English
views preserve rating direction, chronology, subject/reviewer roles and
accessible disclosure.

## Release and legal gates

Activation remains blocked until:

- the owner closes `OD-018` with exact subjects, thresholds, windows,
  visibility, dimensions, case pause, edit/removal and appeal rules;
- Saudi legal review approves the Review Policy, External Deal Policy, External
  Engagement Policy, Offers Policy, External Auction Policy, Contact
  Information Policy, Evidence and Retention Policy and review/disclosure copy;
- Privacy approves public identity, buyer/client counterparty review treatment,
  profiling/risk, export/delete and aggregate privacy;
- Trust and Safety approves content/moderation, retaliation, sybil/collusion,
  report, appeal and operational capacity;
- Security approves authorization, grant consumption, rate/risk, audit and
  web/mobile adversarial evidence; and
- Product research validates that **JNBK-documented interaction** is understood
  and never mistaken for a verified transaction.

This specification is not legal advice and does not claim Saudi legal approval.

## Required negative and adversarial tests

Test at minimum:

1. draft/rejected/withdrawn/declined/expired/voided proposal, message-only,
   one-sided acknowledgement and non-active workspace remain ineligible;
2. payment link click/QR/browser return, schedule amount/report, receipt/invoice,
   completion report, historical order and JNBK-owned purchase cannot grant or
   accelerate eligibility;
3. self-review, same user in multiple roles, non-counterparty, competing
   bidder/proposer, workspace/source/subject ID swap and transferred grant fail;
4. non-participant/public grant enumeration, reviewer ID spoof, subject reading
   pending reviewer grants and client-mass-assigned eligibility fail safely;
5. stale grant/review version, simultaneous double submission, duplicate/reused
   idempotency key, edit/window race, server clock boundary and reordered event
   produce one deterministic result;
6. one-per-reviewer/workspace/subject uniqueness across web/mobile, endpoint
   aliases, workspace reopen/relist, review withdrawal and account merge/link;
7. account farms, shared devices/networks, collusion rings, reciprocal reviews,
   text/media duplication, incentive/extortion and report/appeal flooding;
8. subject block/report cannot erase earned eligibility or automatically
   suppress criticism; open case pause is scoped, time-bounded and appealable;
9. private amount, link, message, proposal/bid, document/evidence, contact,
   location, meeting, report or masked identity in review/response/public DTO;
10. XSS, URL/contact obfuscation, bidi/Unicode spoofing, harassment, doxxing,
    prohibited content and misleading JNBK verification/protection claims;
11. **Verified purchase**, **paid**, **funded**, **delivered**, **refunded** or
    unqualified **completed** copy in badges, filters, aggregate, SEO/schema,
    notifications, export, admin or analytics;
12. moderator/public-host/role/target misuse, manual eligibility fabrication,
    hidden content edit, paid-placement influence and audit omission;
13. retention/delete/legal-hold race, aggregate/search/cache stale after removal,
    mobile offline/revoked-device replay and notification privacy leak; and
14. web/mobile/Arabic/English/RTL/accessibility mismatches in disclosure,
    rating direction, window, state, report or appeal actions.
