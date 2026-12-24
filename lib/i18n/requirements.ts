export const REQUIREMENTS_COPY_VERSION = "p5f-collection-notice-v1"
export const REQUIREMENTS_DECLARATION_VERSION = "p5f-submission-declaration-v1"
export const REQUIREMENTS_LEGAL_COPY_V1 = {
  en: {
    notice:
      "Your Service requirements are private. JNBK stores the information you provide to prepare this managed Service purchase and, if payment is confirmed, to make the submitted requirements available to the selected Provider for that engagement. Share only information needed for the work. Do not enter passwords, one-time codes, private keys, payment-card details, or bank-login credentials. Files are governed and may be scanned. If you provide another person's information or material, make sure you are permitted to provide it. See the Privacy Notice.",
    action: "Submit requirements",
    effect:
      "Submitting freezes this version of your requirements for this Checkout. Later changes must be recorded as amendments or a new requirements version. Submitting does not confirm payment or start the Service.",
    declaration:
      "By submitting these requirements, you confirm that you have the right or permission to provide any files, information, and other material included for this Service, and that the information is accurate to the best of your knowledge.",
  },
  ar: {
    notice:
      "متطلبات خدمتك خاصة. تحفظ JNBK المعلومات التي تقدمها لإعداد شراء هذه الخدمة المُدارة، وإذا تم تأكيد الدفع فستُتاح المتطلبات التي أرسلتها لمقدم الخدمة المختار لتنفيذ ذلك الارتباط. شارك فقط المعلومات اللازمة للعمل. لا تُدخل كلمات المرور أو رموز التحقق لمرة واحدة أو المفاتيح الخاصة أو بيانات بطاقات الدفع أو بيانات الدخول البنكي. تخضع الملفات للحوكمة وقد تُفحص. وإذا قدمت معلومات أو مواد تخص شخصاً آخر، فتأكد من أن لديك صلاحية تقديمها. راجع إشعار الخصوصية.",
    action: "إرسال المتطلبات",
    effect:
      "يؤدي الإرسال إلى تثبيت هذه النسخة من متطلباتك لهذا الطلب. ويجب تسجيل أي تغيير لاحق كتعديل أو نسخة جديدة من المتطلبات. ولا يؤدي الإرسال إلى تأكيد الدفع أو بدء الخدمة.",
    declaration:
      "بإرسال هذه المتطلبات، فإنك تؤكد أن لديك الحق أو الإذن بتقديم أي ملفات أو معلومات أو مواد أخرى مرفقة لهذه الخدمة، وأن المعلومات صحيحة حسب علمك.",
  },
} as const

export const REQUIREMENTS_LEGAL_COPY = REQUIREMENTS_LEGAL_COPY_V1

export const REQUIREMENTS_UI_COPY = {
  en: {
    minimum: "Minimum characters",
    fieldInvalid: "Check this answer against the limits shown.",
    invalidPending:
      "The pending action cannot be recovered from this browser. Review the saved version before making another change.",
    discardPending: "Discard invalid recovery data and review",
    title: "Service requirements",
    intro: "Prepare the details for your Service purchase.",
    private: "Private to you",
    fields: "Details for the work",
    start: "Start requirements",
    save: "Save draft",
    saved: "Draft saved",
    unsaved: "You have unsaved changes. Save your draft before submitting.",
    loading: "Loading requirements",
    saving: "Saving requirements",
    back: "Back to checkout",
    required: "Required",
    optional: "Optional",
    yes: "Yes",
    no: "No",
    clear: "Clear answer",
    retry: "Retry exact action",
    refresh: "Refresh",
    submit: "Submit requirements",
    amend: "Amend requirements",
    withdraw: "Withdraw submission",
    withdrawTitle: "Withdraw this submission?",
    withdrawDescription:
      "The saved version remains private evidence. Required requirements will need a new submitted version before payment can begin.",
    cancel: "Keep submission",
    revision: "Submitted version",
    draft: "Private draft",
    amendment: "Amendment in progress",
    withdrawn: "Submission withdrawn",
    notStarted: "Requirements not started",
    notRequired: "No required requirements",
    notRequiredHelp:
      "You do not need to submit requirements for this checkout. Optional details are your choice.",
    ready: "Requirements submitted",
    readyHelp:
      "This version is private. Submission does not confirm payment or start the Service.",
    sharing:
      "The selected Provider can receive the exact submitted version only after payment is confirmed and an authorized Service engagement is active.",
    fileUnavailable: "File attachments are currently unavailable.",
    fileRequired:
      "This required file prevents requirements readiness until governed attachments are available.",
    fileOptional: "This optional file does not block your other requirements.",
    requiredError: "Complete this required field.",
    incomplete: "Complete the required fields before submitting.",
    policy:
      "Requirements collection is currently unavailable for this checkout.",
    prohibited:
      "This checkout includes a requirement that cannot be collected. Do not provide credentials or secrets.",
    secret:
      "Remove passwords, codes, tokens, payment-card credentials or other secrets before saving.",
    checkoutUnavailable:
      "This checkout is expired or cancelled. Requirements cannot be changed.",
    locked: "Requirements are locked while payment is unresolved or captured.",
    changed:
      "The saved version changed. Refresh and review it before trying again.",
    copyChanged:
      "The collection notice has changed. Refresh and review it before submitting.",
    error:
      "This action is unavailable. Review your entries or refresh and try again.",
    uncertain:
      "The result is not yet confirmed. Retry the exact action to recover its saved result.",
    storage:
      "This browser cannot keep the pending action safely. Enable session storage before saving.",
    noAnswer: "No answer provided",
    length: "Maximum characters",
    items: "Maximum entries",
    range: "Allowed range",
  },
  ar: {
    minimum: "الحد الأدنى للأحرف",
    fieldInvalid: "راجع هذه الإجابة وفق الحدود الموضحة.",
    invalidPending:
      "تعذّر استعادة الإجراء المعلق من هذا المتصفح. راجع النسخة المحفوظة قبل إجراء تغيير آخر.",
    discardPending: "تجاهل بيانات الاستعادة غير الصالحة والمراجعة",
    title: "متطلبات الخدمة",
    intro: "جهّز التفاصيل اللازمة لشراء خدمتك.",
    private: "خاصة بك",
    fields: "تفاصيل العمل",
    start: "بدء المتطلبات",
    save: "حفظ المسودة",
    saved: "تم حفظ المسودة",
    unsaved: "لديك تغييرات غير محفوظة. احفظ المسودة قبل الإرسال.",
    loading: "جارٍ تحميل المتطلبات",
    saving: "جارٍ حفظ المتطلبات",
    back: "العودة إلى الطلب",
    required: "مطلوب",
    optional: "اختياري",
    yes: "نعم",
    no: "لا",
    clear: "مسح الإجابة",
    retry: "إعادة محاولة الإجراء نفسه",
    refresh: "تحديث",
    submit: "إرسال المتطلبات",
    amend: "تعديل المتطلبات",
    withdraw: "سحب الإرسال",
    withdrawTitle: "هل تريد سحب هذا الإرسال؟",
    withdrawDescription:
      "تبقى النسخة المحفوظة دليلاً خاصاً. وستحتاج المتطلبات الإلزامية إلى نسخة جديدة مرسلة قبل بدء الدفع.",
    cancel: "الإبقاء على الإرسال",
    revision: "النسخة المرسلة",
    draft: "مسودة خاصة",
    amendment: "التعديل قيد الإعداد",
    withdrawn: "تم سحب الإرسال",
    notStarted: "لم تبدأ المتطلبات بعد",
    notRequired: "لا توجد متطلبات إلزامية",
    notRequiredHelp:
      "لا يلزم إرسال المتطلبات لهذا الطلب. ويمكنك تقديم التفاصيل الاختيارية إذا رغبت.",
    ready: "تم إرسال المتطلبات",
    readyHelp: "هذه النسخة خاصة. ولا يؤكد الإرسال الدفع ولا يبدأ الخدمة.",
    sharing:
      "لا يمكن إتاحة النسخة المرسلة المحددة لمقدم الخدمة المختار إلا بعد تأكيد الدفع وتفعيل ارتباط خدمة مصرح به.",
    fileUnavailable: "مرفقات الملفات غير متاحة حالياً.",
    fileRequired:
      "يمنع هذا الملف الإلزامي جاهزية المتطلبات حتى تتاح المرفقات الخاضعة للحوكمة.",
    fileOptional: "لا يمنع هذا الملف الاختياري إكمال متطلباتك الأخرى.",
    requiredError: "أكمل هذا الحقل المطلوب.",
    incomplete: "أكمل الحقول المطلوبة قبل الإرسال.",
    policy: "جمع المتطلبات غير متاح حالياً لهذا الطلب.",
    prohibited:
      "يتضمن هذا الطلب متطلباً لا يمكن جمعه. لا تقدم بيانات الدخول أو الأسرار.",
    secret:
      "أزل كلمات المرور والرموز ومفاتيح الدخول وبيانات بطاقات الدفع وغيرها من الأسرار قبل الحفظ.",
    checkoutUnavailable:
      "انتهت صلاحية هذا الطلب أو تم إلغاؤه. لا يمكن تغيير المتطلبات.",
    locked: "المتطلبات مقفلة أثناء عدم حسم الدفع أو بعد تحصيله.",
    changed: "تغيّرت النسخة المحفوظة. حدّثها وراجعها قبل المحاولة مجدداً.",
    copyChanged: "تغيّر إشعار جمع المعلومات. حدّث الصفحة وراجعه قبل الإرسال.",
    error: "هذا الإجراء غير متاح. راجع البيانات أو حدّث الصفحة وحاول مجدداً.",
    uncertain:
      "لم تتأكد النتيجة بعد. أعد محاولة الإجراء نفسه لاستعادة نتيجته المحفوظة.",
    storage:
      "لا يستطيع هذا المتصفح حفظ الإجراء المعلق بأمان. فعّل تخزين الجلسة قبل الحفظ.",
    noAnswer: "لم تُقدم إجابة",
    length: "الحد الأقصى للأحرف",
    items: "الحد الأقصى للعناصر",
    range: "النطاق المسموح",
  },
} as const
export function requirementsErrorCopy(code: string, locale: "en" | "ar") {
  const c = REQUIREMENTS_UI_COPY[locale]
  if (code === "POLICY_UNAVAILABLE" || code === "FEATURE_UNAVAILABLE")
    return c.policy
  if (code === "PROHIBITED_REQUIREMENT") return c.prohibited
  if (code === "PROHIBITED_CONTENT") return c.secret
  if (code === "CHECKOUT_UNAVAILABLE") return c.checkoutUnavailable
  if (code === "PAYMENT_STATE_LOCKED") return c.locked
  if (code === "COPY_CHANGED") return c.copyChanged
  if (code === "ATTACHMENT_PURPOSE_UNAVAILABLE") return c.fileUnavailable
  if (code === "VERSION_CONFLICT" || code === "IDEMPOTENCY_CONFLICT")
    return c.changed
  if (code === "WRITE_OUTCOME_UNCERTAIN") return c.uncertain
  return c.error
}
