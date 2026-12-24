import type { ServiceFulfillmentSnapshotV1 } from "./service-fulfillment-v1"
import type { RequirementsPaymentBindingV1 } from "@/lib/domain/services/requirements/handoff"

/** Internal future capture-path input. It is neither an engagement nor permission to activate one. */
export type ServiceEngagementActivationInputV1 = Readonly<{
  contractVersion: "service-engagement-activation-input-v1"
  checkout: Readonly<{
    sessionId: string
    documentSchemaVersion: 1 | 2
    snapshotSchemaVersion: 1 | 2 | 3
    snapshotHash: string
  }>
  clientUserId: string
  providerUserId: string
  providerProfileId: string
  serviceId: string
  commercialSource: ServiceFulfillmentSnapshotV1["commercialSource"]
  fulfillmentMode: ServiceFulfillmentSnapshotV1["mode"]
  fulfillment: ServiceFulfillmentSnapshotV1
  requirements: RequirementsPaymentBindingV1
  estimatedWorkDays: number
  estimateMeaning: "ESTIMATED_WORK_DURATION_NOT_START_DATE"
  requiredFutureChecks: readonly [
    "backend_confirmed_capture",
    "current_account_and_risk",
    "current_payment_policy",
    "transactional_activation_idempotency",
  ]
}>
