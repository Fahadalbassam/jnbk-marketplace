---
title: "Provider-neutral Service fulfillment V1"
status: "P5G — technical contract; production execution gated"
owner: "Services / Engineering"
canonical: true
last_reviewed: "2026-09-13"
---

# Provider-neutral Service fulfillment V1

OD-044/OD-045 authorize exactly `DIGITAL`, `REMOTE_SESSION`, `ONSITE`,
`PHYSICAL_SHIPMENT`, and `HYBRID`. The sole tuple, strict parser and derived type
live in `lib/contracts/services/service-fulfillment-v1.ts`. P5D re-exports the
same tuple/type without changing persisted spellings or hashes.

| Mode | Meaning and frozen facts | Current fulfillment readiness |
| --- | --- | --- |
| DIGITAL | Digitally delivered work; existing selected package/offer, extras, requirements and estimated work days | `READY` under valid current commercial authority; ordinary production checkout policy remains unavailable |
| REMOTE_SESSION | Synchronous remote performance; session required; scheduling and session authority explicitly unavailable | `REMOTE_SESSION_PREREQUISITES_MISSING` |
| ONSITE | Work at a physical location; scheduling, private location exchange, purpose-bound disclosure and region eligibility authority unavailable | `ONSITE_PREREQUISITES_MISSING` |
| PHYSICAL_SHIPMENT | Physical output; optional subordinate physical snapshot, with source-bound identity and unavailable physical facts | `PHYSICAL_FULFILLMENT_FACTS_MISSING` |
| HYBRID | Nonphysical work plus physical delivery in one Service; exact nonphysical component unspecified by current source, both component dependencies retained | `HYBRID_COMPONENT_PREREQUISITES_MISSING` |

No non-DIGITAL runtime execution is described as complete. A hybrid does not
imply a separately purchased digital service or assert a deliverable when its
nonphysical component could require a session. Its parent remains one future
ServiceEngagement and one commercial checkout.

## Authored and historical source authority

New draft creation writes `fulfillmentIntent: { schemaVersion: 1, mode }`, with
an explicit DIGITAL default when a creation command omits the field. The Wizard
offers all five choices and saves through the existing owner/CAS command. Missing
future execution infrastructure does not prevent drafting. The mode is separate
from provider profile `deliveryMode`; no profile-to-commercial inference exists.

Historical content may omit the entire extension. Strict historical normalization
preserves that absence, never adds a default, and verifies the original publication
hash. The versioned extension is included in canonical content only when present.
The existing publication envelope remains schema 2; no migration, backfill or
rewrite is performed. Every new publication command requires a saved valid V1
intent matching the prepared content, in addition to the existing publication
gates. A historical draft must save its choice before publishing again.

A new public detail exposes only `fulfillmentMode` (or null for an unmodeled
historical publication). English and Arabic system copy describes the mode; private
facts and prerequisite evidence are absent. The legacy `deliveryMode` field stays
null. New custom offers cannot contradict an explicit publication intent. Existing
sent/accepted offers and their source references remain unchanged.

For a historical publication without authored intent, the exact existing P5E
DIGITAL policy mapping remains usable. It is frozen as
`modeAuthority: legacy_checkout_policy_v1`; non-DIGITAL modes are never inferred
through this compatibility path. A new intent must match its exact policy rule.

## Checkout compatibility and integrity

P5D checkout documents/snapshots remain schema 1. P5E direct checkout documents
and snapshots remain schema 2. Their strict parsers, canonical bytes and hashes
remain readable and unchanged. New direct checkout snapshots use schema 3 and
carry generalized commercial terms plus `ServiceFulfillmentSnapshotV1`.

The persisted direct checkout **document container stays schema 2**, because its
identity, intent, retention, cancellation and transaction shape have not changed.
Its embedded snapshot is parsed by an explicit schema-2/schema-3 union. Existing
shared collection/index predicates therefore remain valid. There is no new
collection, new index, production index apply or REL-A readiness dependency.
P5F's `checkoutSchemaVersion: 2` continues to name this document container; its
exact checkout snapshot hash distinguishes the embedded commercial version.

New direct commands create only DIGITAL snapshot-3 records. Non-DIGITAL terms and
snapshots can be modeled and strictly read, but normal create rejects them before
insertion. Persistence proof inserts explicitly synthetic non-executable fixtures
to prove versioned historical reads; this is not an application creation route.

Fulfillment hashes use existing `jnbk-json-c14n-v1`/SHA-256, excluding their own
hash field. The parser rebuilds expected component contracts, so recomputing a
hash after deleting prerequisites does not make the snapshot valid. The checkout
parser also verifies exact source identity, selected package, mode and work-day
agreement between commercial and fulfillment sections.

GET representation 1 keeps the P5D response. The existing representation-2 reader
accepts old DTOs and new schema-3 direct/custom-offer wrappers. New wrappers add
only safe `{ mode, readiness }`; the original custom-offer checkout stays intact.
P5F UI and immutable requirements snapshots/bindings remain separate.

## Physical and future dependency boundary

`ServicePhysicalFulfillmentSnapshotV1` is present only for physical/hybrid modes.
It binds its commercial source, mode, `physicalRequired: true`, future logistics
provider class `OTO`, unavailable facts state, missing prerequisite codes and
canonical hash. The enum marker names a future dependency, not a live provider
reference or permission to call OTO.

No approved structured Service parcel facts currently exist. Accordingly the
snapshot contains no assumed shipping responsibility, quantity, weight, dimensions,
hazard/temperature facts, address, carrier, quote, cost, label, AWB, tracking number,
shipment state or provider-generated ID. No Shop parcel machine is reused.

Remote dependencies contain no booking, meeting, join link, password, recording,
attendance, start/end or no-show event. Onsite dependencies contain no precise
location, travel radius/fee or invented region. Later scheduling, disclosure,
physical-facts and provider authorities require separately authorized contracts.

## Readiness and future activation input

Fulfillment readiness is server-owned. Unknown mode, stale source, unavailable
provider or missing policy fail closed before a mode can be READY. Mode-specific
missing prerequisites remain explicit. No client supplies a fulfillment snapshot,
readiness flag, activation input, price or source authority to a checkout route.

`buildServiceEngagementActivationInput` is a server-only pure/internal builder.
It validates retained actionable checkout evidence, derives fulfillment from its
frozen source, checks current server-supplied fulfillment authority, and validates
the P5F source membership/requiredness and binding. Its P5F definitions must come
from the existing trusted frozen-artifact resolver or retained P5F head, never a
browser or mutable Service. The existing P5F builder validates the selected
submission or NOT_REQUIRED state. The result contains only immutable references,
client/provider/Service/source identity, selected package/offer revision, estimated
work facts, fulfillment/hash and requirements binding. It grants no disclosure.

This input is not an engagement record or a payment authorization. Future financial
activation must independently require backend-confirmed capture, current account
and risk truth, current financial policy, and transactional activation idempotency.
Commercial checkout, P5F requirements, P5G fulfillment and financial readiness are
distinct gates. No payment attempt, captured result, ledger, liability, engagement,
work start or provider operation is created by P5G.

Commercial milestones, hourly work, retainers, subscriptions and paid consultation
remain DEFERRED. No collaboration checkpoint runtime is introduced.

## Program boundary

P5G can establish `SERVICES_PROVIDER_NEUTRAL_TECHNICALLY_READY_FOR_WALKTHROUGH`;
it cannot establish owner acceptance. The next safe action is **P5H full Services
provider/client walkthrough and owner acceptance**, under a separate request.
Services precedes Shop, then shared financial core, NeoLeap/Al Rajhi once, then
OTO. No deployment or automatic next phase is authorized here.
