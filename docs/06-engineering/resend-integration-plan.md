---
title: "Resend Integration Plan"
status: "G3 CONTRACT - PROVIDER DISABLED"
owner: "Engineering / Security / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Resend integration plan

## Locked boundary

`auth.jnbk.sa` is the single approved Resend sending domain for now. This is an
owner-provided inventory, not live DNS or provider proof. G3 sends no email and
changes no DNS, Resend, Auth0, or Microsoft 365 setting.

| Purpose | Allowed automated `From` |
|---|---|
| identity verification | `verify@auth.jnbk.sa` |
| security and risk | `security@auth.jnbk.sa` |
| account lifecycle | `accounts@auth.jnbk.sa` |
| product notification | `notifications@auth.jnbk.sa` |

All automated email uses `Reply-To: support@jnbk.sa`. Human correspondence
continues through Microsoft 365 addresses under `@jnbk.sa`. Resend is not a
human inbox and no automated template may impersonate an individual.

The previously contemplated split between an authentication domain and a
notification subdomain is not adopted in G3. A future sending-domain change
requires a new owner decision, DNS/security review, warmed-delivery plan, and
contract revision.

## Ownership and DNS proof

| Item | Owner | G3 evidence | Production gate |
|---|---|---|---|
| domain decision | owner | `auth.jnbk.sa` supplied | owner re-confirms |
| SPF | DNS/Operations | not inspected | provider and DNS evidence recorded |
| DKIM | DNS/Operations | not inspected | selector/signature evidence recorded |
| DMARC | Security/DNS | not inspected | alignment/reporting policy reviewed |
| Resend domain verification | Operations | not queried | provider screenshot/API evidence without secrets |
| Microsoft 365 reply mailbox | Operations | owner-supplied address | receipt/triage test |

The application never edits DNS. Operations owns DNS and provider-side domain
verification; Engineering owns application envelope/header enforcement.

## Adapter contract

Domain/application services call a provider-neutral `EmailDeliveryPort`.

```ts
type EmailPurpose =
  | "identity.verify"
  | "security.alert"
  | "account.lifecycle"
  | "notification.transactional"

type SendEmailCommand = {
  idempotencyKey: string
  purpose: EmailPurpose
  templateVersion: string
  recipientUserId: string
  locale: "ar" | "en"
  data: Readonly<Record<string, unknown>>
  requestId: string
}
```

The port resolves the current email through the authorized identity/profile
service, selects the fixed purpose mailbox, forces the approved Reply-To,
renders an allowlisted versioned template, and passes a provider request. A
caller cannot supply arbitrary headers, HTML, sender, recipient, template name,
or redirect URL.

## Template and link model

- Template identity is `{purpose, locale, semanticVersion}`; deployed template
  content is immutable and reviewable.
- Variables have explicit schemas and output encoding. Raw HTML, scripts,
  untrusted CSS, arbitrary URLs, and unbounded user text are rejected.
- Verification/reset/security links are generated server-side, single-purpose,
  short-lived, audience-bound, and never logged.
- Arabic and English templates have equivalent meaning, security warnings, and
  accessible text alternatives.
- Branding cannot obscure the sender, destination hostname, expiry, or security
  consequence.
- Message metadata stores only userId, purpose, template version, provider
  correlation ID, status, timestamps, and sanitized failure class.

## Idempotency, retries, and state

The unique logical key is `{purpose, subjectUserId, businessOperationId,
templateVersion}`. An `email_delivery_attempt` implementation record may be
modeled inside notifications/audit infrastructure; it must not duplicate-send
after an ambiguous provider timeout.

1. reserve the idempotency key atomically;
2. create a pending delivery record;
3. call Resend only when the provider is enabled and the request is still
   eligible;
4. store provider ID/status without response bodies or recipient PII;
5. retry only transient classes with bounded exponential backoff and jitter;
6. never retry suppression, invalid-recipient, policy, or permanent failures;
7. reconcile an ambiguous result before another send.

## Bounce, complaint, and suppression handling

- Webhook authenticity and replay protection are mandatory before accepting an
  event.
- Provider event IDs are unique/idempotent; out-of-order events cannot regress
  a terminal status.
- Hard bounce and complaint add a purpose-aware suppression. A security or
  account-recovery flow must show a privacy-safe recovery path rather than
  silently retrying.
- Suppression state is not a marketing preference and cannot be cleared by a
  normal UI mutation.
- Webhook payloads are minimized; raw bodies have tightly bounded diagnostic
  retention if retained at all.
- Operations alerts contain userId/pseudonym and failure class, not full address
  or message body.

## Limits and abuse controls

Apply combined limits by IP, userId, normalized destination hash, device/session,
purpose, and global provider budget. Verification and recovery sends require
generic responses, cooldowns, monotonic attempt counters, and enumeration-safe
errors. Resend is never the source of rate-limit truth.

Initial numeric limits are security-owned configuration recorded in the
[rate-limit policy](../07-security/rate-limit-abuse-policy.md); the application
must support separate windows for verification, recovery, resend, notification
fan-out, and provider-wide circuit breaking.

## Test and activation plan

1. unit-test sender/Reply-To enforcement, schema rendering, localization,
   redaction, idempotency, and failure classification with a fake adapter;
2. verify that disabled mode performs zero network calls;
3. use only `OWNER_TEST_EMAIL` from an ignored/approved test secret source for a
   bounded sandbox proof; never commit or log its value;
4. record SPF/DKIM/DMARC and Resend verification evidence without secrets;
5. exercise delivered, delayed, bounced, complained, suppressed, timeout,
   duplicate-webhook, and out-of-order-webhook cases;
6. security-review links, enumeration resistance, template injection, and
   header injection;
7. obtain owner approval before production enablement.

Rollback is `RESEND_ENABLED=false` plus queue pause. It must not require a schema
rewrite, DNS change, or loss of audit evidence.

