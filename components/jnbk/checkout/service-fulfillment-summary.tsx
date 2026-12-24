import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import {
  getServiceFulfillmentCopy,
  fulfillmentStatusText,
} from "@/lib/i18n/service-fulfillment"
import type {
  FulfillmentReadiness,
  ServiceFulfillmentMode,
} from "@/lib/contracts/services/service-fulfillment-v1"

export function ServiceFulfillmentSummary({
  mode,
  readiness,
  locale,
}: {
  mode: ServiceFulfillmentMode | null
  readiness?: FulfillmentReadiness
  locale: string
}) {
  const copy = getServiceFulfillmentCopy(locale)
  return (
    <Alert role="status" data-service-fulfillment>
      <AlertTitle>
        {copy.label}: {mode ? copy.modes[mode] : copy.unspecified}
      </AlertTitle>
      <AlertDescription>
        {fulfillmentStatusText(mode, readiness, locale)}
      </AlertDescription>
    </Alert>
  )
}
