---
title: "Service index bootstrap runbook"
status: "ACTIVE"
owner: "Web / Marketplace / Data"
applies_to: "services collection indexes"
canonical: true
last_reviewed: "2026-08-21"
---

# Service index bootstrap runbook

## Why this exists

`ServiceGigRepository.listOwnedHeads` pins its query with
`.hint("ix_services_owner_draft_updated")`. The hint makes the index a hard
runtime prerequisite, not an optimisation: without it MongoDB rejects the
query and the owner Service list returns `503 DEPENDENCY_UNAVAILABLE`.

MongoDB tolerates a hint against a collection that does not exist yet, so the
list appears to work until the first Service is created. That is why the
failure surfaces immediately after the first draft rather than on a fresh
database.

## Source of truth

`lib/db/index-manifest.ts` is authoritative. The tool never invents an index
and never reads a definition from a query. Twelve manifest entries own the
`services` collection, including:

| Name | Keys | Options |
|---|---|---|
| `uq_services_owner_create_key` | `ownerUserId:1, createIdempotencyKeyDigest:1` | unique |
| `ix_services_owner_draft_updated` | `ownerUserId:1, draftState:1, updatedAt:-1, _id:1` | none |
| `ix_services_provider_visibility_updated` | `providerProfileId:1, visibilityState:1, updatedAt:-1, _id:1` | none |
| `uq_services_active_publication` | `activePublicationId:1` | unique, partial |
| `uq_services_pending_publication` | `pendingPublicationId:1` | unique, partial |
| `ix_services_public_published` | `visibilityState:1, adminSuppressionState:1, activePublishedAt:-1, _id:1` | partial |
| `ix_services_public_category_published` | adds `activeCategoryKey` | partial |
| `ix_services_public_skill_published` | adds `activeSkillIds` | partial |
| `ix_services_public_provider_published` | adds `providerProfileId` | partial |
| `ix_services_public_currency_price` | adds currency and starting price | partial |
| `ix_services_moderation_pending` | `moderationState:1, moderationSubmittedAt:1, _id:1` | partial |
| `ix_services_purge_review` | `deletionState:1, purgeAfter:1, _id:1` | none |

Key order is preserved exactly. `tests/unit/db/service-gig-index-contract.test.ts`
asserts the same definitions independently.

## Commands

```bash
npm run db:service-indexes:dry-run
```

```bash
npm run db:service-indexes:verify
```

```bash
npm run db:service-indexes:apply:dev
```

Each prints machine-readable JSON on stdout and a human summary on stderr, and
exits non-zero on `REFUSED` or `MISMATCH`.

## Safety model

The tool refuses before reading the database unless all of the following hold:

- `APP_ENV=development`
- `MONGODB_DB_NAME=jnbk_v2_dev`
- `MONGODB_URI` passes the development URI policy

It then:

- creates **only** manifest indexes reported missing, in one `createIndexes`
  execution, on the `services` collection alone;
- refuses with `INDEX_NAME_CONFLICT` when a same-name index differs from the
  manifest in key or options, rather than replacing it;
- reports indexes present in the database but absent from the manifest, and
  never drops them;
- never drops, never rebuilds a matching index, never writes a document, and
  never touches another collection;
- re-reads the live indexes after applying and reports `MISMATCH` if the result
  is not exact;
- is idempotent: a second apply reports `ALREADY_EXACT` with zero executions.

The connection string is never printed. Only the database name and the
collection name appear in output.

## Production

This tool is development-only by policy. Production index changes stay with the
reviewed deployment process; `INDEX_APPLY_FORBIDDEN` in `lib/db/index-planner.ts`
remains unchanged.

## Expected first run on a fresh development database

A development database that has never been bootstrapped reports all twelve
indexes missing once the `services` collection exists. Applying them is safe
while the collection is small; the two unique indexes can only fail if
duplicate owner create-keys or duplicate publication ids already exist, which
the tool surfaces as a dependency failure rather than silently ignoring.

## After applying

1. `npm run db:service-indexes:verify` reports `VERIFIED`.
2. `npm run check:db-contract` passes.
3. `GET /api/v1/account/services` returns `200` instead of
   `503 DEPENDENCY_UNAVAILABLE`.
4. My Services renders the real rows instead of an error state.
