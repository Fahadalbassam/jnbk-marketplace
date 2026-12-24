---
title: "Canonical State Machine Index"
status: "MANAGED COMMERCE — SHOP + SERVICES"
owner: "Domain Architecture / API"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-25"
---

# State machine index

Payment, order, shipment, refund, and settlement state are separate machines. Do not conflate them.

## Cart

| State | Description |
|---|---|
| `active` | Owner may add, update quantity, remove items |
| `merged` | Superseded by checkout or explicit merge |
| `abandoned` | TTL or explicit abandon; read-only |
| `checked_out` | Linked to checkout session; cart frozen |

## Checkout session

| State | Description |
|---|---|
| `draft` | Building seller groups and snapshots |
| `address_pending` | Awaiting buyer destination confirmation |
| `quote_pending` | Awaiting OTO quote selection per fulfillment group |
| `payment_pending` | Payment attempt initiated |
| `completed` | Checkout committed to order |
| `expired` | Session TTL exceeded |
| `cancelled` | User or system cancelled before completion |

## Payment attempt

| State | Description |
|---|---|
| `created` | Attempt record created |
| `redirected` | User sent to provider UX |
| `pending` | Awaiting backend confirmation |
| `authorized` | Provider authorized (if applicable) |
| `captured` | Backend confirmed paid |
| `failed` | Provider or validation failure |
| `cancelled` | Cancelled before capture |
| `expired` | Attempt TTL exceeded |

Browser return and mobile deep link do not transition to `captured`.

## Order

| State | Description |
|---|---|
| `pending_payment` | Awaiting payment capture |
| `paid` | Backend-confirmed paid |
| `fulfillment_pending` | Awaiting shipment creation |
| `partially_shipped` | Some groups shipped |
| `shipped` | All groups shipped |
| `delivered` | Backend-confirmed delivery |
| `cancelled` | Cancelled per policy |
| `closed` | Terminal success |
| `refund_pending` | Refund case open |
| `refunded` | Refund case completed |

## Fulfillment group

| State | Description |
|---|---|
| `pending` | Awaiting seller origin and package data |
| `quote_ready` | OTO quote available |
| `quote_selected` | Buyer selected shipping option |
| `order_placed` | OTO provider order created |
| `label_ready` | AWB/label available |
| `handed_over` | Carrier possession |
| `in_transit` | Tracking active |
| `delivered` | Delivery confirmed |
| `failed` | Fulfillment failure |
| `cancelled` | Cancelled before ship |

## OTO provider order

| State | Description |
|---|---|
| `created` | Request accepted by adapter |
| `confirmed` | OTO confirmed |
| `processing` | In progress at OTO |
| `shipped` | Shipment created |
| `delivered` | Delivery event received |
| `cancelled` | Cancelled |
| `failed` | Terminal failure |

## Shipment

| State | Description |
|---|---|
| `pending` | Awaiting creation |
| `created` | Shipment record exists |
| `label_issued` | AWB/label available |
| `picked_up` | Carrier scan |
| `in_transit` | Tracking updates |
| `out_for_delivery` | Last mile |
| `delivered` | Delivered |
| `exception` | Delivery exception |
| `returned` | Return to sender |
| `cancelled` | Cancelled |

## Refund case

Ordinary policy-eligible refunds reach `ready_to_execute` without mandatory
approval (`OD-037`). `approval_pending` / `approved` are **exceptional** paths
only.

| State | Description |
|---|---|
| `draft` | Case opened |
| `calculation_pending` | Eligible amount computation |
| `ready_to_execute` | Policy-eligible; operator may trigger provider refund |
| `admin_review_required` | Exceptional/disputed case requiring human review |
| `approval_pending` | Exceptional path — awaiting approver |
| `approved` | Exceptional path — approved for execution |
| `provider_processing` | Provider reports `PROCESSING` — **not** terminal success |
| `execution_pending` | Manual/provider execution in progress |
| `executed` | Execution reference recorded |
| `reconciled` | Reconciliation complete — terminal success |
| `rejected` | Rejected with reason |
| `cancelled` | Cancelled |

## Settlement case

Ordinary deterministic settlement reaches `ready_to_transfer` without mandatory
approval (`OD-035`, `OD-036`). `approval_pending` / `approved` are **exceptional**
paths only.

| State | Description |
|---|---|
| `draft` | Case opened |
| `calculation_pending` | Eligible orders computed |
| `ready_to_transfer` | Backend-determined eligible; operator may record transfer |
| `admin_review_required` | Exceptional case requiring human review |
| `approval_pending` | Exceptional path — awaiting approver |
| `approved` | Exceptional path — approved for transfer |
| `execution_pending` | Manual transfer in progress |
| `executed` | Transfer reference recorded |
| `reconciled` | Reconciliation complete |
| `rejected` | Rejected |
| `cancelled` | Cancelled |

## Beneficiary verification

| State | Description |
|---|---|
| `PENDING_VERIFICATION` | Submitted, not verified |
| `VERIFIED` | Verified beneficiary active |
| `REJECTED` | Rejected |
| `SUSPENDED` | Suspended |
| `SUPERSEDED` | Replaced by newer version |

## Address revision

| State | Description |
|---|---|
| `active` | Current version |
| `superseded` | Replaced by newer revision |
| `soft_deleted` | Owner deleted; retained for audit |

## Account / onboarding / readiness

| State | Description |
|---|---|
| `not_started` | Account created; onboarding incomplete |
| `in_progress` | Onboarding steps in progress |
| `enabled` | Account active for permitted actions |
| `restricted` | Limited by policy or moderation |
| `suspended` | Suspended |
| `tombstoned` | Identity link tombstoned; deny |

Phone verification and seller readiness are separate readiness dimensions bound to account/security version where applicable.

## Service engagement (managed)

| State | Description |
|---|---|
| `pending_payment` | Awaiting payment capture |
| `active` | Backend-confirmed captured; work in progress |
| `delivery_submitted` | Provider immutable delivery event recorded |
| `revision_requested` | Client requested allowed revision within window |
| `accepted` | Client accepted or auto-accepted |
| `disputed` | Dispute open; settlement frozen |
| `cancelled` | Cancelled per policy |
| `closed` | Terminal success |
| `refund_pending` | Refund case open |
| `refunded` | Refund case completed |

Client response window: 72 hours from delivery submission; reminder at 24 hours before auto-accept.

## Provider delivery event

Immutable once submitted. Includes engagement snapshot, governed files, hashes, revision number, timestamps, and audit trail. Revisions create new delivery events per policy.

## Pending liability (seller/provider proceeds)

| State | Description |
|---|---|
| `pending` | Captured; not yet eligible |
| `ready_to_transfer` | Eligibility rules and holds satisfied; operator may record transfer |
| `settlement_pending` | Settlement case executing |
| `settled` | Transfer reference recorded and reconciled |
| `held` | Dispute/refund/chargeback/fraud/admin hold |
| `adjusted` | Compensating adjustment recorded |

## Services external engagement (historical / phased)

External engagement communication states in [inquiries, briefs, proposals](../03-features/services/inquiries-briefs-proposals.md) do not share payment state with managed engagement machines. Superseded as primary funding path for initial managed release.

## P5D implemented custom-offer boundary

The finite managed offer machine is draft → sent → withdrawn/declined/accepted,
with server-derived expiry and immutable replacement revisions. A new private
revision leaves the predecessor actionable until replacement send; accepted
and superseded revisions cannot be revised. Acceptance creates one unpaid
checkout `draft`, which can become effectively expired or terminal cancelled.
It never activates a ServiceEngagement or reopens an accepted offer. The exact
transition/uniqueness/replay rules are in [managed offers](managed-service-offers.md).
Other payment/delivery machines above remain separate implementation scope.
