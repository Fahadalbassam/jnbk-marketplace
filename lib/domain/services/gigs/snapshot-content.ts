import { serviceGigDraftContentSchema } from "@/lib/domain/services/gigs/command-schemas"
import {
  canonicalizeStoredServiceMoney,
  MAX_MINOR_UNIT_EXPONENT,
  parseServiceMoney,
  SIGNED_INT64_MAX,
  SIGNED_INT64_MIN,
  type PricingEnvironment,
  type PricingPolicy,
  type PricingScope,
} from "@/lib/domain/services/gigs/money"
import { servicePackagePricingReferenceKind } from "@/lib/domain/services/gigs/pricing-policy"
import { compareUnicodeCodePoints } from "@/lib/domain/services/gigs/normalization"
import { normalizeSelectedSkills } from "@/lib/domain/services/gigs/snapshot-schema"
import {
  normalizeIdentifier,
  normalizeIdentifierArray,
  normalizeText,
  readBoolean,
  readDataArray,
  readRecord,
  readSafeInteger,
  readString,
  sameOrderedIdentifiers,
} from "@/lib/domain/services/gigs/snapshot-validation"
import type {
  CanonicalStoredServiceMoney,
  MetadataValue,
  PackageFeatureValue,
  ResolvedMetadataDefinition,
  ResolvedPackageFeatureDefinition,
  ResolvedServiceGigSchemaSnapshot,
  ServiceGigDraftContent,
  ServiceGigExtraSelection,
  ServiceGigPackage,
} from "@/lib/domain/services/gigs/types"

const canonicalIntegerPattern = /^(?:0|-?[1-9][0-9]*)$/u

function normalizeMoneyReference(
  value: unknown,
  label: string
): Readonly<{ amount: string; currency: string }> {
  const data = readRecord(value, ["amount", "currency"], [], label)
  return {
    amount: readString(data.amount, `${label}.amount`),
    currency: readString(data.currency, `${label}.currency`),
  }
}

function normalizeMetadataValue(
  value: unknown,
  definition: ResolvedMetadataDefinition,
  label: string
): MetadataValue {
  const data = readRecord(
    value,
    ["kind"],
    ["value", "optionKey", "optionKeys", "otherText"],
    label
  )
  const kind = readString(data.kind, `${label}.kind`)
  const normalizeOtherText = (): string | undefined =>
    data.otherText === undefined
      ? undefined
      : normalizeText(
          data.otherText,
          "single-line",
          1,
          500,
          `${label}.otherText`
        )

  if (["text", "textarea", "string"].includes(definition.type)) {
    if (kind !== "text") {
      throw new TypeError(`${label} has an invalid metadata value type`)
    }
    return {
      kind: "text",
      value: normalizeText(
        data.value,
        definition.type === "textarea" ? "multiline" : "single-line",
        0,
        5_000,
        `${label}.value`
      ),
    }
  }
  if (definition.type === "number") {
    if (kind !== "integer") {
      throw new TypeError(`${label} has an invalid metadata value type`)
    }
    const integer = readString(data.value, `${label}.value`)
    if (!canonicalIntegerPattern.test(integer)) {
      throw new TypeError(`${label}.value must be a canonical integer`)
    }
    return { kind: "integer", value: integer }
  }
  if (definition.type === "boolean") {
    if (kind !== "boolean") {
      throw new TypeError(`${label} has an invalid metadata value type`)
    }
    return {
      kind: "boolean",
      value: readBoolean(data.value, `${label}.value`),
    }
  }
  if (definition.type === "single-select") {
    if (kind !== "single") {
      throw new TypeError(`${label} has an invalid metadata value type`)
    }
    const optionKey = normalizeIdentifier(data.optionKey, `${label}.optionKey`)
    if (!definition.options.includes(optionKey)) {
      throw new TypeError(`${label}.optionKey is outside the resolved contract`)
    }
    const otherText = normalizeOtherText()
    return {
      kind: "single",
      optionKey,
      ...(otherText === undefined ? {} : { otherText }),
    }
  }
  if (kind !== "multi") {
    throw new TypeError(`${label} has an invalid metadata value type`)
  }
  const optionKeys = normalizeIdentifierArray(
    data.optionKeys,
    `${label}.optionKeys`,
    { maximum: 100 }
  )
  if (
    definition.type === "multi-select" &&
    optionKeys.some((option) => !definition.options.includes(option))
  ) {
    throw new TypeError(`${label}.optionKeys are outside the resolved contract`)
  }
  const otherText = normalizeOtherText()
  return {
    kind: "multi",
    optionKeys,
    ...(otherText === undefined ? {} : { otherText }),
  }
}

function normalizeMetadataValues(
  value: unknown,
  definitions: readonly ResolvedMetadataDefinition[]
): Readonly<Record<string, MetadataValue>> {
  const data = readRecord(
    value,
    [],
    definitions.map((definition) => definition.key),
    "Content metadata values"
  )
  const definitionsByKey = new Map(
    definitions.map((definition) => [definition.key, definition])
  )
  const entries: [string, MetadataValue][] = []
  for (const key of Object.keys(data)) {
    const normalizedKey = normalizeIdentifier(
      key,
      `Content metadata values.${key}`
    )
    const definition = definitionsByKey.get(normalizedKey)
    if (!definition || !definition.clientWritable) {
      throw new TypeError(
        `Content metadata values.${key} is outside the resolved contract`
      )
    }
    entries.push([
      normalizedKey,
      normalizeMetadataValue(
        data[key],
        definition,
        `Content metadata values.${normalizedKey}`
      ),
    ])
  }
  for (const definition of definitions) {
    if (
      definition.required &&
      definition.clientWritable &&
      !entries.some(([key]) => key === definition.key)
    ) {
      throw new TypeError(
        `Content metadata values is missing ${definition.key}`
      )
    }
  }
  entries.sort(([left], [right]) => compareUnicodeCodePoints(left, right))
  return Object.fromEntries(entries)
}

function normalizeFeatureValue(
  value: unknown,
  definition: ResolvedPackageFeatureDefinition,
  label: string
): PackageFeatureValue {
  const data = readRecord(
    value,
    ["kind"],
    ["value", "optionKey", "optionKeys"],
    label
  )
  const kind = readString(data.kind, `${label}.kind`)
  if (definition.type === "boolean") {
    if (kind !== "boolean") {
      throw new TypeError(`${label} has an invalid feature value type`)
    }
    return {
      kind: "boolean",
      value: readBoolean(data.value, `${label}.value`),
    }
  }
  if (definition.type === "number") {
    if (kind !== "integer") {
      throw new TypeError(`${label} has an invalid feature value type`)
    }
    const integer = readString(data.value, `${label}.value`)
    if (!canonicalIntegerPattern.test(integer)) {
      throw new TypeError(`${label}.value must be a canonical integer`)
    }
    return { kind: "integer", value: integer }
  }
  if (definition.type === "single-select") {
    if (kind !== "single") {
      throw new TypeError(`${label} has an invalid feature value type`)
    }
    const optionKey = normalizeIdentifier(data.optionKey, `${label}.optionKey`)
    if (!definition.options.includes(optionKey)) {
      throw new TypeError(`${label}.optionKey is outside the resolved contract`)
    }
    return { kind: "single", optionKey }
  }
  if (kind !== "multi") {
    throw new TypeError(`${label} has an invalid feature value type`)
  }
  const optionKeys = normalizeIdentifierArray(
    data.optionKeys,
    `${label}.optionKeys`,
    { maximum: 100 }
  )
  if (optionKeys.some((option) => !definition.options.includes(option))) {
    throw new TypeError(`${label}.optionKeys are outside the resolved contract`)
  }
  return { kind: "multi", optionKeys }
}

function normalizeFeatureValues(
  value: unknown,
  definitions: readonly ResolvedPackageFeatureDefinition[],
  label: string
): Readonly<Record<string, PackageFeatureValue>> {
  const data = readRecord(
    value,
    [],
    definitions.map((definition) => definition.key),
    label
  )
  const byKey = new Map(
    definitions.map((definition) => [definition.key, definition])
  )
  const entries: [string, PackageFeatureValue][] = []
  for (const key of Object.keys(data)) {
    const normalizedKey = normalizeIdentifier(key, `${label}.${key}`)
    const definition = byKey.get(normalizedKey)
    if (!definition) {
      throw new TypeError(`${label}.${key} is outside the resolved contract`)
    }
    entries.push([
      normalizedKey,
      normalizeFeatureValue(data[key], definition, `${label}.${normalizedKey}`),
    ])
  }
  for (const definition of definitions) {
    if (
      definition.required &&
      !entries.some(([key]) => key === definition.key)
    ) {
      throw new TypeError(`${label} is missing ${definition.key}`)
    }
  }
  entries.sort(([left], [right]) => compareUnicodeCodePoints(left, right))
  return Object.fromEntries(entries)
}

function normalizePackage(
  value: unknown,
  index: number,
  mode: ServiceGigDraftContent["packageMode"],
  schema: ResolvedServiceGigSchemaSnapshot
): ServiceGigPackage {
  const data = readRecord(
    value,
    [
      "packageId",
      "tierKey",
      "title",
      "description",
      "price",
      "deliveryDays",
      "revisions",
      "featureValues",
    ],
    ["unit"],
    `Content packages.${index}`
  )
  const tierKey = readString(data.tierKey, `Content packages.${index}.tierKey`)
  if (
    !(["basic", "standard", "premium", "fixed", "unit"] as const).includes(
      tierKey as ServiceGigPackage["tierKey"]
    )
  ) {
    throw new TypeError(`Content packages.${index}.tierKey is invalid`)
  }
  const deliveryDays = readSafeInteger(
    data.deliveryDays,
    `Content packages.${index}.deliveryDays`
  )
  if (deliveryDays < 1 || deliveryDays > 365) {
    throw new TypeError(`Content packages.${index}.deliveryDays is invalid`)
  }
  const revisions = readRecord(
    data.revisions,
    ["kind"],
    ["count"],
    `Content packages.${index}.revisions`
  )
  const revisionKind = readString(
    revisions.kind,
    `Content packages.${index}.revisions.kind`
  )
  const normalizedRevisions: ServiceGigPackage["revisions"] =
    revisionKind === "not_included"
      ? (() => {
          if (Object.keys(revisions).length !== 1) {
            throw new TypeError(
              `Content packages.${index}.revisions is invalid`
            )
          }
          return { kind: "not_included" } as const
        })()
      : (() => {
          if (revisionKind !== "count" || Object.keys(revisions).length !== 2) {
            throw new TypeError(
              `Content packages.${index}.revisions is invalid`
            )
          }
          const count = readSafeInteger(
            revisions.count,
            `Content packages.${index}.revisions.count`
          )
          if (count < 0 || count > 99) {
            throw new TypeError(
              `Content packages.${index}.revisions.count is invalid`
            )
          }
          return { kind: "count", count } as const
        })()
  let unit: ServiceGigPackage["unit"] | undefined
  if (data.unit !== undefined) {
    const unitData = readRecord(
      data.unit,
      ["unitKey", "minimumQuantity"],
      ["maximumQuantity"],
      `Content packages.${index}.unit`
    )
    const minimumQuantity = readSafeInteger(
      unitData.minimumQuantity,
      `Content packages.${index}.unit.minimumQuantity`
    )
    const maximumQuantity =
      unitData.maximumQuantity === undefined
        ? undefined
        : readSafeInteger(
            unitData.maximumQuantity,
            `Content packages.${index}.unit.maximumQuantity`
          )
    if (
      minimumQuantity < 1 ||
      (maximumQuantity !== undefined && maximumQuantity < minimumQuantity)
    ) {
      throw new TypeError(`Content packages.${index}.unit is invalid`)
    }
    unit = {
      unitKey: normalizeIdentifier(
        unitData.unitKey,
        `Content packages.${index}.unit.unitKey`
      ),
      minimumQuantity,
      ...(maximumQuantity === undefined ? {} : { maximumQuantity }),
    }
  }
  if ((mode === "fixed-unit") !== (unit !== undefined)) {
    throw new TypeError(
      `Content packages.${index}.unit is invalid for package mode`
    )
  }
  return {
    packageId: normalizeIdentifier(
      data.packageId,
      `Content packages.${index}.packageId`
    ),
    tierKey: tierKey as ServiceGigPackage["tierKey"],
    title: normalizeText(
      data.title,
      "single-line",
      1,
      80,
      `Content packages.${index}.title`
    ),
    description: normalizeText(
      data.description,
      "multiline",
      1,
      1_000,
      `Content packages.${index}.description`
    ),
    price: normalizeMoneyReference(
      data.price,
      `Content packages.${index}.price`
    ),
    deliveryDays,
    revisions: normalizedRevisions,
    ...(unit === undefined ? {} : { unit }),
    featureValues: normalizeFeatureValues(
      data.featureValues,
      schema.packageFeatures,
      `Content packages.${index}.featureValues`
    ),
  }
}

function normalizePackages(
  value: unknown,
  mode: ServiceGigDraftContent["packageMode"],
  schema: ResolvedServiceGigSchemaSnapshot
): readonly ServiceGigPackage[] {
  const source = readDataArray(value, "Content packages")
  if (
    (mode === "packages" && (source.length < 1 || source.length > 3)) ||
    (mode !== "packages" && source.length !== 1)
  ) {
    throw new TypeError("Content packages has an invalid count")
  }
  const packages = source.map((entry, index) =>
    normalizePackage(entry, index, mode, schema)
  )
  const expectedTiers =
    mode === "packages"
      ? (["basic", "standard", "premium"] as const).slice(0, packages.length)
      : mode === "fixed"
        ? (["fixed"] as const)
        : (["unit"] as const)
  if (packages.some((item, index) => item.tierKey !== expectedTiers[index])) {
    throw new TypeError("Content packages has invalid tier ordering")
  }
  if (
    new Set(packages.map((item) => item.packageId)).size !== packages.length
  ) {
    throw new TypeError("Content packages contains duplicate IDs")
  }
  return packages
}

function normalizeExtras(
  value: unknown,
  schema: ResolvedServiceGigSchemaSnapshot
): readonly ServiceGigExtraSelection[] {
  const source = readDataArray(value, "Content extras")
  if (source.length > 20) {
    throw new TypeError("Content extras exceeds its maximum size")
  }
  const allowedExtraKeys = new Set(
    schema.allowedExtras.map((extra) => extra.key)
  )
  const extras = source.map((entry, index) => {
    const data = readRecord(
      entry,
      ["extraKey", "priceEffect", "additionalDeliveryDays", "displayOrder"],
      [],
      `Content extras.${index}`
    )
    const extraKey = normalizeIdentifier(
      data.extraKey,
      `Content extras.${index}.extraKey`
    )
    const additionalDeliveryDays = readSafeInteger(
      data.additionalDeliveryDays,
      `Content extras.${index}.additionalDeliveryDays`
    )
    const displayOrder = readSafeInteger(
      data.displayOrder,
      `Content extras.${index}.displayOrder`
    )
    if (
      !allowedExtraKeys.has(extraKey) ||
      additionalDeliveryDays < 0 ||
      additionalDeliveryDays > 365 ||
      displayOrder !== index
    ) {
      throw new TypeError(
        `Content extras.${index} is outside the resolved contract`
      )
    }
    return {
      extraKey,
      priceEffect: normalizeMoneyReference(
        data.priceEffect,
        `Content extras.${index}.priceEffect`
      ),
      additionalDeliveryDays,
      displayOrder,
    }
  })
  if (new Set(extras.map((extra) => extra.extraKey)).size !== extras.length) {
    throw new TypeError("Content extras contains duplicate keys")
  }
  return extras
}

function normalizeBuyerRequirementTemplate(
  value: unknown,
  schema: ResolvedServiceGigSchemaSnapshot
): ServiceGigDraftContent["buyerRequirementTemplate"] {
  const data = readRecord(
    value,
    ["definitionKeys", "selectedKeys"],
    [],
    "Content buyer requirement template"
  )
  const definitionKeys = normalizeIdentifierArray(
    data.definitionKeys,
    "Content buyer requirement template.definitionKeys",
    { maximum: 100 }
  )
  const selectedKeys = normalizeIdentifierArray(
    data.selectedKeys,
    "Content buyer requirement template.selectedKeys",
    { maximum: 100 }
  )
  const knownKeys = new Set(
    schema.buyerRequirements.map((definition) => definition.key)
  )
  if (
    definitionKeys.some((key) => !knownKeys.has(key)) ||
    selectedKeys.some(
      (key) => !knownKeys.has(key) || !definitionKeys.includes(key)
    ) ||
    schema.buyerRequirements.some(
      (definition) =>
        definition.required && !selectedKeys.includes(definition.key)
    )
  ) {
    throw new TypeError(
      "Content buyer requirement template is outside the resolved contract"
    )
  }
  return { definitionKeys, selectedKeys }
}

export function normalizeDraftContent(
  value: unknown,
  schema: ResolvedServiceGigSchemaSnapshot
): ServiceGigDraftContent {
  const parsed = serviceGigDraftContentSchema.safeParse(value)
  if (!parsed.success) {
    throw new TypeError("Snapshot content has an invalid strict shape")
  }
  const source = parsed.data
  const categoryKey = normalizeIdentifier(
    source.categoryKey,
    "Content categoryKey"
  )
  if (categoryKey !== schema.category.key) {
    throw new TypeError("Content category does not match the resolved schema")
  }
  const selectedSkillIds = normalizeSelectedSkills(
    source.selectedSkillIds,
    schema.allowedSkills,
    "Content selectedSkillIds"
  )
  if (!sameOrderedIdentifiers(selectedSkillIds, schema.selectedSkills)) {
    throw new TypeError("Content skills do not match the resolved schema")
  }
  const serviceType =
    source.serviceType === null
      ? null
      : (() => {
          const data = readRecord(
            source.serviceType,
            ["groupKey", "valueKey"],
            [],
            "Content serviceType"
          )
          return {
            groupKey: normalizeIdentifier(
              data.groupKey,
              "Content serviceType.groupKey"
            ),
            valueKey: normalizeIdentifier(
              data.valueKey,
              "Content serviceType.valueKey"
            ),
          }
        })()
  if (
    (schema.serviceType.required &&
      (serviceType === null ||
        serviceType.groupKey !== schema.serviceType.groupKey ||
        !schema.serviceType.allowedValues.includes(serviceType.valueKey))) ||
    (!schema.serviceType.required && serviceType !== null)
  ) {
    throw new TypeError(
      "Content service type does not match the resolved schema"
    )
  }
  const mediaUploadIds = normalizeIdentifierArray(
    source.mediaUploadIds,
    "Content mediaUploadIds",
    { preserveOrder: true, maximum: 10 }
  )
  return {
    contentLocale: source.contentLocale,
    ...(source.fulfillmentIntent === undefined
      ? {}
      : { fulfillmentIntent: source.fulfillmentIntent }),
    title: normalizeText(source.title, "single-line", 10, 120, "Content title"),
    description: normalizeText(
      source.description,
      "multiline",
      100,
      5_000,
      "Content description"
    ),
    categoryKey,
    selectedSkillIds,
    serviceType,
    metadataValues: normalizeMetadataValues(
      source.metadataValues,
      schema.metadataDefinitions
    ),
    packageMode: source.packageMode,
    packages: normalizePackages(source.packages, source.packageMode, schema),
    extras: normalizeExtras(source.extras, schema),
    buyerRequirementTemplate: normalizeBuyerRequirementTemplate(
      source.buyerRequirementTemplate,
      schema
    ),
    mediaUploadIds,
  }
}

function normalizeCanonicalStoredMoney(
  value: unknown,
  label: string
): CanonicalStoredServiceMoney {
  const data = readRecord(
    value,
    [
      "currencyCode",
      "amountMinor",
      "minorUnitExponent",
      "pricingPolicyVersion",
    ],
    [],
    label
  )
  const currencyCode = readString(data.currencyCode, `${label}.currencyCode`)
  const amountMinor = readString(data.amountMinor, `${label}.amountMinor`)
  const minorUnitExponent = readSafeInteger(
    data.minorUnitExponent,
    `${label}.minorUnitExponent`
  )
  if (
    !/^[A-Z]{3}$/u.test(currencyCode) ||
    !canonicalIntegerPattern.test(amountMinor) ||
    minorUnitExponent < 0 ||
    minorUnitExponent > MAX_MINOR_UNIT_EXPONENT
  ) {
    throw new TypeError(`${label} is invalid canonical money`)
  }
  const parsedMinor = BigInt(amountMinor)
  if (parsedMinor < SIGNED_INT64_MIN || parsedMinor > SIGNED_INT64_MAX) {
    throw new TypeError(`${label}.amountMinor is outside signed Int64`)
  }
  return {
    currencyCode,
    amountMinor,
    minorUnitExponent,
    pricingPolicyVersion: normalizeIdentifier(
      data.pricingPolicyVersion,
      `${label}.pricingPolicyVersion`
    ),
  }
}

function renderCanonicalMoneyReference(
  money: CanonicalStoredServiceMoney
): Readonly<{ amount: string; currency: string; amountMinor: bigint }> {
  const amountMinor = BigInt(money.amountMinor)
  const negative = amountMinor < BigInt(0)
  const absolute = (negative ? -amountMinor : amountMinor).toString()
  if (money.minorUnitExponent === 0) {
    return {
      amount: negative ? `-${absolute}` : absolute,
      currency: money.currencyCode,
      amountMinor,
    }
  }
  const padded = absolute.padStart(money.minorUnitExponent + 1, "0")
  const integerPart = padded.slice(0, -money.minorUnitExponent)
  const fractionPart = padded
    .slice(-money.minorUnitExponent)
    .replace(/0+$/u, "")
  const amount = fractionPart ? `${integerPart}.${fractionPart}` : integerPart
  return {
    amount: negative ? `-${amount}` : amount,
    currency: money.currencyCode,
    amountMinor,
  }
}

export function normalizeMoneyAndAssertContentConsistency(
  value: unknown,
  content: ServiceGigDraftContent,
  schema: ResolvedServiceGigSchemaSnapshot,
  pricingPolicy: PricingPolicy,
  pricingEnvironment: PricingEnvironment,
  pricingScope: PricingScope
): readonly CanonicalStoredServiceMoney[] {
  const source = readDataArray(value, "Normalized money")
  const expectedReferences = [
    ...content.packages.map((item, index) => ({
      reference: item.price,
      requirement: "positive" as const,
      referenceKind: servicePackagePricingReferenceKind(content.packageMode),
      path: `Content packages.${index}.price`,
    })),
    ...content.extras.map((item, index) => ({
      reference: item.priceEffect,
      requirement: "positive" as const,
      referenceKind: "paid-extra" as const,
      path: `Content extras.${index}.priceEffect`,
    })),
  ]
  if (source.length !== expectedReferences.length) {
    throw new TypeError(
      "Normalized money does not match content price references"
    )
  }
  const normalized = source.map((entry, index) =>
    normalizeCanonicalStoredMoney(entry, `Normalized money.${index}`)
  )
  const currencies = new Set<string>()
  for (const [index, money] of normalized.entries()) {
    const expected = expectedReferences[index]
    if (money.pricingPolicyVersion !== schema.pricingPolicyVersion) {
      throw new TypeError(
        "Normalized money pricing policy does not match schema"
      )
    }
    const authoritative = parseServiceMoney(expected.reference, pricingPolicy, {
      environment: pricingEnvironment,
      requirement: expected.requirement,
      expectedPolicyVersion: schema.pricingPolicyVersion,
      scope: {
        ...pricingScope,
        referenceKind: expected.referenceKind,
      },
    })
    if (!authoritative.ok) {
      throw new TypeError(
        `${expected.path} does not satisfy the authoritative pricing policy`
      )
    }
    const authoritativeMoney = canonicalizeStoredServiceMoney(
      authoritative.value
    )
    if (
      authoritativeMoney.currencyCode !== money.currencyCode ||
      authoritativeMoney.amountMinor !== money.amountMinor ||
      authoritativeMoney.minorUnitExponent !== money.minorUnitExponent ||
      authoritativeMoney.pricingPolicyVersion !== money.pricingPolicyVersion
    ) {
      throw new TypeError(
        `${expected.path} does not match authoritative normalized money.${index}`
      )
    }
    const rendered = renderCanonicalMoneyReference(money)
    if (
      rendered.amount !== expected.reference.amount ||
      rendered.currency !== expected.reference.currency ||
      (expected.requirement === "positive" && rendered.amountMinor <= BigInt(0))
    ) {
      throw new TypeError(
        `${expected.path} does not match canonical money.${index}`
      )
    }
    currencies.add(money.currencyCode)
  }
  if (currencies.size > 1) {
    throw new TypeError("Normalized money contains mixed currencies")
  }
  return normalized
}
