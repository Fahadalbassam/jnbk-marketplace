import latinAllowlistJson from "@/data/taxonomy/services/brief-editorial-latin-allowlist.json"

export const BRIEF_EDITORIAL_LATIN_ALLOWLIST = Object.freeze(
  [...latinAllowlistJson.tokens]
) as readonly string[]

const CANONICAL_LATIN_TOKEN_SET = new Set(
  BRIEF_EDITORIAL_LATIN_ALLOWLIST.map((token) => token.toLowerCase())
)

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/
const LATIN_WORD_RE = /[A-Za-z]{2,}/g

export type BriefTranslationUnit = Readonly<{
  categoryKey: string
  sectionKey: string
  enLabel: string
  enHelp: string
  arLabel: string
  arHelp: string
  allowedLatinTokens?: readonly string[]
}>

export type BriefArabicQualityReport = Readonly<{
  missingTranslations: readonly string[]
  englishFallback: readonly string[]
  arabicEqualsEnglish: readonly string[]
  mixedLanguageLabels: readonly string[]
  mixedLanguageHelp: readonly string[]
  disallowedLatinTokens: readonly string[]
  blankArabicLabels: readonly string[]
  blankArabicHelpWhereEnglishPresent: readonly string[]
  unapprovedFieldLatinTokens: readonly string[]
}>

function normalizeComparable(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase()
}

export function normalizeLatinToken(token: string): string {
  return token.normalize("NFKC").trim()
}

export function validateFieldLatinTokens(
  tokens: readonly string[] | undefined,
  context: string
): readonly string[] {
  if (!tokens?.length) {
    return Object.freeze([])
  }
  const normalized = new Map<string, string>()
  for (const token of tokens) {
    const value = normalizeLatinToken(token)
    if (!value) {
      throw new Error(`Blank Latin token in ${context}`)
    }
    const key = value.toLowerCase()
    if (!CANONICAL_LATIN_TOKEN_SET.has(key)) {
      throw new Error(`Unapproved Latin token in ${context}: ${value}`)
    }
    normalized.set(key, value)
  }
  return Object.freeze([...normalized.values()])
}

function isAllowedLatinToken(
  word: string,
  allowedLatinTokens: readonly string[] | undefined
): boolean {
  const normalizedWord = word.toLowerCase()
  if (CANONICAL_LATIN_TOKEN_SET.has(normalizedWord)) {
    return true
  }
  return (allowedLatinTokens ?? []).some(
    (token) => normalizedWord === normalizeLatinToken(token).toLowerCase()
  )
}

function disallowedLatinWords(
  value: string,
  allowedLatinTokens: readonly string[] | undefined
): readonly string[] {
  const words = value.match(LATIN_WORD_RE) ?? []
  return words.filter((word) => !isAllowedLatinToken(word, allowedLatinTokens))
}

export function collectBriefTranslationUnits(
  categoryBriefSpecs: Readonly<
    Record<string, readonly Readonly<Record<string, unknown>>[]>
  >
): readonly BriefTranslationUnit[] {
  const units: BriefTranslationUnit[] = []
  for (const [categoryKey, fields] of Object.entries(categoryBriefSpecs)) {
    for (const field of fields) {
      const labels = field.labels as { en?: string; ar?: string } | undefined
      const help = field.helpTextLocalized as { en?: string; ar?: string } | undefined
      const review = field.translationReview as
        | { allowedLatinTokens?: readonly string[] }
        | undefined
      const enLabel = (labels?.en ?? String(field.sectionKey ?? "")).trim()
      const enHelp = (help?.en ?? "").trim()
      const arLabel = (labels?.ar ?? "").trim()
      const arHelp = (help?.ar ?? "").trim()
      units.push({
        categoryKey,
        sectionKey: String(field.sectionKey),
        enLabel,
        enHelp,
        arLabel,
        arHelp,
        allowedLatinTokens: review?.allowedLatinTokens,
      })
    }
  }
  return Object.freeze(units)
}

export function collectUniqueBriefTranslationUnits(
  categoryBriefSpecs: Readonly<
    Record<string, readonly Readonly<Record<string, unknown>>[]>
  >
): readonly BriefTranslationUnit[] {
  const byTuple = new Map<string, BriefTranslationUnit>()
  for (const unit of collectBriefTranslationUnits(categoryBriefSpecs)) {
    const tupleKey = `${unit.sectionKey}|${unit.enLabel}|${unit.enHelp}`
    const existing = byTuple.get(tupleKey)
    if (existing) {
      if (existing.arLabel !== unit.arLabel || existing.arHelp !== unit.arHelp) {
        throw new Error(`Conflicting Arabic translation for tuple: ${tupleKey}`)
      }
      continue
    }
    byTuple.set(tupleKey, unit)
  }
  return Object.freeze([...byTuple.values()])
}

export function auditBriefArabicQuality(
  units: readonly BriefTranslationUnit[]
): BriefArabicQualityReport {
  const missingTranslations: string[] = []
  const englishFallback: string[] = []
  const arabicEqualsEnglish: string[] = []
  const mixedLanguageLabels: string[] = []
  const mixedLanguageHelp: string[] = []
  const disallowedLatinTokens: string[] = []
  const blankArabicLabels: string[] = []
  const blankArabicHelpWhereEnglishPresent: string[] = []
  const unapprovedFieldLatinTokens: string[] = []

  const seen = new Set<string>()
  for (const unit of units) {
    const tupleKey = `${unit.sectionKey}|${unit.enLabel}|${unit.enHelp}`
    if (seen.has(tupleKey)) {
      continue
    }
    seen.add(tupleKey)

    if (!unit.arLabel) {
      blankArabicLabels.push(tupleKey)
    }
    if (unit.enHelp && !unit.arHelp) {
      blankArabicHelpWhereEnglishPresent.push(tupleKey)
    }
    if (
      unit.enLabel &&
      normalizeComparable(unit.enLabel) === normalizeComparable(unit.arLabel)
    ) {
      arabicEqualsEnglish.push(tupleKey)
    }
    if (unit.enHelp && normalizeComparable(unit.enHelp) === normalizeComparable(unit.arHelp)) {
      englishFallback.push(tupleKey)
    }
    if (
      unit.enLabel &&
      !ARABIC_SCRIPT_RE.test(unit.arLabel) &&
      !(unit.allowedLatinTokens?.length ?? 0)
    ) {
      mixedLanguageLabels.push(tupleKey)
    }
    if (unit.enHelp && !ARABIC_SCRIPT_RE.test(unit.arHelp)) {
      mixedLanguageHelp.push(tupleKey)
    }
    for (const token of unit.allowedLatinTokens ?? []) {
      const normalized = normalizeLatinToken(token)
      if (!CANONICAL_LATIN_TOKEN_SET.has(normalized.toLowerCase())) {
        unapprovedFieldLatinTokens.push(`${tupleKey}:${normalized}`)
      }
    }
    for (const word of disallowedLatinWords(unit.arLabel, unit.allowedLatinTokens)) {
      disallowedLatinTokens.push(`${tupleKey}:label:${word}`)
    }
    for (const word of disallowedLatinWords(unit.arHelp, unit.allowedLatinTokens)) {
      disallowedLatinTokens.push(`${tupleKey}:help:${word}`)
    }
    if (!unit.sectionKey || !unit.enLabel) {
      missingTranslations.push(tupleKey)
    }
  }

  return Object.freeze({
    missingTranslations: Object.freeze(missingTranslations),
    englishFallback: Object.freeze(englishFallback),
    arabicEqualsEnglish: Object.freeze(arabicEqualsEnglish),
    mixedLanguageLabels: Object.freeze(mixedLanguageLabels),
    mixedLanguageHelp: Object.freeze(mixedLanguageHelp),
    disallowedLatinTokens: Object.freeze(disallowedLatinTokens),
    blankArabicLabels: Object.freeze(blankArabicLabels),
    blankArabicHelpWhereEnglishPresent: Object.freeze(
      blankArabicHelpWhereEnglishPresent
    ),
    unapprovedFieldLatinTokens: Object.freeze(unapprovedFieldLatinTokens),
  })
}

export function assertBriefArabicQualityClean(
  report: BriefArabicQualityReport
): void {
  const findings = Object.entries(report).flatMap(([key, values]) =>
    values.length > 0 ? [`${key}:${values.length}`] : []
  )
  if (findings.length > 0) {
    throw new Error(`Brief Arabic quality findings: ${findings.join(", ")}`)
  }
}
