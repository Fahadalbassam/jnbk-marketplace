---
title: "Security Test Matrix"
status: "REQUIRED — NO TARGET RUNTIME EVIDENCE YET"
owner: "Security / QA"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Security test matrix

All rows are required when the affected surface enters scope. “Legacy” means code/test inspected; it does not mean the v2 target passed. High-risk rows require negative/adversarial automation plus an appropriate browser, integration, sandbox, runtime, or operational exercise.

Scope classification is authoritative: active tests cover external-deal/engagement participation, messaging, attachments, admin, uploads, and abuse controls. Payment/webhook/ledger tests apply only to later JNBK-owned monetization. Legacy peer checkout/refund/payout and SmartShip cases are retained as historical threat and fail-closed route-removal tests; they are not launch acceptance for managed commerce.

| ID | Threat / case | Expected invariant | Layer | Risk | Audit / evidence |
|---|---|---|---|---|---|
| `ST-001` | wrong Auth0 issuer/audience/subject/algorithm | no principal/session | unit + integration | critical | security auth failure, redacted |
| `ST-002` | missing/duplicate identity link or email-link takeover | fail closed; no guessed merge | integration + race | critical | link conflict/recovery case |
| `ST-003` | account-link/recovery CSRF and stale step-up | no link/change; sessions safe | API + browser | high | sensitive-action denial |
| `ST-004` | session fixation/old cookie after rotation | predecessor rejected | integration | high | rotation/reuse event |
| `ST-005` | logout-all/suspension/admin demotion | HTTP, mobile, Socket.IO revoked | integration + realtime | critical | revocation event |
| `ST-006` | mobile refresh reuse/device theft | device session revoked/contained | API + device | high | device security event |
| `ST-007` | OTP brute force/replay/bombing/enumeration | bounded, one-time, generic response | API + abuse | high | redacted abuse metrics |
| `ST-008` | unsafe `returnTo` encodings | normalized internal path or safe default | unit + browser | high | denial metric |
| `ST-009` | cookie-authenticated browser CSRF with missing/foreign/null origin | protected browser mutation denied | API + browser | critical | request/security event |
| `ST-010` | spoofed Host/forwarded host/admin public host | admin surface denied | proxy + integration | critical | host-boundary alert |
| `ST-011` | CSP/header/XSS payloads | no execution; required headers | browser E2E | high | CSP report + test artifacts |
| `ST-012` | mass assignment/operator/prototype/NoSQL injection | unknown/dangerous fields rejected | schema + integration | critical | safe validation code |
| `ST-013` | SSRF private/metadata/IPv6/DNS rebinding/redirect | fetch blocked | unit + integration | critical | SSRF denial |
| `ST-014` | raw DTO/PII/secret error or cache leak | safe actor-specific DTO; no-store | API contract | critical | snapshot/redaction tests |
| `ST-015` | rate evasion via IP/header/account/device/endpoint variants | combined budgets hold | distributed integration | high | abuse metrics |
| `ST-016` | limiter-store outage | fail-safe by policy; no money/admin duplication | fault injection | high | degraded-mode alert |
| `ST-017` | user A reads/mutates user B external deal or participant summary | non-enumerating denial | API adversarial | critical | access denial |
| `ST-018` | seller/provider A accesses an unrelated counterparty workspace or hidden participant data | denial/minimum participant DTO | API adversarial | critical | access denial |
| `ST-019` | provider/client cross-engagement or child-parent swap | denial | API adversarial | critical | access denial |
| `ST-020` | capability/entitlement without ownership/state | denial | policy unit + API | critical | policy reason |
| `ST-021` | stale external-deal/proposal version or close/report/update race | one allowed communication-state transition | concurrency integration | critical | deal event/exception |
| `ST-022` | participant price/payment/delivery/completion claim rendered as JNBK truth | stored as bounded participant-reported content; display says `Not verified by JNBK`; no provider/ledger side effect | API + browser contract | critical | deal/widget evidence |
| `ST-023` | proposal accept/expire/cancel replay race | one communication outcome; no payment, inventory reservation, or shipment side effect | concurrency integration | high | proposal audit |
| `ST-024` | non-participant Socket.IO room/event | join/event denied | realtime adversarial | critical | room-probe event |
| `ST-025` | revoked/removed member remains connected | room removed/disconnected | realtime integration | high | revocation evidence |
| `ST-026` | chat actor/schema/XSS/contact/rate abuse; external payment-link unsafe scheme/lookalike/redirect/obfuscation; missing non-verification label | reject/sanitize/limit; safe navigation; show `Not verified by JNBK` | realtime + browser | high | moderation/abuse event |
| `ST-027` | attachment ID swap/pending scan/signed URL replay | delivery denied | API + storage | critical | sensitive access denial |
| `ST-028` | notification preview recipient/PII leak | minimal correct-recipient payload | contract + push/email | high | payload snapshots |
| `ST-029` | forged/replayed/out-of-order JNBK-owned payment webhook or peer-purpose event | no false/double JNBK payment; peer purpose rejected | integration + provider sandbox after monetization specification | critical | webhook/JNBK-revenue ledger |
| `ST-030` | browser return claims JNBK-owned payment success | remains pending until reconciliation | browser + integration after monetization specification | critical | attempt history |
| `ST-031` | concurrent JNBK-owned payment finalization/partial failure | exactly-once entitlement/ledger effects and recovery | fault + concurrency after monetization specification | critical | ledger/entitlement reconciliation |
| `ST-032` | JNBK-owned customer refund overage/double/wrong actor/state, if specified; or external-peer refund request | approved refund is denied or one bounded execution; peer refund always fails closed | API + provider sandbox when applicable | critical | refund/JNBK-ledger or denial audit |
| `ST-033` | historical seller/provider payout route, beneficiary, or replay probe | route absent or denied; no transfer | migration regression + finance exercise | critical | denial/removal evidence |
| `ST-034` | historical SmartShip/OTO/Fastlo quote/create/tracking route probe | route absent or denied; no shipment/provider call | migration regression | critical | denial/removal evidence |
| `ST-035` | forged historical SmartShip webhook or attempted new peer transition | no new transaction or authoritative peer-shipping transition | migration regression; historical ingestion test only if retained | high | denial or read-only historical-event evidence |
| `ST-036` | malicious/polyglot/oversized upload | quarantine/reject; no delivery | upload integration | critical | governance decision |
| `ST-037` | forged scan callback/scanner outage/override | blocked or controlled review | integration + fault | critical | governance/audit |
| `ST-038` | public R2/key guessing/cache leak | no direct/private cross-user delivery | storage + API | critical | access/storage evidence |
| `ST-039` | admin wrong host/role/scope/target/CSRF | denied | API + proxy adversarial | critical | admin denial |
| `ST-040` | PII reveal without reason/step-up or grant replay | denied; grant narrow/one-time | API + browser | critical | reveal audit |
| `ST-041` | approved JNBK-owned finance mutation duplicate/audit failure or attempted peer mark-paid/refund/payout/shipment command | no unsafe execution; peer command always denied | integration + fault | critical | immutable audit/denial |
| `ST-042` | secret/token/OTP/address/provider payload in logs | redacted | unit + log scan | critical | redaction report |
| `ST-043` | backup corruption/unauthorized restore | restore blocked or verified isolated recovery | operational exercise | critical | signed restore report |
| `ST-044` | rollback after JNBK-owned capture/refund or preserved historical provider event | applicable provider truth reconciled forward; user-reported external deal state remains non-verified | release exercise | critical | reconciliation report |
| `ST-045` | dispute evidence cross-case access/expired retention | denied/deleted or legal-held correctly | API + retention job | critical | access/purge/hold audit |
| `ST-046` | review by ineligible/sybil/double reviewer | denied/moderated | API + abuse | high | eligibility/moderation event |
| `ST-047` | mobile offline/stale mutation replay | same server auth/state/idempotency result | mobile contract | high | request/action evidence |
| `ST-048` | break-glass misuse or expiry failure | bounded/revoked/reviewed | operational tabletop | critical | break-glass audit |
| `ST-049` | web/mobile authorization-code flow without valid PKCE/state/nonce or callback binding | no session/device session | identity integration + browser/device | critical | redacted transaction denial |
| `ST-050` | browser missing/foreign origin, native origin spoof, or non-WSS production realtime | client-type policy enforced; native bearer/ticket required; secure transport only | API + realtime + device | critical | connection denial/transport evidence |
| `ST-051` | orphan/deprecated API or provider schema drift/timeout/retry/circuit failure | inventoried version remains authorized/tested; bounded degradation and no duplicate side effect | contract + fault + sandbox | high | inventory owner, deprecation and provider evidence |
| `ST-052` | vulnerable/unattributed dependency, secret in source, mutable/unscanned build artifact | release blocked or expiring approved exception; SBOM/provenance attributable | CI + release | critical | SBOM, SCA/secret scan, image/build provenance |
| `ST-053` | expired/weak/mis-scoped key, TLS downgrade, or failed key rotation/revocation | secure transport and intended key only; bounded overlap/recovery | integration + operational exercise | critical | key inventory and rotation/revocation report |
| `ST-054` | unclassified data/log or expired security exception | collection/access/export/retention denied until classified; exception expires closed | policy + log scan + operations | high | classification register and exception audit |
| `ST-055` | missing system backup objective or restore exceeds approved RPO/RTO | release/continuity approval blocked; isolated restore measured and reconciled | recovery exercise | critical | system inventory, signed RPO/RTO restore report |
| `ST-056` | private-offer submit/counter/revise by wrong actor, listing owner, nonparticipant, blocked user, or ineligible state | non-enumerating denial; no version, notification, or workspace side effect | policy + API adversarial | critical | offer denial/audit |
| `ST-057` | offer stale version, reused idempotency key with changed payload, duplicate submit/counter, expiry/withdraw/reject race | one deterministic versioned outcome; original replay result only | concurrency integration | critical | offer event/version history |
| `ST-058` | parallel offer acceptance, acceptance after expiry/withdraw/report, or buyer accepts own proposal | at most one accepted proposal and one external workspace; no checkout, payment, reservation, shipment, or protection side effect | concurrency + API | critical | acceptance/workspace audit and negative side-effect assertions |
| `ST-059` | offer amount/terms/hidden-minimum or participant identity exposed to public, unrelated user, analytics, cache, or notification preview | actor-specific DTO and minimum private notification; hidden minimum never disclosed or oracle-probed | API + browser + notification contract | high | DTO/cache/payload snapshots |
| `ST-060` | offer flood, counteroffer harassment, expiry churn, account/network/device rotation | combined budgets, duplicate suppression, block/report escalation, accessible appeal | distributed abuse | high | limiter/moderation evidence |
| `ST-061` | auction bid by seller, nonparticipant, restricted/ineligible/blocked account, wrong auction/state, or after server end time | denial without sequence, public update, or identity leak | policy + API + realtime adversarial | critical | bid denial/audit |
| `ST-062` | simultaneous valid bids, same amount, reordered Socket.IO events, duplicate idempotency, or multi-node race | one monotonic atomic server sequence and deterministic eligible highest proposal | concurrency + distributed realtime | critical | committed sequence and outbox evidence |
| `ST-063` | client-clock manipulation, end-boundary bid, anti-sniping threshold race, or extension-cap bypass | server time controls acceptance; exactly one bounded extension per qualifying transition | time/fault + concurrency | critical | authoritative clock/end-time history |
| `ST-064` | minimum increment, reserve, masked bidder, or seller hidden configuration bypass/inference | invalid bid denied; reserve/identity hidden according to policy; no oracle through errors/timing | API + browser privacy | high | response/timing/DTO evidence |
| `ST-065` | seller edits material terms after first bid, cancels without allowed state/reason, or bidder withdraws outside policy | material terms locked; only allowed versioned cancel/withdraw path; history retained and participants privately notified | API + concurrency | critical | auction revision/cancellation audit |
| `ST-066` | auction close/accept/decline/cancel/moderator-void race or repeated seller acceptance | one terminal communication outcome; at most one workspace; no invoice, payment enforcement, or amount due to JNBK | concurrency + moderation | critical | auction decision/workspace audit |
| `ST-067` | unauthorized auction Socket.IO room/command, forged bidder identity/sequence/time, reconnect rate reset, or notification leakage | command denied; server fields authoritative; shared limits hold; public DTO stays masked | realtime + distributed abuse | critical | room/event/payload evidence |
| `ST-068` | external workspace cross-participant access, proposal/bid-history tamper, close/archive/reopen/report race, or block bypass | participant-scoped immutable history and one allowed communication transition | policy + API + concurrency | critical | workspace access/event audit |
| `ST-069` | line-item/quantity/discount/delivery/tax/deposit/installment rounding, non-provider tax mutation, or client/server mismatch | deterministic currency-minor-unit result matches on web/mobile/server; tax mutation is provider-only; participant-entered/not-verified copy remains visible | unit + API + web/mobile contract | high | calculation vectors/snapshots |
| `ST-070` | schedule amount/date/recipient/link material change preserves old sent/received acknowledgement | new entry version invalidates prior acknowledgement for current truth while retaining attributed history | API + concurrency | critical | schedule/version/acknowledgement history |
| `ST-071` | forged sent/received actor, duplicate acknowledgement, conflicting participant reports, or status rendered as provider/JNBK truth | only eligible participant report stored; conflict remains attributed/disputed; required two-line disclaimer always shown | policy + API + browser/mobile | critical | acknowledgement/audit/copy evidence |
| `ST-072` | external link unsafe scheme, credentials/userinfo, Unicode/IDN trick, nested encoding, redirect to private/metadata address, DNS rebinding, or hidden destination | reject or safe interstitial with canonical visible hostname; no server/private-network reach and no automatic redirect | unit + integration + browser | critical | URL/SSRF denial and navigation evidence |
| `ST-073` | nonparticipant link access/change, one-entry link limit bypass, stale link version, QR/image phishing, card-data submission, or hostname notification leak | denied/quarantined; private versioned link remains participant-only; card data not collected; preview minimized | API + upload + browser/mobile | critical | access/scan/payload audit |
| `ST-074` | JNBK reference PDF labeled invoice/receipt/proof, missing issuer/version/reference/disclaimer, mutable export, active PDF content, or cross-workspace download | export has correct truth class and immutable source version; unsafe content/download denied | document contract + PDF security | critical | rendered-text/metadata/hash/access evidence |
| `ST-075` | participant quotation/invoice/receipt/contract misattributed to JNBK, pending/failed scan delivered, or child-parent/file swap | participant issuer and unverified truth preserved; delivery only after parent auth and allowed scan | API + storage + browser | critical | taxonomy/scan/access evidence |
| `ST-076` | ineligible, sybil, double, retaliatory, or post-block review; verified-transaction implication | deny/moderate/appeal under versioned policy; display states interaction basis, not verified transaction | policy + abuse + browser/mobile | high | eligibility/moderation/copy evidence |
| `ST-077` | wrong retention class/duration, purge during legal hold, released hold never purged, export/delete crosses scope, or stale mobile cache survives logout | class policy and scoped hold apply; jobs observable/retriable; access audited; cache revoked/purged | retention job + operations + device | critical | configuration/job/hold/access evidence |
| `ST-078` | web/mobile behavior diverges on authorization, state/version, rates, totals, disclaimer, masking, or offline replay | same backend contract and outcome; unsupported native surface explicitly deferred without alternate truth | cross-client contract | high | paired web/mobile vectors |
| `ST-079` | peer checkout/payment/escrow/shipment/refund/payout/BNPL route or JNBK-issued peer invoice resurrected by offer, bid, schedule, document, or workspace path | route/action absent or fails closed; no provider call, peer ledger, financial/logistics state, or misleading document | route inventory + migration regression | critical | denial/removal and no-egress evidence |

## Per-action coverage obligation

Every Shop and Services offer, bid, workspace, schedule, link, acknowledgement, document, report, block, review, and moderation action must map to positive and negative cases that independently prove:

1. authentication and exact capability;
2. resource ownership or current participation plus actor-side role;
3. allowed lifecycle state and server-authoritative expiry/time;
4. expected resource version and atomic conflict behavior;
5. scoped idempotency and changed-payload replay rejection;
6. combined user/resource/device/network rate enforcement and evasion resistance;
7. actor-specific DTO, masked/private fields, and notification-preview privacy;
8. immutable audit/reference event and no audit-of-success on denial;
9. report, block, evidence, moderation, and appeal behavior where applicable;
10. no peer checkout, payment processing, escrow, shipment, refund, payout, lending/BNPL, or JNBK-issued peer receipt/tax-invoice side effect; and
11. the same outcome and truth copy on web and mobile, including stale/offline replay.

An action without all eleven dimensions is `TEST_INCOMPLETE` and cannot pass a release gate.

## Traceability overlays

Each test result must include `pageIds`, `actionOrMutationIds`, `SEC controlIds`, `ownerDecisionIds`, fixtures/actor/resource/state/version, expected status/error/side effects/audit, and evidence status. The domain matrices remain the row-level source; the groups below prevent orphan tests without pretending that one group proves every action.

| Test IDs | Primary mutation/page scope | Required controls | Typical owner decisions | Evidence status |
|---|---|---|---|---|
| `ST-001`–`ST-008` | `MUT-COM-001`–`MUT-COM-003`; all authenticated Shop/Services pages and actions | `SEC-001`, `SEC-006`, `SEC-010`–`SEC-012` plus applicable terms | `OD-015` | `REQUIRED_NOT_RUN` |
| `ST-009`–`ST-016` | every browser/API mutation; provider egress where applicable | `SEC-001`, `SEC-007`–`SEC-012` | all decisions governing affected rows | `REQUIRED_NOT_RUN` |
| `ST-017`–`ST-023` | Shop external-deal/listing/proposal actions; Services external-engagement/proposal/evidence actions | `SEC-001`–`SEC-012` | external-deal lifecycle policy; review/contact policies where applicable | `REQUIRED_NOT_RUN` |
| `ST-024`–`ST-028` | `MUT-COM-004`, `MUT-COM-005`; Shop/Services message, evidence, call, notification surfaces | `SEC-001`–`SEC-012` | `OD-003`, `OD-004`, `OD-016`, `OD-019` | `REQUIRED_NOT_RUN` |
| `ST-029`–`ST-035` | later JNBK-owned monetization payment/refund controls (`ST-029`–`ST-032`) plus historical peer payout/shipping route-removal guards (`ST-033`–`ST-035`) | `SEC-001`–`SEC-012` | monetization specification when approved; peer commerce remains `HISTORICAL_NOT_ACTIVE` | `REQUIRED_NOT_RUN` |
| `ST-036`–`ST-038` | all listing/portfolio/chat/evidence upload and delivery actions | `SEC-001`–`SEC-012` | `OD-019` plus domain activation decision | `REQUIRED_NOT_RUN` |
| `ST-039`–`ST-045`, `ST-048` | all Shop/Services trust-and-safety admin actions, later JNBK-owned finance actions, historical-route denial, and `MUT-COM-008`–`MUT-COM-009` | `SEC-001`–`SEC-012` | affected active policy; `OD-019`; monetization specification when applicable | `REQUIRED_NOT_RUN` |
| `ST-046` | Shop and Services review actions/pages | `SEC-001`–`SEC-012` | `OD-018` | `REQUIRED_NOT_RUN` |
| `ST-047` | every native-capable Shop/Services mutation and `MUT-COM-003`–`MUT-COM-007` | `SEC-001`–`SEC-012` | affected row decision | `REQUIRED_NOT_RUN` |
| `ST-049`–`ST-050` | every web/mobile login and browser/native realtime connection | `SEC-001`, `SEC-006`–`SEC-012` | identity/mobile activation | `REQUIRED_NOT_RUN` |
| `ST-051` | every inventoried API and provider/client integration | `SEC-001`, `SEC-004`, `SEC-007`–`SEC-012` | provider/domain activation decisions | `REQUIRED_NOT_RUN` |
| `ST-052`–`ST-055` | every release artifact, environment, key/data/log class, exception, backup system, and recovery path | `SEC-006`, `SEC-009`, `SEC-010`, `SEC-012` | G3/G4 and operations approval | `REQUIRED_NOT_RUN` |

### Feature-expansion traceability

| Test IDs | Primary mutation/page scope | Required controls | Typical owner decisions | Evidence status |
|---|---|---|---|---|
| `ST-056`–`ST-060` | every private-offer submit/revise/counter/accept/reject/withdraw/report action | `SEC-001`–`SEC-012`; [Shop matrix](../03-features/shop/pages-actions-matrix.md) | `OD-004` closed scope; `OD-014`–`OD-017` release policies | `REQUIRED_NOT_RUN` |
| `ST-061`–`ST-067` | every auction schedule/open/bid/withdraw/close/accept/decline/cancel/void and Socket.IO action | `SEC-001`–`SEC-012`; [Shop auction contract](../03-features/shop/private-offers-and-auctions.md) | `OD-003` closed scope; verification/legal release policies | `REQUIRED_NOT_RUN` |
| `ST-068`–`ST-071` | Shop external deals and Services engagements, totals, schedule versions, acknowledgements, conflicts | `SEC-001`–`SEC-012`; shared workspace/schedule contracts | `OD-017`, `OD-020` | `REQUIRED_NOT_RUN` |
| `ST-072`–`ST-075` | external links, QR/image intake, reference PDF export, participant document upload/delivery | `SEC-001`–`SEC-012`; link/document contracts | `OD-016`, `OD-019`, `OD-021`, `OD-022` | `REQUIRED_NOT_RUN` |
| `ST-076`–`ST-079` | reviews, retention/holds/caches, cross-client parity, and prohibited peer-route/document resurrection | `SEC-001`–`SEC-012`; domain/shared matrices | `OD-018`, `OD-019`; locked product contract | `REQUIRED_NOT_RUN` |

## Evidence language

Each result records test build/commit, environment, seed/scenario, expected and actual result, logs/audit IDs, screenshots or provider evidence where relevant, reviewer, date, and known limitations. Use “code inspected,” “automated test passed,” “browser tested,” “sandbox tested,” or “runtime exercised”; never call code inspection runtime verification.
