---
title: "Observability Contract"
status: "G3 CONTRACT - OWNER REVIEW"
owner: "Engineering / Security / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Observability contract

## Outcomes

Observability must answer whether the system is healthy, what an authorized
actor attempted, what resource and state were involved, what decision occurred,
and how to correlate a provider or realtime failure without recording a secret,
raw PII, message body, uploaded content, access token, or credential.

Code inspection and owner-supplied architecture are not runtime proof. Metrics,
alerts, dashboards, health behavior, and retention remain
`RUNTIME_PROOF_PENDING` until exercised in a deployed environment.

## Correlation envelope

Every HTTP request, Socket.IO connection/event, background job, provider call,
and audited domain mutation carries:

```text
requestId            generated/validated at the trusted edge
traceId/spanId       telemetry correlation, never authorization
actorUserId          immutable internal ID or null for anonymous
principalKind        web_session | mobile_bearer | worker | system | anonymous
sessionId/deviceId   internal opaque ID when applicable
action               stable namespaced action
targetType/targetId  stable type and opaque internal ID
result               allowed | denied | conflict | failed | succeeded
reasonCode           allowlisted sanitized code, not free-form provider text
resourceVersion      expected/resulting CAS version when applicable
providerName         allowlisted provider name when applicable
providerCorrelation  provider ID only after sensitivity review
eventVersion         DTO/event schema version
occurredAt           server UTC timestamp
```

Incoming request IDs are accepted only if they match length/character rules;
otherwise a new value is generated. A request ID is returned in API response
metadata and safe errors. It is never used as an idempotency key or security
token.

## Structured logs

- Emit structured records with a stable schema and severity.
- Log authorization denials by reason code without revealing whether an
  inaccessible target exists.
- Log mutation start only when needed; the authoritative audit event records
  the terminal decision/outcome.
- Never log request/response bodies by default. Endpoint-specific field
  allowlists are required for any payload metadata.
- Provider calls record latency, status class, retry number, and a sanitized
  provider correlation ID, not headers or bodies.
- Authentication logs identify Auth0 issuer and subject only through a keyed
  pseudonym; internal `userId` is the operational join key.
- The [logging redaction contract](../07-security/logging-redaction.md) applies
  before serialization and again at the sink boundary.

## Audit versus operational telemetry

Operational logs are diagnostic and may be sampled. `audit_events` and
`account_security_events` are append-only business/security evidence and are
never sampled. A domain mutation commits its authoritative record and audit
outbox intent in the same consistency boundary where possible. A log line is
not proof that a mutation committed.

Required audit families include:

- identity resolution, account linking/unlinking, verification, recovery,
  session creation/revocation, step-up, and failed security gates;
- capability/role/entitlement/feature-flag changes;
- listings, services, offers, proposals, external workspace terms,
  acknowledgements, messages, saved resources, and notifications;
- admin view/reveal/export/moderation/enforcement/restore actions;
- Socket.IO ticket issue/consume/replay, join/leave denial, message ack/failure,
  and abuse limits;
- upload intent, object receipt, quarantine, scan/moderation verdict,
  finalization, delivery authorization, deletion, hold, and retry;
- provider activation/config-version changes and webhook decisions;
- release, migration, index, rollback, and incident actions.

## Metrics

Metrics use bounded labels only. `userId`, resource ID, email, phone, URI,
request ID, message/conversation ID, object key, and provider payload values are
never metric labels.

| Family | Minimum measures |
|---|---|
| HTTP | request count/latency/status class by route template and method |
| auth | login/callback/session/step-up outcomes by sanitized reason |
| authorization | allow/deny/conflict counts by action family and reason |
| MongoDB | pool state, operation latency/error class, CAS conflict count |
| rate limit | allowed/limited counts by policy ID, no identifier labels |
| Socket.IO | active connections, ticket failures/replay, join denial, event latency/ack timeout, reconnect recovery |
| messaging | persisted/failed/delivered/read transition counts and lag |
| upload | intent/quarantine/scan/finalize counts, bytes buckets, queue age, retry/dead-letter |
| provider | enabled state, call count/latency/status class, circuit state |
| jobs | queue depth/age, attempt/success/dead-letter |
| process | uptime, event-loop lag, memory, CPU, restarts |

## Health and readiness

`/health/live` proves only that the process/event loop can respond. It makes no
external call and exposes no version more precise than approved.

`/health/ready` evaluates dependencies required for this instance to accept
traffic: validated configuration, MongoDB connectivity/pool, required indexes
manifest compatibility, Socket.IO server attachment, and required internal
queues. Optional disabled providers report `disabled` and do not make
readiness fail. Enabled required providers report `configured`, `degraded`, or
`unavailable` through internal telemetry; public readiness returns only a
generic result.

Health endpoints are rate-limited, have fixed schemas, and never expose hosts,
database names, credentials, provider IDs, stack traces, or collection counts.
nginx/Docker probes use the least revealing endpoint that meets their purpose.

## Alerts and service objectives

Initial alerts must cover:

- sustained HTTP error/latency or readiness failure;
- authentication callback/session validation anomalies;
- authorization-denial or rate-limit anomalies without user-level paging;
- MongoDB connectivity, pool exhaustion, write/conflict/error spikes;
- Socket.IO ticket replay, join-denial surge, disconnect storm, ack lag;
- upload queue age, scan/provider outage, unsafe-finalization invariant breach;
- email/OTP bounce, complaint, spend, or abuse circuit breaker;
- dead-letter growth and audit/outbox delivery lag;
- secret/PII detector findings in telemetry;
- container restart loop, disk/resource pressure, and deployment rollback gate.

Thresholds and SLOs require measured baselines and owner/Operations approval.
G3 defines alert families, not invented production thresholds.

## Retention and access

Retention classes are configured by evidence purpose and remain subject to the
owner/legal decision register. Security/audit evidence, operational logs,
metrics, traces, incident bundles, and provider diagnostic data have separate
policies. Access is least-privilege, reviewed, and audited; production evidence
is not copied into developer workstations or test fixtures.

Legal hold applies to specifically scoped immutable evidence and does not
silently suspend deletion for unrelated telemetry. Backups and downstream sinks
must honor expiry/hold propagation. See
[incident response](../09-operations/incident-response.md).

## Verification

- schema tests reject unbounded labels and prohibited fields;
- golden log tests assert redaction before and after error/provider wrapping;
- synthetic flows correlate HTTP -> domain -> Mongo/audit -> Socket/provider
  using request/trace IDs without PII;
- health tests distinguish live, ready, disabled, degraded, and unavailable;
- failure injection covers MongoDB, queue, socket, and provider timeouts;
- alert rules and dashboards are version-controlled/reviewed when implemented;
- a security test injects canary secrets/PII and proves no sink receives them.

