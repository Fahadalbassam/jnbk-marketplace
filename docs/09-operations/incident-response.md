---
title: "Incident Response Contract"
status: "G3 CONTRACT - OWNER REVIEW"
owner: "Security / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Incident response contract

## Purpose and authority

This runbook governs suspected confidentiality, integrity, availability,
abuse, provider, identity, data, realtime, upload, and release incidents. It
does not create a standing authority to inspect private content, mutate
production, contact a provider/customer, or make a legal/regulatory
notification. Those actions require the named incident role and applicable
owner/legal approval.

## Severity

| Level | Examples | Initial posture |
|---|---|---|
| SEV-1 | active secret compromise, unauthorized admin/data access, unsafe upload served, broad auth bypass, destructive production action | page incident commander/security; contain immediately |
| SEV-2 | material service degradation, bounded account takeover, message/Socket.IO privacy breach, provider outage with customer impact | engage on-call/security; bound and contain |
| SEV-3 | limited defect/security signal without confirmed material impact | triage, preserve evidence, schedule fix |
| SEV-4 | observation, false positive, policy/documentation gap | record and route |

Severity is revisited as evidence changes. Public/customer/legal language never
gets ahead of confirmed facts.

## Roles

- **Incident commander:** coordinates, records decisions, owns cadence.
- **Security lead:** threat model, containment options, evidence integrity.
- **Operations lead:** runtime/deployment/rollback/health actions.
- **Application lead:** code/domain/data diagnosis and bounded remediation.
- **Privacy/legal liaison:** notification, retention, legal hold, regulator and
  data-subject decisions.
- **Communications/Support:** approved customer/internal messaging.
- **Scribe:** UTC/Riyadh timeline, commands/approvals/evidence references.

One person may hold multiple roles in a small response, but approvals and
production access remain explicit.

## Response sequence

1. **Detect and open:** create an opaque incident ID; record reporter, time,
   alert/evidence source, suspected surface, and current severity.
2. **Triage:** validate signal without broad data access; identify affected
   environment, release, provider, identity/resource types, and safety risk.
3. **Contain:** choose the least destructive reversible action: disable a
   provider/feature, revoke a scoped session/key, block an event/action, remove
   an instance from readiness, or roll back a saved release.
4. **Preserve:** seal relevant audit/log/trace/provider correlation evidence,
   access logs, config/release hashes, and decision timeline with integrity
   hashes and custody records.
5. **Eradicate/remediate:** fix the root cause through the normal reviewed
   release path; emergency paths still require documented approval and tests.
6. **Recover:** restore gradually, validate health/security invariants, monitor
   for recurrence, and keep rollback available.
7. **Communicate:** issue only reviewed, need-to-know updates. Legal/privacy
   owns notification decisions and deadlines.
8. **Close/learn:** publish a blameless post-incident record with root cause,
   impact, detection/response gaps, actions, owners, due dates, and evidence
   retention/hold disposition.

## Evidence contract

Evidence includes request IDs, internal actor/target IDs, action/result/reason
codes, release/config/schema/index versions, audit/security events, sanitized
provider correlation IDs, Socket.IO ticket/event metadata, upload decisions,
health/metrics/alerts, and command/approval history.

Evidence must not casually include secrets, raw PII, message bodies, upload
content, OTPs, Auth0 tokens, MongoDB URIs, signed URLs, or provider payloads.
When private content is strictly necessary, access is purpose-bound,
least-privilege, separately audited, encrypted, and reviewed by
Security/Privacy. Copies receive identifiers, hashes, custody, expiry, and
legal-hold status.

## Surface-specific containment

| Surface | Reversible containment candidates |
|---|---|
| Auth0/web sessions | disable login transport, revoke scoped sessions, rotate affected app secret through owner-approved control plane |
| mobile bearer | disable mobile API gate, revoke affected grants/sessions, enforce new audience/key state |
| authorization/IDOR | disable action/feature, deny affected state transition, roll back release |
| MongoDB | stop writes/instance readiness; never improvise destructive repair |
| Socket.IO/chat | stop ticket issuance/event family, disconnect scoped rooms/users, retain persistence as truth |
| R2/upload/Cloudmersive | stop finalization/delivery, quarantine affected upload IDs, disable provider |
| Resend | disable sends/pause queue; preserve bounce/complaint evidence |
| Authentica | disable new challenges; preserve/expire outstanding challenges safely |
| release/runtime | remove unhealthy instance, roll back saved Docker version/config, validate readiness |

Historical peer payment/shipping providers are not active response dependencies.
Evidence of an unexpected call/configuration is itself a security incident.

## Data and migration safety

Incident pressure does not authorize an ad hoc production script, manual
collection/index mutation, direct user-data edit, or schema rollback. Any
emergency data action needs exact target/query preview, dry run on safe data,
backup/recovery proof, dual approval, least-privilege identity, idempotent
script, audit, and a stop condition.

## Communications

- Use the incident ID, not customer PII, in chat/tickets.
- Human replies use approved Microsoft 365 `@jnbk.sa` mailboxes.
- Automated Resend identities are not used for improvised incident
  correspondence.
- Status text separates confirmed facts, working hypotheses, user impact,
  mitigation, and next update.
- Provider escalation transmits the minimum necessary correlation evidence and
  never credentials.

## Readiness and exercises

Before production:

- on-call ownership, escalation contacts, and access recovery are verified;
- rollback, provider-disable, session-revoke, upload-quarantine, and
  evidence-export procedures are exercised in a safe environment;
- tabletop scenarios cover account takeover, admin misuse, IDOR, database
  targeting error, socket privacy, malicious upload served, email/OTP abuse,
  secret leak, provider outage, and failed deployment;
- alert-to-incident and mobile/web customer-support handoffs are tested;
- post-incident actions enter the owner decision/risk register.

