---
title: "Shop Feature and Adversarial Test Cases"
status: "ACCEPTANCE SPECIFIED - NOT EXECUTED"
owner: "QA / Shop / Security / Trust and Safety / Mobile / Legal"
last_reviewed: "2026-07-24"
---

# Shop feature and adversarial test cases

These cases specify acceptance for `TRUST_DISCOVERY_EXTERNAL_DEALS`; they do not claim implementation or execution. Peer checkout/payment/escrow/integrated shipping/refund/payout/ledger remains `HISTORICAL_NOT_ACTIVE`.

## Parameterized action suite

Run the following lattice against **every** normative action `SH-ACT-001` through `SH-ACT-052` in the [Shop page/action matrix](pages-actions-matrix.md), with the actor/state-specific expected result from that row:

| Dimension | Required cases |
|---|---|
| authentication/session | valid principal; anonymous denial where protected; expired/revoked/wrong-audience token; session/device revoked between read and write |
| capability and relationship | allowed buyer/bidder/seller/service/moderator; role without ownership; cross-seller ID; cross-buyer offer; non-bidder auction projection; non-participant workspace; removed/blocked participant; protected admin target |
| parent/child binding | swap listing, conversation, offer revision, bid, workspace, schedule entry, link, acknowledgement, document, report, review, case, or export ID independently; child ID never grants parent access |
| state, time, and version | each allowed state; every disallowed/terminal state; stale/future/missing version; server expiry boundary; client clock skew; moderation race |
| schema and money | valid boundaries; unknown fields; mass assignment; prototype/NoSQL/operator keys; duplicate keys; oversized/nested input; Unicode/control/bidi abuse; invalid currency/minor unit/quantity/rounding |
| rate and risk | below/at/above limit; user/device/session/network/resource/host/global key isolation; IPv4/IPv6/proxy/forwarded-header/reconnect/endpoint-alias/account-farm evasion; limiter outage and false-positive recovery |
| idempotency and concurrency | first command; exact replay; same key/different body; duplicate mobile retry; parallel opposing commands; reordered Socket.IO projection; atomic single outcome |
| browser/native transport | CSRF and missing/null/foreign origin; deep-link reauthorization; offline/background/resume; revoked push/device; no stale queued bid/accept; shared API/DTO/action descriptor |
| output/privacy | public/buyer/bidder/seller/participant/admin allowlists; non-enumerating error; cache/CDN variation; analytics/log/trace redaction; minimal notification; screen capture/compact layout warning persistence |
| audit/outbox | actor/service, relationship, source, prior/new state/version, action/idempotency ID, safe reason/diff, time, result; atomic/deduplicated notice; audit records attribution, not commercial truth |
| safety/governance | report/block, evidence purpose/scan, moderator case/scope/reason/step-up, safe notice, appeal, legal hold/retention, export/delete; admin cannot select/accept commercial outcome |
| UX parity | loading/empty/error/blocked/success, double-submit prevention, focus/live region, keyboard/screen reader, responsive, Arabic/English semantic parity, RTL/LTR and user content `dir="auto"` |

A row passes only when its positive path and every applicable negative path pass on responsive web and native mobile or the native action is explicitly release-deferred. UI hiding is never sufficient authorization evidence.

## Truth-boundary and listing-mode cases

| ID | Positive acceptance | Negative/adversarial acceptance |
|---|---|---|
| SH-TST-001 | Listing, offer, auction, workspace, schedule, document, and review copy consistently says external, participant-entered/reported, and not verified by JNBK | Reject active DTO/copy/state using unqualified `checkout`, `paid`, `funded`, `captured`, `shipped`, `delivered`, `completed`, `refunded`, `payout`, `escrow`, `protected`, or amount due to JNBK |
| SH-TST-002 | Fixed asking mode displays a seller's asking-price reference and Message seller/Start external deal | No Buy Now, cart reservation, peer payment route, inventory payment hold, shipping quote, or price-as-JNBK-obligation |
| SH-TST-003 | Negotiable mode shows approved public terms and creates a private participant proposal snapshot | Another viewer cannot enumerate negotiation existence/value/identity; listing edits do not rewrite the proposal |
| SH-TST-004 | Private-offer mode exposes only enabled status publicly and owner/buyer thread DTOs privately | Hidden minimum, offer count/value/status, buyer identity, contact, report/risk state absent from public, other buyer, analytics, export, cache, error, and notice |
| SH-TST-005 | External-auction mode validates starting amount, optional reserve, increment, start/end/extension, eligibility, quantity, and material terms | Reject missing/invalid fields, float/overflow/currency precision, end-before-start, abusive duration, seller-as-bidder, or auction payment/deposit configuration |
| SH-TST-006 | Seller creates exactly one allowed primary mode and preview matches public/owner projections | Mass assignment cannot combine modes, set moderation/verification, inject hidden state, or publish unscanned/prohibited content |
| SH-TST-007 | Owner edits draft and publishes a fresh immutable version; current workspaces retain snapshots | Cross-owner edit, stale version, hidden-field mutation, cache poisoning, or listing edit mutates accepted offer/bid/workspace |
| SH-TST-008 | Published fixed/negotiable/private listing material change is versioned and affected participants see a safe change marker | Silent price/quantity/currency/item/terms replacement; notification leaks private thread data |
| SH-TST-009 | First eligible auction bid locks item, quantity, currency, amounts, reserve, increment, times/extensions, eligibility, and material terms | Owner, admin without case, API alias, or race edits a locked term; old bids migrate to materially changed auction |
| SH-TST-010 | Server expiry transitions the correct listing/version once and blocks new conversation/offer/bid as specified | Client clock, delayed job replay, stale socket, timezone/DST, or boundary race admits an action after authoritative expiry |
| SH-TST-011 | Pause/resume, seller-close, archive, and reopen follow mode rules; reopen creates a new lifecycle cycle and new offer/auction IDs | Open auction seller-pause, reopening old offer/bid, erasing history, or interpreting seller close as verified sale/payment |
| SH-TST-012 | Restrict/takedown/freeze/restore requires scoped case/reason/version and exposes safe appeal | Public-host admin, stale role, protected target, unrestricted restore, evidence leakage, or moderator commercial acceptance |
| SH-TST-013 | Listing/profile report and block are idempotent, rate-controlled, and preserve purpose-bound evidence | Report flood/brigade, cross-case evidence, self-block, block used to remove another bid, or target learns reporter identity |
| SH-TST-014 | Publication/change/close/expiry notices are localized, deduplicated, minimal, and refetch current truth | Lock-screen/email/push leaks private price/terms, contact/link, precise location, reserve/minimum, report/risk, or stale access |
| SH-TST-015 | Public discovery, listing mutation, message, offer, auction, report, upload, and admin policies enforce combined shared-instance keys | Proxy/IP/device/account/IPv6/reconnect/endpoint variation resets all budgets; limiter outage permits a sensitive write |
| SH-TST-016 | All four modes retain full state/warning/action/report visibility on responsive web and native mobile | Compact/native layout drops expiry, actor attribution, masked status, disclaimer, report/block, or material-change warning |

## Structured private-offer cases

| ID | Positive acceptance | Negative/adversarial acceptance |
|---|---|---|
| SH-TST-017 | Buyer draft validates amount, currency, quantity, required server expiry, bounded terms, delivery preference, listing snapshot, revision, and disclaimer | Invalid/zero/overflow amount, unsupported currency, negative/excess quantity, unbounded expiry, active content, contact/payment smuggling, or owner-only field injection |
| SH-TST-018 | Unsent draft is author-only; submitted thread is exact buyer and owner-seller only | Seller sees another seller's offer; buyer sees another buyer's offer; public search/count/timing/cache reveals existence |
| SH-TST-019 | Eligible buyer submits once; seller receives a minimal notice; listing snapshot and expiry are immutable | Duplicate key creates two offers, same key/different body succeeds, paused/expired/restricted listing accepts, or stock is reserved |
| SH-TST-020 | Current recipient counters with a complete immutable revision and new expiry; prior revision remains visible | Current author counters self, skips sequence, changes currency without approved reconfirmation, hides a delta, or deletes history |
| SH-TST-021 | Buyer accepts seller counter or seller accepts buyer offer using exact live revision; retry returns one workspace/reference ID | Non-recipient accepts, stale/expired/reported revision accepts, acceptance creates order/checkout/payment/shipment, or duplicate workspace |
| SH-TST-022 | Parallel accept versus withdraw/reject/counter serializes; first valid commit wins and losers receive refreshed actor-safe conflict | Both terminal outcomes commit, late action overwrites accepted snapshot, notification order creates authority, or response leaks hidden state |
| SH-TST-023 | Current recipient rejects; current author withdraws before acceptance; immutable history and minimal notices remain | Counterpart withdraws author's proposal, terminal thread revives, ordinary rejection is treated as JNBK-appealable commercial decision |
| SH-TST-024 | Expiry service transitions exact current revision idempotently at server time | Stale expiry job expires newer counter, replay emits duplicate notices, client changes timezone, or late acceptance wins incorrectly |
| SH-TST-025 | Owner-only hidden minimum cue behaves uniformly above/below threshold and never auto-decides | Buyer binary-searches minimum through response text/code/latency/notification, analytics/export/cache/log, or manipulated offer errors |
| SH-TST-026 | Submission/counter budgets catch duplicate, oscillating, repeated-counterpart, account-farm, Unicode/contact-obfuscation spam | New session/socket/route alias/IPv6/short-lived account bypasses; legitimate recovery bypasses ownership/state checks |
| SH-TST-027 | Either participant reports/blocks with exact revision evidence; policy freezes safely and offers appeal for JNBK enforcement | Report grants other-thread access, block deletes audit, support accepts/rejects offer, or evidence appears to unrelated support |
| SH-TST-028 | Offer notices expose generic state only and opening reauthorizes; web/mobile show same revision and disclaimer | Push shows amount/terms/contact/link/minimum/report; revoked/blocked user opens cached thread; offline retry resubmits stale accept |

## External-auction cases

| ID | Positive acceptance | Negative/adversarial acceptance |
|---|---|---|
| SH-TST-029 | Auction opens exactly once at authoritative start after listing/readiness/moderation checks | Client clock, stale scheduled job, owner request, or socket event opens early/after cancellation |
| SH-TST-030 | Authenticated non-owner passing current tier/block/risk/category rules bids while `open` | Guest, seller/self, blocked/restricted/ineligible, removed device, hidden auction, or role-only actor bids |
| SH-TST-031 | Parallel valid bids serialize atomically, each gets monotonic sequence, and final highest is deterministic across nodes | Two highest projections, lost update, client timestamp/order authority, stale node, or duplicate idempotency creates extra bid |
| SH-TST-032 | Equal amount retains earlier eligible sequence; later bid gets stable below-minimum/conflict response | Socket arrival, lower latency, timezone, forged sequence, or database natural order breaks tie |
| SH-TST-033 | Integer minor-unit amount and configured increment are enforced at exact boundaries | Float rounding, exponent/NaN, integer overflow, negative/unsupported currency, Unicode number, or below-increment bid passes |
| SH-TST-034 | Eligible bid in trigger window extends authoritative end by locked duration up to max and emits one sequenced update | Bid outside window extends, replay extends twice, concurrent bids exceed cap/lose extension, or client countdown closes early |
| SH-TST-035 | After final end, `closing` rejects new bids while risk/withdrawal/void ordering resolves | Delayed socket/HTTP request, backdated client timestamp, alternate endpoint, or admin without case inserts bid |
| SH-TST-036 | Bidder withdraws own eligible bid only in allowed open window; immutable tombstone and atomic reorder/notice result | Bidder withdraws another bid, closing/provisional withdrawal, repeated bid shielding, history deletion, or seller removes bid |
| SH-TST-037 | Owner cancels scheduled auction or pre-first-bid live auction with reason; exceptional post-bid cancellation follows moderation policy | Seller cancels after bids for convenience, bypasses via pause/archive/edit, erases bid evidence, or system promises compensation/refund |
| SH-TST-038 | Material terms become immutable after first eligible bid; typo correction follows visible non-material policy | Reserve/start/increment/end/quantity/item/eligibility changed through mass assignment, race, admin UI, or mobile version drift |
| SH-TST-039 | Public reserve presentation reveals only approved met/not-met signal; owner and scoped moderator receive authorized value | Reserve leaks in DTO/error/timing/log/cache/notification/analytics/PDF, or bidder probes it with invalid requests |
| SH-TST-040 | Stable unpredictable auction-scoped aliases mask bidders; selected bidder identity is revealed only to workspace participants after acceptance | Alias correlates across auctions, seller/API/socket learns internal ID/contact/device/risk pre-acceptance, or report control deanonymizes bidder |
| SH-TST-041 | Seller self-bid and related-account shill/withdrawal patterns are denied, stepped up, frozen, or case-routed under policy | Alternate account/device/network, colluding ring, rapid price pump, reserve probe, or report brigade bypasses graph/global controls |
| SH-TST-042 | Service computes provisional highest from eligible non-withdrawn/non-voided bids after final end and reserve rule | Client declares winner, ineligible/voided bid selected, equal sequence mishandled, or provisional state called a sale/invoice |
| SH-TST-043 | Owner accepts exact provisional revision once into one workspace or declines before decision expiry; bidder receives minimal notice | Non-owner/admin accepts, stale provisional accepts after void/reorder, duplicate workspace/order/payment, or decline creates penalty |
| SH-TST-044 | Short-lived socket ticket, exact origin/device session, resource load, public/bidder/owner room projection, and revalidation work | Forged/expired/replayed ticket, arbitrary/guessed room, actor spoof, foreign/null origin, native spoof, removed bidder remains joined |
| SH-TST-045 | Cross-node reconnect refetches HTTP snapshot and resumes from monotonic sequence without resetting rate/eligibility | Reordered/gapped/duplicate event mutates client truth, reconnect evades bid limit, stale node shows internal/old provisional state |
| SH-TST-046 | Scoped case can freeze/void/restore, atomically reorder, preserve evidence, notify safely, and allow enforcement appeal | Moderator selects bidder, voids without reason/version, public-host access, protected-target bypass, or cross-case evidence |
| SH-TST-047 | Auction notifications say open/outbid/extended/closing/provisional-to-seller/accepted/declined/cancelled safely | Notice leaks bidder identity, reserve, other private bid, contact/link, risk/report evidence, or notification arrival decides ordering |
| SH-TST-048 | Native/web server clocks, action descriptors, masking, bid idempotency, extension, report, and accessibility match | Background/offline native queues a stale bid/accept/withdraw, small screen hides hostname/disclaimer/end, or RTL reverses amount/state meaning |

## Workspace, schedule, link, acknowledgement, document, and review cases

| ID | Positive acceptance | Negative/adversarial acceptance |
|---|---|---|
| SH-TST-049 | Direct proposal, accepted offer, and seller-accepted provisional bid each create/return one workspace with immutable source/listing/participant/reference snapshot | Source/participant/listing swap, duplicate handoff, order creation, inventory reservation, or accepted snapshot rewritten |
| SH-TST-050 | Workspace follows `draft -> proposed -> revised -> acknowledged -> active -> participant_reported_complete` and allowed alternate/archival states | Invalid skip/reopen, stale version, client state authority, or state serialized as paid/shipped/delivered/completed/refunded |
| SH-TST-051 | Both participants acknowledge the exact same revision; server derives `acknowledged`; a separate eligible participant request enters `active`; change invalidates acknowledgements | One user acknowledges for another, read/tap auto-acknowledges/activates, stale acknowledgement survives term/link/recipient change, or either state proves payment/legal acceptance |
| SH-TST-052 | Server and client/PDF agree on scaled quantity, line subtotal, discount, participant delivery, seller tax, reference/schedule/deposit/installment/acknowledged/remaining totals | Float drift, rounding disagreement, overflow, negative discount, mixed currency, stale calculation, hidden variance, or client/PDF overrides server |
| SH-TST-053 | Delivery/tax fields retain participant/seller attribution and mandatory calculation disclaimer | UI/PDF says JNBK calculated/certified Saudi tax, tax-compliant invoice, verified shipping charge, financing, interest, or amount due to JNBK |
| SH-TST-054 | Each schedule entry validates stable ID, title/description, amount/currency, quantity/unit, due date, method, link/document refs, reports/evidence/dispute/version/audit | Unknown state, actor/time spoof, invalid child ref, payment provider callback, ledger/payout/refund side effect, or `paid` state |
| SH-TST-055 | Amount/due/recipient/link change creates new schedule version and invalidates prior sent/received/mutual acknowledgement | In-place mutation preserves acknowledgement, old link remains current, stale mobile report applies to new entry, or audit history disappears |
| SH-TST-056 | One current private link per schedule entry and multiple entries work; only the designated recipient mutates it; exact participants see host/author/version/warning and deliberate interstitial | Payer/non-recipient replaces it, or link becomes public/profile/search/metadata/analytics/log/notice, non-participant view, auto redirect, embedded payment form, or return URL confirms payment |
| SH-TST-057 | Canonical HTTPS URL and each redirect hop pass parser, scheme, visible-host, IP/DNS, isolated egress, byte/time/hop rules | Parser differential, userinfo, mixed-script/punycode, encoded IP, localhost/RFC1918/link-local/metadata, DNS rebind, downgrade, open redirect, cookie/header/referrer leak |
| SH-TST-058 | Quarantined QR/image is scanned/re-encoded as policy permits; decoded URL receives identical link controls and requires tap/interstitial | Malware/polyglot/active image, multiple/mismatched QR, nested shortener, credential QR, scan failure delivered, or scanner opens destination |
| SH-TST-059 | Dedicated fields reject card/PIN/OTP/password/recovery-code collection and no JNBK payment form exists | PAN/CVV/credential smuggling in link fields, QR, active content, logs, analytics, or support export; browser return becomes confirmation |
| SH-TST-060 | Sent/received/disputed/complete reports remain actor/time/source/version attributed; matching reports may become mutually acknowledged with disclaimer | User reports for counterpart, conflicting reports overwritten/reconciled as truth, admin marks paid/delivered, or external evidence auto-verifies |
| SH-TST-061 | Participant document upload is purpose-bound, private, quarantined, signature/type/size checked, scanned, versioned, issuer-labeled, and short-lived on download | Child-ID swap, raw key, MIME spoof, malware, archive bomb, macro/SVG/HTML active content, metadata leak, scan outage fail-open |
| SH-TST-062 | Governed PDF export reauthorizes parent and embeds issuer/truth class, participant attribution, reference/version/timestamp, and disclaimer | Remote fetch/SSRF, script/action/external relationship, stale/unscanned content, cross-participant export, raw storage data, tax invoice/receipt/proof wording |
| SH-TST-063 | Seller-uploaded invoice/receipt and buyer-uploaded confirmation remain participant-supplied; JNBK peer summaries remain non-tax references | Upload/JNBK logo/classification makes claim JNBK-issued, proves payment/delivery, or mixes with separate JNBK-owned invoice numbering |
| SH-TST-064 | Close/archive/reopen affects only communication artifact; immutable history and authorized export/retention remain | Close triggers refund/shipment cancellation, archive deletes held evidence, reopen revives old acknowledgement/link or rewrites source |
| SH-TST-065 | Review requires versioned approved interaction/window, one-per-relation, moderation and anti-retaliation; copy says interaction not verified transaction | Sybil/double/cross-subject review, eligibility from self-asserted paid state, retaliatory doxxing, seller suppresses review, or admin fabricates eligibility |
| SH-TST-066 | Admin evidence access uses dedicated host, current scope, case/purpose/reason, field minimum, expiry/step-up, and access/export audit | UI role, stale grant, join-all/search-all, unrestricted message/link/location, cross-case export, protected target, direct truth override |
| SH-TST-067 | Every retention class has approved configured duration, purpose/access, deletion job, export/delete flow, and access audit before enablement | `OD-019` pending is treated as forever, feature collects with no class, arbitrary duration change, backup/cache/derived copy ignored |
| SH-TST-068 | Scoped legal hold pauses matching deletion, records basis/owner/review/expiry/access, and release resumes deletion | Hold grants content access, expands scope/purpose, has no review/expiry, silently blocks all deletion, or deletes held evidence |
| SH-TST-069 | Mobile cache is encrypted/minimal/shorter than server, excludes unsafe secrets/backups, and purges on logout/revocation/delete | Payment link/document/evidence persists after revoke, stale cache grants action, OS backup leaks, notification contains durable private truth |
| SH-TST-070 | Sensitive notifications and analytics/logs contain minimum allowlisted data and opening refetches authorization | Full terms/link/contact/location/document/report/reserve/minimum in telemetry or preview; deleted/revoked participant follows stale deep link |
| SH-TST-071 | Legacy authorized read is explicitly historical/read-only and every peer commerce mutation/event fails closed without provider call | Cart/Buy Now/checkout/payment result/order mutation/shipment/refund/payout/escrow/ledger route or Socket.IO family succeeds or leaks existence |
| SH-TST-072 | Separately approved JNBK-owned monetization uses isolated catalog/payment/document/entitlement/provider/audit truth | Boost/subscription callback references peer workspace, charges peer amount, creates seller earnings, or changes participant report |
| SH-TST-073 | Reports, evidence, acknowledgements, and security audit export only purpose-approved fields with other-party/reporter redaction | Bulk export joins identities, links, exact location, raw search/message, hidden values, scanner/storage keys, tokens, or internal risk |
| SH-TST-074 | Scanner/limiter/outbox/cache/clock dependency failures produce documented safe state, bounded retry, and observable recovery | Sensitive mutation fail-open, quarantined content delivered, duplicated acceptance/bid/notice, or stale cache treated as source |
| SH-TST-075 | Arabic and English copy, generated PDFs, native/web layout, screen readers, keyboard, reduced motion, and `dir="auto"` preserve exact truth | Translation implies purchase/winner/payment guarantee, bidi content spoofs hostname/amount/actor, or visual-only warning/action becomes inaccessible |

## Release assertions

Acceptance evidence must prove:

- no active peer checkout/payment/escrow/shipment/refund/payout/ledger or BNPL claim;
- every payment/receipt/progress state is participant-attributed and not verified by JNBK;
- every external link is private, participant-authorized, canonicalized, interstitial-gated, auditable, reportable, and never automatic;
- every offer and bid command passes authorization, ownership/participation, state, version, server time, rate, idempotency, atomicity, notification privacy, and negative tests;
- every document has issuer and truth class, and JNBK peer references are non-tax/non-receipt/non-proof;
- every web behavior has the same native contract or an explicit release defer; and
- all retained historical managed records stay read-only and all historical mutations fail closed.

Feature enablement also requires the policy approvals tracked by `OD-019` (retention periods), `OD-020` (external payment schedule policy), `OD-021` (document terminology and issuer/tax responsibility), and `OD-022` (payment-link eligibility), plus review, verification, contact, and Saudi legal gates.

No cases were executed in this documentation run.
