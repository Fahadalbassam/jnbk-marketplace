import type { Locale } from "@/lib/i18n/locales"

export type BrowseCopy = Readonly<{
  home: string
  shop: string
  services: string
  providers: string
  categories: string
  allCategories: string
  browseCategories: string
  filters: string
  search: string
  searchShopPlaceholder: string
  searchServicesPlaceholder: string
  searchProvidersPlaceholder: string
  applySearch: string
  viewAllResults: string
  allFilters: string
  resultRangeOf: string
  condition: string
  allConditions: string
  priceRange: string
  minimumPrice: string
  maximumPrice: string
  applyPrice: string
  skills: string
  sortBy: string
  bestMatch: string
  newest: string
  priceLowToHigh: string
  priceHighToLow: string
  clear: string
  clearAll: string
  activeFilters: string
  previousPage: string
  nextPage: string
  pageLabel: string
  shopResult: string
  shopResults: string
  serviceResult: string
  serviceResults: string
  providerResult: string
  providerResults: string
  noShopResults: string
  noShopResultsDescription: string
  noServiceResults: string
  noServiceResultsDescription: string
  noProviderResults: string
  noProviderResultsDescription: string
  servicesView: string
  providersView: string
  lookAtProfile: string
  providerProfile: string
  providerAbout: string
  providerServices: string
  providerSkills: string
  providerCategories: string
  providerLanguages: string
  providerLocation: string
  startingPrice: string
  backToServices: string
  recommendedForYou: string
  recommendedDescription: string
  signedIn: string
  accountMenu: string
  signOut: string
}> 

const browseCopy: Record<Locale, BrowseCopy> = {
  en: {
    home: "Home",
    shop: "Shop",
    services: "Services",
    providers: "Providers",
    categories: "Categories",
    allCategories: "All categories",
    browseCategories: "Browse categories",
    filters: "Filters",
    search: "Search",
    searchShopPlaceholder: "Search Shop",
    searchServicesPlaceholder: "Search services",
    searchProvidersPlaceholder: "Search providers",
    applySearch: "Search",
    viewAllResults: "View all results",
    allFilters: "All filters",
    resultRangeOf: "of",
    condition: "Condition",
    allConditions: "All conditions",
    priceRange: "Price range",
    minimumPrice: "Minimum price",
    maximumPrice: "Maximum price",
    applyPrice: "Apply price",
    skills: "Skills",
    sortBy: "Sort by",
    bestMatch: "Best match",
    newest: "Newest",
    priceLowToHigh: "Price: low to high",
    priceHighToLow: "Price: high to low",
    clear: "Clear",
    clearAll: "Clear all",
    activeFilters: "Active filters",
    previousPage: "Previous",
    nextPage: "Next",
    pageLabel: "Page",
    shopResult: "listing reference",
    shopResults: "listing references",
    serviceResult: "service reference",
    serviceResults: "service references",
    providerResult: "provider",
    providerResults: "providers",
    noShopResults: "No listings match these filters",
    noShopResultsDescription:
      "Try clearing a filter or choosing another category.",
    noServiceResults: "No services match these filters",
    noServiceResultsDescription:
      "Try clearing a filter or choosing another category.",
    noProviderResults: "No providers match these filters",
    noProviderResultsDescription:
      "Try clearing a filter or choosing another category.",
    servicesView: "Services",
    providersView: "Providers",
    lookAtProfile: "Look at profile",
    providerProfile: "Provider profile",
    providerAbout: "About",
    providerServices: "Showcased services",
    providerSkills: "Skills",
    providerCategories: "Categories",
    providerLanguages: "Languages",
    providerLocation: "Location",
    startingPrice: "Starting-price reference",
    backToServices: "Back to Services",
    recommendedForYou: "Recommended for you",
    recommendedDescription:
      "A small selection from current listings, services, and providers.",
    signedIn: "Signed in",
    accountMenu: "Account menu",
    signOut: "Sign out",
  },
  ar: {
    home: "الرئيسية",
    shop: "المتجر",
    services: "الخدمات",
    providers: "مقدمو الخدمات",
    categories: "الفئات",
    allCategories: "جميع الفئات",
    browseCategories: "تصفح الفئات",
    filters: "عوامل التصفية",
    search: "بحث",
    searchShopPlaceholder: "ابحث في المتجر",
    searchServicesPlaceholder: "ابحث في الخدمات",
    searchProvidersPlaceholder: "ابحث في مقدمي الخدمات",
    applySearch: "بحث",
    viewAllResults: "عرض كل النتائج",
    allFilters: "كل عوامل التصفية",
    resultRangeOf: "من",
    condition: "الحالة",
    allConditions: "جميع الحالات",
    priceRange: "نطاق السعر",
    minimumPrice: "الحد الأدنى للسعر",
    maximumPrice: "الحد الأعلى للسعر",
    applyPrice: "تطبيق السعر",
    skills: "المهارات",
    sortBy: "الترتيب حسب",
    bestMatch: "الأكثر صلة",
    newest: "الأحدث",
    priceLowToHigh: "السعر: من الأقل إلى الأعلى",
    priceHighToLow: "السعر: من الأعلى إلى الأقل",
    clear: "مسح",
    clearAll: "مسح الكل",
    activeFilters: "عوامل التصفية النشطة",
    previousPage: "السابق",
    nextPage: "التالي",
    pageLabel: "الصفحة",
    shopResult: "مرجع إعلان",
    shopResults: "مراجع إعلانات",
    serviceResult: "مرجع خدمة",
    serviceResults: "مراجع خدمات",
    providerResult: "مقدم خدمة",
    providerResults: "مقدمي خدمات",
    noShopResults: "لا توجد إعلانات مطابقة لعوامل التصفية",
    noShopResultsDescription: "جرّب مسح عامل تصفية أو اختيار فئة أخرى.",
    noServiceResults: "لا توجد خدمات مطابقة لعوامل التصفية",
    noServiceResultsDescription: "جرّب مسح عامل تصفية أو اختيار فئة أخرى.",
    noProviderResults: "لا يوجد مقدمو خدمات مطابقون لعوامل التصفية",
    noProviderResultsDescription: "جرّب مسح عامل تصفية أو اختيار فئة أخرى.",
    servicesView: "الخدمات",
    providersView: "مقدمو الخدمات",
    lookAtProfile: "عرض الملف",
    providerProfile: "ملف مقدم الخدمة",
    providerAbout: "نبذة",
    providerServices: "خدمات مختارة",
    providerSkills: "المهارات",
    providerCategories: "الفئات",
    providerLanguages: "اللغات",
    providerLocation: "الموقع",
    startingPrice: "مرجع السعر الابتدائي",
    backToServices: "العودة إلى الخدمات",
    recommendedForYou: "مقترح لك",
    recommendedDescription:
      "مجموعة صغيرة من الإعلانات والخدمات ومقدمي الخدمات الحاليين.",
    signedIn: "تم تسجيل الدخول",
    accountMenu: "قائمة الحساب",
    signOut: "تسجيل الخروج",
  },
}

export function getBrowseCopy(locale: Locale): BrowseCopy {
  return browseCopy[locale]
}

export function formatBrowseResultCount(
  locale: Locale,
  count: number,
  singularNoun: string,
  pluralNoun: string
): string {
  const formatted = new Intl.NumberFormat(
    locale === "ar" ? "ar-SA" : "en-US"
  ).format(count)

  return `${formatted} ${count === 1 ? singularNoun : pluralNoun}`
}

export function formatBrowseResultRange(
  locale: Locale,
  start: number,
  end: number,
  total: number,
  ofLabel: string
): string {
  const formatter = new Intl.NumberFormat(
    locale === "ar" ? "ar-SA" : "en-US"
  )
  return `${formatter.format(start)}–${formatter.format(end)} ${ofLabel} ${formatter.format(total)}`
}
