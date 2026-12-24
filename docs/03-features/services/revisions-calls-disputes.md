---
title: "Services Revisions, Calls, and Reports"
status: "ACTIVE MODEL — POLICY GATES IDENTIFIED"
owner: "Services / Trust and Safety / Calls"
last_reviewed: "2026-07-24"
---

# Revisions, calls, and reports

Revision requests are participant communication against the latest eligible shared deliverable, with structured reason, requested changes, version, deadline policy, and governed evidence. They cannot rewrite the accepted proposal or exceed the recorded revision terms without participant agreement. A revision state is not a payment hold, refund trigger, or JNBK quality decision.

Zoom call lifecycle:

```text
proposed → scheduled → joinable → ended | cancelled | no_show | provider_error
```

Schedule requires current participants, eligible engagement/state, validated time/time zone/duration, rate controls, and conflict policy. Join credentials are short-lived and issued only after current participation/state checks; provider tokens are encrypted and never exposed. Browser Socket.IO uses strict Origin/WSS; native uses device-bound authentication without spoofed Origin. Zoom webhook/callback evidence is authenticated, deduplicated, transition-limited, and redacted. `ended` records meeting-system state only, not engagement completion.

Reports/disputes require a participant, eligible engagement state, reason, safe narrative, governed evidence, and `OD-019` retention. Support access is case/purpose scoped and audited. JNBK may moderate content, restrict accounts, retain evidence, and record a trust/safety outcome. It cannot confirm external payment or delivery, execute a peer refund, pay a provider, or guarantee completion.
