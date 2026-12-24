import "server-only"

import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import type { Db } from "mongodb"

import {
  hashProviderAgreementContent,
  isProviderAgreementContentByLocale,
  isProviderAgreementVersionAuthority,
  PROVIDER_AGREEMENT_KEY,
  type ProviderAgreementVersionAuthority,
} from "@/lib/domain/providers/provider-agreement"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import {
  indexMetadataMatchesManifest,
  planIndexes,
  type ExistingIndexMetadata,
} from "@/lib/db/index-planner"
import {
  PROVIDER_AGREEMENT_VERSION_KEY_VERSION_INDEX,
  ProviderAgreementVersionRepository,
} from "@/lib/db/repositories/provider-agreement-version.repository"
import type {
  CreateProviderAgreementVersionInput,
  ProviderAgreementVersionDocument,
} from "@/lib/db/repositories/provider-agreement-version-document"
import type {
  RepositoryContext,
  RepositoryResult,
} from "@/lib/db/repositories/repository.types"

export const PROVIDER_AGREEMENT_V1_VERSION = "1.0.0" as const
export const PROVIDER_AGREEMENT_V1_EXPECTED_CONTENT_HASH =
  "31906ab08d6af857da7c2968c09dfef21d74c326c95b1e2a41dce896371b364e" as const
export const PROVIDER_AGREEMENT_V1_EFFECTIVE_AT_RIYADH =
  "2026-08-24T18:30:00+03:00" as const
export const PROVIDER_AGREEMENT_V1_EFFECTIVE_AT_UTC =
  "2026-08-24T15:30:00.000Z" as const

export const PROVIDER_AGREEMENT_V1_OPERATOR_EN = "Fahad Adeeb albassam" as const
export const PROVIDER_AGREEMENT_V1_OPERATOR_AR = "فهد اديب البسام" as const
export const PROVIDER_AGREEMENT_V1_CONTACT = "contact@jnbk.sa" as const
export const PROVIDER_AGREEMENT_V1_SUPPORT = "support@jnbk.sa" as const
export const PROVIDER_AGREEMENT_V1_OLD_LEGAL_CONTACT = "legal@jnbk.sa" as const
export const PROVIDER_AGREEMENT_V1_NATIONAL_ADDRESS_SHORT_CODE =
  "XXXX0000" as const

export const PROVIDER_AGREEMENT_V1_SOURCE_PATHS = Object.freeze({
  en: "data/legal/provider-agreement/1.0.0/en.txt",
  ar: "data/legal/provider-agreement/1.0.0/ar.txt",
}) as Readonly<{ en: string; ar: string }>

export const P2B_PROVIDER_AGREEMENT_V1_RUNTIME_INDEX_PRECONDITION_NOT_PROVEN =
  "P2B_PROVIDER_AGREEMENT_V1_RUNTIME_INDEX_PRECONDITION_NOT_PROVEN" as const
export const P2B_PROVIDER_AGREEMENT_V1_REGISTRATION_READ_FAILED =
  "P2B_PROVIDER_AGREEMENT_V1_REGISTRATION_READ_FAILED" as const
export const P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT =
  "P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT" as const
export const P2B_PROVIDER_AGREEMENT_V1_SAME_EFFECTIVE_TIME_CONFLICT =
  "P2B_PROVIDER_AGREEMENT_V1_SAME_EFFECTIVE_TIME_CONFLICT" as const
export const P2B_PROVIDER_AGREEMENT_V1_WRITE_OUTCOME_UNCERTAIN =
  "P2B_PROVIDER_AGREEMENT_V1_WRITE_OUTCOME_UNCERTAIN" as const
export const P2B_PROVIDER_AGREEMENT_V1_WRITE_FAILED =
  "P2B_PROVIDER_AGREEMENT_V1_WRITE_FAILED" as const

export type ProviderAgreementV1RegistrationMode = "dry-run" | "apply"

export type ProviderAgreementV1RegistrationFailureCode =
  | typeof P2B_PROVIDER_AGREEMENT_V1_RUNTIME_INDEX_PRECONDITION_NOT_PROVEN
  | typeof P2B_PROVIDER_AGREEMENT_V1_REGISTRATION_READ_FAILED
  | typeof P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT
  | typeof P2B_PROVIDER_AGREEMENT_V1_SAME_EFFECTIVE_TIME_CONFLICT
  | typeof P2B_PROVIDER_AGREEMENT_V1_WRITE_OUTCOME_UNCERTAIN
  | typeof P2B_PROVIDER_AGREEMENT_V1_WRITE_FAILED

export type ProviderAgreementV1CanonicalContent = Readonly<{
  en: string
  ar: string
}>

export type ProviderAgreementV1IndexMetadata = ExistingIndexMetadata

type ProviderAgreementV1SessionContext = Pick<RepositoryContext, "session">

export type ProviderAgreementV1RegistrationStore = Readonly<{
  listVersionIndexes(): Promise<readonly ProviderAgreementV1IndexMetadata[]>
  findByAgreementKeyVersion(): Promise<
    RepositoryResult<readonly ProviderAgreementVersionDocument[]>
  >
  findByEffectiveAt(
    effectiveAt: Date
  ): Promise<RepositoryResult<readonly ProviderAgreementVersionDocument[]>>
  create(
    input: CreateProviderAgreementVersionInput
  ): Promise<RepositoryResult<ProviderAgreementVersionDocument>>
}>

export type ProviderAgreementV1RegistrationTarget = Readonly<{
  environmentClassification: string
  databaseLogicalName: string
  collectionName: "provider_agreement_versions"
}>

type RegistrationResultBase = Readonly<{
  mode: ProviderAgreementV1RegistrationMode
  agreementKey: typeof PROVIDER_AGREEMENT_KEY
  version: typeof PROVIDER_AGREEMENT_V1_VERSION
  contentHash: string
  effectiveAt: string
  existingState:
    "UNKNOWN" | "NONE" | "EXACT" | "CONFLICT" | "SAME_EFFECTIVE_TIME_CONFLICT"
  wouldInsert: boolean
  runtimeIndexPreconditionProven: boolean
  dbMutationPerformed: boolean
}>

export type ProviderAgreementV1RegistrationResult =
  | (RegistrationResultBase &
      Readonly<{
        ok: true
        status: "DRY_RUN" | "ALREADY_REGISTERED" | "APPLIED"
      }>)
  | (RegistrationResultBase &
      Readonly<{
        ok: false
        status: "REFUSED"
        code:
          | typeof P2B_PROVIDER_AGREEMENT_V1_RUNTIME_INDEX_PRECONDITION_NOT_PROVEN
          | typeof P2B_PROVIDER_AGREEMENT_V1_REGISTRATION_READ_FAILED
          | typeof P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT
          | typeof P2B_PROVIDER_AGREEMENT_V1_SAME_EFFECTIVE_TIME_CONFLICT
          | typeof P2B_PROVIDER_AGREEMENT_V1_WRITE_OUTCOME_UNCERTAIN
          | typeof P2B_PROVIDER_AGREEMENT_V1_WRITE_FAILED
      }>)

function effectiveAt(): Date {
  return new Date(PROVIDER_AGREEMENT_V1_EFFECTIVE_AT_UTC)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Canonicalize approved legal text without changing contractual whitespace or
 * punctuation. This is intentionally separate from the existing hash helper:
 * P2B canonicalizes source bytes first, then uses the P2A hash contract.
 */
export function canonicalizeProviderAgreementText(value: string): string {
  if (typeof value !== "string") {
    throw new TypeError("Provider agreement content must be text")
  }

  const withoutLeadingBom = value.startsWith("\uFEFF") ? value.slice(1) : value

  return withoutLeadingBom.normalize("NFC").replace(/\r\n?/gu, "\n")
}

export function canonicalizeProviderAgreementContent(
  value: unknown
): ProviderAgreementV1CanonicalContent {
  if (!isRecord(value)) {
    throw new TypeError("Provider agreement content must contain en and ar")
  }

  const keys = Object.keys(value)
  if (
    keys.length !== 2 ||
    !Object.prototype.hasOwnProperty.call(value, "en") ||
    !Object.prototype.hasOwnProperty.call(value, "ar")
  ) {
    throw new TypeError("Provider agreement content must contain en and ar")
  }

  const canonical = Object.freeze({
    en: canonicalizeProviderAgreementText(value.en as string),
    ar: canonicalizeProviderAgreementText(value.ar as string),
  })

  if (!isProviderAgreementContentByLocale(canonical)) {
    throw new TypeError("Provider agreement content must contain en and ar")
  }

  return canonical
}

function assertContainsApprovedFacts(
  contentByLocale: ProviderAgreementV1CanonicalContent
): void {
  const en = contentByLocale.en
  const ar = contentByLocale.ar

  const requiredFragments = [
    `Agreement Key: ${PROVIDER_AGREEMENT_KEY}`,
    `Version: ${PROVIDER_AGREEMENT_V1_VERSION}`,
    `Operator: ${PROVIDER_AGREEMENT_V1_OPERATOR_EN}`,
    `Legal Contact: ${PROVIDER_AGREEMENT_V1_CONTACT}`,
    `Complaints and Support: ${PROVIDER_AGREEMENT_V1_SUPPORT}`,
    `National Address Short Code: ${PROVIDER_AGREEMENT_V1_NATIONAL_ADDRESS_SHORT_CODE}`,
  ]
  if (requiredFragments.some((fragment) => !en.includes(fragment))) {
    throw new Error("Provider Agreement v1 English source facts are invalid")
  }

  const requiredArabicFragments = [
    `مفتاح الاتفاقية: ${PROVIDER_AGREEMENT_KEY}`,
    "الإصدار: 1.0.0",
    `المشغل: ${PROVIDER_AGREEMENT_V1_OPERATOR_AR}`,
    `البريد القانوني: ${PROVIDER_AGREEMENT_V1_CONTACT}`,
    `الشكاوى والدعم: ${PROVIDER_AGREEMENT_V1_SUPPORT}`,
    `العنوان الوطني المختصر: ${PROVIDER_AGREEMENT_V1_NATIONAL_ADDRESS_SHORT_CODE}`,
  ]
  if (requiredArabicFragments.some((fragment) => !ar.includes(fragment))) {
    throw new Error("Provider Agreement v1 Arabic source facts are invalid")
  }

  if (
    en.includes(PROVIDER_AGREEMENT_V1_OLD_LEGAL_CONTACT) ||
    ar.includes(PROVIDER_AGREEMENT_V1_OLD_LEGAL_CONTACT)
  ) {
    throw new Error("Provider Agreement v1 contains the retired legal mailbox")
  }
}

export function buildProviderAgreementV1Authority(
  value: unknown
): ProviderAgreementVersionAuthority {
  const contentByLocale = canonicalizeProviderAgreementContent(value)
  assertContainsApprovedFacts(contentByLocale)

  const contentHash = hashProviderAgreementContent(contentByLocale)
  if (contentHash !== PROVIDER_AGREEMENT_V1_EXPECTED_CONTENT_HASH) {
    throw new Error(
      "Provider Agreement v1 content hash does not match owner-approved authority"
    )
  }

  const authority = Object.freeze({
    agreementKey: PROVIDER_AGREEMENT_KEY,
    version: PROVIDER_AGREEMENT_V1_VERSION,
    publicationState: "PUBLISHED" as const,
    effectiveAt: effectiveAt(),
    contentByLocale,
    contentHash,
  })

  if (!isProviderAgreementVersionAuthority(authority)) {
    throw new Error("Provider Agreement v1 authority failed integrity checks")
  }

  return authority
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw new Error("Provider Agreement v1 source is not valid UTF-8")
  }
}

export async function loadProviderAgreementV1Authority(
  projectRoot = process.cwd()
): Promise<ProviderAgreementVersionAuthority> {
  const [englishBytes, arabicBytes] = await Promise.all([
    readFile(resolve(projectRoot, PROVIDER_AGREEMENT_V1_SOURCE_PATHS.en)),
    readFile(resolve(projectRoot, PROVIDER_AGREEMENT_V1_SOURCE_PATHS.ar)),
  ])

  return buildProviderAgreementV1Authority({
    en: decodeUtf8(englishBytes),
    ar: decodeUtf8(arabicBytes),
  })
}

export function createProviderAgreementV1Document(
  authority: ProviderAgreementVersionAuthority,
  createdAt: Date
): ProviderAgreementVersionDocument {
  if (
    !isProviderAgreementVersionAuthority(authority) ||
    !(createdAt instanceof Date) ||
    !Number.isFinite(createdAt.getTime())
  ) {
    throw new TypeError("Provider Agreement v1 document input is invalid")
  }

  return Object.freeze({
    ...authority,
    _id: `provider-agreement-${authority.version}-${authority.contentHash}`,
    createdAt: new Date(createdAt.getTime()),
  })
}

function providerAgreementV1KeyVersionIndexDefinition() {
  const definition = INDEX_MANIFEST.find(
    (entry) => entry.name === PROVIDER_AGREEMENT_VERSION_KEY_VERSION_INDEX
  )
  if (!definition) {
    throw new Error(
      "Provider Agreement v1 key/version index manifest entry is missing"
    )
  }
  return definition
}

function readProviderAgreementVersionIndex(
  entry: Readonly<Record<string, unknown>>
): ProviderAgreementV1IndexMetadata | null {
  const { name, key } = entry
  if (typeof name !== "string" || typeof key !== "object" || key === null) {
    return null
  }

  return Object.freeze({
    name,
    key: key as Readonly<Record<string, number>>,
    ...(typeof entry.unique === "boolean" ? { unique: entry.unique } : {}),
    ...(typeof entry.sparse === "boolean" ? { sparse: entry.sparse } : {}),
    ...(typeof entry.expireAfterSeconds === "number"
      ? { expireAfterSeconds: entry.expireAfterSeconds }
      : {}),
    ...(entry.partialFilterExpression === undefined
      ? {}
      : {
          partialFilterExpression:
            entry.partialFilterExpression as Readonly<Record<string, unknown>>,
        }),
    ...(entry.collation === undefined
      ? {}
      : { collation: entry.collation as Readonly<Record<string, unknown>> }),
    ...(typeof entry.hidden === "boolean" ? { hidden: entry.hidden } : {}),
  })
}

export function isProviderAgreementV1RuntimeIndexProven(
  indexes: readonly ProviderAgreementV1IndexMetadata[]
): boolean {
  const desired = providerAgreementV1KeyVersionIndexDefinition()
  const plan = planIndexes([desired], indexes)

  if (plan.items.some((item) => item.status === "satisfied")) {
    return true
  }

  return indexes.some((index) =>
    indexMetadataMatchesManifest(desired, index)
  )
}

function sameAuthority(
  document: ProviderAgreementVersionDocument,
  authority: ProviderAgreementVersionAuthority
): boolean {
  return (
    document.agreementKey === authority.agreementKey &&
    document.version === authority.version &&
    document.publicationState === authority.publicationState &&
    document.effectiveAt.getTime() === authority.effectiveAt.getTime() &&
    document.contentHash === authority.contentHash &&
    document.contentByLocale.en === authority.contentByLocale.en &&
    document.contentByLocale.ar === authority.contentByLocale.ar
  )
}

function baseResult(
  mode: ProviderAgreementV1RegistrationMode,
  authority: ProviderAgreementVersionAuthority,
  overrides: Partial<RegistrationResultBase> = {}
): RegistrationResultBase {
  return {
    mode,
    agreementKey: authority.agreementKey,
    version: PROVIDER_AGREEMENT_V1_VERSION,
    contentHash: authority.contentHash,
    effectiveAt: authority.effectiveAt.toISOString(),
    existingState: "UNKNOWN",
    wouldInsert: false,
    runtimeIndexPreconditionProven: false,
    dbMutationPerformed: false,
    ...overrides,
  }
}

function refused(
  mode: ProviderAgreementV1RegistrationMode,
  authority: ProviderAgreementVersionAuthority,
  code: ProviderAgreementV1RegistrationFailureCode,
  overrides: Partial<RegistrationResultBase> = {}
): ProviderAgreementV1RegistrationResult {
  return {
    ...baseResult(mode, authority, overrides),
    ok: false,
    status: "REFUSED",
    code,
  }
}

export async function registerProviderAgreementV1(
  input: Readonly<{
    mode: ProviderAgreementV1RegistrationMode
    authority: ProviderAgreementVersionAuthority
    store: ProviderAgreementV1RegistrationStore
    now?: () => Date
  }>
): Promise<ProviderAgreementV1RegistrationResult> {
  const { mode, authority, store } = input
  if (
    !isProviderAgreementVersionAuthority(authority) ||
    authority.agreementKey !== PROVIDER_AGREEMENT_KEY ||
    authority.version !== PROVIDER_AGREEMENT_V1_VERSION
  ) {
    throw new TypeError("Provider Agreement v1 authority is invalid")
  }

  let indexes: readonly ProviderAgreementV1IndexMetadata[]
  try {
    indexes = await store.listVersionIndexes()
  } catch {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_RUNTIME_INDEX_PRECONDITION_NOT_PROVEN
    )
  }

  if (!isProviderAgreementV1RuntimeIndexProven(indexes)) {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_RUNTIME_INDEX_PRECONDITION_NOT_PROVEN
    )
  }

  let byKeyVersion: RepositoryResult<
    readonly ProviderAgreementVersionDocument[]
  >
  try {
    byKeyVersion = await store.findByAgreementKeyVersion()
  } catch {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_REGISTRATION_READ_FAILED
    )
  }
  if (!byKeyVersion.ok) {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_REGISTRATION_READ_FAILED
    )
  }

  if (byKeyVersion.value.length > 1) {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT,
      { existingState: "CONFLICT" }
    )
  }

  let byEffectiveAt: RepositoryResult<
    readonly ProviderAgreementVersionDocument[]
  >
  try {
    byEffectiveAt = await store.findByEffectiveAt(authority.effectiveAt)
  } catch {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_REGISTRATION_READ_FAILED
    )
  }
  if (!byEffectiveAt.ok) {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_REGISTRATION_READ_FAILED
    )
  }

  if (byKeyVersion.value.length === 1) {
    const existing = byKeyVersion.value[0]
    if (!sameAuthority(existing, authority)) {
      return refused(
        mode,
        authority,
        P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT,
        { existingState: "CONFLICT" }
      )
    }

    if (
      byEffectiveAt.value.some(
        (candidate) => !sameAuthority(candidate, authority)
      )
    ) {
      return refused(
        mode,
        authority,
        P2B_PROVIDER_AGREEMENT_V1_SAME_EFFECTIVE_TIME_CONFLICT,
        { existingState: "SAME_EFFECTIVE_TIME_CONFLICT" }
      )
    }

    return {
      ...baseResult(mode, authority, { existingState: "EXACT" }),
      ok: true,
      status: "ALREADY_REGISTERED",
    }
  }

  if (byEffectiveAt.value.length > 0) {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_SAME_EFFECTIVE_TIME_CONFLICT,
      { existingState: "SAME_EFFECTIVE_TIME_CONFLICT" }
    )
  }

  const base = baseResult(mode, authority, {
    existingState: "NONE",
    wouldInsert: true,
    runtimeIndexPreconditionProven: true,
  })
  if (mode === "dry-run") {
    return { ...base, ok: true, status: "DRY_RUN" }
  }

  const createdAt = input.now ? input.now() : new Date()
  let created: RepositoryResult<ProviderAgreementVersionDocument>
  try {
    created = await store.create(
      createProviderAgreementV1Document(authority, createdAt)
    )
  } catch {
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_WRITE_FAILED,
      base
    )
  }

  if (created.ok) {
    return {
      ...base,
      ok: true,
      status: "APPLIED",
      dbMutationPerformed: true,
    }
  }

  if (created.code === "STATE_CONFLICT") {
    let replay: RepositoryResult<readonly ProviderAgreementVersionDocument[]>
    try {
      replay = await store.findByAgreementKeyVersion()
    } catch {
      return refused(
        mode,
        authority,
        P2B_PROVIDER_AGREEMENT_V1_WRITE_OUTCOME_UNCERTAIN,
        base
      )
    }
    if (
      replay.ok &&
      replay.value.length === 1 &&
      sameAuthority(replay.value[0], authority)
    ) {
      return {
        ...baseResult(mode, authority, { existingState: "EXACT" }),
        ok: true,
        status: "ALREADY_REGISTERED",
      }
    }
    return refused(
      mode,
      authority,
      P2B_PROVIDER_AGREEMENT_V1_EXISTING_STATE_CONFLICT,
      { existingState: "CONFLICT" }
    )
  }

  return refused(
    mode,
    authority,
    created.code === "UNCERTAIN_WRITE"
      ? P2B_PROVIDER_AGREEMENT_V1_WRITE_OUTCOME_UNCERTAIN
      : P2B_PROVIDER_AGREEMENT_V1_WRITE_FAILED,
    base
  )
}

export function createProviderAgreementV1RegistrationStore(
  db: Db
): ProviderAgreementV1RegistrationStore {
  const repository = new ProviderAgreementVersionRepository({ db })
  const context: ProviderAgreementV1SessionContext = Object.freeze({})
  const collection = db.collection<ProviderAgreementVersionDocument>(
    "provider_agreement_versions"
  )

  return Object.freeze({
    async listVersionIndexes() {
      const indexes = await collection.listIndexes().toArray()
      return Object.freeze(
        indexes
          .map((index) =>
            readProviderAgreementVersionIndex(
              index as Readonly<Record<string, unknown>>
            )
          )
          .filter(
            (index): index is ProviderAgreementV1IndexMetadata => index !== null
          )
      )
    },
    async findByAgreementKeyVersion() {
      return repository.findByAgreementKeyVersion(
        context,
        PROVIDER_AGREEMENT_KEY,
        PROVIDER_AGREEMENT_V1_VERSION
      )
    },
    async findByEffectiveAt(value) {
      return repository.findByEffectiveAt(
        context,
        PROVIDER_AGREEMENT_KEY,
        value
      )
    },
    async create(input) {
      return repository.create(context, input)
    },
  })
}
