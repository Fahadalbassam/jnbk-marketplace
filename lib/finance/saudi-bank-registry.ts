import "server-only"

export type SaudiBankRegistryEntry = Readonly<{
  bankCode: string
  displayNameEn: string
  displayNameAr: string
  bic?: string
}>

export type SaudiBankRegistryVersion = Readonly<{
  version: string
  provenanceAuthority: string
  effectiveDate: string
  entries: readonly SaudiBankRegistryEntry[]
}>

const SAUDI_BANK_REGISTRY_V1: SaudiBankRegistryVersion = Object.freeze({
  version: "sa-bank-registry-v1",
  provenanceAuthority: "SAMA domestic bank identifier reference (reviewed W1 snapshot)",
  effectiveDate: "2026-07-29",
  entries: Object.freeze([
    { bankCode: "05", displayNameEn: "Alinma Bank", displayNameAr: "مصرف الإنماء" },
    { bankCode: "10", displayNameEn: "Saudi National Bank", displayNameAr: "البنك الأهلي السعودي" },
    { bankCode: "15", displayNameEn: "Bank AlBilad", displayNameAr: "بنك البلاد" },
    { bankCode: "20", displayNameEn: "Riyad Bank", displayNameAr: "بنك الرياض" },
    { bankCode: "30", displayNameEn: "Arab National Bank", displayNameAr: "البنك العربي الوطني" },
    { bankCode: "40", displayNameEn: "Saudi Awwal Bank", displayNameAr: "البنك السعودي الأول" },
    { bankCode: "45", displayNameEn: "Saudi Awwal Bank (legacy SABB code)", displayNameAr: "البنك السعودي الأول" },
    { bankCode: "50", displayNameEn: "Saudi Investment Bank", displayNameAr: "البنك السعودي للاستثمار" },
    { bankCode: "55", displayNameEn: "Banque Saudi Fransi", displayNameAr: "البنك السعودي الفرنسي" },
    { bankCode: "60", displayNameEn: "Bank AlJazira", displayNameAr: "بنك الجزيرة" },
    { bankCode: "65", displayNameEn: "Saudi Investment Bank (legacy)", displayNameAr: "البنك السعودي للاستثمار" },
    { bankCode: "71", displayNameEn: "National Bank of Bahrain", displayNameAr: "بنك البحرين الوطني" },
    { bankCode: "73", displayNameEn: "First Abu Dhabi Bank", displayNameAr: "بنك أبوظبي الأول" },
    { bankCode: "75", displayNameEn: "National Bank of Kuwait", displayNameAr: "بنك الكويت الوطني" },
    { bankCode: "76", displayNameEn: "Bank Muscat", displayNameAr: "بنك مسقط" },
    { bankCode: "80", displayNameEn: "Al Rajhi Bank", displayNameAr: "مصرف الراجحي" },
    { bankCode: "81", displayNameEn: "Deutsche Bank", displayNameAr: "دويتشه بنك" },
    { bankCode: "82", displayNameEn: "National Bank of Pakistan", displayNameAr: "البنك الوطني الباكستاني" },
    { bankCode: "83", displayNameEn: "State Bank of India", displayNameAr: "بنك الدولة الهندي" },
    { bankCode: "84", displayNameEn: "Turkiye Cumhuriyeti Ziraat Bankasi", displayNameAr: "بنك زراعات التركي" },
    { bankCode: "85", displayNameEn: "BNP Paribas", displayNameAr: "بي إن بي باريبا" },
    { bankCode: "86", displayNameEn: "J.P. Morgan Chase", displayNameAr: "جي بي مورغان تشيس" },
    { bankCode: "87", displayNameEn: "Industrial and Commercial Bank of China", displayNameAr: "البنك الصناعي والتجاري الصيني" },
    { bankCode: "90", displayNameEn: "Gulf International Bank", displayNameAr: "بنك الخليج الدولي" },
    { bankCode: "95", displayNameEn: "Emirates NBD", displayNameAr: "بنك الإمارات دبي الوطني" },
  ]),
})

const REGISTRY_BY_CODE = new Map(
  SAUDI_BANK_REGISTRY_V1.entries.map((entry) => [entry.bankCode, entry] as const)
)

export function getActiveSaudiBankRegistry(): SaudiBankRegistryVersion {
  return SAUDI_BANK_REGISTRY_V1
}

export function lookupSaudiBankByCode(
  bankCode: string
): SaudiBankRegistryEntry | null {
  return REGISTRY_BY_CODE.get(bankCode) ?? null
}
