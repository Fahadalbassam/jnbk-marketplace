import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const RUN_DATE = "2026-08-10"
const RELEASE_ID = `service-gig-brief-vnext-leaf-expansion-candidate-${RUN_DATE}`
const OUTPUT_PATH = `data/taxonomy/services/curation/${RELEASE_ID}.json`

export const VNX1_C_LEAF_EXPANSION_OUTPUT_PATH = OUTPUT_PATH
export const VNX1_C_LEAF_EXPANSION_RELEASE_ID = RELEASE_ID

const PATHS = Object.freeze({
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  vocabulary:
    "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json",
  migration:
    "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json",
  b2bManifest:
    "data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json",
  legacyGig:
    "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
  legacyBrief:
    "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
})

const EXPECTED_SHA256 = Object.freeze({
  structure: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  vocabulary: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  migration: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
  b2bManifest: "95db897be55802f892316233c4951e9e951126b0aa72f72debce24b980dfc0aa",
  legacyGig: "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
  legacyBrief: "e024b9d48dc3804b5fa14d3175b49fed7ecd2feee25704000b416589b450330d",
})

function readAuthority(name) {
  const bytes = readFileSync(PATHS[name])
  const actual = createHash("sha256").update(bytes).digest("hex")
  if (actual !== EXPECTED_SHA256[name]) {
    throw new Error(`${name} authority drift: expected ${EXPECTED_SHA256[name]}, received ${actual}`)
  }
  return JSON.parse(bytes.toString("utf8"))
}

export function buildVnx1CLeafExpansionAuthority() {
const structure = readAuthority("structure")
const vocabulary = readAuthority("vocabulary")
const migration = readAuthority("migration")
const b2bManifest = readAuthority("b2bManifest")
const legacyGig = readAuthority("legacyGig")
const legacyBrief = readAuthority("legacyBrief")

const unique = (values) => [...new Set(values.filter(Boolean))]
const sorted = (values) => [...values].sort((left, right) => left.localeCompare(right))

const METADATA_DEFINITIONS = [
  ["service-scope", "text", "Service scope", "نطاق الخدمة"],
  ["deliverable-scope", "text", "Deliverable scope", "نطاق المخرجات"],
  ["work-unit", "text", "Bounded work unit", "وحدة العمل المحددة"],
  ["expected-volume", "number", "Expected volume", "الحجم المتوقع"],
  ["project-scale", "single-select", "Project scale", "حجم المشروع", [
    ["small", "Small", "صغير"],
    ["medium", "Medium", "متوسط"],
    ["large", "Large", "كبير"],
  ]],
  ["area-size", "number", "Area or model size", "مساحة الموقع أو حجم النموذج"],
  ["service-area-mode", "single-select", "Service delivery area mode", "نمط نطاق تقديم الخدمة", [
    ["remote", "Remote", "عن بُعد"],
    ["on-site-broad-area", "On-site within a broad area", "في الموقع ضمن نطاق عام"],
    ["hybrid", "Hybrid", "هجين"],
  ]],
  ["period-context", "text", "Service period", "فترة الخدمة"],
  ["source-record-count", "number", "Source record count", "عدد السجلات المصدرية"],
  ["data-sensitivity-level", "single-select", "Data sensitivity classification", "تصنيف حساسية البيانات", [
    ["public", "Public", "عام"],
    ["internal", "Internal", "داخلي"],
    ["confidential", "Confidential", "سري"],
    ["restricted", "Restricted", "مقيد"],
  ]],
  ["image-count", "number", "Image count", "عدد الصور"],
  ["shoot-duration-minutes", "number", "Shoot duration in minutes", "مدة التصوير بالدقائق"],
  ["location-mode", "single-select", "Location mode", "نمط الموقع", [
    ["studio", "Studio", "استوديو"],
    ["on-site-broad-area", "On-site within a broad area", "في الموقع ضمن نطاق عام"],
    ["remote-assets", "Remote using supplied assets", "عن بُعد باستخدام الأصول المقدمة"],
  ]],
  ["subject-count", "number", "Subject count", "عدد العناصر أو الأشخاص"],
].map(([key, type, en, ar, options]) => ({
  key,
  type,
  labels: { en, ar },
  constraints:
    type === "number"
      ? { min: 0, max: 1_000_000, integerOnly: true }
      : type === "text"
        ? { minLength: 1, maxLength: 240 }
        : { maxSelections: 1 },
  ...(options
    ? {
        localizedOptions: options.map(([value, optionEn, optionAr]) => ({
          value,
          labels: { en: optionEn, ar: optionAr },
          translationReviewRequired: true,
        })),
      }
    : {}),
  translationReviewRequired: true,
}))

const FEATURE_DEFINITIONS = [
  ["deliverables-count", "number", "Deliverables included", "عدد المخرجات المشمولة"],
  ["reports-included", "number", "Reports included", "عدد التقارير المشمولة"],
  ["service-units", "number", "Service units included", "عدد وحدات الخدمة المشمولة"],
  ["revision-rounds", "number", "Revision rounds", "عدد جولات المراجعة"],
  ["images-count", "number", "Images included", "عدد الصور المشمولة"],
  ["shoot-duration-minutes", "number", "Shoot duration in minutes", "مدة التصوير بالدقائق"],
  ["locations-count", "number", "Locations included", "عدد المواقع المشمولة"],
  ["record-batches", "number", "Record batches included", "عدد دفعات السجلات المشمولة"],
].map(([key, type, en, ar]) => ({
  key,
  type,
  labels: { en, ar },
  constraints: { min: 0, max: 10_000, integerOnly: true },
  translationReviewRequired: true,
}))

const EXTRA_DEFINITIONS = [
  ["additional-deliverable", "Additional deliverable", "مخرج إضافي", "deliverable", 50],
  ["additional-service-unit", "Additional service unit", "وحدة خدمة إضافية", "service-unit", 100],
  ["additional-report", "Additional report", "تقرير إضافي", "report", 25],
  ["additional-image", "Additional image", "صورة إضافية", "image", 1_000],
  ["additional-location", "Additional broad-area location", "موقع إضافي ضمن نطاق عام", "location", 20],
  ["additional-record-batch", "Additional record batch", "دفعة سجلات إضافية", "record-batch", 1_000],
].map(([key, en, ar, unitKey, maxQuantity]) => ({
  key,
  labels: { en, ar },
  scopeEffect: { kind: "ADD_BOUNDED_QUANTITY", unitKey, minQuantity: 1, maxQuantity },
  translationReviewRequired: true,
}))

const ROOT_GIG_PROFILES = Object.freeze({
  "admin-customer-support": {
    pricingModeDefault: "fixed-unit",
    required: ["service-scope", "work-unit"],
    optional: ["expected-volume"],
    augment: ["primary-language", "deliverable-formats", "region-focus"],
    features: ["service-units", "reports-included", "deliverable-format"],
    extras: ["additional-service-unit", "additional-report", "extra-fast-delivery"],
  },
  "architecture-engineering": {
    pricingModeDefault: "packages",
    required: ["service-scope", "project-scale"],
    optional: ["area-size"],
    augment: ["deliverable-formats", "design-style"],
    features: ["deliverables-count", "revision-rounds", "source-files"],
    extras: ["additional-deliverable", "additional-revision", "source-files"],
  },
  business: {
    pricingModeDefault: "packages",
    required: ["service-scope", "deliverable-scope"],
    optional: ["project-scale"],
    augment: ["industry", "region-focus"],
    features: ["deliverables-count", "reports-included", "depth-level"],
    extras: ["additional-deliverable", "additional-report", "additional-revision"],
  },
  data: {
    pricingModeDefault: "packages",
    required: ["service-scope", "delivery-artifact"],
    optional: ["data-sensitivity-level", "data-sources-count"],
    augment: ["data-tools", "data-sources", "deliverable-formats"],
    features: ["data-sources-count", "delivery-artifact", "documentation-included"],
    extras: ["additional-data-sources", "documentation", "training-handover-session"],
  },
  "digital-marketing": {
    pricingModeDefault: "packages",
    required: ["service-scope", "deliverable-scope"],
    optional: ["expected-volume"],
    augment: ["marketing-platforms", "marketing-objective", "region-focus", "industry"],
    features: ["deliverables-count", "reports-included"],
    extras: ["additional-deliverable", "additional-report", "additional-platforms"],
  },
  "finance-accounting": {
    pricingModeDefault: "fixed-unit",
    required: ["service-scope", "period-context"],
    optional: ["source-record-count"],
    augment: ["industry", "region-focus", "deliverable-formats"],
    features: ["record-batches", "reports-included", "deliverable-format"],
    extras: ["additional-record-batch", "additional-report", "additional-revision"],
  },
  "graphics-design": {
    pricingModeDefault: "packages",
    required: ["service-scope", "deliverable-formats"],
    optional: ["project-scale"],
    augment: ["design-tools", "design-style", "brand-assets"],
    features: ["deliverables-count", "revision-rounds", "source-files"],
    extras: ["additional-deliverable", "additional-revision", "source-files"],
  },
  "local-services": {
    pricingModeDefault: "fixed-unit",
    required: ["service-scope", "work-unit"],
    optional: ["service-area-mode", "project-scale"],
    augment: ["region-focus"],
    features: ["service-units", "deliverables-count"],
    extras: ["additional-service-unit", "additional-deliverable", "priority-support"],
  },
  "music-audio": {
    pricingModeDefault: "packages",
    required: ["service-scope", "deliverable-formats"],
    optional: ["audio-length"],
    augment: ["audio-role", "genre", "daw-tools"],
    features: ["audio-length", "deliverable-format"],
    extras: ["additional-deliverable", "additional-revision", "extra-fast-delivery"],
  },
  photography: {
    pricingModeDefault: "fixed-unit",
    required: ["image-count", "deliverable-formats"],
    optional: ["shoot-duration-minutes", "location-mode", "subject-count"],
    augment: ["region-focus"],
    features: ["images-count", "shoot-duration-minutes", "locations-count"],
    extras: ["additional-image", "additional-location", "additional-revision"],
  },
  "programming-tech": {
    pricingModeDefault: "packages",
    required: ["service-scope", "features-modules"],
    optional: ["deployment-included", "tests-included", "documentation-included", "support-duration"],
    augment: ["deliverable-formats"],
    features: ["features-modules", "tests-included", "documentation-included"],
    extras: ["testing-suite", "documentation", "maintenance-support"],
  },
  "tutoring-education": {
    pricingModeDefault: "fixed",
    required: ["sessions-count"],
    optional: ["session-length", "service-scope"],
    augment: ["edu-level", "region-focus"],
    features: ["sessions-count", "session-length"],
    extras: ["extra-sessions", "homework-review", "priority-support"],
  },
  "video-animation": {
    pricingModeDefault: "packages",
    required: ["video-length", "resolution"],
    optional: ["project-files-included"],
    augment: ["video-tools", "video-style", "deliverable-formats", "aspect-ratio"],
    features: ["video-length", "resolution", "project-files"],
    extras: ["additional-revision", "project-file-source", "extra-video-length"],
  },
  "writing-translation": {
    pricingModeDefault: "packages",
    required: ["service-scope", "word-count"],
    optional: ["tone"],
    augment: ["word-language", "writing-tone", "content-type"],
    features: ["word-count", "deliverable-format"],
    extras: ["extra-words", "additional-revision", "extra-fast-delivery"],
  },
})

const PRICING_OVERRIDES = new Map([
  ["architecture-engineering.bim-modeling", "fixed-unit"],
  ["architecture-engineering.cad-drafting", "fixed-unit"],
  ["architecture-engineering.engineering-consulting", "fixed"],
  ["architecture-engineering.three-d-rendering", "fixed-unit"],
  ["data.data-labeling", "fixed-unit"],
  ["finance-accounting.investment-consulting", "fixed"],
  ["photography.portrait-photography", "packages"],
  ["tutoring-education.professional-training", "fixed-unit"],
  ["video-animation.color-grading", "fixed-unit"],
  ["video-animation.visual-effects", "fixed-unit"],
  ["writing-translation.localization", "fixed-unit"],
])

const SERVICE_TYPE_OVERRIDES = new Map([
  ["programming-tech.automation-integrations", ["dev-scope", ["api-integration"]]],
  ["programming-tech.backend-api-development", ["dev-scope", ["api-integration"]]],
  ["programming-tech.cms-development", ["dev-scope", ["wordpress"]]],
  ["programming-tech.frontend-development", ["dev-scope", ["landing-site"]]],
  ["programming-tech.full-stack-development", ["dev-scope", ["web-app"]]],
  ["programming-tech.cloud-architecture", ["dev-scope", ["devops"]]],
  ["programming-tech.devops-platform-engineering", ["dev-scope", ["devops"]]],
])

const COMMON_BRIEF_CONFIG = [
  ["overview", "Overview", "نظرة عامة", "textarea", true],
  ["goals", "Goals", "الأهداف", "bullets", true],
  ["scope", "Scope of work", "نطاق العمل", "bullets", true],
  ["deliverables", "Required deliverables", "المخرجات المطلوبة", "bullets", true],
  ["reference-links", "Reference links", "روابط مرجعية", "links", false],
  ["timeline-context", "Timeline context", "الإطار الزمني", "text", false],
  ["constraints", "Constraints and exclusions", "القيود والاستثناءات", "textarea", false],
]

const ROOT_BRIEF_CONFIG = Object.freeze({
  "admin-customer-support": [
    ["task-scope", "Task scope", "نطاق المهام", "textarea", true],
    ["support-channel-context", "Channel context", "سياق قناة الدعم", "text", false],
    ["expected-volume-context", "Expected volume", "الحجم المتوقع", "text", true],
    ["existing-systems-context", "Existing systems context", "سياق الأنظمة الحالية", "textarea", false],
    ["language-context", "Language context", "السياق اللغوي", "text", false],
    ["redacted-sample-input", "Redacted sample input", "عينة إدخال منقحة", "file", false],
  ],
  "architecture-engineering": [
    ["space-or-project-type", "Space or project type", "نوع المساحة أو المشروع", "text", true],
    ["dimensions-or-area", "Dimensions or area", "الأبعاد أو المساحة", "text", true],
    ["existing-plans", "Existing plans", "المخططات الحالية", "file", false],
    ["style-direction", "Style direction", "التوجه التصميمي", "textarea", false],
    ["built-deliverable-needs", "Built-environment deliverable needs", "احتياجات مخرجات البيئة المبنية", "bullets", true],
  ],
  business: [
    ["decision-context", "Decision context", "سياق القرار", "textarea", true],
    ["stakeholder-context", "Stakeholder context", "سياق أصحاب المصلحة", "textarea", false],
    ["industry-context", "Industry context", "سياق القطاع", "text", false],
  ],
  data: [
    ["problem-statement", "Problem statement", "وصف المشكلة", "textarea", true],
    ["data-readiness", "Data readiness", "جاهزية البيانات", "textarea", true],
    ["data-sensitivity", "Data sensitivity classification", "تصنيف حساسية البيانات", "text", true],
    ["integration-deployment-needs", "Integration and deployment needs", "احتياجات التكامل والنشر", "textarea", false],
    ["evaluation-goals", "Evaluation goals", "أهداف التقييم", "bullets", true],
    ["redacted-sample-data", "Redacted sample data", "عينة بيانات منقحة", "file", false],
  ],
  "digital-marketing": [
    ["marketing-objective-brief", "Marketing objective", "الهدف التسويقي", "textarea", true],
    ["audience-context", "Audience context", "سياق الجمهور", "textarea", true],
    ["channel-context", "Channel context", "سياق القنوات", "bullets", false],
    ["measurement-goals", "Measurement goals", "أهداف القياس", "bullets", true],
    ["brand-assets-file", "Brand assets", "أصول العلامة التجارية", "file", false],
  ],
  "finance-accounting": [
    ["finance-service-scope", "Finance service scope", "نطاق الخدمة المالية", "textarea", true],
    ["reporting-period", "Reporting period", "فترة التقارير", "text", true],
    ["record-availability", "Record availability", "توفر السجلات", "textarea", true],
    ["finance-software-context", "Software context without credentials", "سياق البرنامج دون بيانات دخول", "text", false],
    ["finance-deliverable", "Required finance deliverable", "المخرج المالي المطلوب", "bullets", true],
  ],
  "graphics-design": [
    ["design-use-context", "Design use context", "سياق استخدام التصميم", "textarea", true],
    ["brand-context", "Brand context", "سياق العلامة التجارية", "textarea", false],
    ["dimensions-format", "Dimensions and format", "الأبعاد والتنسيق", "text", true],
    ["style-references", "Style references", "مراجع الأسلوب", "links", false],
    ["design-assets-file", "Existing design assets", "أصول التصميم الحالية", "file", false],
  ],
  "local-services": [
    ["broad-service-area", "Broad city or region only", "المدينة أو المنطقة العامة فقط", "text", true],
    ["delivery-mode-context", "Delivery mode context", "سياق طريقة تقديم الخدمة", "text", true],
    ["availability-window", "General availability window", "نافذة التوفر العامة", "text", false],
    ["safety-boundaries", "Safety and scope boundaries", "حدود السلامة والنطاق", "textarea", true],
  ],
  "music-audio": [
    ["audio-purpose", "Audio purpose", "غرض العمل الصوتي", "textarea", true],
    ["source-material-context", "Source material context", "سياق المواد المصدرية", "textarea", false],
    ["duration-volume", "Duration or volume", "المدة أو الحجم", "text", true],
    ["audio-usage-context", "Usage context", "سياق الاستخدام", "textarea", true],
    ["source-audio-file", "Source audio", "الملف الصوتي المصدر", "file", false],
  ],
  photography: [
    ["shoot-type", "Shoot type", "نوع التصوير", "text", true],
    ["broad-location-context", "Broad location context", "سياق الموقع العام", "text", true],
    ["date-window", "Date window", "الفترة الزمنية", "text", false],
    ["subject-count-brief", "Subject count", "عدد العناصر أو الأشخاص", "text", true],
    ["photo-usage-context", "Image usage context", "سياق استخدام الصور", "textarea", true],
    ["photography-references", "Photography references", "مراجع التصوير", "links", false],
    ["source-images-file", "Source images with consent", "الصور المصدرية بموافقة", "file", false],
  ],
  "programming-tech": [
    ["technical-objective", "Technical objective", "الهدف التقني", "textarea", true],
    ["current-stack-context", "Current stack context", "سياق البنية التقنية الحالية", "textarea", false],
    ["technical-integration-needs", "Integration needs", "احتياجات التكامل", "bullets", false],
    ["deployment-support-optionality", "Optional deployment or support scope", "نطاق النشر أو الدعم الاختياري", "textarea", false],
    ["acceptance-criteria", "Acceptance criteria", "معايير القبول", "bullets", true],
    ["sanitized-technical-reference", "Sanitized technical reference", "مرجع تقني منقح", "file", false],
  ],
  "tutoring-education": [
    ["subject-level-context", "Subject and level context", "سياق المادة والمستوى", "text", true],
    ["learning-goals", "Learning goals", "أهداف التعلم", "bullets", true],
    ["current-knowledge", "Current knowledge", "المعرفة الحالية", "textarea", true],
    ["schedule-context", "Schedule context", "سياق الجدول", "text", false],
    ["voluntary-accessibility-context", "Voluntary accessibility context", "سياق تسهيلات الوصول الاختياري", "textarea", false],
    ["learning-material-file", "Optional learning material", "مادة تعليمية اختيارية", "file", false],
  ],
  "video-animation": [
    ["video-purpose-brief", "Video purpose", "غرض الفيديو", "textarea", true],
    ["source-footage-context", "Source footage context", "سياق اللقطات المصدرية", "textarea", false],
    ["target-duration", "Target duration", "المدة المستهدفة", "text", true],
    ["video-output-context", "Output context", "سياق المخرجات", "textarea", true],
    ["source-media-file", "Source media", "الوسائط المصدرية", "file", false],
  ],
  "writing-translation": [
    ["content-purpose", "Content purpose", "غرض المحتوى", "textarea", true],
    ["source-language-context", "Source language context", "سياق اللغة المصدرية", "text", true],
    ["target-language-context", "Target language context", "سياق اللغة المستهدفة", "text", false],
    ["word-volume", "Word volume", "حجم الكلمات", "text", true],
    ["audience-tone", "Audience and tone", "الجمهور والنبرة", "textarea", true],
    ["source-document-file", "Source document", "المستند المصدري", "file", false],
  ],
})

const GROUP_BRIEF_CONFIG = Object.freeze({
  "admin-customer-support.customer-support": ["issue-taxonomy-and-escalation", "Issue taxonomy and escalation rules", "تصنيف المشكلات وقواعد التصعيد"],
  "admin-customer-support.data-office": ["source-and-output-format", "Source and output format", "تنسيق المصدر والمخرجات"],
  "admin-customer-support.virtual-assistance": ["task-priority-and-cadence", "Task priorities and cadence", "أولويات المهام وتواترها"],
  "architecture-engineering.architecture-design": ["design-stage-and-output-set", "Design stage and output set", "مرحلة التصميم ومجموعة المخرجات"],
  "architecture-engineering.cad-modeling": ["model-detail-and-exchange-format", "Model detail and exchange format", "تفاصيل النموذج وتنسيق التبادل"],
  "architecture-engineering.professional-engineering": ["discipline-and-jurisdiction-boundary", "Discipline and jurisdiction boundary", "حدود التخصص والنطاق القضائي"],
  "business.customer-experience": ["customer-journey-scope", "Customer journey scope", "نطاق رحلة العميل"],
  "business.people-talent": ["people-policy-or-role-scope", "People policy or role scope", "نطاق سياسة الأفراد أو الدور"],
  "business.projects-products": ["project-or-product-artifacts", "Project or product artifacts", "مخرجات المشروع أو المنتج"],
  "business.strategy-operations": ["decision-and-recommendation-scope", "Decision and recommendation scope", "نطاق القرار والتوصيات"],
  "data.ai-ml": ["model-use-and-evaluation-boundary", "Model use and evaluation boundary", "حدود استخدام النموذج وتقييمه"],
  "data.analytics-bi": ["analysis-and-reporting-scope", "Analysis and reporting scope", "نطاق التحليل والتقارير"],
  "data.data-platforms": ["data-platform-and-governance-scope", "Data platform and governance scope", "نطاق منصة البيانات والحوكمة"],
  "digital-marketing.channels-content": ["channel-and-content-scope", "Channel and content scope", "نطاق القنوات والمحتوى"],
  "digital-marketing.commerce-sales": ["commerce-and-sales-artifacts", "Commerce and sales artifacts", "مخرجات التجارة والمبيعات"],
  "digital-marketing.performance-analytics": ["measurement-and-optimization-scope", "Measurement and optimization scope", "نطاق القياس والتحسين"],
  "finance-accounting.accounting-tax": ["accounting-period-and-non-advisory-scope", "Accounting period and non-advisory scope", "الفترة المحاسبية والنطاق غير الاستشاري"],
  "finance-accounting.analysis-planning": ["analysis-horizon-and-assumptions", "Analysis horizon and assumptions", "أفق التحليل والافتراضات"],
  "graphics-design.brand-visual": ["brand-system-and-applications", "Brand system and applications", "نظام العلامة وتطبيقاته"],
  "graphics-design.illustration-print": ["artwork-and-production-specs", "Artwork and production specifications", "مواصفات العمل الفني والإنتاج"],
  "graphics-design.product-digital": ["product-and-interface-output", "Product and interface output", "مخرجات المنتج والواجهة"],
  "local-services.beauty-wellness": ["non-medical-personal-care-scope", "Non-medical personal-care scope", "نطاق العناية الشخصية غير الطبية"],
  "local-services.childcare": ["safeguarding-policy-boundary", "Safeguarding policy boundary without child data", "حدود سياسة الحماية دون بيانات الطفل"],
  "local-services.events-travel": ["event-or-trip-planning-scope", "Event or trip planning scope", "نطاق تخطيط الفعالية أو الرحلة"],
  "local-services.food-catering": ["food-service-format-and-guest-band", "Food service format and guest-count band", "صيغة خدمة الطعام ونطاق عدد الضيوف"],
  "local-services.health-care": ["non-clinical-health-boundary", "Non-clinical scope boundary without health details", "حدود النطاق غير السريري دون تفاصيل صحية"],
  "local-services.home-maintenance": ["property-task-without-address", "Property task without an exact address", "مهمة العقار دون عنوان دقيق"],
  "local-services.real-estate": ["non-transactional-property-scope", "Non-transactional property scope", "نطاق عقاري غير معاملاتي"],
  "local-services.transport": ["transport-planning-without-route-data", "Transport planning without route or identity data", "تخطيط النقل دون بيانات المسار أو الهوية"],
  "music-audio.production-composition": ["composition-and-audio-output", "Composition and audio output", "التأليف والمخرجات الصوتية"],
  "music-audio.voice-podcast": ["voice-or-episode-production-scope", "Voice or episode production scope", "نطاق إنتاج الصوت أو الحلقة"],
  "photography.commercial": ["product-or-property-shot-list", "Product or property shot list", "قائمة لقطات المنتج أو العقار"],
  "photography.people-events": ["subject-and-consent-context", "Subject and consent context", "سياق العناصر والموافقة"],
  "photography.post-production": ["retouching-and-output-scope", "Retouching and output scope", "نطاق التنقيح والمخرجات"],
  "programming-tech.automation-emerging": ["automation-boundary-and-handover", "Automation boundary and handover", "حدود الأتمتة والتسليم"],
  "programming-tech.cloud-devops": ["architecture-or-platform-artifacts", "Architecture or platform artifacts", "مخرجات البنية أو المنصة"],
  "programming-tech.commerce-cms": ["store-or-content-platform-scope", "Store or content-platform scope", "نطاق المتجر أو منصة المحتوى"],
  "programming-tech.qa-security": ["authorized-test-scope", "Authorized test scope", "نطاق الاختبار المصرح به"],
  "programming-tech.software-development": ["application-and-platform-target", "Application and platform target", "هدف التطبيق والمنصة"],
  "programming-tech.web-apps": ["interface-api-and-integration-scope", "Interface, API, and integration scope", "نطاق الواجهة وواجهة البرمجة والتكامل"],
  "tutoring-education.academic": ["learning-support-and-integrity-boundary", "Learning support and academic-integrity boundary", "حدود دعم التعلم والنزاهة الأكاديمية"],
  "tutoring-education.coaching-training": ["coaching-or-training-boundary", "Coaching or training boundary", "حدود الإرشاد أو التدريب"],
  "tutoring-education.language": ["language-pair-and-current-level", "Language pair and current level", "زوج اللغات والمستوى الحالي"],
  "video-animation.animation-vfx": ["animation-or-effects-shot-scope", "Animation or effects shot scope", "نطاق لقطات الرسوم أو المؤثرات"],
  "video-animation.editing-post": ["editing-and-delivery-specs", "Editing and delivery specifications", "مواصفات التحرير والتسليم"],
  "writing-translation.career-research": ["career-or-research-document-scope", "Career or research document scope", "نطاق مستندات المهنة أو البحث"],
  "writing-translation.content": ["content-format-and-purpose", "Content format and purpose", "تنسيق المحتوى وغرضه"],
  "writing-translation.language-localization": ["language-direction-and-localization-scope", "Language direction and localization scope", "اتجاه اللغة ونطاق التوطين"],
})

function briefConstraints(inputType) {
  switch (inputType) {
    case "text":
      return { minLength: 0, maxLength: 500 }
    case "textarea":
      return { minLength: 0, maxLength: 4_000 }
    case "bullets":
      return { maxItems: 20, itemMaxLength: 500 }
    case "links":
      return { maxItems: 10, itemMaxLength: 2_048, fetchBehavior: "NEVER_FETCH" }
    case "file":
      return { maxFiles: 5, maxBytesPerFile: 26_214_400 }
    default:
      throw new Error(`Unsupported brief input type ${inputType}`)
  }
}

function toBriefDefinition(config, sourceKind) {
  const [key, en, ar, inputType] = config
  return {
    key,
    inputType,
    labels: { en, ar },
    helpTextLocalized: {
      en: `Provide only the minimum non-sensitive context needed for ${en.toLowerCase()}.`,
      ar: `قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ ${ar}.`,
    },
    constraints: briefConstraints(inputType),
    ...(inputType === "file" ? { uploadPurpose: "client_brief_attachment" } : {}),
    translationReviewRequired: true,
    sourceKind,
  }
}

const briefDefinitionByKey = new Map()
for (const config of COMMON_BRIEF_CONFIG) {
  const definition = toBriefDefinition(config, "COMMON_REVIEWED_PATTERN")
  briefDefinitionByKey.set(definition.key, definition)
}
for (const configs of Object.values(ROOT_BRIEF_CONFIG)) {
  for (const config of configs) {
    const definition = toBriefDefinition(config, "ROOT_PROFILE")
    briefDefinitionByKey.set(definition.key, definition)
  }
}
for (const [groupKey, [key, en, ar]] of Object.entries(GROUP_BRIEF_CONFIG)) {
  const definition = toBriefDefinition([key, en, ar, "textarea", true], "GROUP_PROFILE")
  briefDefinitionByKey.set(definition.key, { ...definition, groupKey })
}

function classifyExpansion(leafKey, mappings) {
  if (mappings.length === 0) return "NET_NEW"
  if (mappings.length > 1) return "MERGE"
  const [mapping] = mappings
  if (mapping.action === "SPLIT" || mapping.toKeys.length > 1) return "SPLIT_CHILD"
  return mapping.fromKey === leafKey ? "DIRECT_REUSE" : "REKEY"
}

function packageContract(leafKey, pricingModeDefault) {
  if (pricingModeDefault === "packages") {
    return {
      kind: "TIERED",
      minTiers: 1,
      maxTiers: 3,
      requiredTierKeys: ["basic"],
      optionalTierKeys: ["standard", "premium"],
      allowTierGaps: false,
    }
  }
  if (pricingModeDefault === "fixed") {
    return { kind: "FIXED", tierCount: 1 }
  }
  let unitKey = "service-unit"
  if (leafKey === "video-animation.subtitles-captions" || leafKey.startsWith("video-animation.")) unitKey = "media-minute"
  else if (leafKey === "writing-translation.localization") unitKey = "source-word-batch"
  else if (leafKey.includes("cad-drafting")) unitKey = "drawing-sheet"
  else if (leafKey.includes("bim-modeling")) unitKey = "model-element-batch"
  else if (leafKey.includes("three-d-rendering")) unitKey = "render"
  else if (leafKey.startsWith("photography.")) unitKey = "image"
  else if (leafKey.includes("data-entry") || leafKey.includes("data-labeling") || leafKey.startsWith("finance-accounting.")) unitKey = "record-batch"
  else if (leafKey === "tutoring-education.professional-training") unitKey = "training-unit"
  return { kind: "FIXED_UNIT", tierCount: 1, unitKey, minQuantity: 1, maxQuantity: 10_000 }
}

function resolvedServiceType(leafKey, sourceSpecs) {
  const override = SERVICE_TYPE_OVERRIDES.get(leafKey)
  if (override) {
    return {
      serviceTypeRequirement: "REQUIRED",
      serviceTypeGroupKey: override[0],
      allowedServiceTypeValues: override[1],
    }
  }
  const required = sourceSpecs.map((spec) => spec.serviceType).filter((item) => item?.required)
  const groupKeys = unique(required.map((item) => item.groupKey))
  if (required.length === 0 || groupKeys.length !== 1) {
    return {
      serviceTypeRequirement: "NONE",
      serviceTypeGroupKey: null,
      allowedServiceTypeValues: [],
    }
  }
  return {
    serviceTypeRequirement: "REQUIRED",
    serviceTypeGroupKey: groupKeys[0],
    allowedServiceTypeValues: unique(required.flatMap((item) => item.allowedValues ?? [])),
  }
}

const B2B_RECORDS = Object.values(vocabulary.registries).flat()
const ACTIVE_B2B_IDS = new Set(
  B2B_RECORDS.filter((record) => !record.replacementMetadata?.canonicalId).map((record) => record.id)
)
const DEFERRED_ROWS = migration.mappings.filter((row) => row.proposedAction === "REVIEW_REQUIRED")
if (DEFERRED_ROWS.length !== 65) throw new Error("B2B deferred source count drift")

const roots = structure.categories.filter((category) => category.nodeType === "root")
const groups = structure.categories.filter((category) => category.nodeType === "group")
const leaves = structure.categories.filter(
  (category) => category.nodeType === "leaf" && category.isLeaf && category.selectable
)
if (structure.categories.length !== 198 || roots.length !== 14 || groups.length !== 48 || leaves.length !== 136) {
  throw new Error("Structure cardinality drift")
}

const categoryByKey = new Map(structure.categories.map((category) => [category.key, category]))
const expansionLeaves = leaves.map((leaf) => {
  const group = categoryByKey.get(leaf.parentKey)
  const root = group ? categoryByKey.get(group.parentKey) : undefined
  if (!group || group.nodeType !== "group" || !root || root.nodeType !== "root") {
    throw new Error(`${leaf.key}: invalid root/group ancestry`)
  }
  const sourceMappings = structure.categoryMigration.mappings.filter((mapping) =>
    mapping.toKeys.includes(leaf.key)
  )
  const sourceLegacyLeafKeys = unique(sourceMappings.map((mapping) => mapping.fromKey))
  const sourceSpecs = sourceLegacyLeafKeys.map((key) => legacyGig.categorySpecs[key]).filter(Boolean)
  const expansionMode = classifyExpansion(leaf.key, sourceMappings)
  const profile = ROOT_GIG_PROFILES[root.key]
  if (!profile) throw new Error(`${leaf.key}: missing root Gig profile`)

  const sourceRequired = sourceSpecs.flatMap((spec) => spec.metadata.required ?? [])
  const sourceOptional = sourceSpecs.flatMap((spec) => spec.metadata.optional ?? [])
  const sourceAugments = sourceLegacyLeafKeys.flatMap(
    (sourceKey) => legacyGig.subcategoryAugmentKeys[sourceKey] ?? []
  )
  const metadataRequiredKeys = unique(sourceSpecs.length ? sourceRequired : profile.required).filter(
    (key) => key !== "payments"
  )
  const metadataOptionalKeys = unique(sourceSpecs.length ? sourceOptional : profile.optional).filter(
    (key) => key !== "payments" && !metadataRequiredKeys.includes(key)
  )
  const augmentKeys = unique(sourceSpecs.length ? sourceAugments : profile.augment).filter(
    (key) => key !== "payments"
  )
  const featureRowKeys = unique(
    sourceSpecs.length ? sourceSpecs.flatMap((spec) => spec.featureRows ?? []) : profile.features
  )
  const allowedExtraKeys = unique(
    sourceSpecs.length ? sourceSpecs.flatMap((spec) => spec.allowedExtras ?? []) : profile.extras
  )
  const sourcePricingModes = unique(sourceSpecs.map((spec) => spec.pricingModeDefault))
  const pricingModeDefault =
    PRICING_OVERRIDES.get(leaf.key) ??
    (sourcePricingModes.length === 1 ? sourcePricingModes[0] : profile.pricingModeDefault)

  const commonFields = COMMON_BRIEF_CONFIG
  const rootFields = ROOT_BRIEF_CONFIG[root.key]
  const groupConfig = GROUP_BRIEF_CONFIG[group.key]
  if (!rootFields || !groupConfig) throw new Error(`${leaf.key}: missing Brief profile`)
  const groupFields = [[...groupConfig, "textarea", true]]
  const configs = [...commonFields, ...rootFields, ...groupFields]
  const fieldKeys = unique(configs.map(([key]) => key))
  const categorySpecificFieldKeys = unique([...rootFields, ...groupFields].map(([key]) => key))
  const requiredFieldKeys = unique(configs.filter((config) => config[4]).map(([key]) => key))
  const fileFieldKeys = unique(
    configs.filter((config) => config[3] === "file").map(([key]) => key)
  )

  const optionalResolvedTargetIds = sorted(
    B2B_RECORDS.filter(
      (record) =>
        ACTIVE_B2B_IDS.has(record.id) && record.applicableCategoryKeys.includes(leaf.key)
    ).map((record) => record.id)
  )
  const deferredSourceIds = sorted(
    DEFERRED_ROWS.filter((row) => row.categoryApplicability.includes(leaf.key)).map(
      (row) => row.sourceSkillId
    )
  )
  const safetyReviewRequired =
    leaf.launchGate !== "STANDARD_POLICY_REVIEW" ||
    root.key === "local-services" ||
    root.key === "finance-accounting" ||
    /cybersecurity|data-labeling|data-governance|machine-learning|generative-ai|ai-agents|model-integration|academic|tutoring/.test(
      leaf.key
    )
  const credentialPolicyRequired =
    leaf.launchGate !== "STANDARD_POLICY_REVIEW" ||
    root.key === "finance-accounting" ||
    /engineering-consulting|cybersecurity|legal-consulting|childcare|medical|mental-health|physical-therapy|real-estate|transportation/.test(
      leaf.key
    )

  return {
    leafKey: leaf.key,
    rootKey: root.key,
    groupKey: group.key,
    labels: leaf.labels,
    structureLaunchGate: leaf.launchGate,
    nativeReviewRequired: leaf.nativeReviewRequired,
    sourceLegacyLeafKeys,
    expansionMode,
    gigSchema: {
      pricingModeDefault,
      packageContract: packageContract(leaf.key, pricingModeDefault),
      metadataRequiredKeys,
      metadataOptionalKeys,
      augmentKeys,
      featureRowKeys,
      allowedExtraKeys,
      ...resolvedServiceType(leaf.key, sourceSpecs),
      rationale: `${expansionMode} composition from explicit ${root.key}/${group.key} authority; candidate-only and non-runtime.`,
    },
    clientBrief: {
      inheritedSourceKeys: sourceLegacyLeafKeys,
      fieldKeys,
      categorySpecificFieldKeys,
      requiredFieldKeys,
      fileFieldKeys,
      rationale: `Common requirements plus explicit ${root.key} and ${group.key} profiles; files are optional governed uploads.`,
    },
    vocabularyDependencies: {
      requiredResolvedTargetIds: [],
      optionalResolvedTargetIds,
      deferredSourceIds,
    },
    policy: {
      translationReviewRequired: true,
      safetyReviewRequired,
      credentialPolicyRequired,
      launchAvailabilityDeferred: true,
      notes: [
        "Schema presence does not imply launch availability, provider verification, payment behavior, or runtime activation.",
        "Do not collect contact, payment, secret, credential, precise-address, identity-document, diagnosis, or raw-storage data.",
      ],
    },
  }
})

function addDefinitionProvenance(definition, contributingLeafKeys, kind) {
  return {
    ...definition,
    provenance: {
      kind,
      sourceAuthorityIds: [structure.release.id, legacyGig.release.id, legacyBrief.release.id],
      contributingLeafKeys: sorted(contributingLeafKeys),
    },
  }
}

const plannedMetadataFields = METADATA_DEFINITIONS.map((definition) =>
  addDefinitionProvenance(
    definition,
    expansionLeaves
      .filter((leaf) =>
        [
          ...leaf.gigSchema.metadataRequiredKeys,
          ...leaf.gigSchema.metadataOptionalKeys,
          ...leaf.gigSchema.augmentKeys,
        ].includes(definition.key)
      )
      .map((leaf) => leaf.leafKey),
    "VNX1_C_METADATA_DEFINITION"
  )
)

const plannedFeatureRows = FEATURE_DEFINITIONS.map((definition) =>
  addDefinitionProvenance(
    definition,
    expansionLeaves
      .filter((leaf) => leaf.gigSchema.featureRowKeys.includes(definition.key))
      .map((leaf) => leaf.leafKey),
    "VNX1_C_PACKAGE_FEATURE_DEFINITION"
  )
)

const plannedExtras = EXTRA_DEFINITIONS.map((definition) =>
  addDefinitionProvenance(
    definition,
    expansionLeaves
      .filter((leaf) => leaf.gigSchema.allowedExtraKeys.includes(definition.key))
      .map((leaf) => leaf.leafKey),
    "VNX1_C_EXTRA_DEFINITION"
  )
)

const plannedBriefFields = [...briefDefinitionByKey.values()].map((definition) =>
  addDefinitionProvenance(
    definition,
    expansionLeaves
      .filter((leaf) => leaf.clientBrief.fieldKeys.includes(definition.key))
      .map((leaf) => leaf.leafKey),
    "VNX1_C_CLIENT_BRIEF_FIELD_DEFINITION"
  )
)

const countBy = (items, selector) =>
  Object.fromEntries(
    [...new Set(items.map(selector))]
      .sort((left, right) => left.localeCompare(right))
      .map((value) => [value, items.filter((item) => selector(item) === value).length])
  )

const authority = {
  schema: "service-gig-brief-vnext-leaf-expansion-authority/v1",
  release: {
    id: RELEASE_ID,
    domain: "services",
    version: "0.1.0-candidate.1",
    status: "candidate",
    generatedAt: RUN_DATE,
    timezone: "Asia/Riyadh",
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
  pinnedAuthorities: {
    structureCandidate: {
      id: structure.release.id,
      version: structure.release.version,
      artifactPath: PATHS.structure,
      sha256: EXPECTED_SHA256.structure,
    },
    b2bVocabularyCandidate: {
      id: vocabulary.release.id,
      version: vocabulary.release.version,
      artifactPath: PATHS.vocabulary,
      sha256: EXPECTED_SHA256.vocabulary,
    },
    b2bMigrationCandidate: {
      id: migration.release.id,
      version: migration.release.version,
      artifactPath: PATHS.migration,
      sha256: EXPECTED_SHA256.migration,
    },
    b2bAuthorityManifest: {
      id: b2bManifest.release.id,
      version: b2bManifest.release.version,
      artifactPath: PATHS.b2bManifest,
      sha256: EXPECTED_SHA256.b2bManifest,
    },
    legacyGigSchema: {
      id: legacyGig.release.id,
      version: legacyGig.release.version,
      artifactPath: PATHS.legacyGig,
      sha256: EXPECTED_SHA256.legacyGig,
    },
    legacyBriefSchema: {
      id: legacyBrief.release.id,
      version: legacyBrief.release.version,
      artifactPath: PATHS.legacyBrief,
      sha256: EXPECTED_SHA256.legacyBrief,
    },
  },
  definitionPlan: {
    metadataFields: plannedMetadataFields,
    featureRows: plannedFeatureRows,
    extras: plannedExtras,
    briefFields: plannedBriefFields,
  },
  leaves: expansionLeaves,
  summary: {
    structureNodeCount: structure.categories.length,
    rootCount: roots.length,
    groupCount: groups.length,
    leafCount: expansionLeaves.length,
    expansionModeCounts: countBy(expansionLeaves, (leaf) => leaf.expansionMode),
    pricingModeCounts: countBy(expansionLeaves, (leaf) => leaf.gigSchema.pricingModeDefault),
    serviceTypeRequiredLeafCount: expansionLeaves.filter(
      (leaf) => leaf.gigSchema.serviceTypeRequirement === "REQUIRED"
    ).length,
    translationReviewLeafCount: expansionLeaves.filter(
      (leaf) => leaf.policy.translationReviewRequired
    ).length,
    safetyReviewLeafCount: expansionLeaves.filter((leaf) => leaf.policy.safetyReviewRequired)
      .length,
    credentialPolicyLeafCount: expansionLeaves.filter(
      (leaf) => leaf.policy.credentialPolicyRequired
    ).length,
    plannedNewMetadataFieldCount: plannedMetadataFields.length,
    plannedNewFeatureRowCount: plannedFeatureRows.length,
    plannedNewExtraCount: plannedExtras.length,
    plannedBriefFieldCount: plannedBriefFields.length,
    b2bDeferredSourceCount: DEFERRED_ROWS.length,
    deferredVocabularyPromotedCount: expansionLeaves.reduce(
      (total, leaf) => total + leaf.vocabularyDependencies.requiredResolvedTargetIds.length,
      0
    ),
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
}

  return authority
}

function main() {
  const authority = buildVnx1CLeafExpansionAuthority()
  const result = writeImmutableJson(OUTPUT_PATH, authority, { releaseId: RELEASE_ID })
  console.log(JSON.stringify({ artifact: result, summary: authority.summary }, null, 2))
}

const invokedUrl = process.argv[1]
  ? pathToFileURL(process.argv[1]).href
  : undefined
if (invokedUrl === import.meta.url) main()
