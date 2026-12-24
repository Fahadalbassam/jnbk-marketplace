import type { Locale } from "./locales"
const en = {
  select: "Choose your service",
  fixed: "Fixed service",
  packages: "Choose one package",
  extras: "Optional extras",
  review: "Review unpaid checkout",
  signIn: "Sign in to review checkout",
  subtotal: "Subtotal",
  days: "Estimated work days",
  additionalDays: "Additional work days",
  revisions: "Revisions",
  notIncluded: "Not included",
  included: "Included",
  requirements: "Information needed later",
  required: "Required",
  optional: "Optional",
  definitionsOnly:
    "Requirements are shown for planning. Answers are requested in a later step.",
  payment:
    "Payment is unavailable. This checkout does not start work or reserve a start date.",
  unavailable:
    "Checkout is currently unavailable for this selection. You can still contact the provider when messaging is available.",
  self: "You cannot purchase your own service.",
  loading: "Reviewing selection…",
  retry: "Retry the same request",
  refresh: "Review current publication",
  uncertain:
    "The result could not be confirmed. Retry this same request to recover your checkout.",
  stale:
    "This publication changed. Review the current packages and extras before continuing.",
  error:
    "This selection could not be confirmed. Review your choices and try again.",
  labelUnavailable: "Published detail unavailable",
  optionUnavailable: "Option description unavailable",
  checkout: "Unpaid checkout",
  back: "Back to service selection",
  newSelection: "Start a new selection",
  source: "Published service",
  selectionFrozen:
    "These selected terms are saved for this checkout. A new selection creates a separate checkout.",
  readError: "This checkout could not be loaded. Refresh to try again.",
  cancelNotice:
    "This cancels only this unpaid checkout. No payment was collected and no refund is created.",
} as const
const ar: { [K in keyof typeof en]: string } = {
  select: "اختر خدمتك",
  fixed: "خدمة بسعر ثابت",
  packages: "اختر باقة واحدة",
  extras: "إضافات اختيارية",
  review: "مراجعة الطلب غير المدفوع",
  signIn: "سجّل الدخول لمراجعة الطلب",
  subtotal: "المجموع الفرعي",
  days: "أيام العمل التقديرية",
  additionalDays: "أيام عمل إضافية",
  revisions: "التعديلات",
  notIncluded: "غير مشمول",
  included: "مشمول",
  requirements: "المعلومات المطلوبة لاحقًا",
  required: "مطلوب",
  optional: "اختياري",
  definitionsOnly: "تُعرض المتطلبات للتخطيط فقط. تُطلب الإجابات في خطوة لاحقة.",
  payment: "الدفع غير متاح. هذا الطلب لا يبدأ العمل ولا يحجز موعدًا للبدء.",
  unavailable:
    "الطلب غير متاح حاليًا لهذا الاختيار. يمكنك التواصل مع مقدم الخدمة إذا كانت المراسلة متاحة.",
  self: "لا يمكنك شراء خدمتك الخاصة.",
  loading: "جارٍ مراجعة الاختيار…",
  retry: "إعادة المحاولة بنفس الطلب",
  refresh: "مراجعة النشر الحالي",
  uncertain: "تعذّر تأكيد النتيجة. أعد المحاولة بنفس الطلب لاستعادة طلبك.",
  stale: "تغيّر نشر الخدمة. راجع الباقات والإضافات الحالية قبل المتابعة.",
  error: "تعذّر تأكيد هذا الاختيار. راجع اختياراتك وحاول مجددًا.",
  labelUnavailable: "تفاصيل النشر غير متاحة",
  optionUnavailable: "وصف الخيار غير متاح",
  checkout: "طلب غير مدفوع",
  back: "العودة لاختيار الخدمة",
  newSelection: "بدء اختيار جديد",
  source: "خدمة منشورة",
  selectionFrozen:
    "حُفظت هذه الشروط لهذا الطلب. ينشئ الاختيار الجديد طلبًا منفصلًا.",
  readError: "تعذّر تحميل هذا الطلب. حدّث الصفحة لإعادة المحاولة.",
  cancelNotice:
    "يلغي هذا الإجراء هذا الطلب غير المدفوع فقط. لم يُحصّل أي مبلغ ولا ينشئ الإلغاء استردادًا ماليًا.",
}
export function getServiceCheckoutCopy(locale: Locale) {
  return locale === "ar" ? ar : en
}
