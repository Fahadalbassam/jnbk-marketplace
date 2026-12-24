---
title: "JNBK v2 Security Documentation Map"
status: "ACTIVE - G3 CONTRACT INDEX"
owner: "Security / Architecture"
applies_to: "shared"
canonical: false
last_reviewed: "2026-07-24"
---

# Security documentation

These documents define v2 security requirements and classify legacy evidence. They do not approve legacy code or claim target-runtime verification.

The owner-approved product scope is fixed: Shop and Services use external deals/engagements, while peer checkout, escrow, integrated shipping, peer refunds, and seller/provider payouts are historical and must remain absent or fail closed. Security evidence from those managed flows is preserved as migration/removal protection. Full provider-payment controls apply only to later JNBK-owned monetization; external payment widgets require phishing/abuse controls and `Not verified by JNBK` labeling.

| Document | Purpose | Status |
|---|---|---|
| [security constitution](security-constitution.md) | mandatory cross-domain rules and approval gate | gaps block approval |
| legacy source manifest | 120 raw rows, 119 unique evidence items, 112 active positive-control candidates | reconciled; transfer still unapproved |
| [security control matrix](security-control-matrix.md) | row-level OWASP/ASVS/API/MASVS mapping | reviewed, not approved |
| [auth/session](auth-session-security.md) | Auth0, identity linking, sessions, password/OTP/recovery | specified |
| [authorization/ownership](authorization-ownership-matrix.md) | resource actor/relationship/state/DTO rules | specified |
| [API/browser](api-browser-security.md) | CSRF, origin, host, CSP, schema, DTO, injection/XSS/SSRF | specified |
| [rate limits/abuse](rate-limit-abuse-policy.md) | multi-key policies and evasion handling | calibration required |
| [realtime/chat](realtime-chat-security.md) | Socket.IO, participation, attachments, notification privacy | specified |
| [external deals/historical marketplace](orders-marketplace-security.md) | participation, IDOR/BOLA, external-widget safety, historical managed-route containment | product scope corrected; target proof required |
| [JNBK-owned payments/webhooks/ledger](payments-webhooks-ledger.md) | provider truth, replay, JNBK-revenue ledger, peer-route fail-closed guards | monetization specification deferred |
| [uploads/R2/Cloudmersive](uploads-r2-cloudmersive.md) | quarantine, scanning, private delivery, retention | specified |
| [logging/redaction](logging-redaction.md) | structured telemetry allowlists, PII/secret minimization, sink controls | G3 contract |
| [admin/recovery](admin-security-recovery.md) | host/role/PII/audit/secrets/backup/rollback | operational proof required |
| [security test matrix](security-test-matrix.md) | negative/adversarial acceptance catalog | no target-runtime evidence |

Every protected mutation must satisfy identity/sender authentication, role/capability, ownership/participation, resource state/version, entitlement/rollout when relevant, risk gates, rate policy, strict schema, safe DTO/command, audit where sensitive, idempotency/replay rules, and negative/adversarial tests.
