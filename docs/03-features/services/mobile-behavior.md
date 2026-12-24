---
title: "Services Mobile Behavior"
status: "SHARED-CONTRACT SPECIFICATION"
owner: "Mobile / Services / API"
last_reviewed: "2026-07-24"
---

# Services mobile behavior

Mobile uses native presentation over the same API, DTO, authorization, and participant-state truth. It does not import web components or create separate engagement, proposal, call, moderation, upload, payment, delivery, or completion truth.

- Use Authorization Code plus PKCE, device-bound sessions, and secure storage/revocation.
- Deep links authenticate, then load authorized provider/gig/brief/proposal/engagement/call resources.
- Offline cache holds safe projections with freshness; participant mutations require server state/version and replay-safe action IDs.
- Background push previews are minimal; opening re-fetches content and participation.
- Uploads are purpose-bound and governed; no durable native copies beyond approved privacy/retention behavior.
- Call join obtains short-lived participant credentials; native Socket.IO/API authentication does not spoof browser Origin.
- External-arrangement, “Shared by user,” and “Not verified by JNBK” labels match web semantics.
- Requirements, deliverables, revisions, and completion are participant communication or reports, never JNBK payment/delivery verification.
- Service checkout, funded milestones/orders, escrow, platform refund, provider payout, and guaranteed-completion actions are absent or fail closed.
- Arabic/English, Dynamic Type, screen readers, reduced motion, calendar/time-zone clarity, network loss, background/resume, and device revocation require native tests.

No native source exists in this repository; direct MASVS 2.1.0 verification is zero. All MASVS notes are future implementation requirements.
