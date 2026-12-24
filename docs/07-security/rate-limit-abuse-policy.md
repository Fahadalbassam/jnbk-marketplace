---
title: "Rate-limit and Abuse Policy"
status: "SPECIFIED — CALIBRATION AND RELEASE APPROVAL REQUIRED"
owner: "Security / Trust and Safety / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Rate-limit and abuse policy

Limits are server-enforced, shared across instances, atomic, expiry-bound, observable, and keyed on more than attacker-controlled IP. They reduce abuse; they never replace authentication, ownership/participation, state/version, idempotency, eligibility, content/link scanning, CAPTCHA, moderation, or provider quotas.

The numerical envelopes below are conservative specification defaults and maximum launch candidates. Security and Operations must calibrate them with load/abuse evidence and approve release values. A policy can tighten by trust/risk tier but cannot silently loosen above its approved cap.

Peer checkout/payment/shipping/refund/payout routes have no successful envelope: they must be absent or fail closed. JNBK-owned payment limits apply only after the separate monetization scope is approved. Participant-supplied payment schedules and links are communication artifacts and never create verified payment state.

## Runtime adapter (PR-REQUEST-GUARDS — 2026-08-04)

Canonical interface: `checkAndConsume({ action, principalKey, networkKey, targetKey?, cost, policyVersion, now })`.

| Adapter | When |
|---|---|
| `MongoRateLimitAdapter` | Production when `RATE_LIMIT_ENFORCE=true` and Mongo available |
| `MemoryRateLimitAdapter` | Development/test or when enforcement flag is false |
| `UnavailableRateLimitAdapter` | Production Mongo outage — browser mutations fail closed |

Implementation: `lib/security/rate-limit/**`. Keys are digested; logs never store raw IP/email.

## Policy dimensions

Combine applicable keys: normalized trusted client network, internal user, Auth0 subject before linking, identifier/destination hash, device/session, target user, listing/service, offer, auction, conversation/workspace, schedule entry, normalized destination hostname, document/evidence purpose, admin actor/target, provider event ID, and global budget. Store hashes/minimum data and expire counters under the retention policy.

Every mutating response has a stable error code and bounded `Retry-After`. A rate denial performs no partial transition, notification, audit-of-success, external fetch, or provider call. Idempotent replay of an already accepted command returns the original safe result without consuming a new business action, while abusive replay attempts may still consume an abuse budget.

## Initial policy envelopes

| Policy class | Initial maximum envelope | Combined keys and additional controls | Failure/escalation |
|---|---|---|---|
| auth login/preflight | 5 failures/10 min; progressive cooldown to 1 h | network + identifier hash + device | generic denial; credential-stuffing alert |
| password recovery | 3 starts/h; 5 verifies/challenge | destination hash + account + network/device | generic response; consume/lock challenge |
| OTP send/verify | 3 sends/15 min, 6/day/destination; 5 verifies/challenge | destination + account + purpose + network/device + provider global | cooldown/lock; no existence leak |
| signup/identity link | 3 starts/h/device and bounded network/day | network + device + target identity + risk/Turnstile | deny, step-up, or manual recovery |
| public search/list/detail | cost-weighted token bucket; 60 ordinary reads/min/user or network; tighter anonymous budget | query cost, pagination, device, CDN/WAF | 429/challenge; scrape alert |
| save/share/report/message start | 10 target mutations/10 min; 50/day/user, with stricter report duplicate budget | user + target/resource + trust age + device | duplicate suppression, cooldown, abuse event |
| chat/Socket.IO content | 20 events/min and 120/h/user/conversation; byte/attachment/link weights | user + conversation/workspace + socket + device | drop/429 event, mute, disconnect escalation |
| private offer draft/submission | 5 submitted offers/10 min/listing and 20/day/buyer; one active buyer/listing offer unless policy says otherwise | buyer + seller + listing + offer + device/network; hidden-minimum probing detection | reject/cooldown; seller not notified for rejected spam |
| offer revise/counter/respond | 10 proposal mutations/h/offer and 40/day/participant pair | actor + offer + pair + listing; state/version/idempotency | 429; preserve current version; harassment escalation |
| offer withdraw/report | 10 withdrawals/day/user; 5 reports/day/target plus global case budget | actor + offer/target + reason hash; duplicate suppression | cooldown or case triage; withdrawal remains policy/state checked |
| auction subscription/room join | 30 joins/min/user/device; bounded anonymous/public update reads | actor/network + auction + socket; room authorization | deny/throttle without existence or bidder leakage |
| auction bid command | 10 attempts/min and 60/h/bidder/auction; global auction write budget | bidder + auction + account/device/network + sequence; eligibility, atomic order, risk step-up | stable rejection/429; no sequence allocation or public notification |
| auction seller command | 10 mutations/h/auction | seller + auction + action + expected version | deny/cooldown; no partial close/cancel/accept |
| auction abuse/risk | adaptive tighter limit for rapid minimum probes, account farms, collusion signals, reconnects, host/device rotation | bidder cluster + seller/listing/auction + network/device/risk | step-up, bid restriction, moderation review; never expose thresholds |
| workspace proposal/revision | 20 mutations/h/workspace and 100/day/participant | participant + workspace + action + version | 429; no partial revision/notification |
| schedule entry create/change | 10 mutations/h/workspace and 30/day/participant | participant + workspace + entry + version; amount/date/recipient/link changes weighted | 429; old version/acknowledgements unchanged |
| sent/received acknowledgement | 20 attempts/h/workspace and 100/day/user | participant + entry/version + acknowledgement type + idempotency | return original or deny; conflicting reports remain attributed |
| external payment link | 3 create/change actions/h/entry, 10/day/user, one active link/entry | participant + workspace + entry + hostname + device/network; safe scheme, canonicalization, phishing/SSRF rules | reject/cooldown, risk case; never navigate automatically |
| QR/image link extraction | 10 scans/day/user and bounded scanner/global bytes | user + workspace + image hash + scanner queue | refuse/quarantine; no decoded auto-navigation |
| reference PDF export | 10 exports/h/workspace and 50/day/user | participant + workspace + document/version + device | 429; reuse identical safe artifact where policy permits |
| participant document/evidence upload | 10 files/h and approved byte/day/concurrency caps per purpose | user + parent + purpose + content hash + storage/scanner global | refuse initiation; quarantine stays unavailable |
| review submit/edit/report | one review/eligible pair/workspace; 5 review mutations/day and bounded reports | reviewer + subject + eligibility reference + device/risk | deny/queue moderation; sybil/retaliation escalation |
| JNBK-owned monetization create, when separately approved | 5 attempts/10 min/purchaser/product | purchaser + JNBK product/purpose + attempt/idempotency | return existing or 429; never duplicate |
| active provider callback | provider event uniqueness plus route/global budget | verified sender/digest/event ID + body cap + approved purpose | deterministic replay response; alert invalid or peer-purpose event |
| historical peer managed route | no successful envelope | hard-off route inventory + actor/resource telemetry | stable non-success; alert probing; no provider call |
| admin standard mutation | 20/h/admin/action class, tighter per target | admin host + role + session + action/target | 429 and denial audit |
| admin PII/evidence/export/sensitive | 5/h/admin/target class and explicit batch cap | recent step-up + reason + target/case + scope | deny/revoke reveal grant/alert |

## First-slice policy IDs

These stable IDs are used by the API and authorization contracts. Values are
initial maximum launch candidates; Security/Operations may tighten them by
risk, but loosening requires a reviewed policy version.

| Policy ID | Initial envelope | Combined keys |
|---|---|---|
| `RL-AUTH-LOGIN` | 5 failed attempts/10 min; progressive cooldown to 1 h | trusted network + identifier digest + device + global |
| `RL-IDENTITY-RESOLVE` | 30/min/session with anomaly budget by issuer/subject digest | session/device + issuer/subject digest + network |
| `RL-ACCOUNT-LINK` | 3 starts/h and 5 proof attempts/challenge | principal + target identity digest + session/device + network |
| `RL-USER-MUTATION` | 20/h/principal, with action-specific tighter budgets | principal + action + target + session/device |
| `RL-PUBLIC-DISCOVERY` | cost-weighted 60 ordinary reads/min; tighter anonymous | network + principal/device when present + query cost |
| `RL-PUBLIC-DETAIL` | 120/min/principal or trusted network; enumeration detector | network + principal/device + resource family |
| `RL-SAVE` | 10 target mutations/10 min and 50/day/principal | principal + target + device/network |
| `RL-CHAT-START` | 10 starts/10 min and 50/day/principal; pair/target duplicate budget | principal + counterparty/target + device/network |
| `RL-CHAT` | 20 weighted events/min and 120/h/principal/conversation | principal + conversation + device/socket + byte/link cost |
| `RL-SOCKET-TICKET` | 10 issued/min and 60/h/principal/session; tighter replay/anomaly budget | principal + session/device + network + client type |
| `RL-UPLOAD` | 10 files/h plus purpose byte/concurrency/day caps | principal + parent + purpose + content digest + global |
| `RL-EMAIL-SEND` | 3/h/purpose/destination and 6/day/destination | principal + destination digest + purpose + network/device + global |
| `RL-OTP-SEND` | 3/15 min and 6/day/destination | principal + phone digest + purpose + network/device + provider global |
| `RL-OTP-VERIFY` | 5 attempts/challenge plus principal/network budgets | challenge + principal + phone digest + network/device |
| `RL-STEP-UP-START` | 5 starts/10 min/credential+action | credential digest + durable session digest + action + network/device |
| `RL-STEP-UP-START-NETWORK` | 20 starts/10 min/network+action | trusted network + action |

SVC01A1.2A2 wires `RL-STEP-UP-START` and `RL-STEP-UP-START-NETWORK` additively
on `POST /api/v1/security/step-up/settlement-beneficiary-write/start` together
with the default browser-mutation policies. The credential subject is a
server-derived HMAC over internal user, durable `sessionId`, and fixed action
family using the existing request-security rate-limit key authority; it never
includes raw session credentials or PII and does not repurpose a separate
cryptographic authority.

SVC01A1.2C appends the beneficiary bundle additively to the default
browser-mutation policies on `account.settlement-beneficiary.create`.

| Policy ID | Initial envelope | Combined keys |
|---|---|---|
| `RL-SETTLEMENT-BENEFICIARY-WRITE` | 5 writes/hour/principal+action | server-derived HMAC principal + normalized action |
| `RL-SETTLEMENT-BENEFICIARY-WRITE-NETWORK` | 20 writes/hour/network+action | trusted network + normalized action |

These beneficiary policies use one-hour fixed windows on `principal_action` and
`network_action`. Keys are server-derived and HMACed through the existing
rate-limit subject infrastructure; they must never include IBAN, beneficiary
name, phone, email, Auth0 subject, raw session credential, CSRF token,
evidence token, or JTI. Store or adapter unavailability remains fail closed.
SVC01A2 performs the real durable beneficiary mutation after A1.2C preflight.

Every first-slice mutation names one of these IDs in the
[authorization matrix](../04-contracts/authorization-matrix.md) or a
more-specific approved child policy. A generic “authenticated” bucket is not
sufficient.

## State, idempotency, and notification privacy

- The limiter check and state transition use a consistent ordering that cannot spend or reset a business state through races. Auction bid ordering remains atomic independently of the rate counter.
- Every offer, bid, workspace, schedule, link, acknowledgement, document, and review mutation includes a scoped idempotency key and expected version. Changing the payload under a reused key is rejected.
- A rejected, unauthorized, stale, ineligible, expired, blocked, or rate-limited action does not notify the target. Abuse telemetry is visible only to scoped safety/security operators.
- Notification budgets coalesce rapid counteroffers, auction bids/extensions, workspace revisions, and acknowledgement changes without dropping the durable in-app event. Private terms, amounts, hostnames, bidder identity, evidence, and report detail are excluded from unsafe previews.

## Evasion and distributed behavior

- Normalize source network at the trusted edge; never trust arbitrary forwarded headers.
- Combine account, destination, device, resource, hostname, conversation, and global keys so IPv6 rotation, proxies, NAT, account farms, reconnects, multiple sockets, and endpoint aliases do not reset all budgets.
- Share counters across web/API workers and Socket.IO nodes. Use atomic increment/expiry semantics and a stable server clock.
- During limiter-store failure, authentication/recovery, offers, bids, workspaces, schedules, links, acknowledgements, uploads, reviews, JNBK-owned money, and admin mutations fail closed or enter an explicitly approved safe queue. Low-risk public reads may use a bounded local degraded policy.
- WAF, Turnstile, reputation, and risk signals may add friction or reduce limits; they never grant authorization or bidder eligibility.

## Privacy, appeals, and operations

Return generic codes and bounded retry information without revealing account existence, seller hidden minimum, auction reserve, another participant's rate, risk score, or moderation state. Retain abuse telemetry only for a specified purpose, restrict/audit access, redact destinations and links, and apply `OD-019` deletion/hold rules.

Accessible recovery is required for false positives and legitimate shared networks. Support may request review through a durable case but cannot simply bypass authorization, eligibility, state, version, a block, or a prohibited route. Overrides are scoped, time-bound, reasoned, audited, and independently reviewed.

## Required tests

Test exact boundary/expiry, parallel atomicity, idempotent replay versus abusive replay, key isolation, trusted-proxy parsing, IPv4/IPv6 rotation, device/session/account farm, Unicode identifier/hostname variants, endpoint aliases, reconnect/multi-socket evasion, distributed nodes, limiter outage, clock skew, CAPTCHA/risk bypass, offer spam/hidden-minimum probing, bid floods and anti-sniping boundary races, counteroffer harassment, schedule/acknowledgement churn, hostname rotation, QR scanning abuse, scanner/storage exhaustion, notification coalescing/privacy, legacy route probing, log redaction, accessibility, and false-positive appeal/override expiry.
