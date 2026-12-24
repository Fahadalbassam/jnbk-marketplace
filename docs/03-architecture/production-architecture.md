---
title: "Production Architecture"
status: "Approved for v2 program"
owner: "Architecture / Infrastructure"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-21"
---

# Production architecture (finalized)

v2 retains the selected production topology. This document is the authoritative target runtime model for web/backend specification; it does not claim that a v2 application or target deployment has been initialized, configured, exercised, or runtime-verified.

## Request path

```text
Internet
-> Cloudflare DNS / Proxy / WAF / Access / R2
-> VPS
-> Docker
-> nginx
-> Next.js custom server (server.ts)
-> Socket.IO (realtime)
-> MongoDB Atlas
```

Cloudflare terminates the approved edge policy. nginx proxies HTTP and the
approved WebSocket upgrade path to the same custom server. `server.ts` owns the
Next.js request handler and the single Socket.IO server; no route handler or
second process creates a competing realtime server. MongoDB persistence is
authoritative before a realtime emit. Optional providers are disabled until
their configuration, sandbox, security, operations, and owner gates pass.

## Repository architecture

The web/backend is one non-monorepo Next.js application repository managed with
npm. Turborepo is prohibited. Mobile stays in the separate JNBKmobile
repository and consumes the versioned API/DTO/error/event contracts.

```text
app/
components/
  ui/          generated/adapted primitive boundary
  jnbk/        semantic JNBK component boundary
features/      feature-local UI/application composition
lib/
  auth/
  config/
  contracts/
  db/
  domain/
  security/
  realtime/
  uploads/
server.ts
```

Dependency direction is inward:

```text
app/routes + server.ts
-> feature/application services
-> domain policies and ports
-> repositories/provider adapters
```

Routes and components do not query MongoDB or providers directly. Domain code
does not import Next.js, Socket.IO, Auth0, MongoDB, R2, or provider SDK types.
Web cookie and mobile bearer transports resolve one internal principal and call
the same application/domain services. Repository filters enforce the
server-authorized ownership/participation scope and resource version/state.

The approved shadcn/Base UI/RTL/pointer initialization is a G4 action governed
by the [design-system contract](../02-experience-brand/design-system.md); it was
not executed in G3.

## Provider integrations

The table records target provider selections for contract design; it is not evidence that credentials, commercial terms, production configuration, data-processing terms, sandbox validation, or activation are approved. Activation requires the applicable owner decision, security review, provider contract/runbook, and target-runtime evidence.

| Provider | Role |
|---|---|
| Auth0 | authentication identity proof |
| Authentica | phone verification |
| Resend | transactional application email |
| Microsoft 365 | human business mailbox/replies |
| Cloudmersive | upload security/governance |
| OTO | managed physical Shop quote/order/shipment/tracking target; runtime proof required before activation |
| SmartShip / Fastlo | historical or unapproved evidence only; no new mutation authority |
| NeoLeap / Al Rajhi | owner-approved managed Shop buyer and Services client payment; backend confirmation is authoritative; runtime proof required before activation |
| Zoom | calls/meetings |

## Explicit non-goals

Do **not** introduce as production architecture changes:

- Vercel as production runtime
- Ably as realtime truth
- serverless application runtime replacement
- Cloudflare Workers as application runtime
- duplicate backend for mobile marketplace truth
- a user wallet, stored value, escrow claim, browser-owned payment truth,
  automatic payout, or revival of ungoverned legacy peer-commerce routes

## Mobile boundary

Mobile clients consume versioned HTTP and Socket.IO contracts from this backend.
Mobile does not maintain separate moderation, upload, auth, subscription,
managed-commerce or supplemental external-artifact truth. It cannot turn a
browser return or participant-reported payment/delivery information into
authoritative platform state.

## Security posture

- Fail closed on JNBK-owned money, uploads, admin, private data, and any legacy peer payment/shipping route.
- Server-side authorization is mandatory; UI gating is never authorization.
- Private R2 objects require governed access paths.
- Managed Shop/Services payment truth comes from server confirmation, inquiry,
  webhook or reconciliation — never browser return alone.
- Supplemental external payment/delivery artifacts remain participant-authored
  and unverified; they cannot finalize managed checkout or engagement state.

## Deployment note

This documentation pass does not initialize source/packages, deploy, or mutate
VM, Docker, Cloudflare, DNS, R2, MongoDB, Auth0, Resend, or another provider.
See the [configuration contract](../06-engineering/configuration-v2.md),
[environment matrix](../09-operations/environment-matrix.md), and
[deployment runbook](../09-operations/deployment-runbook.md).
