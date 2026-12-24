---
title: "JNBK v2 Security Constitution"
status: "REVIEWED — GAPS BLOCK APPROVAL"
owner: "Security / Architecture"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Security constitution

> **NOT APPROVED FOR IMPLEMENTATION.** This constitution defines mandatory design and acceptance rules. Legacy inspection is evidence, not runtime proof. Manifest counts are reconciled, but provenance gaps, remaining policy decisions, infrastructure controls, recovery/retention operations, and target-runtime adversarial evidence remain open. The owner-approved external-deal product scope is not open.

## Protected-mutation invariant

Every protected mutation—HTTP, Socket.IO, job, webhook, admin tool, or provider callback—must resolve and enforce all applicable terms before any state change or side effect:

```text
authenticated principal or authenticated machine sender
AND capability or scoped role
AND ownership or participation
AND allowed resource state and version
AND effective entitlement / rollout when relevant
AND risk and security gates
AND named rate-limit / abuse policy
AND strict input schema and mass-assignment allowlist
AND safe repository command and DTO/projection
AND sensitive-action audit event
AND explicit idempotency / replay behavior
AND negative and adversarial acceptance tests
```

Missing, stale, ambiguous, or inconsistent truth means deny. UI visibility, a client-supplied user ID, an Auth0 metadata claim, a browser return, a Socket.IO room name, or possession of an object URL is never authorization.

### Normative control IDs

These IDs are the stable target requirements used by page/action and test traceability. `SC-*` IDs in the legacy control matrix identify inspected source evidence; they do not replace these target requirements or approve reuse.

| ID | Required term |
|---|---|
| `SEC-001` | authenticated internal principal or authenticated machine sender |
| `SEC-002` | authoritative capability or narrowly scoped role |
| `SEC-003` | resource ownership, participation, assignment, or explicit target policy |
| `SEC-004` | allowed lifecycle state, expected version, and race-safe transition |
| `SEC-005` | effective entitlement and rollout decision where applicable |
| `SEC-006` | risk, restriction, recent-authentication, step-up, hold, or dual-control gate |
| `SEC-007` | named multi-key rate-limit and abuse policy with degraded-mode behavior |
| `SEC-008` | strict input/event schema, size limits, normalization, and mass-assignment allowlist |
| `SEC-009` | safe repository command plus actor/purpose-specific DTO or projection |
| `SEC-010` | required structured audit event, redaction, correlation, and failure behavior |
| `SEC-011` | explicit idempotency, deduplication, ordering, and replay behavior |
| `SEC-012` | automated negative/adversarial acceptance tests and required runtime/operational proof |

## Identity and session

- Auth0 proves an external principal. Internal identity is an immutable JNBK `userId` reached through one active `(issuer, subject)` link.
- Issuer, audience, signature, algorithm, expiry, not-before, nonce, state, PKCE for every web/mobile authorization-code flow, and expected subject must be validated.
- Normal login never links by matching email. Account linking and recovery require recent authentication, verified target method, conflict checks, step-up, revocation, and audit.
- Web sessions use Secure, HttpOnly, appropriately scoped SameSite cookies; rotate at authentication, privilege change, step-up, and risk events; revoke on logout-all, recovery, suspension, password/credential changes, and admin action.
- Mobile uses Authorization Code + PKCE and backend-recognized device sessions. Secure device storage and revocation are required; mobile does not accept web cookies as its identity contract.
- Password support is a credential-method classification, not inferred from a provider name or email. OTP and recovery flows resist enumeration, bombing, replay, brute force, and session fixation.

See [auth and session security](auth-session-security.md).

## Authorization, ownership, participation, and privacy

- Users can access only their own private profile/settings, notifications, saves, sessions, and purpose-bound contact or delivery-preference data. User-shared external payment information is visible only to authorized conversation/deal participants and is `Not verified by JNBK`.
- A user cannot read or mutate another user's external deal. Sellers/providers receive only the participant projection for their own deal/engagement; no unrelated counterparty data is exposed.
- Service clients/providers can access an external engagement only when recorded as participants and only through an actor-specific DTO.
- Chat and call membership is derived server-side from the conversation/external deal/external engagement, revalidated on join and sensitive events, and revoked promptly.
- Attachment delivery checks record ownership, parent participation, scan/governance state, retention state, and purpose-specific projection.
- Notification previews disclose the minimum safe text and never embed secrets, full messages, addresses, evidence, payment data, or hidden moderation details.
- Admin host controls and Cloudflare Access are necessary but not sufficient; authoritative scoped roles, target guards, step-up where required, and audit are also mandatory.

See [authorization and ownership matrix](authorization-ownership-matrix.md).

## API and browser

- Cookie-authenticated unsafe methods require CSRF protection and same-origin validation. OAuth/provider callbacks use state/nonce/signature or provider-specific sender authentication rather than a blanket bypass.
- Trust only proxy headers normalized by the finalized Cloudflare → nginx contract. Reject unknown public/admin hosts; never authorize from an untrusted `Host` or `X-Forwarded-*`.
- Enforce a nonce-based CSP and reviewed browser headers. Avoid unsafe-inline/eval except a documented, time-bounded exception.
- Every input uses a strict schema with size, type, format, enum, normalization, and unknown-field rejection. Never pass user JSON into MongoDB filters/updates; block operator/prototype injection.
- All responses use purpose-built DTOs. HTML/rich text is sanitized; user strings are safely rendered; outbound URLs and redirects are allowlisted; server-side fetches resist SSRF and DNS rebinding.

See [API and browser security](api-browser-security.md) and [rate-limit and abuse policy](rate-limit-abuse-policy.md).

## External deals, JNBK-owned money, providers, and realtime

- Shop and Services use external deal/engagement state machines for proposals, summaries, requirements, deliverables, participant-reported lifecycle notes, reports, and moderation. Actor/state guards and optimistic concurrency or atomic conditional updates apply without creating financial or shipping truth.
- JNBK does not process buyer-to-seller or client-to-provider payment, hold escrow, create peer shipments, verify external payment/delivery, execute peer refunds, or release seller/provider payouts.
- Historical cart, checkout, peer payment, managed order, refund, payout, wallet, and SmartShip/OTO/Fastlo routes must be absent or fail closed. Their controls/tests are retained only for historical-record security and migration/removal regression.
- External payment-link, handle, location, and delivery-arrangement widgets enforce participant authorization, strict bounded schemas, phishing/lookalike/redirect and obfuscation defenses, rate limits, safe navigation, report/block controls, PII minimization, and prominent `Not verified by JNBK` copy. They call no payment/shipping provider and create no ledger entry.
- NeoLeap / Al Rajhi may later process only JNBK-owned boosts, featured placement, advertising credits, or subscriptions. Payment truth then comes only from authenticated callback/webhook/inquiry/reconciliation bound to the expected JNBK product, purpose, attempt, purchaser, currency, and amount. Browser return remains pending presentation.
- Active provider webhooks verify authenticity before parsing/processing as appropriate, enforce size limits, store a unique provider event ID/digest, tolerate reordering, and return deterministically on replay.
- Any JNBK-revenue ledger is append-only/idempotent and reconciles to provider truth. It never records external peer payment, delivery, refund, payout, or shipment as JNBK truth.
- A refund for a JNBK-owned purchase may exist only if the later monetization specification defines it and then requires scoped finance authorization, current eligibility, risk/hold checks, idempotency, audit, and reconciliation. Seller/provider payout is not an active domain.
- Socket.IO ticket issuance, connection, room join, message send, proposal/deal action, call action, and attachment access each enforce the corresponding HTTP participation rules. Historical managed-commerce events are not registered.

See [external deal and historical marketplace security](orders-marketplace-security.md), [JNBK-owned payments/webhooks/ledger](payments-webhooks-ledger.md), and [realtime/chat security](realtime-chat-security.md).

## Uploads, R2, and Cloudmersive

- New content enters a private quarantine namespace. Pending, error, rejected, expired, or unreferenced content is not publicly deliverable.
- Size/type/signature/structure rules run before storage acceptance. Cloudmersive (and any approved secondary scanner) results are authenticated, idempotent inputs to a governance decision—not client claims.
- R2 buckets remain private. Delivery occurs through an authorized app route or short-lived, purpose-bound signed URL after ownership/participation and governance checks.
- Evidence and identity files have stricter purpose, viewer, download, retention, audit, and redaction rules than public listing media.

See [uploads, R2, and Cloudmersive](uploads-r2-cloudmersive.md).

## Admin, secrets, logs, backup, and recovery

- Admin uses the dedicated allowed host, Cloudflare Access boundary, Auth0 identity, authoritative internal scoped role, and target/action policy. Public-host admin API access fails closed.
- Sensitive PII reveal requires a reason, recent step-up, narrow field/target grant, short expiry, rate limit, watermark where practical, and immutable audit. Bulk export is a separate privilege.
- Secrets and cryptographic keys are inventoried by purpose/owner/environment, validated at boot, least-privilege, protected by approved stores/algorithms, rotated/revoked through exercised runbooks, never logged, and separated by environment. TLS is mandatory in transit.
- Data/log fields require classification, purpose, access, retention/deletion, and export rules. Logs redact credentials, tokens, OTPs, full provider payloads, addresses, and governed evidence. Any security exception is documented, approved, compensating, monitored, and time-bounded.
- The software supply chain requires locked/reviewed dependencies, SBOM, SCA/secret scanning, attributable immutable build/container provenance, and severity-based patch/rollback rules.
- Backups are inventoried per system with approved RPO/RTO, encrypted, access-controlled, retention-bound, integrity-checked, and restore-tested. Rollback never rewinds JNBK-owned provider truth or preserved historical provider evidence; it reconciles forward. User-reported peer payment/delivery is evidence, not provider truth. Break-glass use is time-bound, independently reviewed, and fully audited.

See [admin security and recovery](admin-security-recovery.md).

## Required threat coverage

The constitution explicitly requires tests for IDOR/BOLA; cross-user external-deal and external-engagement access; non-participant chat/call access; unauthorized Socket.IO room joins; attachment ownership; notification privacy; admin host/role/PII boundaries; browser CSRF/origin/host/CSP versus native bearer/device boundaries; WSS; mandatory PKCE; rotation/revocation; Auth0 issuer/subject/account linking; password/OTP abuse; rate-limit evasion; external payment-link phishing/obfuscation and non-verification labeling; mass assignment; NoSQL/operator injection; XSS; SSRF; unsafe redirects; API inventory/version/deprecation; historical peer-commerce route absence/fail-closed behavior; outbound provider schemas/timeouts/circuit behavior; quarantine/scan/R2 delivery; webhook authenticity/replay; JNBK-owned payment/refund authorization when specified; peer payout and SmartShip route-removal regression; supply-chain/SBOM/build provenance; crypto/TLS/key lifecycle; classified data/log redaction and exception expiry; per-system RPO/RTO backup/restore; and mobile token/device-session misuse.

The acceptance catalog is in the [security test matrix](security-test-matrix.md).

## Legacy review and standards coverage

The [control matrix](security-control-matrix.md) maps all 120 raw source-manifest rows: 119 unique evidence items after one duplicate, including 112 active positive-control candidates after excluding five non-control artifacts and two insecure historical baselines. That reconciliation resolves the count ambiguity but does not approve transfer; provenance gaps and target-runtime evidence remain blockers. No `Reuse`/`Refactor` source label transfers code or proves configuration/runtime behavior.

## Approval record

| Domain | Reviewer | Evidence level | Date | Status |
|---|---|---|---|---|
| Constitution | Security owner required | documentation + legacy code inspection | 2026-07-24 | `NOT_APPROVED` |
| Identity/session | required | target tests/runtime | — | `OPEN` |
| Authorization/ownership | required | target adversarial tests | — | `OPEN` |
| API/browser/rate limit | required | target headers/proxy tests | — | `OPEN` |
| Realtime/chat | required | target Socket.IO adversarial tests | — | `OPEN` |
| External deals / historical managed-route containment | required | target participant, widget-abuse, and fail-closed route evidence | — | `OPEN` |
| JNBK-owned monetization payments | required when specified | approved monetization specification + sandbox/runtime evidence | — | `DEFERRED_PENDING_SPECIFICATION` |
| Uploads/R2/Cloudmersive | required | target storage/scanner evidence | — | `OPEN` |
| Admin/recovery/backup | required | operational exercise | — | `OPEN` |

Application work remains blocked until the target vertical slice stays within the locked external-deal product model and has its remaining policy/specification decisions, reviewed threat models, complete authorization/state/rate-limit contracts, and named acceptance evidence.
