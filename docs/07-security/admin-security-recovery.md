---
title: "Admin Security and Recovery"
status: "SPECIFIED — OPERATIONAL PROOF REQUIRED"
owner: "Security / Operations"
applies_to: "admin and operations"
canonical: true
last_reviewed: "2026-08-25"
---

# Admin security and recovery

## Admin product (`OD-039`, `OD-040`)

There is **one** Admin product: **`admin.jnbk.sa`**.

- The operations laptop opens this same Admin Console full-screen.
- Do **not** design or document a laptop-specific commerce backend, laptop-specific Admin application, or second financial authority.
- **Default surface:** Operations Wallboard / Needs Attention — sanitized queues, counts, statuses, amounts, masked beneficiary details, and provider/system health.
- **Sensitive case access** (opening/revealing full IBAN, executing a refund, recording a settlement transfer) requires fresh Admin step-up/passkey/WebAuthn.
- A separate **local read-only infrastructure monitor** may later exist so host failure can still be diagnosed if `admin.jnbk.sa` itself is unavailable. That monitor is not a commerce/admin authority.

Admin authority cannot override product scope. No admin role may mark an external peer deal paid, create or correct a peer shipment, execute an external-payment refund, release a seller/provider payout, or revive a historical managed route. Later JNBK-owned monetization may add narrowly scoped finance commands only after its specification is approved.

## Layered admin boundary

```text
configured admin host
AND trusted Cloudflare/nginx host normalization
AND Cloudflare Access assertion
AND Auth0-authenticated principal
AND current internal scoped role
AND action/target policy
AND recent step-up when sensitive
AND rate/risk policy
AND immutable audit
```

Failure at any layer denies. Public-host admin API paths, UI route hiding, a stale JWT role, or Cloudflare Access alone never authorize an action.

## Roles and separation

Use least-privilege roles such as support, moderator, provider reviewer, historical-record operator, JNBK-monetization finance operator when later approved, security operator, and platform admin. Separate case triage from irreversible JNBK-owned financial execution where practical. Protected/system accounts and self-targeting have explicit deny/dual-control rules. Role grant/revoke, bulk export, any approved JNBK-owned refund execution, and break-glass administration require enhanced approval. There is no peer-shipping operator or seller/provider payout role.

## PII and evidence reveal

Default admin DTOs are masked. Reveal requires permitted field/purpose, target/case scope, reason, recent step-up, short-lived one-time/narrow grant, rate limit, and audit. Never reveal secrets, credentials, full payment instruments, raw Auth0/provider tokens, or unrelated user data. Evidence download additionally requires case assignment/purpose, governance state, retention/legal hold, safe delivery, and access audit.

## Mutation and recovery

Every active mutation is an explicit command with before/after safe summaries, actor, reason, request ID, case/ticket, expected state/version, idempotency, and outcome. Account suspension, content removal, moderation-case action, evidence access, role changes, and any later approved JNBK-owned customer refund each have dedicated guards. Direct MongoDB editing is not product behavior.

Historical peer `mark paid`, force-cancel, refund, payout, wallet, and shipment-correction commands have no authorized actor and must be absent or fail closed. A denial may be audited as migration or abuse telemetry; it cannot mutate a historical record or call a provider.

Recovery actions:

- reversible soft restriction before deletion where safe;
- compensation/reconciliation rather than rewriting JNBK-owned or historical financial evidence;
- protected target lists and self-lockout prevention;
- two-person or delayed approval for highest-risk changes where feasible;
- documented rollback/undo semantics and user/support communication;
- post-action verification and exception queue.

## Break-glass and incident response

Break-glass credentials are separately controlled, time-bound, monitored, rotated after use, and never used for routine work. Activation records incident/reason/approvers/scope; all actions are audited and independently reviewed. Incident playbooks cover identity compromise, admin takeover, JNBK-owned payment/webhook anomaly when monetization exists, legacy peer-route revival, malicious external payment-link abuse, upload malware, data exposure, provider outage, and secret leakage.

## Secrets, logs, backup, and rollback

- Least-privilege environment-scoped secrets; validated at custom-server boot; rotation, compromise, revocation, and provider key-overlap runbooks; no production defaults. TLS is mandatory in transit; approved modern algorithms and managed key stores protect data at rest. Key ownership, purpose, environment, creation, rotation, expiry, revocation, recovery, and deletion are inventoried.
- Data and logs use an approved classification (`PUBLIC`, `INTERNAL`, `CONFIDENTIAL`, `RESTRICTED`) with collection purpose, field owner, access policy, retention/deletion, residency/transfer rule, and exception expiry. Structured logs redact cookies, authorization, tokens, OTPs, secrets, payment/provider payloads, full addresses/contact data, and evidence. Access and export are role-, purpose-, retention-, and audit-controlled.
- Security exceptions name the control, affected system/data, risk, compensating controls, owner, approver, creation date, expiry, review cadence, and closure evidence. Exceptions never silently become architecture.
- Maintain a recovery inventory for MongoDB Atlas, private R2 objects, audit/ledger stores, configuration/secrets, container images, and required provider state. Each item has approved RPO/RTO, backup frequency/retention, encryption/key dependency, owner, restore order, and last successful restore evidence.
- Encrypted backups are access-controlled, integrity-checked, retention-bound, and restore-tested in an isolated environment against the approved RPO/RTO. Restoration includes authorization, indexes, object references, audit/ledger continuity, and provider reconciliation.
- Rollback preserves append-only audit and any JNBK-revenue or historical ledger evidence and reconciles applicable provider state forward. Never restore a database snapshot as if a JNBK-owned capture/refund or a preserved historical provider event did not happen. User-reported external payment/delivery remains non-verified evidence, not provider truth.

## Software supply chain

- Lock dependencies and review direct/transitive provenance, license, maintenance, and known vulnerabilities; generate an SBOM for release candidates.
- CI runs secret scanning, dependency/SCA checks, static analysis where applicable, and reproducible build/provenance checks. Exceptions follow the expiring exception process above.
- Build artifacts and container images are immutable, attributable to reviewed source, scanned before promotion, and deployed by least-privilege identities. Pin base images/actions/toolchains by reviewed versions or digests and define patch/rollback SLAs by severity.
- Production dependencies and scripts are never installed during a documentation/audit gate. Runtime package introduction requires an owner, threat review, data-flow update, and removal/exit plan.

## Recovery objective inventory

Values are deliberately not invented. Each `OWNER_APPROVAL_REQUIRED` cell blocks continuity/release approval until the accountable owner sets it and an isolated exercise proves it.

| System / truth | Recovery owner | RPO | RTO | Backup / recovery evidence required | Reconciliation dependency |
|---|---|---|---|---|---|
| MongoDB Atlas domain and identity records | Data/Operations | `OWNER_APPROVAL_REQUIRED` | `OWNER_APPROVAL_REQUIRED` | encrypted backup, point-in-time scope, indexes/constraints, isolated restore | Auth0 links; providers; R2 references |
| private R2 objects and governance metadata | Upload/Operations | `OWNER_APPROVAL_REQUIRED` | `OWNER_APPROVAL_REQUIRED` | object/version inventory, encryption/key access, restore and orphan check | MongoDB parent/governance/retention truth |
| append-only audit and JNBK-revenue/historical financial evidence | Security/Finance | `OWNER_APPROVAL_REQUIRED` | `OWNER_APPROVAL_REQUIRED` | immutable/integrity proof, sequence/replay verification | future JNBK-owned payment/refund reconciliation; historical peer evidence remains read-only |
| configuration, secret and key inventory | Security/Operations | `OWNER_APPROVAL_REQUIRED` | `OWNER_APPROVAL_REQUIRED` | controlled backup or reproducible re-provision, rotation/revocation exercise | Cloudflare, Auth0, providers, MongoDB/R2 |
| container images and build provenance | Engineering/Operations | acceptable release loss set by owner | `OWNER_APPROVAL_REQUIRED` | immutable registry digest, SBOM, rebuild/rollback proof | source/build pipeline and base images |
| session/revocation/rate-limit state | Identity/Security | `OWNER_APPROVAL_REQUIRED` | `OWNER_APPROVAL_REQUIRED` | fail-safe restart/rebuild and forced-revocation exercise | MongoDB/cache topology and Socket.IO nodes |
| future JNBK-owned payment, meeting, email, and historical provider-event state | Domain/Integrations | provider truth where an approved provider domain exists; local objective `OWNER_APPROVAL_REQUIRED` | `OWNER_APPROVAL_REQUIRED` | inquiry/webhook replay/reconciliation and outage runbook for active providers; read-only integrity for historical events | provider availability, credentials, event ledgers; no active peer-shipping dependency |

## Tests and exercises

Public-host/forged forwarded-host admin access; missing/forged/expired CF Access; demoted or wrong-scope admin; self/protected-target actions; PII reveal without step-up/reason and grant replay; bulk export; admin rate-limit evasion; CSRF; audit failure behavior; duplicate approved JNBK-owned finance command; attempted peer mark-paid/refund/payout/shipment command fails closed; secret/log leakage; wrong/expired key, algorithm/TLS downgrade and key rotation/revocation; unclassified data, log-access/retention/integrity and expired exception; SBOM completeness, vulnerable-dependency policy, secret scanning, unsigned/unattributed artifact rejection and provenance verification; break-glass expiry; per-system RPO/RTO backup restore/integrity; rollback with post-backup JNBK-owned payment; and incident tabletop evidence.
