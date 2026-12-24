---
title: "Beneficiary and IBAN Policy"
status: "OWNER-APPROVED — 2026-08-04"
owner: "Product / Finance / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-25"
---

# Beneficiary and IBAN policy

## Seller/provider settlement beneficiary

Required before the first **fee-bearing** Listing or Service publication and
before manual settlement after `READY_TO_TRANSFER` eligibility.

An **ACTIVE** settlement beneficiary must exist before fee-bearing publication.
Beneficiary identity/version/readiness authority must exist before publication;
the full SettlementTask/ledger/payment execution system does not.

Controls:

- Saudi IBAN normalization;
- MOD-97 validation;
- bank-code detection;
- encrypted and versioned storage;
- HMAC fingerprint;
- masked DTO for client display;
- beneficiary name;
- verified phone;
- recent step-up authentication;
- rate limit;
- cooling period after change;
- security notification;
- immutable audit trail.

**Do not overwrite a verified beneficiary in place.** Create a superseding version with `SUPERSEDED` state on the prior record.

Beneficiary change requires strong fresh step-up, notification, bounded security
controls, versioned beneficiary truth, and no in-place historical overwrite.
Sensitive IBAN access stays protected.

IBAN entry declarations include:

- ownership/authorization declaration;
- accuracy confirmation;
- change notification acknowledgment;
- settlement/refund consequences.

See beneficiary verification states in [state machines](../../04-contracts/state-machines.md).

## Buyer/client refund beneficiary

- **Not required at checkout.**
- Preferred refund: original NeoLeap/Al Rajhi payment transaction.
- Refund IBAN collected only after `REFUND_DESTINATION_REQUIRED`.
- Requires authenticated claimant, IBAN validation, beneficiary name, accuracy declaration, immutable snapshot, transfer reference (when manual fallback), proof, reconciliation, and double-refund/chargeback guard. Exceptional cases may require `ADMIN_REVIEW_REQUIRED`.

## Security

- Finance/admin DTOs are distinct from owner DTOs and masked.
- Do not log full IBAN, secrets, or raw provider payloads.
- Step-up authentication required for beneficiary create/change.

## Public claims

Do not claim instant payout or automatic transfer. Settlement beneficiary registration does not guarantee transfer timing.

## SVC01A2 implementation status

Initial create `NONE -> VERIFIED` is implemented in uncommitted code with
`OWNER_ATTESTED_STRUCTURAL_V1` and `bankOwnershipVerified=false`. This is
owner-attested structural validation only, not bank ownership verification.
`A2_RUNTIME_ACTIVATION` remains `BLOCKED_PENDING_INDEX_VERIFY`; publication
readiness (A3) and beneficiary replacement/supersession/change (SVC01B) stay
deferred.
