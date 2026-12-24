---
title: "Unit Economics and Fee Policy"
status: "OWNER-APPROVED PROVISIONAL — 2026-08-04"
owner: "Product / Finance"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-04"
---

# Unit economics and fee policy

## Currency and money

- Currency: **SAR only**.
- Authoritative money representation: **integer halalas**.
- The SAR 10 domain lower bound is not proof that a SAR 10 managed transaction is economically approved.

## Platform fee engine

The fee engine supports **3–6% category bands**.

**Provisional modeling default: 5%.** Do not present 5% as permanently finalized until unit economics is owner-approved.

Shipping is **excluded** from the platform-fee base by default. Buyer shipping is a separate line item.

## Fee policy version

Every order and engagement snapshots `feePolicyVersion` at checkout. The policy must separately model:

- platform fee;
- payment-processing allocation;
- minimum fee;
- maximum fee;
- minimum managed-checkout total;
- category override;
- promotion subsidy;
- seller/provider-funded discount;
- refund and chargeback adjustment;
- tax-policy version.

## Conservative payment-gateway cost inputs (modeling)

Use higher values for cost modeling. Record conflicting lower commercial quotes as **unresolved commercial-schedule drift**.

| Instrument | Modeling input |
|---|---|
| Credit card | 2.50% + SAR 1 per transaction |
| Mada | 1%, capped at SAR 200 |
| Refund processing | SAR 1 where applicable |

## Fixed-cost registry

- Cloudflare subscription;
- Microsoft account;
- MongoDB Atlas Flex actual invoice;
- NeoLeap / Al Rajhi monthly merchant cost;
- Cloudmersive plan/overage;
- domain/backups/monitoring;
- homelab electricity, Internet allocation, UPS, hardware depreciation.

## Variable-cost registry

- card-network/acquirer fee by Mada/Visa/Mastercard;
- refund/void/capture/chargeback cost;
- OTO shipping and RTO exposure;
- Authentica/SMS usage;
- R2/Cloudmersive/Resend marginal cost;
- manual support, refund, and settlement operations;
- fraud and chargeback reserve;
- promotions/subsidies.

## Admin unit-economics dashboard (planned)

Track GMV, recognized revenue, pending liabilities, refunds, chargebacks, and settlements. Do not activate public fee percentages until the cost model proves margin.

## JNBK Verified Provider fee

SAR 20 verification fee after admin approval. Separate from platform transaction fee.

## VAT posture

No current VAT collection. Monitor rolling taxable supplies. Do not issue VAT tax invoices or display VAT amounts before registration.

See [Shop fees](../shop/fees-commercial-policy.md) and [Services fees](../services/fees-commercial-policy.md) for domain-specific application.
