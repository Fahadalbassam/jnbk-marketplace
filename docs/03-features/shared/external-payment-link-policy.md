---
title: "Private External Payment Link Policy"
status: "POLICY-GATED CANDIDATE - OD-022 AND SAUDI LEGAL REVIEW OPEN"
owner: "Product / Trust and Safety / Security / Privacy"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Private external payment link policy

This contract governs structured external payment links shared inside a Shop
External Deal Workspace or Services External Engagement Workspace. Links are
participant-authored communication for payment arranged outside JNBK. They are
not public content, checkout, a JNBK payment method, recipient verification,
payment validation or confirmation that money moved.

Every link surface, including link cards, QR results, interstitials, history,
reports and exports, displays:

> External payment information supplied by participants.
> JNBK did not process or independently verify this payment.

There is no automatic redirect and no one-click navigation from a notification,
message preview, image, QR code or exported document.

JNBK collects no card number, expiry, CVV, PIN, OTP, bank credential or
payment-provider login in this flow.

## Scope and cardinality

- A current [external payment schedule](external-payment-schedule.md) entry may
  reference zero or one current governed payment link.
- A workspace may contain multiple schedule entries and therefore multiple
  current links.
- Each link is bound to one `workspaceId`, `scheduleId`, `entryId`,
  `entryVersion`, designated recipient and author.
- The same URL in another entry is a separate governed reference with its own
  authorization, purpose, version and risk decision.
- Free-text URLs do not become structured payment links. When detected in
  private communication they are sanitized or routed through the same governed
  link flow according to the Contact Information Policy.
- A payment link is never included in a public listing, service, profile,
  portfolio, brief, search result, review, structured metadata, social preview
  or unauthenticated share URL.

## Contact Information Policy candidate

Status: `SAUDI_LEGAL_REVIEW_REQUIRED` and `OD-016_OPEN`. This candidate contract governs phone numbers, email addresses, social/messaging handles, personal URLs, payment handles, precise contact/location details, and structured external payment links. It does not approve any class for release or provide legal advice.

| Contact class | Candidate posture before approval | Minimum control |
|---|---|---|
| public listing/profile/service/brief contact | denied by default | exact field/category/audience purpose, participant consent, data minimization, scrape/index/share controls, expiry, report, and policy-approved Arabic/English disclosure |
| participant-private contact reveal | allowed only behind the approved feature gate for current conversation/workspace participants | author may supply only their own contact; explicit recipient reveal; current participation/block/risk check; version/revoke history; no notification preview or analytics/log value |
| structured external payment link | governed only by this document's designated-recipient and schedule-entry rules | one current link per entry, explicit interstitial, destination/risk controls, version/audit, report/block; never a generic contact-field reveal |
| location/handoff contact | minimized to the approved granularity and purpose | reveal only when the relevant participant action/state permits; precise values encrypted/private, short-lived where possible, and never public by default |
| credential or highly sensitive payment data | prohibited from collection/sharing in product fields | card number/expiry/CVV, OTP, PIN, bank/payment-provider password, session token, recovery secret, or equivalent is blocked/redacted and creates a safety signal |
| official JNBK support/legal contact | server-controlled verified JNBK channel, separate from participant fields | protected template/domain, anti-impersonation, no participant override |

### Contact actor and lifecycle rules

- A participant can author, change, or revoke only their own eligible contact value. They cannot publish/reveal a counterparty's value, scrape another participant, or use a stale message/deep link as authorization.
- A recipient may explicitly reveal/copy/navigate an eligible current private value, decline, hide, report, or block. A reveal/read/copy never becomes consent to external payment, contact, marketing, delivery, or legal terms.
- Public contact remains denied until the exact `OD-016` classes, seller/provider tiers, audience, consent, purpose, retention, children/vulnerable-user, and appeal rules are approved. Private participation alone does not authorize public exposure.
- Every material value, audience, purpose, author, or policy change creates a new immutable contact version and invalidates prior reveal/link acknowledgement where applicable. Revocation removes current display/navigation but preserves the minimum governed audit/case record.
- Blocking/restriction stops new contact reveals/messages and reauthorizes existing visibility. Reports snapshot only the policy-approved version; reporter identity and protected evidence remain private. Moderators may restrict/restore JNBK visibility but cannot author contact for a participant.
- Push/email/lock-screen previews use generic copy and never include the contact value, hostname, precise location, amount, report reason, or evidence. Web and mobile use identical server DTOs, reveal actions, warning copy, block/report behavior, version rules, and cache purge.

Required Contact Information Policy tests cover public/search/share/metadata/cache leakage; actor/counterparty/contact-ID swap; stale participation/block/revocation; scrape/rate/account-farm evasion; Unicode/bidi/zero-width and image/QR obfuscation; credential/card/OTP detection; notification/log/analytics leakage; consent/reveal accessibility and Arabic/English/RTL parity; report/moderation/appeal; and retention/export/delete/legal hold. Exact allow/deny fixtures remain blocked until Saudi Legal and the owner approve `OD-016`.

## Eligibility and actor rules

The capability is deny-by-default and separately feature-gated. A link can be
created or changed only when all of these are true:

1. the actor is authenticated and is a current recorded workspace participant;
2. the actor is the current schedule entry's designated recipient;
3. the entry belongs to the authorized workspace and current schedule/entry
   versions;
4. the workspace is in an allowed proposed, revised, acknowledged or active
   communication state and is not blocked/restricted for this action;
5. seller/provider/payment-link eligibility, contact-information policy and
   risk requirements are satisfied;
6. the strict URL and metadata schema, phishing controls and multi-key rate
   policy pass; and
7. the command includes expected parent/child versions and an idempotency key.

The other participant may view, explicitly acknowledge or report the current
link but cannot silently replace it. A payer-supplied URL may remain attributed
message content but cannot become the designated recipient's current structured
link. Moderators may block, quarantine, remove or restore link visibility under
policy; they cannot supply a replacement or validate a recipient.

Exact seller/provider verification tiers and external-link eligibility remain
release gates. A badge, account age or previous use never means JNBK verified
the link or protects payment.

## Data contract

| Field | Requirement |
|---|---|
| `linkRefId` | opaque stable link-reference ID; non-authorizing |
| `linkVersion` | monotonic version; prior versions remain immutable |
| `workspaceId` / `scheduleId` / `entryId` / `entryVersion` | server-bound authorized parent chain |
| `authorParticipantId` / `recipientParticipantId` | server-derived attribution; must satisfy current entry role |
| `submittedUrl` | restricted encrypted value; never logged or used as display text |
| `canonicalUrl` | exact normalized navigation value after policy validation; restricted |
| `canonicalHostAscii` | IDNA ASCII hostname used for policy/risk matching |
| `displayHost` | bounded visible hostname; Unicode and ASCII/punycode shown where they differ |
| `methodCategory` | bounded schedule category; not verification |
| `riskState` | `PENDING`, `ALLOWED_WITH_WARNING`, `BLOCKED`, `QUARANTINED`, `REMOVED` or `SUPERSEDED` |
| `riskReasonCodes` | actor-safe reason codes; internal detection details remain restricted |
| `redirectSummary` | optional bounded scan result; not a live navigation promise |
| `contentDigest` | keyed/hash representation for deduplication and abuse correlation |
| `createdAt` / `updatedAt` / `lastRiskCheckedAt` | server times |
| `policyVersion` / `warningVersion` | exact policy and interstitial copy |
| `supersedesLinkVersion` | immutable predecessor |
| `reportState` | bounded participant/moderation report state |
| `retentionClass` / `legalHoldRef` | governance metadata |

Raw query values can contain external bearer-like tokens and are `RESTRICTED`.
General logs, analytics, notifications, support lists and audit summaries store
only the link reference, redacted host/risk codes and keyed digest necessary for
purpose. They never store the full raw URL.

## Canonicalization and validation

Canonicalization is performed on the server with one reviewed URL parser. The
client may preview but is not authoritative.

1. Enforce a bounded byte/character length before parsing.
2. Trim only permitted surrounding ASCII whitespace; reject embedded controls,
   nulls, CR/LF, invalid encodings, bidi controls and display-confusable
   delimiters rather than attempting repair.
3. Parse exactly once as an absolute URL. Reject relative, scheme-relative,
   backslash, mixed-parser and multiple-`@` ambiguity.
4. Permit `https` only. Reject `http`, `javascript`, `data`, `file`, `ftp`,
   `blob`, custom app/deep-link schemes and unknown schemes.
5. Reject URL usernames/passwords, fragments, empty hostnames, wildcard hosts,
   localhost names, raw IPv4/IPv6 literals, numeric/alternate IP notation,
   invalid ports and non-approved non-default ports.
6. Normalize the scheme/hostname to lowercase, apply IDNA processing, remove a
   default `:443`, normalize dot segments and percent encoding under one
   algorithm, while preserving query bytes required by the external
   destination.
7. Reject hostnames that resolve or can be interpreted as loopback, private,
   link-local, carrier-grade NAT, multicast, reserved, documentation, metadata
   service or otherwise non-public IPv4/IPv6 address space.
8. Run allow/deny intelligence, known-shortener/redirector, newly observed host,
   homograph/confusable, subdomain-depth, deceptive-brand, mixed-script and
   reputation checks.
9. Produce an exact canonical navigation URL and a separate privacy-preserving
   abuse/rate key. Risk-key normalization must never modify the URL used for
   navigation.
10. Re-run policy and risk checks whenever the current link is displayed for
    navigation, after intelligence/policy changes and before a superseded link
    is restored.

Canonicalization does not prove the destination is genuine, belongs to the
participant, will remain safe or can accept the intended amount/currency.

## Redirect, preview and SSRF policy

The safest default is no server-side destination fetch and no rich preview. A
visible hostname plus risk state is sufficient. If a release enables metadata
preview, it must use a dedicated outbound-fetch service with:

- an explicit egress policy and no access to application/internal networks;
- `https` only, approved public ports and TLS certificate/hostname validation;
- DNS resolution immediately before connection and destination-IP pinning;
- IPv4/IPv6 loopback/private/link-local/reserved/metadata blocking after every
  resolution and redirect;
- DNS rebinding protection and no reuse of stale resolution as authority;
- no ambient cookies, authorization, client certificates, credentials,
  referer, internal headers or browser session;
- a bounded `HEAD` or safe `GET`, byte cap, content-type allowlist, decompression
  limit, connection/read/total timeout and no script execution;
- a small fixed redirect-hop limit, with every target re-canonicalized and
  re-authorized; downgrade, credential and private-network redirect rejection;
- no form submission, JavaScript/browser rendering, file download, image proxy
  recursion or unbounded parser; and
- circuit breaker, rate/provider budget, safe error mapping, content
  sanitization, redacted telemetry and fail-closed degradation.

Known open redirectors, opaque shorteners and redirect parameters are blocked
or require an approved deterministic unwrapping process. A scan's final host is
shown alongside the submitted host when they differ. Scan success is not a
guarantee that later navigation will follow the same chain.

## Display and navigation interstitial

An allowed link is never rendered behind misleading button text such as **Pay
JNBK**, **Secure checkout**, **Verified account** or **Amount due**. The private
link card shows:

- participant author and recipient role;
- schedule entry title and current version;
- the full visible destination hostname, with ASCII/punycode alongside Unicode
  where relevant;
- `ALLOWED_WITH_WARNING` or another current risk state;
- the required non-verification notice;
- **Report link**, **Block participant** and **View link history** actions; and
- a deliberate **Continue to external site** action.

Continuing opens a JNBK interstitial first. It repeats the hostname, warns the
user they are leaving JNBK, says not to share card/bank login credentials, PIN,
CVV or OTP with another participant, and explains that JNBK will not confirm
payment. The user must make a fresh explicit choice. Navigation uses safe
`noopener`, `noreferrer` and external-context behavior appropriate to web or
mobile.

Blocked, quarantined, removed, superseded or policy-stale links have no
navigation action. Copy-to-clipboard is disabled by default because it bypasses
the interstitial; if later enabled, it requires the same confirmation and
warning. There is no automatic redirect on render, hover, focus, scan,
notification open, deep link, acknowledgement or export.

## QR codes and image-derived links

QR/barcode or image-derived URLs are untrusted input, never an alternate route
around this policy.

1. The image is uploaded to a purpose-bound private quarantine and passes file
   type, magic-byte, size/decompression, malware and content governance before
   QR extraction.
2. The scanner records tool/version, image digest, detected-code bounds and
   extraction result. Forged/replayed callbacks and mismatched digests fail.
3. Every extracted URL goes through the exact same canonicalization, network,
   reputation, authorization, rate and risk pipeline as typed URLs.
4. Multiple codes, nested/encoded content, non-URL payloads, password/OTP/card
   prompts, mismatch between printed hostname and encoded hostname, or
   suspicious image text causes block or manual review.
5. Extraction creates only a draft candidate. The eligible recipient must
   explicitly inspect the displayed hostname and confirm creation; the payer
   must still use the normal interstitial.
6. Scanning, camera focus, gallery selection, OCR, screenshot preview or
   accessibility recognition never navigates or changes a payment schedule
   state.
7. The original image and extracted restricted value follow separate retention
   and legal-hold rules; mobile temporary images/caches are promptly purged.

JNBK should not generate a QR code from a participant payment link for public
sharing. If private in-workspace QR rendering is later approved, it remains
participant-only, includes the warning and visible host, is version-bound, and
cannot be treated as a JNBK payment QR.

## Link lifecycle and material changes

```text
draft -> pending -> allowed_with_warning
draft/pending/allowed_with_warning -> blocked | quarantined | removed
allowed_with_warning -> superseded
blocked/quarantined -> allowed_with_warning
```

Restoration requires current policy/risk review and scoped moderation authority
where applicable. It creates a new decision event; history is never deleted.

Any change to scheme, host, port, path, query, destination token, redirect
target, method category, designated recipient, schedule entry or risk-relevant
metadata creates a new immutable `linkVersion`. It:

- increments the entry and schedule version as applicable;
- supersedes the prior current link;
- invalidates prior link, entry, schedule and terms acknowledgements under the
  [acknowledgement contract](participant-acknowledgements.md);
- creates an audit and private participant notification; and
- requires risk evaluation and explicit counterparty acknowledgement again.

Cosmetic display labels cannot obscure a destination change. A risk-policy or
intelligence change may block navigation without altering participant-authored
history.

## Reports, blocking, moderation and appeals

- Either participant may report a link from the card, interstitial, history or
  relevant schedule entry. Reports include the exact `linkVersion` and a
  bounded reason; optional evidence is governed and scan-gated.
- Reporting is idempotent/rate-limited and never sends the reported raw URL or
  reporter identity in counterparty notifications.
- A user block immediately prevents new link/contact messages and re-evaluates
  current link visibility/navigation. Safe report, export and case access may
  remain.
- Automated controls may block navigation and preserve the minimum evidence.
  They do not assert that fraud or payment occurred.
- Scoped Trust and Safety reviewers use a masked case DTO. Full URL reveal or
  isolated navigation requires assigned purpose, recent step-up, reason,
  hardened analysis environment, narrow expiry and immutable access audit.
- Moderator actions include quarantine, remove, restrict host/account, restore
  after review and close/escalate a platform case. They exclude recipient
  validation, payment confirmation, refund, chargeback, payout or external
  dispute adjudication.
- Appeals challenge the platform link/account action and receive actor-safe
  reasons. They do not decide whether money is owed or recover an external
  payment.

## Rate and abuse controls

Use shared atomic limits keyed by actor, account age/trust signals, workspace,
entry, counterparty, device/session, trusted network, canonical host, keyed URL
digest, QR/image digest, reports and global risk-service/preview budgets.
Separate budgets cover create/change, view history, risk refresh, interstitial
open, navigation confirmation, QR extraction and reports.

Repeated host rotation, path/query churn, lookalike domains, many counterparties,
many links for one recipient, reconnects, endpoint aliases and IPv6/network
rotation must not reset all controls. Risk can require cooldown, step-up,
feature restriction or manual review. Link creation/navigation fails closed if
authoritative participation, risk policy, DNS/private-network evaluation or
audit dependencies are unavailable. Rate limits never grant authorization or
validate a link.

## Version, idempotency, audit and notification privacy

Create/change/remove/report/restore commands require current workspace,
schedule, entry and link versions plus an actor-scoped idempotency key. The
conditional mutation, audit record and minimal notification outbox are
race-safe. A replay returns the original result; key reuse with another URL or
command fails.

Audit stores actor, role, parent/reference IDs, prior/result versions and risk
states, canonical-host digest, reason codes, policy/warning versions,
idempotency/correlation ID, server time and moderation purpose. Raw URL/query,
QR payload, account detail and evidence are excluded from general logs and
analytics.

Push, email and lock-screen previews say **External link updated** or **A link
was restricted**. They omit hostname, URL, amount, entry title, payment method,
recipient details, report reason and evidence. Opening a notification performs
fresh authentication, participation and risk checks.

## Retention, export and deletion

Current and superseded link versions, QR source images, risk/preview results,
participant acknowledgements, reports, moderation cases and audit/security
records are separate purpose-limited retention classes. Raw URL retention
should be shorter than minimum abuse/audit metadata unless a scoped report or
legal hold requires otherwise. Deletion revokes navigation and removes
derivatives/caches while preserving only approved minimum audit facts.

Exact durations remain open under `OD-019`; participants, verification tiers,
destination categories and risk results that make a link eligible remain open
under `OD-022`. Both require the applicable owner, Security and Saudi legal
approval in the
owner decision register.
Legal holds are scoped, reviewed and audited. Participant exports show their
authorized current/history view and warnings; they do not expose internal risk
signals, reporter identity or another participant's private data.

## Web and mobile parity

Web responsive and native mobile show the same author, entry version, Unicode
and ASCII/punycode host, risk state, warning, report/block actions and
interstitial. Mobile uses the system browser or approved isolated web context
after confirmation and never injects application credentials. Universal/app
links from external hosts do not bypass the interstitial.

Mobile camera/gallery QR extraction requires permission and purpose
explanation, uses governed temporary storage, performs online server
authorization/risk evaluation, and purges temporary data. Offline link creation,
acknowledgement, risk override and navigation are forbidden. Background/resume
and deep links re-check membership, current version, restriction and risk state.

## Release and legal gates

Public release requires Saudi legal review of the External Payment Information
Policy, Contact Information Policy, External Deal Policy, External Engagement
Policy, Evidence and Retention Policy and participant warning/consent wording.
Security and Trust and Safety must approve the URL/SSRF/phishing/QR threat
model, provider/intelligence failure mode, reviewer isolation, report/appeal
operations and calibrated limits. Product must approve eligible participants,
supported method categories and seller/provider verification tiers.

This document is a product/security specification, not legal advice, link
certification or a claim of Saudi legal approval.

## Required negative and adversarial tests

Test at minimum:

1. public, unauthenticated, non-participant, removed participant, wrong role and
   cross-workspace/schedule/entry/link access;
2. stale parent/link version, duplicate/reused idempotency key, simultaneous
   replace/remove/report and reordered realtime event;
3. `http`, `javascript`, `data`, `file`, custom scheme, credentials, fragment,
   raw/alternate IP, localhost, private/link-local/metadata IPv4/IPv6,
   non-default port, encoded controls, backslash, multiple-`@`, mixed-parser and
   oversized URL;
4. IDNA/punycode homographs, Unicode mixed-script/bidi, brand-in-subdomain,
   deceptive suffix, deep subdomain, shortener, open redirect and query/path
   churn;
5. DNS rebinding, redirect to private address, IPv4-in-IPv6, resolution race,
   downgrade, redirect loop, oversized/decompression response, slow server,
   unsupported content and preview-service outage;
6. preview receiving cookies, authorization, internal headers, client IP,
   unrestricted referer or access to internal network;
7. QR callback forgery/replay, image digest swap, malware/polyglot/bomb,
   multiple or nested code, printed/encoded host mismatch and automatic
   camera/navigation behavior;
8. raw URL/host/query/amount/account detail leakage through public DTO,
   notification, logs, analytics, error, referrer, clipboard, cache or support
   list;
9. link change without entry/schedule/terms acknowledgement invalidation;
10. link click, preview response, QR scan, browser return, image text or
    moderator action setting `participant_reported_sent`,
    `participant_reported_received` or `mutually_acknowledged`;
11. host/account/device/network rotation evading limits, limiter/risk-store
    failure, report flooding and false-positive appeal recovery;
12. blocked/superseded/removed link remains navigable through history, PDF,
    notification, deep link, offline cache or signed URL;
13. web/mobile warning or hostname mismatch, native app-link bypass and stale
    background/resume state; and
14. any link flow collecting card/bank credentials, OTP/PIN/CVV, automatically
    redirecting, calling a payment provider for peer state, creating a ledger,
    promising protection or confirming payment.
