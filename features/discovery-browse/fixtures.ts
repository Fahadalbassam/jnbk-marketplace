import "server-only"

import {
  listingFixtures,
  serviceFixtures,
} from "@/features/discovery-preview/fixtures"
import type {
  BrowseCategory,
  BrowseOption,
  PublicProviderRecord,
  ServiceBrowseRecord,
  ShopListingBrowseRecord,
} from "@/features/discovery-browse/types"
import type { Locale } from "@/lib/i18n/locales"

export const SHOP_CATEGORIES: Record<Locale, readonly BrowseCategory[]> = {
  en: [
    {
      id: "home",
      label: "Home",
      subcategories: [
        { id: "home-decor", label: "Home décor" },
      ],
    },
    {
      id: "workspace",
      label: "Workspace",
      subcategories: [
        { id: "desk-accessories", label: "Desk accessories" },
      ],
    },
    {
      id: "outdoors",
      label: "Outdoors",
      subcategories: [
        { id: "camp-lighting", label: "Camp lighting" },
        { id: "picnic-gear", label: "Picnic gear" },
      ],
    },
  ],
  ar: [
    {
      id: "home",
      label: "المنزل",
      subcategories: [
        { id: "home-decor", label: "ديكور منزلي" },
      ],
    },
    {
      id: "workspace",
      label: "مساحة العمل",
      subcategories: [
        { id: "desk-accessories", label: "إكسسوارات المكتب" },
      ],
    },
    {
      id: "outdoors",
      label: "الرحلات",
      subcategories: [
        { id: "camp-lighting", label: "إضاءة التخييم" },
        { id: "picnic-gear", label: "مستلزمات النزهات" },
      ],
    },
  ],
}

export const SERVICE_CATEGORIES: Record<Locale, readonly BrowseCategory[]> = {
  en: [
    {
      id: "creative",
      label: "Creative",
      subcategories: [
        { id: "photography", label: "Photography" },
        { id: "brand-design", label: "Brand design" },
      ],
    },
    {
      id: "content-career",
      label: "Content & career",
      subcategories: [
        { id: "arabic-writing", label: "Arabic writing" },
        { id: "career-support", label: "Career support" },
      ],
    },
    {
      id: "home-support",
      label: "Home support",
      subcategories: [
        { id: "maintenance-advice", label: "Maintenance advice" },
      ],
    },
  ],
  ar: [
    {
      id: "creative",
      label: "الإبداع",
      subcategories: [
        { id: "photography", label: "التصوير" },
        { id: "brand-design", label: "تصميم الهوية" },
      ],
    },
    {
      id: "content-career",
      label: "المحتوى والمسار المهني",
      subcategories: [
        { id: "arabic-writing", label: "الكتابة العربية" },
        { id: "career-support", label: "الدعم المهني" },
      ],
    },
    {
      id: "home-support",
      label: "دعم المنزل",
      subcategories: [
        { id: "maintenance-advice", label: "استشارات الصيانة" },
      ],
    },
  ],
}

export const SHOP_CONDITION_OPTIONS: Record<
  Locale,
  readonly BrowseOption[]
> = {
  en: [
    { id: "new", label: "New" },
    { id: "handmade", label: "Handmade" },
    { id: "pre-owned", label: "Pre-owned" },
  ],
  ar: [
    { id: "new", label: "جديد" },
    { id: "handmade", label: "مصنوع يدويًا" },
    { id: "pre-owned", label: "مستعمل" },
  ],
}

export const SERVICE_SKILL_OPTIONS: Record<Locale, readonly BrowseOption[]> = {
  en: [
    { id: "product-photography", label: "Product photography" },
    { id: "photo-editing", label: "Photo editing" },
    { id: "arabic-copywriting", label: "Arabic copywriting" },
    { id: "maintenance-planning", label: "Maintenance planning" },
    { id: "brand-identity", label: "Brand identity" },
    { id: "cv-writing", label: "CV writing" },
  ],
  ar: [
    { id: "product-photography", label: "تصوير المنتجات" },
    { id: "photo-editing", label: "تحرير الصور" },
    { id: "arabic-copywriting", label: "كتابة المحتوى العربي" },
    { id: "maintenance-planning", label: "تخطيط الصيانة" },
    { id: "brand-identity", label: "الهوية البصرية" },
    { id: "cv-writing", label: "كتابة السيرة الذاتية" },
  ],
}

const listingMetadata = {
  "preview-listing-brass-coffee-set": {
    categoryId: "home",
    subcategoryId: "home-decor",
    condition: "pre-owned",
    numericPrice: 420,
    newestRank: 3,
  },
  "preview-listing-desk-organizer": {
    categoryId: "workspace",
    subcategoryId: "desk-accessories",
    condition: "handmade",
    numericPrice: 95,
    newestRank: 5,
  },
  "preview-listing-camping-lantern": {
    categoryId: "outdoors",
    subcategoryId: "camp-lighting",
    condition: "pre-owned",
    numericPrice: 160,
    newestRank: 2,
  },
  "preview-listing-ceramic-incense-holder": {
    categoryId: "home",
    subcategoryId: "home-decor",
    condition: "handmade",
    numericPrice: 120,
    newestRank: 4,
  },
  "preview-listing-picnic-basket": {
    categoryId: "outdoors",
    subcategoryId: "picnic-gear",
    condition: "new",
    numericPrice: 210,
    newestRank: 1,
  },
} as const

const serviceMetadata = {
  "preview-service-product-photography": {
    categoryId: "creative",
    subcategoryId: "photography",
    skillIds: ["product-photography", "photo-editing"],
    numericStartingPrice: 350,
    newestRank: 5,
  },
  "preview-service-arabic-copy": {
    categoryId: "content-career",
    subcategoryId: "arabic-writing",
    skillIds: ["arabic-copywriting"],
    numericStartingPrice: 180,
    newestRank: 4,
  },
  "preview-service-home-maintenance": {
    categoryId: "home-support",
    subcategoryId: "maintenance-advice",
    skillIds: ["maintenance-planning"],
    newestRank: 2,
  },
  "preview-service-brand-starter": {
    categoryId: "creative",
    subcategoryId: "brand-design",
    skillIds: ["brand-identity"],
    numericStartingPrice: 600,
    newestRank: 3,
  },
  "preview-service-cv-review": {
    categoryId: "content-career",
    subcategoryId: "career-support",
    skillIds: ["cv-writing"],
    numericStartingPrice: 150,
    newestRank: 1,
  },
} as const

export const SHOP_LISTING_RECORDS: Record<
  Locale,
  readonly ShopListingBrowseRecord[]
> = {
  en: listingFixtures.en.map((listing) => ({
    ...listing,
    ...listingMetadata[listing.id as keyof typeof listingMetadata],
  })),
  ar: listingFixtures.ar.map((listing) => ({
    ...listing,
    ...listingMetadata[listing.id as keyof typeof listingMetadata],
  })),
}

export const SERVICE_RECORDS: Record<
  Locale,
  readonly ServiceBrowseRecord[]
> = {
  en: serviceFixtures.en.map((service) => ({
    ...service,
    ...serviceMetadata[service.id as keyof typeof serviceMetadata],
  })),
  ar: serviceFixtures.ar.map((service) => ({
    ...service,
    ...serviceMetadata[service.id as keyof typeof serviceMetadata],
  })),
}

export const PROVIDER_RECORDS: Record<
  Locale,
  readonly PublicProviderRecord[]
> = {
  en: [
    {
      providerId: "provider-sadu-lens",
      displayName: "Sadu Lens Studio",
      headline: "Clean product photography for small shops",
      bio: "A small photography studio focused on concise catalog-ready product sets. Scope, timing, and final files are agreed directly.",
      initials: "SL",
      skillIds: ["product-photography", "photo-editing"],
      skillLabels: ["Product photography", "Photo editing"],
      categoryIds: ["creative"],
      categoryLabels: ["Creative"],
      showcasedServiceIds: ["preview-service-product-photography"],
      startingPriceReference: "From SAR 350",
      numericStartingPrice: 350,
      location: "Riyadh",
      languages: ["Arabic", "English"],
      newestRank: 5,
    },
    {
      providerId: "provider-bayan-copy",
      displayName: "Bayan Copy Studio",
      headline: "Arabic product copy with a consistent voice",
      bio: "A writing studio for concise Arabic product descriptions and catalog copy. Tone and deliverables are confirmed directly.",
      initials: "BC",
      skillIds: ["arabic-copywriting"],
      skillLabels: ["Arabic copywriting"],
      categoryIds: ["content-career"],
      categoryLabels: ["Content & career"],
      showcasedServiceIds: ["preview-service-arabic-copy"],
      startingPriceReference: "From SAR 180",
      numericStartingPrice: 180,
      location: "Jeddah",
      languages: ["Arabic"],
      newestRank: 4,
    },
    {
      providerId: "provider-dar-care",
      displayName: "Dar Care Workshop",
      headline: "Practical home-maintenance consultation",
      bio: "A consultation-focused workshop that helps people frame home-maintenance concerns and identify sensible next steps.",
      initials: "DC",
      skillIds: ["maintenance-planning"],
      skillLabels: ["Maintenance planning"],
      categoryIds: ["home-support"],
      categoryLabels: ["Home support"],
      showcasedServiceIds: ["preview-service-home-maintenance"],
      startingPriceReference: "Price on request",
      location: "Dammam",
      languages: ["Arabic"],
      newestRank: 2,
    },
    {
      providerId: "provider-noon-creative",
      displayName: "Noon Creative Studio",
      headline: "Starter visual identities for small projects",
      bio: "A compact design studio for early visual direction, typography, and color references. Usage and deliverables are agreed directly.",
      initials: "NC",
      skillIds: ["brand-identity"],
      skillLabels: ["Brand identity"],
      categoryIds: ["creative"],
      categoryLabels: ["Creative"],
      showcasedServiceIds: ["preview-service-brand-starter"],
      startingPriceReference: "From SAR 600",
      numericStartingPrice: 600,
      location: "Al Khobar",
      languages: ["Arabic", "English"],
      newestRank: 3,
    },
    {
      providerId: "provider-masar-career",
      displayName: "Masar Career Studio",
      headline: "Clear, focused CV review",
      bio: "A career-support studio offering structured feedback on CV clarity and emphasis. Outcomes are never guaranteed.",
      initials: "MC",
      skillIds: ["cv-writing"],
      skillLabels: ["CV writing"],
      categoryIds: ["content-career"],
      categoryLabels: ["Content & career"],
      showcasedServiceIds: ["preview-service-cv-review"],
      startingPriceReference: "From SAR 150",
      numericStartingPrice: 150,
      location: "Remote",
      languages: ["Arabic", "English"],
      newestRank: 1,
    },
  ],
  ar: [
    {
      providerId: "provider-sadu-lens",
      displayName: "استوديو عدسة السدو",
      headline: "تصوير واضح للمنتجات للمتاجر الصغيرة",
      bio: "استوديو تصوير صغير يركز على مجموعات مختصرة من صور المنتجات المناسبة للكتالوج. يتم الاتفاق على النطاق والوقت والملفات النهائية مباشرة.",
      initials: "عس",
      skillIds: ["product-photography", "photo-editing"],
      skillLabels: ["تصوير المنتجات", "تحرير الصور"],
      categoryIds: ["creative"],
      categoryLabels: ["الإبداع"],
      showcasedServiceIds: ["preview-service-product-photography"],
      startingPriceReference: "ابتداءً من ٣٥٠ ر.س",
      numericStartingPrice: 350,
      location: "الرياض",
      languages: ["العربية", "الإنجليزية"],
      newestRank: 5,
    },
    {
      providerId: "provider-bayan-copy",
      displayName: "استوديو بيان للنصوص",
      headline: "محتوى عربي للمنتجات بصوت متسق",
      bio: "استوديو كتابة لأوصاف عربية موجزة للمنتجات والكتالوجات. يتم تأكيد الأسلوب والمخرجات مباشرة.",
      initials: "بن",
      skillIds: ["arabic-copywriting"],
      skillLabels: ["كتابة المحتوى العربي"],
      categoryIds: ["content-career"],
      categoryLabels: ["المحتوى والمسار المهني"],
      showcasedServiceIds: ["preview-service-arabic-copy"],
      startingPriceReference: "ابتداءً من ١٨٠ ر.س",
      numericStartingPrice: 180,
      location: "جدة",
      languages: ["العربية"],
      newestRank: 4,
    },
    {
      providerId: "provider-dar-care",
      displayName: "ورشة عناية الدار",
      headline: "استشارة عملية لصيانة المنزل",
      bio: "ورشة تركز على الاستشارة لمساعدة الأشخاص على تحديد مشكلات صيانة المنزل والخطوات التالية المناسبة.",
      initials: "عد",
      skillIds: ["maintenance-planning"],
      skillLabels: ["تخطيط الصيانة"],
      categoryIds: ["home-support"],
      categoryLabels: ["دعم المنزل"],
      showcasedServiceIds: ["preview-service-home-maintenance"],
      startingPriceReference: "السعر عند الطلب",
      location: "الدمام",
      languages: ["العربية"],
      newestRank: 2,
    },
    {
      providerId: "provider-noon-creative",
      displayName: "استوديو نون الإبداعي",
      headline: "هويات بصرية أولية للمشاريع الصغيرة",
      bio: "استوديو تصميم مصغر للاتجاه البصري الأولي والخطوط والألوان. يتم الاتفاق على الاستخدام والمخرجات مباشرة.",
      initials: "نن",
      skillIds: ["brand-identity"],
      skillLabels: ["الهوية البصرية"],
      categoryIds: ["creative"],
      categoryLabels: ["الإبداع"],
      showcasedServiceIds: ["preview-service-brand-starter"],
      startingPriceReference: "ابتداءً من ٦٠٠ ر.س",
      numericStartingPrice: 600,
      location: "الخبر",
      languages: ["العربية", "الإنجليزية"],
      newestRank: 3,
    },
    {
      providerId: "provider-masar-career",
      displayName: "استوديو مسار المهني",
      headline: "مراجعة واضحة ومركزة للسيرة الذاتية",
      bio: "استوديو دعم مهني يقدم ملاحظات منظمة على وضوح السيرة الذاتية وتركيزها من دون ضمان نتائج مهنية.",
      initials: "مم",
      skillIds: ["cv-writing"],
      skillLabels: ["كتابة السيرة الذاتية"],
      categoryIds: ["content-career"],
      categoryLabels: ["المحتوى والمسار المهني"],
      showcasedServiceIds: ["preview-service-cv-review"],
      startingPriceReference: "ابتداءً من ١٥٠ ر.س",
      numericStartingPrice: 150,
      location: "عن بُعد",
      languages: ["العربية", "الإنجليزية"],
      newestRank: 1,
    },
  ],
}
