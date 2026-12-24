import type {
  ListingCardData,
  ServiceCardData,
} from "@/components/jnbk/marketplace/card-contracts"
import {
  listingFixtures,
  serviceFixtures,
} from "@/features/discovery-preview/fixtures"
import type { Locale } from "@/lib/i18n/locales"

export type MarketplaceDetailRow = {
  label: string
  value: string
}

export type ListingDetailData = ListingCardData & {
  description: string
  sellerName: string
  itemDetails: readonly MarketplaceDetailRow[]
}

export type ServiceDetailData = ServiceCardData & {
  description: string
  deliveryReference: string
  revisionsReference: string
  scope: readonly string[]
}

type PreviewEnvironment = "development" | "production" | "test"

const listingDetailExtras: Record<
  Locale,
  Record<
    string,
    Pick<ListingDetailData, "description" | "sellerName" | "itemDetails">
  >
> = {
  en: {
    "preview-listing-brass-coffee-set": {
      description:
        "A traditional brass coffee serving set presented as a local listing reference. Ask the seller directly about its age, care, and current condition.",
      sellerName: "Qahwa Heritage Shop",
      itemDetails: [
        { label: "Material", value: "Brass" },
        { label: "Set", value: "Coffee pot and serving pieces" },
        { label: "Condition", value: "Pre-owned" },
      ],
    },
    "preview-listing-desk-organizer": {
      description:
        "A handmade wooden organizer for keeping stationery and small desk tools together. Dimensions and finish should be confirmed directly with the seller.",
      sellerName: "Cedar Craft Workshop",
      itemDetails: [
        { label: "Material", value: "Wood" },
        { label: "Use", value: "Desk organization" },
        { label: "Condition", value: "Handmade, new" },
      ],
    },
    "preview-listing-camping-lantern": {
      description:
        "A rechargeable lantern intended for camps and outdoor use. Battery runtime and included accessories should be confirmed directly with the seller.",
      sellerName: "Trail Light Supply",
      itemDetails: [
        { label: "Power", value: "Rechargeable battery" },
        { label: "Use", value: "Camping and outdoors" },
        { label: "Condition", value: "Pre-owned" },
      ],
    },
    "preview-listing-ceramic-incense-holder": {
      description:
        "A hand-glazed ceramic incense holder presented as a local craft reference. Dimensions, finish variations, and care should be confirmed directly with the seller.",
      sellerName: "Local ceramics studio",
      itemDetails: [
        { label: "Material", value: "Ceramic" },
        { label: "Finish", value: "Hand-glazed" },
        { label: "Condition", value: "Handmade, new" },
      ],
    },
    "preview-listing-picnic-basket": {
      description:
        "A woven basket intended for picnics and light day trips. Capacity, lining, and included accessories should be confirmed directly with the seller.",
      sellerName: "Outdoor supplies seller",
      itemDetails: [
        { label: "Material", value: "Woven fiber" },
        { label: "Use", value: "Picnics and day trips" },
        { label: "Condition", value: "New" },
      ],
    },
  },
  ar: {
    "preview-listing-brass-coffee-set": {
      description:
        "طقم تقليدي لتقديم القهوة من النحاس، معروض كمرجع لإعلان محلي. يُرجى سؤال البائع مباشرةً عن عمره وطريقة العناية به وحالته الحالية.",
      sellerName: "متجر تراث القهوة",
      itemDetails: [
        { label: "الخامة", value: "نحاس" },
        { label: "المحتويات", value: "دلة وقطع تقديم" },
        { label: "الحالة", value: "مستعمل" },
      ],
    },
    "preview-listing-desk-organizer": {
      description:
        "منظّم خشبي مصنوع يدويًا لحفظ القرطاسية وأدوات المكتب الصغيرة. يجب تأكيد المقاسات والتشطيب مباشرةً مع البائع.",
      sellerName: "ورشة حرفة الأرز",
      itemDetails: [
        { label: "الخامة", value: "خشب" },
        { label: "الاستخدام", value: "تنظيم المكتب" },
        { label: "الحالة", value: "جديد ومصنوع يدويًا" },
      ],
    },
    "preview-listing-camping-lantern": {
      description:
        "مصباح قابل للشحن مخصص للتخييم والاستخدام الخارجي. يجب تأكيد مدة البطارية والملحقات المشمولة مباشرةً مع البائع.",
      sellerName: "متجر ضوء الرحلات",
      itemDetails: [
        { label: "الطاقة", value: "بطارية قابلة للشحن" },
        { label: "الاستخدام", value: "التخييم والرحلات" },
        { label: "الحالة", value: "مستعمل" },
      ],
    },
    "preview-listing-ceramic-incense-holder": {
      description:
        "مبخرة خزفية مزججة يدوياً معروضة كمرجع لحرفة محلية. يجب تأكيد المقاسات واختلافات التشطيب وطريقة العناية مباشرةً مع البائع.",
      sellerName: "استوديو خزف محلي",
      itemDetails: [
        { label: "الخامة", value: "خزف" },
        { label: "التشطيب", value: "تزجيج يدوي" },
        { label: "الحالة", value: "جديد ومصنوع يدوياً" },
      ],
    },
    "preview-listing-picnic-basket": {
      description:
        "سلة منسوجة مخصصة للنزهات والرحلات اليومية الخفيفة. يجب تأكيد السعة والبطانة والملحقات المشمولة مباشرةً مع البائع.",
      sellerName: "بائع مستلزمات رحلات",
      itemDetails: [
        { label: "الخامة", value: "ألياف منسوجة" },
        { label: "الاستخدام", value: "النزهات والرحلات اليومية" },
        { label: "الحالة", value: "جديد" },
      ],
    },
  },
}

const serviceDetailExtras: Record<
  Locale,
  Record<
    string,
    Pick<
      ServiceDetailData,
      "description" | "deliveryReference" | "revisionsReference" | "scope"
    >
  >
> = {
  en: {
    "preview-service-product-photography": {
      description:
        "A product photography reference for small shops that need a concise set of clean catalog images. Final scope and files are agreed directly with the provider.",
      deliveryReference: "Typical reference: 4 days",
      revisionsReference: "Reference: 1 revision",
      scope: [
        "Planning for a small product set",
        "Clean product photographs",
        "Basic color and exposure correction",
      ],
    },
    "preview-service-arabic-copy": {
      description:
        "Arabic product-description writing for concise marketplace or catalog copy. Tone, word count, and final deliverables are agreed directly with the provider.",
      deliveryReference: "Typical reference: 3 days",
      revisionsReference: "Reference: 2 revisions",
      scope: [
        "Arabic product copy",
        "A consistent tone across the selected items",
        "One consolidated delivery document",
      ],
    },
    "preview-service-home-maintenance": {
      description:
        "A remote consultation reference for discussing a home-maintenance concern and possible next steps. It does not replace an on-site technical inspection.",
      deliveryReference: "Scheduling arranged directly",
      revisionsReference: "Follow-up by direct agreement",
      scope: [
        "Initial discussion of the reported issue",
        "Questions to narrow the likely cause",
        "A practical next-step summary",
      ],
    },
    "preview-service-brand-starter": {
      description:
        "A starter brand-identity reference for small projects that need a concise visual direction. Final files, usage rights, and scope are agreed directly with the provider.",
      deliveryReference: "Typical reference: 7 days",
      revisionsReference: "Reference: 2 revisions",
      scope: [
        "Initial logo direction",
        "Starter color and typography palette",
        "Concise usage reference",
      ],
    },
    "preview-service-cv-review": {
      description:
        "A remote review reference for improving the structure and clarity of a CV. Career outcomes depend on many factors, and the final scope is agreed directly with the provider.",
      deliveryReference: "Typical reference: 2 days",
      revisionsReference: "Reference: 1 follow-up",
      scope: [
        "Structure and readability review",
        "Wording and emphasis feedback",
        "One annotated review file",
      ],
    },
  },
  ar: {
    "preview-service-product-photography": {
      description:
        "مرجع لخدمة تصوير منتجات للمتاجر الصغيرة التي تحتاج إلى مجموعة مختصرة من صور الكتالوج الواضحة. يتم الاتفاق على النطاق والملفات النهائية مباشرةً مع مقدم الخدمة.",
      deliveryReference: "مرجع تقريبي: ٤ أيام",
      revisionsReference: "مرجع: تعديل واحد",
      scope: [
        "تخطيط لمجموعة صغيرة من المنتجات",
        "صور منتجات واضحة",
        "تصحيح أساسي للألوان والإضاءة",
      ],
    },
    "preview-service-arabic-copy": {
      description:
        "كتابة أوصاف عربية موجزة للمنتجات في المتاجر أو الكتالوجات. يتم الاتفاق على الأسلوب وعدد الكلمات والمخرجات النهائية مباشرةً مع مقدم الخدمة.",
      deliveryReference: "مرجع تقريبي: ٣ أيام",
      revisionsReference: "مرجع: تعديلان",
      scope: [
        "نصوص عربية للمنتجات",
        "أسلوب متسق للعناصر المختارة",
        "ملف تسليم موحّد",
      ],
    },
    "preview-service-home-maintenance": {
      description:
        "مرجع لاستشارة عن بُعد لمناقشة مشكلة صيانة منزلية والخطوات المحتملة. لا تحل هذه الاستشارة محل الفحص الفني في الموقع.",
      deliveryReference: "يتم ترتيب الموعد مباشرةً",
      revisionsReference: "المتابعة حسب الاتفاق المباشر",
      scope: [
        "مناقشة أولية للمشكلة",
        "أسئلة لتحديد السبب المحتمل",
        "ملخص عملي للخطوة التالية",
      ],
    },
    "preview-service-brand-starter": {
      description:
        "مرجع لهوية بصرية أولية للمشاريع الصغيرة التي تحتاج إلى اتجاه بصري مختصر. يتم الاتفاق على الملفات النهائية وحقوق الاستخدام والنطاق مباشرةً مع مقدم الخدمة.",
      deliveryReference: "مرجع تقريبي: ٧ أيام",
      revisionsReference: "مرجع: تعديلان",
      scope: [
        "اتجاه أولي للشعار",
        "لوحة ألوان وخطوط مبدئية",
        "مرجع استخدام مختصر",
      ],
    },
    "preview-service-cv-review": {
      description:
        "مرجع لمراجعة سيرة ذاتية عن بُعد بهدف تحسين بنيتها ووضوحها. تعتمد النتائج المهنية على عوامل متعددة، ويتم الاتفاق على النطاق النهائي مباشرةً مع مقدم الخدمة.",
      deliveryReference: "مرجع تقريبي: يومان",
      revisionsReference: "مرجع: متابعة واحدة",
      scope: [
        "مراجعة البنية وسهولة القراءة",
        "ملاحظات على الصياغة وإبراز المعلومات",
        "ملف مراجعة واحد مع التعليقات",
      ],
    },
  },
}

export function getDevelopmentListingDetail(
  locale: Locale,
  id: string,
  environment: PreviewEnvironment = process.env.NODE_ENV
): ListingDetailData | undefined {
  if (environment !== "development") {
    return undefined
  }

  const listing = listingFixtures[locale].find((item) => item.id === id)
  const extras = listingDetailExtras[locale][id]

  return listing && extras ? { ...listing, ...extras } : undefined
}

export function getDevelopmentServiceDetail(
  locale: Locale,
  id: string,
  environment: PreviewEnvironment = process.env.NODE_ENV
): ServiceDetailData | undefined {
  if (environment !== "development") {
    return undefined
  }

  const service = serviceFixtures[locale].find((item) => item.id === id)
  const extras = serviceDetailExtras[locale][id]

  return service && extras ? { ...service, ...extras } : undefined
}

export function getDevelopmentDetailStaticParams(
  kind: "listing" | "service",
  environment: PreviewEnvironment = process.env.NODE_ENV
): { locale: Locale; id: string }[] {
  if (environment !== "development") {
    return []
  }

  const fixtures = kind === "listing" ? listingFixtures : serviceFixtures

  return (Object.keys(fixtures) as Locale[]).flatMap((locale) =>
    fixtures[locale].map((item) => ({ locale, id: item.id }))
  )
}
