---
title: "Services Data and API Contract"
status: "MANAGED COMMERCE TARGET — 286F020B AUTHORING IMPLEMENTED"
owner: "Services / Data / API Architecture"
last_reviewed: "2026-08-21"
---

# Services data and API contract

The Product Contract, ADR-0005 and the managed Service engagement lifecycle
supersede this contract's former external-only conclusion. At `286f020b`, the
implemented authority covers provider onboarding, private Gig CRUD and governed
authoring only. Publication and managed checkout/payment/engagement data and
APIs are approved but unimplemented; their exact collections, routes and DTOs
remain for separately scoped phases.

## Implemented/candidate authoring and supplemental collections

| Collection | Purpose / invariant |
|---|---|
| `provider_profiles` | owner, onboarding/readiness/moderation/version; public/private projections |
| `provider_skills` / `service_taxonomy` | normalized governed taxonomy and approved readiness evidence |
| `portfolio_items` | owner, governed media/link, visibility/moderation |
| `provider_availability` | owner schedule/time zone/version; minimum public projection |
| `services` | provider owner, listing lifecycle, taxonomy, packages/scope/timing/revisions/moderation |
| `service_saves` | unique user plus service/provider target |
| `briefs` | client owner, lifecycle, scope/visibility/version |
| `inquiries` | client/provider/service/conversation binding and state |
| `proposals` | provider/client/brief, immutable external terms/version/expiry/state |
| `external_engagements` | historical/supplemental participant workspace only; never primary managed payment, delivery, completion, refund, or settlement truth |
| `requirements` / `checkpoints` / `deliverables` / `revisions` | parent-bound participant communication/evidence and governed uploads |
| `service_calls` | participants, schedule/provider references/token metadata/state |
| `service_reports` | participants, trust/safety case state/evidence/retention/hold |
| `reviews`, `audit_events`, `outbox_events` | eligibility/moderation; sensitive commands; reliable notifications |

This table does not select the future managed-commerce persistence model. That
model must preserve separate payment, engagement, delivery, refund and
settlement state machines; immutable commercial and policy snapshots; provider
proceeds as an internal pending liability; and audited manual settlement. It
must not introduce a user wallet or escrow claim.

## API rules

`/api/v1` is the sole current HTTP namespace. At `286f020b`, implemented owner
authoring uses `/api/v1/account/services/**`; the old candidate
`/api/v2/services` namespace is superseded and authorizes no alias. Current and
future APIs use strict schemas, cursor pagination, actor-safe DTOs, stable
errors, expected version where applicable, and idempotency on unsafe commands.
Public DTOs exclude contact data, verification evidence, risk, private
availability, raw upload keys, competing proposals, and internal moderation.

Current/candidate authoring and supplemental DTOs include `ServicePublicDTO`, `ProviderPublicDTO`, `ProviderEditorDTO`, `BriefPublicDTO`, `BriefOwnerDTO`, `InquiryParticipantDTO`, `ProposalProviderDTO`, `ProposalClientDTO`, `ExternalEngagementClientDTO`, `ExternalEngagementProviderDTO`, `RequirementDTO`, `CheckpointDTO`, `DeliverableDTO`, `ServiceCallDTO`, `ServiceReportParticipantDTO`, and scoped admin DTOs. The managed-commerce phases must define their own authoritative DTOs rather than relabel an external workspace.

Every participant-reported state includes actor attribution and timestamp.
Supplemental external DTOs label user-supplied terms and assertions as **“Not
verified by JNBK.”** For the managed path, NeoLeap/Al Rajhi backend confirmation,
inquiry, webhook and reconciliation determine captured payment truth; browser
return is UX only. Managed delivery and acceptance use their separately
authorized durable state, not an unqualified participant assertion.

No managed checkout, payment, engagement, refund or settlement route is
implemented at `286f020b`. Until its separately approved phase lands, any
unimplemented route must fail without financial, ledger, notification or
entitlement side effects. This fail-closed runtime boundary is not a product
rejection.
