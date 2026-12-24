---
title: Managed Service requirements
status: code-proven-production-unavailable
owner: Engineering
applies_to: web
---

# Managed Service requirements — P5F

This phase implements P5F-D1, P5F-D3, P5F-D5 and Legal P5F-OD01,
P5F-OD02, P5F-OD03. Provider Agreement v1 is unchanged. Requirements are
client-private before captured payment and an authorized active engagement.
There is no provider content route, payment attempt, engagement or deployment.

## Exact source and compatibility

Schema-v1 ClientBrief and submission parsers and hashes retain their original
meaning. Their repository filters isolate v1. Schema-v2 uses the same
`client_briefs` and `client_brief_submissions` collections, with an explicit
checkout binding and a separately versioned canonical submission contract.
No v1 migration, fabricated workspace, conversation or publication is allowed.

P5E actually freezes requirement keys, required flags and labels, plus immutable
Brief artifact references. Its snapshot does not inline typed constraints.
The P5F read-only compatibility adapter resolves only the exact pinned artifact
ID, version and SHA-256. It verifies content before deriving types and
constraints. Checkout membership, order, requiredness and labels remain
authoritative. Unknown keys, inconsistent repeated definitions, missing labels,
missing artifacts or digest mismatches fail closed. No current release pointer,
mutable catalogue or current publication supplies requirements. Existing P5E
snapshot bytes and hashes are unchanged.

P5D strings become required text definitions identified by immutable offer ID,
revision and ordered position. Authored content is not machine-translated.

## Bounded implementation paths and routes

The implementation is restricted to the two existing ClientBrief repository
files; `lib/contracts/services/managed-requirements-v2.ts`;
`lib/domain/services/requirements/{definitions,secrets,retention,handoff,persistence,attachments}.ts`;
`lib/services/requirements/{requirements-application,requirements-test-policy-seam,frozen-brief-source}.ts`;
`lib/api/v1/requirements-route.ts`; `lib/i18n/requirements.ts`;
`features/checkout/requirements/requirements-api-client.ts`;
`components/jnbk/checkout/requirements-workspace.tsx`; the existing managed
checkout summary; the index manifest and directly affected index tests;
P5F unit/integration/proof helpers and the narrowly specified documentation.

The two managed checkout repository readers may accept a bounded, noncommercial
requirements mutation fence outside the snapshot. Requirements mutations acquire
that checkout-document write fence in their transaction, so existing checkout
cancellation writers serialize against them. This does not change commercial
versions, snapshots, hashes, money or cancellation semantics.

Private HTTP routes are:

- `GET /api/v1/checkout-sessions/:sessionId/requirements`
- `POST /api/v1/checkout-sessions/:sessionId/requirements/start`
- `GET /api/v1/client-briefs/:briefId`
- `POST /api/v1/client-briefs/:briefId/save`
- `POST /api/v1/client-briefs/:briefId/submit`
- `POST /api/v1/client-briefs/:briefId/amend`
- `POST /api/v1/client-briefs/:briefId/withdraw`

The real workspace page is
`/{locale}/dashboard/services/checkout/{sessionId}/requirements`.
GET, SSR, prefetch and opening the form never create or mutate a brief.

## Commands and immutable evidence

Explicit Start creates one schema-2 head per checkout. Save replaces only the
owner's draft answers under an expected version. Unchanged canonical answers do
not advance the head or its meaningful-mutation retention clock. Submit validates
all required answers and the currently presented copy versions, inserts an
immutable submission, and advances the head pointer in one transaction. Amend
preserves prior submission evidence and opens a new draft; Withdraw records an
explicit withdrawal, and Amend reopens it. A required amendment or withdrawal
blocks readiness. Optional-only and empty definitions yield `NOT_REQUIRED`
without requiring fabricated drafts or submissions.

Every unsafe route uses current session/security authority, Origin/CSRF, strict
bounded JSON, persistent rate limiting, actor-scoped idempotency and expected
versions. Head, immutable submission, command result, sanitized audit and checkout
fence succeed or roll back together. A durable replay returns its original safe
reference even if checkout cancellation later wins. It does not repeat writes or
make a cancelled checkout actionable. Session revocation still denies recovery.

Canonical evidence uses `managed-requirements-submission-v2` and
`jnbk-json-c14n-v1`. It includes exact checkout/source binding, normalized frozen
definitions and hash, validated answers, actor, immutable predecessor/revision,
submission time, and approved notice/declaration version/digest pairs. The V1
legal copy and evidence history remain retained when a future copy version is
added; only new submissions must use the current versions. There is no generic
privacy-consent checkbox and no Provider Agreement amendment.

## Content and disclosure boundaries

The server rejects high-confidence credential requests in prompts, help and
options, and recognizable secret values in text or integer answers. Detection
is bounded and covers credential assignments, cloud/provider keys, private keys,
tokens, database credential URLs, verification/recovery codes and full Luhn-valid
card numbers. Ordinary technology discussion remains valid. This is deliberate
rejection, not redaction or a claim to detect every possible secret. URLs remain
plain inert text; no fetch, preview, crawler or external link probe runs.

The payment binding is a server-only reference contract, with no payment creation.
It verifies exact current submitted evidence and rejects required amendments,
withdrawals, missing policy and unavailable required files. Selected upload
answers also remain unavailable until a future adapter revalidates each governed
reference transactionally. The authoritative mutation guard accepts only
`NO_ATTEMPT` or `AUTHORITATIVE_NON_CAPTURE_TERMINAL`; unresolved, non-terminal or
captured states lock mutation. Browser returns, timeout and local expiry are
not payment authority. P5F has no payment subsystem; a future financial phase
must replace the current fixed no-attempt boundary with its trusted transaction
adapter and shared write fence before creating any attempt.

Future provider disclosure requires captured payment and the exact active
engagement/client/provider/checkout/submission/version/hash/copy binding. The
pure adapter returns references only. Support access remains a future explicit
case/purpose/capability/resource/reason/audit and sensitivity-based step-up
contract. Ownership, service ownership, inquiry participation, support title or
a legal hold alone never authorizes requirement content.

## Browser recovery and privacy

There is no autosave, autosubmit or localStorage requirements cache. Only an
explicit pending command is placed in tab-scoped sessionStorage, bounded to the
strict 128 KiB request contract, with operation/resource IDs, its UUID key and the
exact serialized body needed to retry. For Save, this unavoidably includes the
specific submitted answer batch: the current API has no command-ID recovery
endpoint and a different body cannot safely reuse the key. Submit/Amend/Withdraw
store versions and references only. Recognizable secrets are rejected locally
before constructing a Save command and independently on the server. No file
bytes or transport credentials are stored. Known results remove the entry;
uncertain outcomes require an explicit exact retry, including after reload.

## Retention and separate evidence purposes

Draft heads carry the provisional 90-day meaningful-mutation plan. Submitted
unpaid evidence has no guessed anchor: the pure planner waits for authoritative
terminal non-capture resolution, then plans 30 days. Capture or unresolved payment
prevents a draft destruction plan. Purchased evidence moves to the separate
24-calendar-month class after the latest applicable final closure. Resource,
case and purpose scoped holds suspend destruction without changing deadlines
or ordinary authorization. The 35-day backup propagation target is operational.

Command records have a bounded `evidenceRetainUntil` recovery horizon; audit and
idempotency evidence have separate reference-only purposes. Their `purgeAfter`
is intentionally null in P5F so existing generic/managed TTL paths cannot activate
an unapproved destruction policy. Defining and activating their purpose-specific
retention envelopes and cleanup is an explicit production gate. P5F adds no TTL,
cron, cleanup job, production policy registry entry or effective date.

The owned proof maps the existing fixed test configuration database name to a
random physical database only within its already-owned local MongoClient. Port,
database, temporary root and run ID are random. The proof applies current active
indexes plus the exact reserved P5F index; production configuration is unchanged.

## Production activation

Production P5F retention selection remains unavailable. Provisional engineering
durations are 90 days after meaningful draft mutation, 30 days after an
authoritatively resolved terminal unpaid checkout, and 24 calendar months after
the later applicable engagement/revision/dispute/refund/chargeback/settlement
closure. Backup destruction propagation has a 35-day operational target.
These are not statutory periods. Holds suspend destruction only.

There is no production retention registration, effective date, purge job,
backup change or upload-purpose activation. The existing private
`client_brief_attachment` purpose remains unavailable in ordinary runtime.
Required unavailable files block readiness; optional unavailable files do not
block unrelated required fields. No requirement bodies enter financial/audit
evidence, logs, notifications, Inbox, email or realtime events.

Future activation requires approved retention and privacy operational authority,
planned index inventory/duplicate check/create/definition verification/readiness
verification, upload-byte/governance policy where files are used, financial
binding and authoritative payment-state adapters, engagement disclosure authority,
and separately authorized deployment and operational proof. The contextual copy's
Privacy Notice reference does not invent a destination: publishing the full notice
and applicable ROPA registration is a separate activation gate. Exact-SHA host
image/build and ingress proof, and backup deletion-state replay proof, also remain
separately authorized activation work.

## Verification status

The private lifecycle, reference contracts, actual Mongo transactions and real
EN/AR browser surfaces are implemented and locally proven. The
P5F run note
records the evidence, review findings, final source-freeze protocol and remaining
production gates. The frozen full-suite and Git closeout receipts determine final
commit/push completion. Code proof does not activate production.
