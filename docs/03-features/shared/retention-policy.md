---
title: "Retention Policy"
status: "OWNER-APPROVED PROVISIONAL — OD-034 + OD-048"
owner: "Product / Legal / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-09-11"
---

# Retention policy

Purpose-specific **versioned retention**. Archive, unpublish, and destruction are **distinct states**. Legal, fraud, dispute, and admin holds **suspend deletion**.

Exact durations below are **locked provisional defaults** pending final statutory/legal confirmation — they are not D0 blockers for documentation or PR-REQUEST-GUARDS.

## Provisional defaults

| Data class | Policy |
|---|---|
| Inactive onboarding/Gig drafts | Warning at 11 months; destruction eligibility at 12 months |
| Published Gig | Reconfirm availability every 180 days; auto-pause after missed reminders |
| Ordinary active Shop listing | 90-day renewable publication |
| General non-transaction conversation | Archive after 6 months inactivity; destruction eligibility after 12 months |
| Order/engagement conversation | Financial/dispute/refund/settlement retention class |
| Terminal idempotency | 90 days |
| Uncertain idempotency | Until reconciled, then 90 days |
| Security/audit | 24 months provisionally |
| Conversation realtime machine-delivery outbox | OD-048: 30 days from server source-event creation; explicit direct row hold suspends purge |
| Credential evidence | Retain through verification, expiry, renewal, and appeal period |
| Legal/fraud/dispute/admin hold | Suspends deletion |

## Configuration requirements

Every persistent command requires approved versioned retention configuration for every affected class before idempotency claim or write. Missing or expired configuration returns `FEATURE_UNAVAILABLE`.

Each class records: collection purpose, data owner, access policy, audit events, deletion-job observability, hold precedence, export/delete routing, backup/cache propagation.

## Conversation realtime delivery outbox (OD-048)

Owner decision dated **2026-09-11, Asia/Riyadh**;
`PROVISIONAL_OWNER_DECISION_2026-09-11`. This is provisional engineering
authority; OD-019 remains `OPEN_SAUDI_LEGAL_AND_OWNER` for final statutory
duration confirmation. OD-034's other provisional defaults are unchanged.

- Version: `conversation-realtime-delivery-v1`.
- Class/collection: conversation realtime machine-delivery outbox in canonical
  `notifications`; no second outbox collection.
- Scope: initially `message.created.v1` and `message.read.v1`, represented by
  event name `message.created` / `message.read` and schema version `1`.
  Approved delivery is the internal `conversation_realtime_v1` consumer over
  the `socketio` channel. These are machine rows, without a user Inbox/read
  lifecycle or user notification recipient projection.
- Purpose: durable persistence-before-emit, delivery attempts, bounded retry,
  deduplication, operational recovery and minimized transport diagnostics.
  These rows are derived technical metadata, not domain, read, message,
  audit, financial or legal evidence. HTTP remains authoritative recovery.
- Retention: exactly `30 * 24 * 60 * 60 * 1000` milliseconds from the source
  event's server UTC `createdAt`. Ordinary `purgeAfter` is that timestamp
  plus the duration. TTL is cleanup only; dispatch eligibility checks time
  synchronously. A direct hold may suppress purge, but does not extend the
  delivery/retry window. No indefinite default or sliding retry retention.
- Privacy/access: server delivery workers only; reconstruct the currently
  authorized projection from durable source truth. Store minimal event and
  resource pointers; do not duplicate unrestricted message body, contacts,
  private/payment URLs, unnecessary attachment filenames, delivery URLs,
  upload/storage identities, governance payloads, cookies, session credentials,
  tickets or raw idempotency keys. No user Inbox/bell/history, email, push or
  public DTO projection is authorized by this policy.
- Hold precedence: source message/read/conversation/audit holds remain under
  their own policies and do **not** automatically propagate to this derived
  transport row. An explicit security/admin/legal hold directly applied to
  the delivery row through an existing approved mechanism suspends its purge;
  release recomputes eligibility from original creation time. No new general
  hold subsystem is authorized or required by this decision.
- Deletion/export: consumer-policy purge never changes source records or
  source audit/idempotency; account deletion and source export requests keep
  their existing policies. No transport tombstone becomes authorization truth.
  The transport row has no ordinary user notification export projection.
- Operations: retry and retention are distinct; bounded lease/CAS retry and
  terminal failure must not create a hot loop, infinite retry or business
  truth. Monitor minimized attempt/failure/expiry and deletion outcomes under
  existing operations access. Data owner is Platform Engineering/Operations;
  source and hold audit remain under their existing authority.
- Backup/cache: apply the existing approved backup expiry/restore policy and
  reapply expiry/deletion/direct-hold truth on restore. This decision creates
  no backup exception or extended mobile/browser cache retention.
- Configuration: producers must use this exact approved version; missing or
  unknown versions fail closed before the persistent command's claim/write.

## Structured records vs chat

Structured offers, accepted scope, payments, delivery, revisions, and refunds are **authoritative records** separate from free-text chat.

Every conversation stores an explicit context type and ID. Do not infer a Service conversation merely from participant roles.

## Mobile caches

Shortest bounded class; encryption; logout/revocation wipe; no legal-hold authority on device.

Supersedes indefinite-default retention pending `OD-019` final legal durations. See owner decision register.

## P5D commercial retention dependency

Managed custom offers, accepted snapshots, unpaid checkout, commercial audit
and idempotency do not inherit OD-048 conversation delivery retention. Their
separate typed versioned policy is required before commercial writes; the
production registry remains empty. Synthetic process-owned TEST durations
prove behavior without registering owner approval. Domain-partial TTL cleanup
excludes legal holds and legacy rows; repository read authority also checks
retention. See [managed offers](../../04-contracts/managed-service-offers.md).
