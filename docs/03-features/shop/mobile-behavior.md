---
title: "Shop Mobile Behavior"
status: "SHARED-CONTRACT SPECIFICATION"
owner: "Mobile / Shop / API"
last_reviewed: "2026-07-24"
---

# Shop mobile behavior

Mobile provides native equivalents for approved discovery, watchlist, messages, listing management, reporting, and External Deal Workspace surfaces. It does not import web/shadcn components or own authorization, moderation, external-deal, payment, delivery, or review truth.

- Use Authorization Code + PKCE, device sessions, secure token storage, and revocation.
- Use the same versioned actor DTOs, stable errors, expected versions, action descriptors, and idempotency keys as web.
- Deep links to listings, conversations, and deals validate identifiers and re-check participation after authentication.
- External payment/delivery links show the full destination and **not verified by JNBK** warning before leaving the app; unsafe schemes are blocked.
- Offline caches contain only safe projections with freshness and participant-reported labels. Queue only explicitly safe mutations; deal/message replay uses stable client action IDs.
- Notifications contain minimum information and never include account handles, payment links, precise locations, evidence, or internal moderation detail. Opening a notification refetches authorized truth.
- Photos/files use purpose-bound upload initiation and remain quarantined until governed.
- The External Deal Workspace resumes from server state after background/termination and never promotes cached progress to verified payment or delivery.
- Arabic/English, Dynamic Type, screen readers, reduced motion, network-loss recovery, and small-screen warning/action priority require native acceptance evidence.

Cart checkout, peer payment returns, peer shipment tracking, refunds, and seller payouts have no active native path. Historical records, if exposed, are read-only and explicitly historical. JNBK-owned monetization later requires a separate approved mobile purchase/provider contract.

No Swift/Kotlin source was inspected in this repository; MASVS coverage is future/indirect, not verified.
