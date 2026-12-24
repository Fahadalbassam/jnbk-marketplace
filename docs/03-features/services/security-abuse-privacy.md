---
title: "Services Security, Abuse, Privacy, and Retention"
status: "OWNER-APPROVED BASELINE — SECURITY, SAUDI LEGAL, AND RELEASE APPROVAL REQUIRED"
owner: "Security / Privacy / Trust and Safety / Services / Mobile / Operations"
applies_to: "services"
canonical: true
last_reviewed: "2026-08-04"
---

# Services security, abuse, privacy, and retention

## Security objective and fail-closed boundary

Services implements **`MANAGED_JNBK_COMMERCE`** for managed engagements. Security protects identity, discovery, provider onboarding, Gig publication, managed checkout integrity, delivery/revision/acceptance/dispute workflow, governed documents/evidence, reporting, and moderation.

Managed payment, pending liability, refund cases, and settlement cases follow the same fail-closed backend-truth model as Shop. External-engagement artifacts (where still permitted) must not be conflated with managed checkout truth.

Historical external-only payment copy applies **only** to
[supplemental external-artifact documents](pages-actions-matrix-external-artifacts.md),
not managed engagements.

## Managed outcome and payment truth

Managed engagements use backend-confirmed **`captured`** payment and delivery
state machine outcomes (`accepted`, `auto-accepted`, `disputed`) — not
`participant_reported_complete` as the primary terminal state.

| Truth | Source |
|---|---|
| Paid/captured | Backend NeoLeap/Al Rajhi reconciliation only |
| Engagement active | After confirmed capture |
| Delivery complete | Provider delivery event + client accept or auto-accept |
| Refund | Refund case execution reference |
| Settlement | Settlement case after eligibility |
| Pending liability | Internal ledger after capture |

Admins may operate **governed refund and settlement cases** with approval,
execution reference, and audit. Admins **cannot** invent capture, bypass provider
confirmation, or mark external schedule reports as paid.

`participant_reported_complete` may exist only on **historical external-artifact**
workspaces (`canonical: false` docs).

Normative dependencies: [security constitution](../../07-security/security-constitution.md), [API/browser security](../../07-security/api-browser-security.md), [realtime security](../../07-security/realtime-chat-security.md), [uploads security](../../07-security/uploads-r2-cloudmersive.md), [rate-limit policy](../../07-security/rate-limit-abuse-policy.md), [managed pages-actions-matrix](pages-actions-matrix.md), [payments security](../../07-security/payments-webhooks-ledger.md), [retention policy](../shared/retention-policy.md).

## Threat model

| Threat family | Representative attacks | Required invariant |
|---|---|---|
| identity and authorization | Auth0 subject confusion, account linking takeover, role/capability forgery, BOLA/IDOR across briefs/proposals/engagements, child-parent ID swap, old participant access | Authoritative internal principal plus capability, exact owner/current-participant relation, parent binding, state/version, risk/block/moderation checks, actor-safe DTO |
| negotiation/state integrity | proposal accept/withdraw/expire races, stale revision acceptance, double workspace, acknowledgement forgery, line-item/total tampering | Server time, exact decimal contract, immutable versions, atomic transition, action-scoped idempotency, audit, one accepted workspace |
| external-payment deception | fake sent/received statement, actor swap, acknowledgement replay after terms change, misleading `paid` copy, forged receipt/invoice, schedule used as debt collection | Actor and entry-version binding, material-change invalidation, side-by-side conflicts, fixed disclaimers, no authoritative payment state or automatic consequence |
| payment-link abuse | phishing/lookalike, unsafe scheme, open redirect, SSRF/private-network target, DNS rebinding, QR mismatch, link spam, public leak, auto-navigation, credential/card collection | Participant-only authorization, canonicalization, safe scheme, hostname disclosure, bounded redirect analysis, interstitial, no auto-redirect, risk/report controls, version audit, low rates |
| content and file abuse | malware/polyglot, decompression bomb, storage key guess, signed URL replay, malicious PDF/active content, cross-case evidence theft, portfolio plagiarism | Purpose-bound quarantine, fail-closed scan, private storage/delivery, short-lived grants, parent/case authorization, safe rendering/export, provenance and retention |
| realtime/call abuse | unauthorized Socket.IO room, stale member socket, native Origin spoof, Zoom token leak, forged callback, join replay, recording without consent | Per-event participation, revocation propagation, browser Origin/WSS, device-bound native auth, short-lived call credential, provider token secrecy, signed callback/dedupe, recording gate |
| privacy and notification | proposal/payment/link/evidence/contact leak in DTO/cache/log/email/push; excessive admin reveal; export leak | Data minimization, actor DTOs, no-store, redaction, minimal previews, purpose-scoped reveal, step-up, access audit, protected export |
| social and marketplace abuse | provider impersonation, fake badge, prohibited service, spam/harassment, contact obfuscation, report/review retaliation, sybil reviews | Accurate trust definitions, moderation/rate/risk controls, report/block, anti-sybil/retaliation, reason/notice/appeal, prohibited-services policy |
| admin/operations | public admin host, stale role, evidence exfiltration, direct state edit, break-glass misuse, legal-hold bypass, deletion error | Admin host and Access boundary, authoritative scoped role, assigned purpose, step-up/dual control, safe commands, immutable audit, independent appeal, recoverable jobs |
| web/mobile divergence | stale offline replay, deep-link object leak, push preview leak, insecure cache, different action/state truth | One API/DTO/state/version/idempotency truth, re-authorization on open/replay, secure storage, bounded cache/purge, parity tests |

## Authorization, state, and audit invariant

Every protected read and mutation evaluates, server side:

```text
authenticated internal principal
AND capability / authoritative scoped role
AND owner or current participant relationship
AND exact parent-child / case-purpose binding
AND current resource state and expected version
AND feature, provider-readiness, policy, block, moderation, and risk eligibility
AND named multi-key rate policy
AND strict schema and field-level authorship
AND action idempotency / replay rule
AND actor-safe response DTO
AND immutable audit and privacy-safe notification rule
```

Failure is non-enumerating and reveals no counterparty, competing proposal, hidden readiness/risk, reporter/blocker, link, evidence, or contact detail. A capability or provider badge never bypasses ownership/participation. Support cannot impersonate a participant, write an acknowledgement/report for a participant, accept/revise terms, mark external payment, close as mutually complete, or bypass block/report state.

Audit includes actor/internal principal, role/capability, action ID, resource and parent IDs, prior/expected/result state/version, source/provenance, request and idempotency IDs, policy/terms version, timestamp, reason/purpose, notification event, and result. Sensitive content, raw payment URLs, contact data, tokens, documents, and evidence are not copied into general audit logs. Evidence/PII/link reveals have separate access-audit events.

## DTO, cache, log, and notification privacy

- Public, guest, client, provider, participant, moderator, case-operator, privacy-operator, and call-operator DTOs are distinct allowlists.
- Public DTOs exclude direct contact, private availability, brief/inquiry/proposal terms, engagement existence, external links, payment statements, documents/evidence, readiness evidence, risk, reports, and internal IDs that enable correlation.
- A client never receives competing-provider proposals or private provider-review evidence. A provider never receives competing proposals, another provider's invite/response state, or unrelated client workspaces.
- Participant DTOs include only the minimum counterparty projection and current authorized workspace children. Archive, block, restriction, former participation, or retention does not imply continuing ordinary access.
- Sensitive authenticated responses use correct `Cache-Control: no-store`, `Vary`, CDN bypass, clickjacking/CSP protections, safe content disposition, and no shared-cache keys.
- Logs/telemetry redact or omit proposal text, requirements, document/evidence content, raw URL/query/fragment, payment handle, QR, contact details, Zoom credentials, provider payloads, risk/reporter identity, signed URLs, and export locations.
- Email/push previews contain a generic action and reference only. Amounts, schedule status, link host/URL, requirements, filenames, proposal terms, report/evidence reason, contact data, and participant-sensitive text appear only after current re-authorization.
- Analytics use opaque IDs and allowlisted metadata; participant-entered amounts are never JNBK revenue, GMV, provider earnings, refund, payout, tax, credit, or verified-completion metrics.

## Proposal, engagement, and acknowledgement integrity

- Submitted proposal and accepted engagement snapshots are immutable, versioned, and participant-visible. Material term changes create a new version; no in-place rewrite or backdating.
- Acceptance is atomic against current state/version/server-time expiry and creates/reuses exactly one workspace through an idempotent compound key.
- Deterministic money calculations reject negative/non-finite/overflow values, invalid decimal scale, mixed-currency totals, duplicate IDs, discount overrun, stale versions, client-calculated total tampering, and schedule mismatch.
- Each acknowledgement is written only by its actor and bound to exact resource, source version, statement type, time, and idempotency key. Neither counterpart nor admin may write it on the actor's behalf.
- Changing amount, currency, quantity/unit, due date, recipient, method, provider document, or external payment link creates a new version and invalidates affected prior acknowledgement.
- Conflicting requirements, schedule reports, deliverable receipt/quality statements, cancellations, call outcomes, and `participant_reported_complete` events remain actor-attributed and visible according to policy; last-write-wins and admin "truth correction" are forbidden.
- Automatic transitions from payment schedule or call state to checkpoint, deliverable, engagement completion, review eligibility, payout, refund, badge, rank, or entitlement are prohibited.

## External payment schedule and link controls (supplemental artifacts only)

These controls apply to **historical/external-artifact** workspaces documented in
`canonical: false` specifications. They do **not** govern managed checkout.

For managed engagements, external payment links and schedules must not create
payment attempts, ledger entries, or settlement eligibility.

### Schedule statements

The allowed payment states are only `scheduled`, `participant_reported_sent`, `participant_reported_received`, `mutually_acknowledged`, `overdue_by_schedule`, `disputed`, `waived`, and `cancelled`.

- Client commands may record the client's sent statement; provider commands may record the provider's received statement. Field-level authorship is enforced.
- `mutually_acknowledged` requires complementary statements/acknowledgements on the same entry version. It is not a processor confirmation.
- Evidence is optional/governed according to policy and does not increase truth classification.
- `overdue_by_schedule` uses authoritative time against participant-entered due data; copy cannot say debt, default, collections, delinquent, unpaid invoice, or breach.
- Dispute suppresses misleading reminders, preserves both statements/versions, and exposes safety/report routes. It does not allow admins to choose financial truth.
- Schedule create/revise/report/acknowledge/dispute/waive/cancel events use `R-PAYLINK`, `T-MUT`/`T-UPLOAD`, immutable audit, and minimal notifications from the [action matrix](pages-actions-matrix.md).

Schedule policy is gated by `OD-020`; document issuer/tax responsibility by `OD-021`; and payment-link eligibility by `OD-022`.

### Payment links

External payment-link capability is disabled until `OD-022`, Contact Information Policy, abuse operations, and Saudi legal review approve it. When enabled:

1. A link is private by default and readable only by current authorized participants of its exact engagement and schedule entry.
2. Store an encrypted canonical URL or normalized method reference, display-safe hostname, destination fingerprint/hash for abuse correlation, risk decision, creator, entry/version, created/superseded timestamps, and audit history. Do not place raw URLs in analytics/general logs.
3. Allow only policy-approved `https` destinations. Reject userinfo credentials, IP-literal/private/link-local/loopback/metadata targets, disallowed ports, dangerous schemes, mixed-script/lookalike or obfuscated hosts according to risk policy.
4. Any server fetch for risk/preview uses isolated hardened egress, DNS resolution and re-resolution checks, no ambient credentials/cookies, byte/time/redirect limits, content-type validation, and private-network denial. Preview failure does not make a link safe.
5. The interstitial displays the canonical destination hostname, participant attribution, risk warning, non-verification copy, and report/block controls. Navigation requires an explicit click and never auto-redirects.
6. Redirect destinations are re-evaluated. Client-side redirect, shortened URL, deep-link/app scheme, QR/image decoded destination, and visible-text/target mismatch are tested and blocked or warned by policy.
7. QR/image uploads are scanned as files and decoded in a bounded sandbox; decoded and stored destinations must match the participant-visible result. No camera/image flow collects card or bank credentials.
8. Link create/change/view/navigation/report is rate-limited across actor, entry, engagement, destination host/hash, device/network, and global abuse signals. Account farms/host rotation/reconnect do not reset all budgets.
9. Replacement preserves governed history and invalidates affected acknowledgement. Revocation/block/report removes navigation immediately while retaining case evidence by policy.
10. JNBK never embeds a payment page, collects card number/CVV/PIN/OTP/bank credentials, automatically follows the link for the user, validates the recipient/amount, or receives a payment-result callback for a peer engagement.

## Messaging, Socket.IO, and Zoom

### Messaging and realtime

- Conversation/room join and every Socket.IO event re-check current internal principal, participant membership, state, block/restriction, event schema, size, and rate. Room-name knowledge grants nothing.
- Browser connections require allowlisted Origin, secure cookies/tickets as designed, CSRF-compatible handshake, and WSS in production. Native clients use device-bound bearer/ticket authentication and do not spoof an Origin header.
- Membership removal, session revocation, block, suspension, engagement restriction, and credential rotation propagate to all nodes and evict/reject the socket.
- Events contain actor-safe IDs and content; the server derives sender/room/parent. Client-supplied sender, role, room, recipient, or state is ignored/rejected.
- External links/contact obfuscation, Unicode tricks, spam, harassment, large payloads, reconnect evasion, and attachment bursts use content/rate/risk controls.

### Zoom

- Schedule/reschedule/cancel/join requires current participation, eligible engagement/call state/version, time/time zone/duration validation, block/rate policy, and action idempotency.
- Join credentials are short-lived, single-call, participant/device bound, and issued only inside a bounded window. Zoom account/server tokens are encrypted and never exposed to participants, browsers, mobile clients, logs, or notifications.
- Provider webhook/callbacks verify sender/signature, timestamp, event ID, expected account/call, body size/schema, replay/out-of-order state, and allowed transition. Provider payloads are minimized/redacted.
- Call operator access is purpose scoped and cannot join as participant, read unrelated workspace content, or mark engagement/payment/deliverable truth.
- `ended`, `no_show`, and `provider_error` record meeting-system or participant-attributed state only. They do not auto-complete, bill, refund, rank, badge, or enable review.
- Recording/transcript is disabled by default. Any future enablement requires explicit all-party notice/consent, purpose, jurisdiction/legal review, access, redaction, encryption, retention/deletion/legal hold, export, and mobile parity.

## Uploads, participant documents, evidence, and exports

- Upload intent is authenticated and binds uploader, exact engagement/checkpoint/deliverable/report/case, purpose, allowed types, size/count, retention class, and one-time object key.
- Objects remain private and quarantined until an authenticated, deduplicated scan decision. Scanner outage/timeout/forged callback fails closed; override requires a narrow role, reason, step-up, audit, and time limit.
- Validate extension, MIME, magic bytes, archive depth/count/ratio, active content, image dimensions, PDF structure, and executable/polyglot patterns. Render previews in a sandbox with scripts, macros, remote content, embedded actions, and unsafe fonts/attachments disabled.
- Download/preview re-checks current participant or case-purpose access, exact parent, scan/moderation state, retention/hold, and short-lived non-reusable delivery grant. Storage keys and signed URLs do not appear in DTOs/logs.
- Participant documents require issuer and truth class. Quotation, invoice, receipt, payment confirmation, delivery document, statement of work, and contract remain participant-supplied and unverified. Scanning does not authenticate issuer/content.
- JNBK-generated PDFs use server-controlled versioned templates and immutable source snapshots, contain no remote resources/active content, and carry issuer/truth, participant attribution, version, timestamp, reference ID, locale, and mandatory disclaimers. They are not peer tax invoices, receipts, payment/delivery proof, escrow records, or guarantees.
- Replacement/withdrawal preserves required version/tombstone/audit history; deletion jobs purge content only under approved retention/participant-right/legal-hold rules.

Document terminology, issuer responsibility, provider-entered tax presentation, and export disclaimers cannot release until `OD-021` and Saudi legal review are complete.

## Prohibited Services Policy candidate

Status: `SAUDI_LEGAL_REVIEW_REQUIRED`. This section defines a deny-by-default release contract, not a final classification of Saudi law. Saudi Legal, Product, Trust and Safety, Operations, and the relevant regulated-domain owner must approve the exact service list, exceptions, provider evidence, notices, escalation, and appeals before public release.

| Candidate classification | Product behavior before legal approval | Candidate risk families requiring disposition |
|---|---|---|
| `UNCLASSIFIED_BLOCKED` | provider may save a private draft; publishing, proposals at scale, briefs matching, and paid placement are denied until classified | new/ambiguous category, missing provider declaration, conflicting scope/content signals |
| `PROHIBITED_CANDIDATE` | no discovery, matching, proposal, or engagement creation; content restricted/quarantined and routed to scoped review | unlawful, violent, exploitative, deceptive, privacy-invasive, or dangerous activity; fraud/impersonation/forgery; malicious-code/credential abuse; prohibited sexual/exploitative content; academic or professional misrepresentation |
| `REGULATED_OR_VERIFICATION_REQUIRED` | deny release until approved provider tier, licence/credential scope, geography, disclaimers, supervision, and evidence controls pass | medical, legal, financial, engineering, security, transport, care, or other regulated/safety-sensitive professional activity as Saudi Legal classifies it |
| `CONDITIONALLY_ALLOWED` | release only with approved category, provider tier, scope/exclusion wording, safety/contact/location controls, and ongoing monitoring | ordinary services with in-person, equipment, data-access, subcontracting, age, credential, or safety conditions |
| `ALLOWED_BY_POLICY_VERSION` | ordinary Services governance still applies | category explicitly approved by the current policy version |

These risk-family examples are candidates only and do not close the legal taxonomy. A missing/stale classification fails publication and matching closed. A package, proposal, payment schedule, subscription, paid placement, trust badge, prior engagement, or provider tier cannot override a current prohibited/restricted decision.

### Detection-to-decision flow

1. Provider selects the versioned service taxonomy and supplies scope, exclusions, delivery method/location, data/equipment access, subcontractor use, regulated-domain declaration, and required governed evidence.
2. Strict text/media/link/file validation, category/risk signals, duplicate/account/device/provider graphs, client reports, and approved external registries where lawfully contracted may hold the service or create a case. Automated/OCR/AI signals cannot silently make the final legal decision.
3. Publishing, new inquiries/proposals, matching, and paid placement fail closed while unclassified, held, prohibited, expired, or missing required verification. Existing workspace participants get only the minimum safe availability notice and keep governed report/export rights.
4. A scoped moderator/domain reviewer decides `allow`, `allow_with_conditions`, `restrict`, `remove`, or `escalate` for the assigned version, with reason, evidence references, duration, affected surfaces, and audit. No outcome verifies work quality, licence beyond the checked evidence, payment, delivery, or completion.
5. The provider may correct its draft/evidence and appeal JNBK enforcement within the approved window. A client may report a visible or participant-scoped service/proposal/engagement and submit purpose-bound evidence, but cannot inspect provider verification or protected case material.
6. A distinct authorized reviewer handles appeals where required. Restoration re-runs current provider-tier, taxonomy, scope, attachment, contact/location, and policy checks; it never silently restores expired proposals or engagement/payment truth.

Reports, provider evidence, case decisions, access, notices, appeal, deletion, and legal hold use their configured `OD-019` retention classes. Notifications and public/admin DTOs minimize suspected category, reporter, evidence, credentials, precise location/contact, risk score, proposal terms, and enforcement intelligence.

### Required Prohibited Services tests

Test every classification/boundary; missing/stale taxonomy; provider scope/text/media/link/file obfuscation; Unicode/Arabic/English synonym and image-only evasion; wrong-category republish; regulated-credential scope/expiry/revocation; duplicate/account/device graph; provider/client/admin role and cross-service/case ID swaps; publish/match/proposal/brief/boost bypass; hold/decision/appeal/restore races; false-positive correction and independent appeal; protected credential/reporter/evidence/risk leakage; notification privacy; retention/hold/delete; and identical web/mobile/RTL/accessibility behavior. Exact legal fixtures remain blocked until Saudi Legal approves the policy set.

## Reports, blocks, reviews, moderation, and appeals

- Report targets/reasons are allowlisted and bound to current/eligible former participation. Narrative and evidence are minimized, sanitized, purpose-bound, and separated from the counterpart DTO.
- Block/unblock is actor-owned and idempotent. It immediately re-evaluates discovery, messaging, calls, links, notifications, and new proposal actions without unnecessarily revealing blocker identity. Safety/report/appeal access remains.
- Repeated reports, retaliation, coercion to acknowledge payment/completion, extortion, false receipt/invoice, phishing, fake portfolio/badge, prohibited services, and sybil account clusters feed bounded multi-key abuse controls and human review.
- Review eligibility follows the [shared review eligibility](../shared/review-eligibility.md); neither payment statements, a call ending, file sharing, nor one `participant_reported_complete` event independently proves a transaction. Duplicate, reciprocal farm, device/network cluster, retaliation, deadline manipulation, and review-bombing tests apply.
- Moderator/case operator access requires admin host, authoritative scoped role, assigned case/purpose, reason, least data, expiry, and access audit. Sensitive reveal/download uses recent step-up and one-time grants.
- Outcomes may remove content, restrict platform actions, suspend accounts, preserve evidence, or restore platform access. They may not declare external payment/delivery/completion, issue a peer refund, collect money, order a payout, or rewrite participant history.
- Affected participants receive a safe reason and bounded appeal where permitted. Appeal review must avoid self-review at the policy threshold; evidence disclosure is redacted and purpose limited.

## Retention architecture

Exact durations are deliberately **open under `OD-019` pending Saudi legal approval**. No implementation may substitute indefinite retention or arbitrary deletion. Each class must have a configured purpose, start event, duration/trigger, deletion method, hold behavior, access roles, export/delete treatment, and audit evidence.

| Retention class | Purpose and default access | Deletion / legal-hold behavior |
|---|---|---|
| ordinary messages | participant communication; current participants, narrowly scoped safety cases | delete/anonymize by approved clock and account request rules; referenced case material copied or held only for documented purpose |
| external engagement workspaces | proposal/terms/version/collaboration/reference history; participants and purpose-scoped cases | close/archive is not deletion; scheduled purge/anonymization after approved trigger, subject to counterpart rights and holds |
| payment-link versions | participant safety, link-change/acknowledgement integrity, phishing response; participants see policy-eligible history, operators see minimized risk metadata | revoke navigation immediately when superseded/reported; raw destination purge on approved schedule unless held; retain minimum tombstone/fingerprint only if approved |
| participant acknowledgements | actor/version integrity and dispute context; participants and scoped case operators | immutable while retained; purge/anonymize on approved schedule; never rewrite actor statement; legal hold freezes deletion |
| participant documents | participant reference/evidence by classified type and issuer; authorized participants/cases | quarantine failures removed by policy; approved versions deleted by scheduled job/request unless counterparty/legal need or hold applies |
| collaboration evidence | requirements/checkpoints/deliverables/revisions/call artifacts; participants and scoped cases | purpose-based expiry; replacements do not silently erase required version history; content purge may retain minimum tombstone/audit |
| moderation cases | abuse investigation, decisions, appeal, regulator/legal response; assigned operators | case-specific retention clock; restricted after closure; hold/appeal overrides deletion; evidence access separately audited |
| legal holds | preserve exact scoped data for documented legal purpose; legal-authorized operators only | overlay suspends eligible deletion, records issuer/scope/reason/start/review/release; does not grant content access by itself |
| audit/security records | authorization, state integrity, sensitive access, incident/abuse response; security/audit roles | append-only/tamper-evident while required; minimize payload; controlled expiry; security hold; not ordinary participant export unless legally required |
| mobile caches | usability/offline safe projections on a registered device | shortest practical approved TTL; encrypted/OS-protected; clear on logout, revocation, block/access loss, deletion completion, account removal, and bounded background expiry |

### Required lifecycle controls

1. A data inventory maps every field/object/index/cache/log/backup/export to one retention class and purpose.
2. Deletion jobs are idempotent, resumable, observable, and reconciliation-tested across primary store, search/index, object storage, CDN, derived preview, notifications, analytics, mobile sync, and backups under approved restore policy.
3. Legal hold is a scoped overlay checked atomically by deletion. Hold creation/release requires authority, reason, immutable audit, periodic review, and target safeguards.
4. Access is least privilege and purpose limited; participant access, moderation access, privacy fulfillment, security investigation, and legal hold authority are distinct.
5. Export/delete requests authenticate the subject, inventory all applicable classes, protect counterpart/legal rights, explain exclusions generically, and produce a signed/audited result. Export links are short-lived, single-subject, re-authorized, and protected.
6. Closing, archiving, blocking, report resolution, account suspension, or `participant_reported_complete` never substitutes for deletion.
7. Restore from backup must reapply deletions, revocations, and legal holds before data becomes active. Purged payment links or revoked access cannot reappear.

## Web/mobile parity

- Web and native consume the same `availableActions`, actor-safe DTOs, versions, disclaimers, policy decisions, and errors.
- Native sessions use Authorization Code plus PKCE, device-bound refresh/session records, secure storage, revocation, certificate/transport policy, and privacy-screen behavior as approved.
- Offline cache contains only approved projections with freshness/retention metadata; no raw payment links, evidence files, provider tokens, report details, or sensitive documents are durable by default.
- Offline mutations retain action/idempotency IDs but re-authenticate, re-authorize, and reconcile state/version before execution. A stale replay cannot acknowledge, accept, report payment, replace a link, or overwrite a deliverable.
- Deep links and notification opens reveal no object until authorization. Revoked device, removed participant, block/restriction, and deleted/expired resources fail non-enumeratingly and clear cache.
- Arabic/RTL and English/LTR, Dynamic Type, screen readers, reduced motion, secure interstitials, host display, time zones, call controls, network loss/background-resume, and privacy cache purge are required tests.

No native source exists in this repository; this is a target contract, not MASVS runtime evidence.

## Security operations and release gates

Release requires:

- passing the Services [adversarial test cases](test-cases.md) and applicable [security test matrix](../../07-security/security-test-matrix.md) rows in an appropriate runtime/sandbox;
- abuse dashboards/alerts for proposal spam/races, BOLA probes, link host rotation/phishing reports, external-payment claim abuse, evidence access, Socket.IO/Zoom denial, review farms, admin reveals, deletion/hold failures, and legacy-route revival;
- incident runbooks that revoke sessions/sockets/links/join credentials, quarantine content, preserve scoped evidence, notify safely, and restore without reviving deleted/revoked state;
- inventory/provenance/SBOM/secrets/dependency/provider/schema/key rotation, backup/restore, and rollback evidence; and
- owner, security, privacy, operations, and Saudi legal approvals for the External Engagement, External Payment Information (`OD-020`), document issuer/tax (`OD-021`), payment-link eligibility (`OD-022`), Review, Contact Information, Evidence and Retention (`OD-019`), Prohibited Services, Paid Placement Disclosure, and Trust Badge Definitions policies.

This document is a security/product specification, not legal advice or a claim of release approval.
