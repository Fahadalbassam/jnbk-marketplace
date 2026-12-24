import type {
  ListingCardData,
  ServiceCardData,
} from "@/components/jnbk/marketplace/card-contracts"
import type { FeaturedPreviewState } from "@/features/discovery-preview/types"
import type { Locale } from "@/lib/i18n/locales"

type PreviewEnvironment = "development" | "production" | "test"

const listingFixtures: Record<Locale, readonly ListingCardData[]> = {
  en: [
    {
      id: "preview-listing-brass-coffee-set",
      title: "Traditional brass coffee set",
      priceReference: "SAR 420",
      location: "Riyadh",
      category: "Home décor",
      mediaLabel: "Traditional brass coffee set image",
    },
    {
      id: "preview-listing-desk-organizer",
      title: "Handmade wooden desk organizer",
      priceReference: "SAR 95",
      location: "Jeddah",
      category: "Workspace",
      mediaLabel: "Handmade wooden desk organizer image",
    },
    {
      id: "preview-listing-camping-lantern",
      title: "Rechargeable camping lantern",
      priceReference: "SAR 160",
      location: "Dammam",
      category: "Outdoors",
      mediaLabel: "Rechargeable camping lantern image",
    },
    {
      id: "preview-listing-ceramic-incense-holder",
      title: "Hand-glazed ceramic incense holder",
      priceReference: "SAR 120",
      location: "Al Khobar",
      category: "Home décor",
      mediaLabel: "Hand-glazed ceramic incense holder image",
    },
    {
      id: "preview-listing-picnic-basket",
      title: "Woven picnic basket",
      priceReference: "SAR 210",
      location: "Abha",
      category: "Outdoors",
      mediaLabel: "Woven picnic basket image",
    },
  ],
  ar: [
    {
      id: "preview-listing-brass-coffee-set",
      title: "طقم قهوة نحاسي تراثي",
      priceReference: "٤٢٠ ر.س",
      location: "الرياض",
      category: "ديكور منزلي",
      mediaLabel: "صورة طقم قهوة نحاسي تراثي",
    },
    {
      id: "preview-listing-desk-organizer",
      title: "منظّم مكتب خشبي مصنوع يدويًا",
      priceReference: "٩٥ ر.س",
      location: "جدة",
      category: "مساحة العمل",
      mediaLabel: "صورة منظّم مكتب خشبي مصنوع يدويًا",
    },
    {
      id: "preview-listing-camping-lantern",
      title: "مصباح تخييم قابل للشحن",
      priceReference: "١٦٠ ر.س",
      location: "الدمام",
      category: "الرحلات",
      mediaLabel: "صورة مصباح تخييم قابل للشحن",
    },
    {
      id: "preview-listing-ceramic-incense-holder",
      title: "مبخرة خزفية مزججة يدوياً",
      priceReference: "١٢٠ ر.س",
      location: "الخبر",
      category: "ديكور منزلي",
      mediaLabel: "صورة مبخرة خزفية مزججة يدوياً",
    },
    {
      id: "preview-listing-picnic-basket",
      title: "سلة نزهة منسوجة",
      priceReference: "٢١٠ ر.س",
      location: "أبها",
      category: "الرحلات",
      mediaLabel: "صورة سلة نزهة منسوجة",
    },
  ],
}

const serviceFixtures: Record<Locale, readonly ServiceCardData[]> = {
  en: [
    {
      id: "preview-service-product-photography",
      providerId: "provider-sadu-lens",
      title: "Product photography for small shops",
      category: "Photography",
      providerName: "Sadu Lens Studio",
      priceReference: "From SAR 350",
      mediaLabel: "Product photography service image",
    },
    {
      id: "preview-service-arabic-copy",
      providerId: "provider-bayan-copy",
      title: "Arabic product description writing",
      category: "Writing",
      providerName: "Bayan Copy Studio",
      priceReference: "From SAR 180",
      mediaLabel: "Arabic writing service image",
    },
    {
      id: "preview-service-home-maintenance",
      providerId: "provider-dar-care",
      title: "Home maintenance consultation",
      category: "Maintenance",
      providerName: "Dar Care Workshop",
      priceReference: "Price on request",
      mediaLabel: "Home maintenance consultation image",
    },
    {
      id: "preview-service-brand-starter",
      providerId: "provider-noon-creative",
      title: "Brand identity starter kit",
      category: "Design",
      providerName: "Noon Creative Studio",
      priceReference: "From SAR 600",
      mediaLabel: "Brand identity starter kit image",
    },
    {
      id: "preview-service-cv-review",
      providerId: "provider-masar-career",
      title: "Remote CV review",
      category: "Career support",
      providerName: "Masar Career Studio",
      priceReference: "From SAR 150",
      mediaLabel: "Remote CV review service image",
    },
  ],
  ar: [
    {
      id: "preview-service-product-photography",
      providerId: "provider-sadu-lens",
      title: "تصوير منتجات للمتاجر الصغيرة",
      category: "التصوير",
      providerName: "استوديو عدسة السدو",
      priceReference: "ابتداءً من ٣٥٠ ر.س",
      mediaLabel: "صورة خدمة تصوير المنتجات",
    },
    {
      id: "preview-service-arabic-copy",
      providerId: "provider-bayan-copy",
      title: "كتابة وصف عربي للمنتجات",
      category: "الكتابة",
      providerName: "استوديو بيان للنصوص",
      priceReference: "ابتداءً من ١٨٠ ر.س",
      mediaLabel: "صورة خدمة الكتابة العربية",
    },
    {
      id: "preview-service-home-maintenance",
      providerId: "provider-dar-care",
      title: "استشارة لصيانة المنزل",
      category: "الصيانة",
      providerName: "ورشة عناية الدار",
      priceReference: "السعر عند الطلب",
      mediaLabel: "صورة استشارة صيانة منزلية",
    },
    {
      id: "preview-service-brand-starter",
      providerId: "provider-noon-creative",
      title: "حزمة بداية للهوية البصرية",
      category: "التصميم",
      providerName: "استوديو نون الإبداعي",
      priceReference: "ابتداءً من ٦٠٠ ر.س",
      mediaLabel: "صورة خدمة حزمة بداية للهوية البصرية",
    },
    {
      id: "preview-service-cv-review",
      providerId: "provider-masar-career",
      title: "مراجعة سيرة ذاتية عن بُعد",
      category: "التطوير المهني",
      providerName: "استوديو مسار المهني",
      priceReference: "ابتداءً من ١٥٠ ر.س",
      mediaLabel: "صورة خدمة مراجعة سيرة ذاتية عن بُعد",
    },
  ],
}

export function getDevelopmentFeaturedPreview(
  locale: Locale,
  environment: PreviewEnvironment = process.env.NODE_ENV
): FeaturedPreviewState {
  if (environment !== "development") {
    return { status: "empty" }
  }

  return {
    status: "ready",
    listings: listingFixtures[locale],
    services: serviceFixtures[locale],
  }
}

export function getDevelopmentCartInitialItems(
  locale: Locale,
  environment: PreviewEnvironment = process.env.NODE_ENV
): readonly ListingCardData[] {
  if (environment !== "development") {
    return []
  }

  return listingFixtures[locale].slice(0, 1)
}

export { listingFixtures, serviceFixtures }
