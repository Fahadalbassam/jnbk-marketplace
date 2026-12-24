---
title: "Services Roles and Capabilities"
status: "ACTIVE MODEL — EXECUTABLE V2 PROVIDER EVALUATION; PUBLICATION HARD OFF"
owner: "Services / Identity / Security"
last_reviewed: "2026-09-04"
---

# Services roles and capabilities

| Actor | Active capabilities | Limits |
|---|---|---|
| guest | browse/search/filter/sort public services, providers, portfolios, and trust guidance | no private save, message, inquiry, brief, proposal, or engagement access |
| client | save, message, publish owned briefs, submit inquiries, decide own proposals, participate in own external engagements, share requirements/evidence, coordinate calls, report/block, and review when eligible | no access to another client’s briefs, proposals, conversations, engagements, or evidence |
| provider candidate | draft onboarding, profile, skills, portfolio, and availability | cannot publish or receive restricted actions until the provider-readiness policy permits it |
| provider | publish/manage owned gigs; respond to eligible inquiries/briefs; manage owned proposals and participant engagement communication | cannot view competing proposals or another provider’s private state |
| approved/verified provider | provider with an accurately scoped readiness or verification state | JNBK Verified Provider follows the separate owner-approved badge contract; badges never imply payment protection or work quality |
| support/moderator | scoped reports, cases, content assistance, and engagement-safety review | no unrestricted conversation/evidence access; cannot assert external payment, delivery, or completion truth |
| provider reviewer | readiness decision, restriction, and recovery | reason/audit/appeal required; no peer-finance power |
| call operator | scoped Zoom exception support | no conversation or engagement-participation bypass |
| JNBK monetization operator | only a separately approved JNBK-owned boost, placement, advertising-credit, or subscription product | never substitutes for managed Service checkout, provider settlement, or peer refunds |
| service principal | authenticated jobs and provider callbacks | narrow purpose, state, rate, schema, and idempotency |

Suggested codes: `services.browse`, `services.save`, `services.client`, `brief.publish`, `inquiry.send`, `proposal.submit`, `engagement.participate`, `services.provider`, `service.publish`, `provider.review`, `services.moderate`, and `calls.operate`.

## Executable capability composition

The current executable Services provider registry contains exactly
`services.provider` and `service.publish`. Effective marketplace workspace
grants use the canonical account scope `scopeType = "account"` and
`scopeId = null`. Resource-scoped or other scope values do not become
account-wide authority.

`services.provider` grants owned provider workspace access, profile editing, and
private Gig draft management during onboarding. `service.publish` is a separate
provider-level eligibility gate for publication attempts and requires completed
server readiness, verified phone, accepted agreements, profile completeness, and
an active provider profile. Provider readiness is evaluated by
`provider-readiness-v2`; capability composition is evaluated by
`provider-capability-v2`. Existing v1 evidence remains historical and is never
relabeled. Neither code substitutes for exact Gig ownership, state, version,
release, pricing, retention, upload, or moderation gates.

Provider workspace authority composes an effective `services.provider` grant
with the current account state, an owned provider profile, an available current
restriction projection, and the existing provider capability evaluator.
Agreement acceptance, phone verification, and first-private-Gig readiness are
not new requirements for provider workspace access because the
`services.provider` evaluator does not require them. The first private `DRAFT`
fact is consumed only while deciding the one-time provider-profile transition
from draft to active.

Publication requires the provider workspace, a separate effective
`service.publish` grant, current Agreement, phone, restriction, profile, risk,
and account truth, and an allowed result from the publication evaluator.
An active provider does not need to retain a current private `DRAFT`, and the
DRAFT-only first-Gig source is not consulted for active-provider publication.
`services.provider` never implies `service.publish`.

Policy sources report one of `AVAILABLE`, `NOT_IMPLEMENTED`, `UNAVAILABLE`, or
`INVALID`. A missing restriction source denies provider workspace authority. A
missing Agreement or phone source preserves an otherwise valid provider
workspace but denies publication. A missing first-private-Gig source blocks a
draft provider's activation decision, but is not a publication input once the
owned profile is active. Missing evidence is never fabricated as an accepted
Agreement, a clear restriction set, a verified phone, or a false resource fact.

## P4.0 publication-policy authority

P4.0 defines the approved immutable policy core
`service-publication-automatic-v1`: direct automatic publication activation, no
ordinary pre-publication moderation, mandatory reactive enforcement, and exact
`ZERO_MEDIA_ONLY` eligibility. This is policy authority, not a publication
writer, public route, index activation, public binding, delivery path, or
runtime enablement.

The server-side configuration remains fail-closed. Contact policy selection and
the `service-publication` and `service-publication-fence` retention authorities
are unset because their accountable production values have not been supplied.
Service-media purpose, upload-object retention, and upload-evidence retention
have approved definitions but no active registry selections. Consequently the
current authority matrix is:

```text
PUBLICATION_POLICY_CORE: APPROVED / ZERO_MEDIA_ONLY
CONTACT_POLICY: UNSET
PUBLICATION_RETENTION: UNSET
PUBLICATION_FENCE_RETENTION: UNSET
SERVICE_MEDIA_PURPOSE: DEFINED_INACTIVE
UPLOAD_OBJECT_RETENTION: DEFINED_INACTIVE
UPLOAD_EVIDENCE_RETENTION: DEFINED_INACTIVE
PUBLICATION_RUNTIME: HARD_OFF
PUBLICATION_READY: NO
PUBLIC_BINDING: NO
PUBLIC_DELIVERY: NO
```

Capability never proves ownership or participation; entitlement never overrides identity, state, risk, moderation, or resource binding. Managed Service checkout, milestone funding, refund execution, provider payout, and settlement require separate capabilities and state machines. Provider capability alone never authorizes those actions.
