import type {
  FulfillmentReadiness,
  ServiceFulfillmentMode,
} from "@/lib/contracts/services/service-fulfillment-v1"

const en = {
  label: "Delivery method",
  unspecified: "Delivery method not specified",
  draft:
    "You can save this delivery method while checkout remains unavailable.",
  modes: {
    DIGITAL: "Digital delivery",
    REMOTE_SESSION: "Remote session",
    ONSITE: "On-site service",
    PHYSICAL_SHIPMENT: "Physical delivery",
    HYBRID: "Hybrid service",
  },
  descriptions: {
    DIGITAL: "The service is delivered digitally.",
    REMOTE_SESSION:
      "This service requires a live remote session. Checkout is unavailable until session scheduling is supported.",
    ONSITE:
      "This service involves work at a physical location. Checkout is unavailable until scheduling and private location sharing are supported.",
    PHYSICAL_SHIPMENT:
      "This service requires physical delivery. Checkout is unavailable until delivery details and shipping are supported.",
    HYBRID:
      "This service combines nonphysical work and physical delivery. Checkout is unavailable until both parts are supported.",
  },
  statuses: {
    READY: "Delivery method is supported.",
    SOURCE_MODE_UNSUPPORTED:
      "The delivery method needs to be confirmed before checkout.",
    POLICY_UNAVAILABLE: "Checkout is currently unavailable.",
    SOURCE_STALE:
      "This selection is no longer available. Review the current service details.",
    PROVIDER_UNAVAILABLE:
      "This provider is currently unavailable for checkout.",
  },
}
const ar: typeof en = {
  label: "طريقة تقديم الخدمة",
  unspecified: "طريقة تقديم الخدمة غير محددة",
  draft:
    "يمكنك حفظ طريقة تقديم الخدمة هذه، مع بقاء إتمام الطلب غير متاح حالياً.",
  modes: {
    DIGITAL: "تسليم رقمي",
    REMOTE_SESSION: "جلسة عن بُعد",
    ONSITE: "خدمة في الموقع",
    PHYSICAL_SHIPMENT: "توصيل مادي",
    HYBRID: "خدمة هجينة",
  },
  descriptions: {
    DIGITAL: "تُقدَّم الخدمة رقمياً.",
    REMOTE_SESSION:
      "تتطلب هذه الخدمة جلسة مباشرة عن بُعد. إتمام الطلب غير متاح حتى تتوفر جدولة الجلسات.",
    ONSITE:
      "تتضمن هذه الخدمة عملاً في موقع فعلي. إتمام الطلب غير متاح حتى تتوفر الجدولة ومشاركة الموقع بشكل خاص.",
    PHYSICAL_SHIPMENT:
      "تتطلب هذه الخدمة توصيلاً مادياً. إتمام الطلب غير متاح حتى تتوفر تفاصيل التوصيل والشحن.",
    HYBRID:
      "تجمع هذه الخدمة بين عمل غير مادي وتوصيل مادي. إتمام الطلب غير متاح حتى تتوفر متطلبات الجزأين.",
  },
  statuses: {
    READY: "طريقة تقديم الخدمة مدعومة.",
    SOURCE_MODE_UNSUPPORTED: "يجب تأكيد طريقة تقديم الخدمة قبل إتمام الطلب.",
    POLICY_UNAVAILABLE: "إتمام الطلب غير متاح حالياً.",
    SOURCE_STALE: "هذا الاختيار لم يعد متاحاً. راجع تفاصيل الخدمة الحالية.",
    PROVIDER_UNAVAILABLE: "مقدم الخدمة غير متاح حالياً لإتمام الطلب.",
  },
}
export function getServiceFulfillmentCopy(locale: string) {
  return locale === "ar" ? ar : en
}
export function fulfillmentStatusText(
  mode: ServiceFulfillmentMode | null,
  readiness: FulfillmentReadiness | undefined,
  locale: string
) {
  const copy = getServiceFulfillmentCopy(locale)
  if (readiness && readiness in copy.statuses)
    return copy.statuses[readiness as keyof typeof copy.statuses]
  return mode ? copy.descriptions[mode] : copy.unspecified
}
