# Wallboard V2 — Payments & Fulfillment Aggregates (Deferred)

V1 exposes aggregate user, marketplace, managed-commerce, and system metrics only.

Future V2 sections may add aggregate-only payment and fulfillment counters sourced
from JNBK-owned durable reconciliation state. They must never call NeoLeap/Al Rajhi,
OTO, or other provider APIs from the wallboard path or laptop client.

## Planned payment aggregates (aggregate-only)

- Successful captures
- Failed attempts
- Pending reconciliation
- Refund cases
- Settlement holds
- Aggregate SAR volume

## Planned fulfillment aggregates (aggregate-only)

- Paid / unshipped
- Provider order pending
- AWB pending
- Carrier custody / in-transit
- Delivered
- Failed / delayed
- SLA exceptions

## Never expose

PAN/card data, payment secrets, raw provider payloads, IBANs, addresses, phone
numbers, private emails, tracking IDs, payment attempt identifiers, or full order IDs.
