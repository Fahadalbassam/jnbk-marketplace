---
title: "Authorization and Ownership Matrix"
status: "G3 CONTRACT — IMPLEMENTATION NOT STARTED"
owner: "Security / Domain Architecture"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Authorization and ownership matrix

Every allow decision uses current internal identity, scoped grant/role, resource relationship, state/version, entitlement/rollout, risk gate, and named policy. Query by both resource ID and relationship where practical; never fetch broadly and rely on UI filtering.

Product scope is not an authorization decision. No role, entitlement, feature flag, admin override, or provider callback may authorize peer checkout/payment/refund/payout or integrated peer shipping. Those historical mutations are absent or fail closed. JNBK-owned monetization, if later specified, uses a separate purpose-bound payment policy. External deal/payment/delivery information remains participant-reported and `Not verified by JNBK`.

## G3 normative decision boundary

The canonical allow decision is:

```text
principal
+ capability or role
+ ownership or participation
+ resource state
+ entitlement
+ risk and security gate
= allow
```

All applicable terms are required. The server implements them through `requirePrincipal`, `requireCapability`, `requireOwner`, `requireParticipant`, `requireAdmin`, `requireResourceState`, `requireEntitlement`, `requireStepUp`, `requireOrigin`, and `applyRateLimit` as defined in the [authorization matrix](../04-contracts/authorization-matrix.md). UI route guards, hidden controls, Auth0 metadata, possession of an ID, a Socket.IO ticket, an upload object, or an entitlement are never substitutes.

### Authorization-scoped repository contract

Policies produce a typed scope that the repository must consume. The repository does not expose a general `findById` to a protected handler and ask the UI/service to filter later.

| Resource | Minimum scoped predicate/load |
|---|---|
| private profile | profile ID/user ID plus `userId == principal.userId` |
| saved resource | saved ID plus `ownerUserId == principal.userId` |
| notification | notification ID plus `recipientUserId == principal.userId` |
| conversation | conversation ID joined through an active/retained `conversation_participants` record for the principal |
| message | message ID loaded through an already authorized parent conversation; never message ID alone |
| listing/service/provider editor view | resource ID plus current internal owner/provider relationship |
| upload | upload ID plus immutable purpose/parent, then current authorization against that parent |
| report/evidence | item ID through the authorized report/case and assigned actor scope |
| admin target | target ID plus named admin action/role, protected-target policy, reason, and case/scope where applicable |

Updates additionally match allowed current state and `expectedVersion`, then increment version atomically. A zero-match outcome is classified without revealing whether a foreign resource exists.

### First-slice ownership invariants

| Mutation | Relationship invariant | State/security invariant | Rate/idempotency |
|---|---|---|---|
| profile patch | own profile only | current version; sensitive fields excluded from this generic route or require purpose-bound step-up | `RL-USER-MUTATION`; idempotency key |
| intent replace | own intent record only | strict enum/version; cannot grant capabilities/entitlements | `RL-USER-MUTATION`; idempotency key |
| save add | own saved collection; target is currently saveable to actor | uniqueness on owner + target; no reservation/payment meaning | `RL-SAVE`; idempotency key |
| save remove | own saved record | idempotent removal; legal/retention policy where applicable | `RL-SAVE`; idempotency key |
| conversation start | actor plus server-derived eligible counterparty/context | block/contact/risk policy; client cannot choose participant IDs | `RL-CHAT-START`; idempotency key |
| message send | current participant in exact parent conversation | active state/version; content/contact/attachment gates | `RL-CHAT`; `clientEventId`/idempotency key |
| notification read | exact recipient owner | retained notification; monotonic read state | `RL-USER-MUTATION`; idempotent |
| socket ticket mint | own current web session/mobile device session | browser origin where applicable; audience/client/security-version binding | `RL-SOCKET-TICKET`; ticket itself unique/one-time |
| upload intent/complete | immutable owner plus authorized purpose-bound parent | quota/risk; exact object/version/checksum; governance state | `RL-UPLOAD`; transition idempotency |

Every route/event/job re-evaluates current internal grants and resource relationships. A value cached for presentation or received before revocation cannot authorize a later action.

| Resource / action | Actor requirement | Ownership / participation | State / risk gate | Projection / audit |
|---|---|---|---|---|
| private profile/settings update | authenticated user | `profile.userId == principal.userId` | enabled account; step-up for sensitive fields | owner DTO; audit security/contact changes |
| another public profile | guest/user | public visibility only | active/not restricted | public DTO only; no contact/private verification evidence |
| saves/watchlist | user | collection owner only | referenced item public/visible | owner DTO; no sensitive audit |
| notifications list/read | user | `notification.userId == principal.userId` | retained/not deleted | safe preview DTO; read mutation rate limited |
| listing create | seller capability | actor becomes owner | readiness/verification/entitlement and risk policy | editor DTO; audit publish-affecting changes |
| listing edit/publish/pause/archive/relist | seller capability | `listing.sellerId == principal.userId` | transition allowed; moderation/evidence policy; cited external-deal snapshots remain immutable | seller DTO; audit state mutations |
| listing view | guest/user | public only, or owner/admin for non-public | moderation/visibility | public DTO excludes internal risk/inventory controls |
| external Shop deal start/read/update/close | buyer or seller | server-resolved listing/conversation participants | listing visible; relationship allowed; participant-reported lifecycle only | participant DTO; audit proposal/summary/report changes; payment/delivery labeled `Not verified by JNBK` |
| external Shop deal participant view | buyer or seller | recorded participant only | actor-specific communication state; no counterparty-unrelated data | minimum participant DTO; contact/evidence purpose limits |
| external deal admin/support action | scoped trust-and-safety role | assigned report/case scope or explicit target policy | host + CF Access + step-up/hold/target guards | role DTO; reason and audit mandatory; no mark-paid/ship/refund/payout command |
| provider profile/service mutation | provider capability | provider/user owns profile/service | onboarding/readiness/moderation/entitlement | provider editor DTO; audit publish/restriction |
| brief mutation | client | `brief.clientId == principal.userId` | draft/open/closed transition | client DTO; audit publish/close |
| proposal mutation | provider | `proposal.providerId == principal.userId`; target brief visible | submit/update/withdraw state | participant DTO; audit accept/withdraw |
| proposal accept/reject | client | client owns target brief and is proposal recipient | open, not expired/already accepted | participant DTO; audit |
| external engagement read/update | client/provider | recorded participant | actor-specific visible communication state | client/provider DTO; exclude other proposals/internal risk; no verified payment/completion truth |
| requirement/deliverable/revision/evidence | participant with action role | participation plus child belongs to parent | exact communication/evidence lifecycle; no funding gate | purpose DTO; audit every mutation/download where sensitive |
| conversation list/read/send | participant | server-derived membership | active/not blocked; relationship policy | participant DTO; audit reports/offer changes, not routine content access unless policy |
| Socket.IO room join | authenticated ticket | same server membership query as HTTP | ticket/session current; room resource active | minimal event DTO; security event on denied probing |
| attachment/evidence download | participant or scoped admin | file belongs to authorized parent/purpose | clean/allowed/not expired; admin reveal gate | short-lived delivery; audit sensitive evidence access |
| review create/edit | eligible participant | subject and reviewer linked to qualifying external deal/engagement evidence | `OD-018` policy; participant-reported eligibility; one-per-side; window | public/moderation DTO; audit; no paid/delivered guarantee |
| report/case create/respond/decide | participant / scoped operator | participant or assigned case authority | allowed external deal/engagement state; retention policy | role-specific case DTO; audit all mutations/access to evidence; no external-payment refund execution |
| JNBK-owned customer refund, if later specified | scoped finance role or service principal | purchaser and JNBK-owned purchase within approved purpose/scope | eligibility, step-up, hold/risk, idempotency | finance DTO; immutable audit and JNBK-revenue ledger evidence |
| historical peer checkout/payment/refund/payout/shipment mutation | no user or admin actor is authorized | none | route absent or hard fail closed | stable non-success; denial telemetry; no provider side effect |
| admin user action / PII reveal | scoped admin | action and target policy; protected-target denial | admin host, CF Access, recent step-up, rate/risk | masked DTO by default; reason-bound reveal audit |

## BOLA/IDOR query rule

Identifiers are untrusted. Repositories accept an authorization scope (owner/participant/admin policy) and return `not found` or a non-enumerating denial when appropriate. Child resources must be loaded through the authorized parent, preventing a valid deliverable/upload/message ID from being rebound to another external engagement/deal/conversation.

## Capability and entitlement rule

Capabilities (`seller`, `provider`) enable a class of action; they do not prove ownership. Entitlements control approved features/limits; they never override identity, ownership, state, risk, or moderation. Admin roles are scoped and authoritative in JNBK, never trusted from Auth0 metadata alone.

## Mutation IDs and traceability

The action ID is the canonical mutation ID whenever its method/event is not a safe `GET`, `HEAD`, or client-only operation. Mixed read/refresh rows apply the mutation invariant to the unsafe execution path. No implementation route, Socket.IO event, webhook, job, provider callback, or admin command may mutate state without a registered ID.

- Shop mutation source: [Shop page/action matrix](../03-features/shop/pages-actions-matrix.md). Every `SH-ACT-*` row joins route/method, principal/capability, ownership, state/version, entitlement/risk/rate, schema/DTO, audit/analytics, idempotency/replay, tests, owner decision, and status across tables A–D.
- Services mutation source: [Services page/action matrix](../03-features/services/pages-actions-matrix.md). Every `SV-ACT-*` row has the same joined fields; managed-money rows are historical and must be absent or fail closed.
- `AUTHZ-MUT` means `SEC-001` through `SEC-012` in the [security constitution](security-constitution.md), narrowed by the row’s literal actor/resource/state/provider fields. `AUTHZ-ADMIN` applies all twelve plus the dedicated host, Cloudflare Access, protected-target, step-up/dual-control, and reason requirements.
- `TEST-MUT` means the row must cite and pass the applicable `ST-*` cases in the [security test matrix](security-test-matrix.md). A profile code is a normative value, not permission to omit a term.
- The owner-decision and status columns are deny-by-default execution gates. An `OPEN` or `BLOCKED` row is specified but must not be activated.

Shared mutations outside the two domain matrices use this registry:

| Mutation ID | Route/event family | Principal/sender; capability | Ownership/state/entitlement/risk | Rate/schema/DTO | Audit/idempotency/replay | Controls/tests | Decision/status |
|---|---|---|---|---|---|---|---|
| `MUT-COM-001` | Auth0 callback / create internal session | verified Auth0 transaction; identity-link policy | unique issuer+subject; enabled user; callback state/nonce/PKCE | `RL-AUTH`; strict callback; no token DTO | auth result; transaction one-time | `SEC-001`–`SEC-012`; `ST-001`–`ST-005`, `ST-008`, `ST-049` | identity contract; `NOT_APPROVED` |
| `MUT-COM-002` | link/unlink credential, recovery, OTP verification | authenticated/recovery principal; identity.manage | account owner; recent auth/step-up; unique link; risk | `RL-AUTH-SENSITIVE`; purpose-bound schema; safe method DTO | security audit; one-time challenge; revoke/rotate | `SEC-001`–`SEC-012`; `ST-002`, `ST-003`, `ST-005`, `ST-007` | `OD-015`; `BLOCKED_WHERE_PHONE_REQUIRED` |
| `MUT-COM-003` | session/device revoke, logout-all | authenticated owner or scoped security admin | own session/device or target policy; current/revocable | `RL-USER-MUTATION` / `RL-ADMIN`; ID schema; safe session summary | revocation audit; repeated revoke same result | `SEC-001`–`SEC-012`; `ST-004`–`ST-006` | identity contract; `NOT_APPROVED` |
| `MUT-COM-004` | socket ticket/connect/join plus start/send/edit/report conversation event | authenticated browser/native participant; chat capability | ticket/session/device current; server membership; active relationship; contact/risk policy | `RL-CHAT`; strict connection/event schema; participant DTO | connection denial and sensitive/report audit; client event ID/dedup | `SEC-001`–`SEC-012`; `ST-024`–`ST-028`, `ST-050` | `OD-016`; `BLOCKED_FOR_CONTACT_POLICY` |
| `MUT-COM-005` | upload initiate/finalize/scan decision/deliver | user or authenticated scanner/job; purpose capability | parent owner/participant; quarantine/governance/retention | `RL-UPLOAD`; signature/size/type/schema; governed file DTO | governance/access audit; object/event digest dedup | `SEC-001`–`SEC-012`; `ST-027`, `ST-036`–`ST-038` | `OD-019`; `NOT_APPROVED` |
| `MUT-COM-006` | JNBK-owned payment webhook/reconciliation job, or approved non-financial provider callback | authenticated provider sender or service principal | expected JNBK product/purpose/attempt/reference or approved integration object; allowed transition; reject peer-commerce purpose | `RL-PROVIDER`; strict provider schema; redacted internal event | append-only event/JNBK-revenue ledger audit; provider event ID/digest/reference | `SEC-001`–`SEC-012`; `ST-029`–`ST-035`, `ST-044`, `ST-051` | JNBK monetization `DEFERRED_PENDING_SPECIFICATION`; peer payment/shipping `HISTORICAL_NOT_ACTIVE` |
| `MUT-COM-007` | notification read/preferences/device token | authenticated user/device | recipient/device owner; retained/allowed channel | `RL-USER-MUTATION`; strict preference/token schema; minimal DTO | preference/device audit where sensitive; stable key | `SEC-001`–`SEC-012`; `ST-014`, `ST-028`, `ST-047` | notification policy; `NOT_APPROVED` |
| `MUT-COM-008` | admin user/role/restriction/PII/bulk/export command | dedicated-host authenticated scoped admin | target/case policy; protected target; step-up/dual control | `RL-ADMIN-SENSITIVE`; command schema; masked/reason-bound DTO | immutable before/after audit; command idempotency key | `SEC-001`–`SEC-012`; `ST-039`–`ST-042`, `ST-048` | admin policy; `NOT_APPROVED` |
| `MUT-COM-009` | retention purge/legal hold/restore/rollback job | authenticated scheduled/operator principal | governed data scope; retention/hold/recovery state | `RL-JOB`; manifest/schema; minimum report DTO | job ledger; run ID; forward reconciliation | `SEC-001`–`SEC-012`; `ST-043`–`ST-045`, `ST-048`, `ST-055` | `OD-019`; `BLOCKED_FOR_POLICY_AND_EXERCISE` |

## Minimum adversarial cases

Cross-user profile/session/notification access; user A external deal B; seller/provider access to an unrelated counterparty workspace; provider/client cross-engagement; proposal enumeration; non-participant conversation, room, call, attachment, and evidence access; stale membership; child-parent ID swap; external payment/delivery information exposed outside its participants; participant claim rendered as JNBK-verified truth; legacy peer-commerce mutation unexpectedly succeeds; admin public-host access; demoted admin; PII reveal reuse; capability without ownership; entitlement without state; and suspended/restricted principals.
