---
title: "Operational Address Privacy and Retention Requirements"
status: "L1_ADDRESS_REQUIREMENTS_APPROVED"
owner: "Legal / Privacy / Account / Security / Operations"
applies_to: "OperationalAddressV2"
canonical: true
last_reviewed: "2026-08-14"
---

# Operational address privacy and retention requirements

## Authority and scope

This record persists the approved L1-ADDRESS requirements used by
W1-ADDRESS1-B1B1. It is an engineering requirements record, not a final public
Privacy Notice and not legal advice. The durations below are
`PROVISIONAL_JNBK_OPERATIONAL_CONTROLS`; they must not be represented as Saudi
statutory retention periods.

The only approved purposes are `buyer_destination` and `seller_origin`. Public
seller-origin disclosure is prohibited. Address data does not grant seller,
provider, or commerce capability.

## Collection and disclosure

- The Save context must display the current contextual collection notice. A
  generic consent checkbox is not required by default.
- Saving an address must not create or imply marketing consent.
- A buyer destination may contain another person's contact details. JNBK records
  that the buyer saw the current notice and made the approved representation by
  saving; JNBK does not model this as privacy consent on the recipient's behalf.
- Buyer-destination evidence records the current buyer-representation version.
  Seller-origin evidence does not.
- Policy versions are server-selected and unknown versions fail closed. Each
  address records version identifiers, timestamps, safe request correlation,
  and source transport, not a copy of the full notice prose.
- Disclosure to OTO and the selected downstream carrier must occur before their
  production activation. B1B1 performs no provider call.

## Private-alpha capture boundary

The private-alpha authority is short-address capture. Manual full-address,
coordinate/map, location-suggestion, and browser/mobile geolocation capture are
deferred as operational shipping inputs. The persistence envelope can protect
those values when a later approved workflow supplies them; their presence does
not imply verification.

Production OTO activation remains gated on the approved DPA, subprocessor and
cross-border assessment, purpose-limited payload review, one-main-account Brand
topology, seller-phone policy, and downstream-carrier disclosure. SPL and Google
activation require their own approved provider boundaries.

## Versioned retention controls

Policy version `operational-address-retention-v1` applies:

- Active saved address: reconfirm 24 calendar months after the later of last
  successful purpose use or last owner edit. At that point it is ineligible for
  new commerce. If not reconfirmed, soft deletion is due after another 90 days.
- Deleted or superseded saved address: purge precise decryptable PII no later
  than 30 days after the transition; retain a minimal tombstone for 24 calendar
  months. The persisted lifecycle evidence records the exact transition time
  and a finite server-owned reason distinguishing owner deletion,
  replacement/supersession, retention expiry, account deletion, and migration
  or administrative policy transition. Active records contain neither this
  transition evidence nor destructive purge deadlines. An inactive record
  without transition evidence, both purge deadlines, or `isDefault: false`
  fails closed.
- Abandoned Checkout snapshot: seven days after Checkout expiry if no order or
  durable payment transaction exists.
- Paid order or fulfillment precise PII: provisionally 24 calendar months after
  the later terminal, support, refund, dispute, or fraud closure point.
- OTO resolution binding: usable only while the exact address version remains
  active/current, immediately unusable after edit/deletion/supersession, and
  precise binding data purged within 30 days.
- Sanitized OTO telemetry: 12 months after provider-operation closure.
- Shipment/tracking operational record: 24 months after terminal shipment
  state.
- Address and reveal audit events: 24 months.
- Production backups containing deleted address PII require explicit retention
  configuration; the private-alpha maximum is 35 days. This is an infrastructure
  activation gate, not an application-record timer.

Missing policy versions and missing or invalid timestamps fail closed. Calendar
months use calendar-aware arithmetic. Saved-address deletion never rewrites an
immutable paid-order record.

## Account deletion, holds, export, and reveal

Account deletion applies the address lifecycle and precise-PII purge controls
above while preserving independently required immutable paid-order records.
The final financial/statutory retention classification and public notice review
remain production gates.

A legal hold may suppress a destructive retention action but cannot make an
address selectable or commerce-ready. Future hold operations must be case-linked,
reason-coded, audited, review-bounded, and unavailable to end users. B1B1 defines
only the neutral `activeHold` evaluator input and no hold administration.

Owner export is limited to authenticated owner-private address values and safe
evidence facts. It excludes encryption metadata, ciphertext, fingerprints,
provider tokens/IDs, internal retention operations, and support/admin metadata.
Public Listing export must remain PII-free.

Full address or recipient reveal for support is a later purpose-scoped Admin
capability. It requires authorization, reason capture, audit, review boundaries,
and minimized display. B1B1 adds no support reveal or Admin operation.
