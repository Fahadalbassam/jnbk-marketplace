import "server-only"
import { z } from "zod"
import {
  requirementsAnswersSchema,
  requirementsDefinitionSchema,
  requirementsDefinitionSnapshotSchema,
  type RequirementsAnswer,
  type RequirementsDefinition,
  type RequirementsDefinitionSnapshot,
} from "@/lib/contracts/services/managed-requirements-v2"
import { bilingualLabelSchema } from "@/lib/contracts/services/managed-checkout-v2"
import { normalizePlainText } from "@/lib/domain/services/gigs/normalization"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  containsRecognizableSecret,
  requestsProhibitedCredential,
} from "./secrets"

export type RequirementsFailure =
  | "RESOURCE_NOT_FOUND"
  | "VALIDATION_FAILED"
  | "VERSION_CONFLICT"
  | "STATE_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "POLICY_UNAVAILABLE"
  | "ATTACHMENT_PURPOSE_UNAVAILABLE"
  | "PROHIBITED_REQUIREMENT"
  | "PROHIBITED_CONTENT"
  | "CHECKOUT_UNAVAILABLE"
  | "PAYMENT_STATE_LOCKED"
  | "COPY_CHANGED"
  | "DEPENDENCY_UNAVAILABLE"
  | "WRITE_OUTCOME_UNCERTAIN"
export class RequirementsError extends Error {
  constructor(readonly code: RequirementsFailure) {
    super(code)
  }
}
export function requireCondition(
  value: unknown,
  code: RequirementsFailure = "VALIDATION_FAILED"
): asserts value {
  if (!value) throw new RequirementsError(code)
}
export const EMPTY_REQUIREMENTS_CONSTRAINTS: RequirementsDefinition["constraints"] =
  {
    minLength: null,
    maxLength: null,
    minimumInteger: null,
    maximumInteger: null,
    optionKeys: [],
    minSelections: null,
    maxSelections: null,
    maxItems: null,
    itemMaxLength: null,
    uploadPurpose: null,
    maximumFileBytes: null,
    allowedMimeTypes: [],
  }
const artifactFieldSchema = z
  .object({
    definitionKey: z.string().min(1).max(128),
    inputType: z.enum([
      "text",
      "textarea",
      "bullets",
      "links",
      "file",
      "integer",
      "boolean",
      "single-select",
      "multi-select",
    ]),
    constraints: z.record(z.string(), z.unknown()),
    helpTextLocalized: bilingualLabelSchema.optional(),
    uploadPurpose: z.literal("client_brief_attachment").optional(),
    localizedOptions: z
      .array(
        z.object({ key: z.string(), labels: bilingualLabelSchema }).strict()
      )
      .optional(),
  })
  .passthrough()
function bound(v: unknown, max: number): number {
  requireCondition(
    Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) <= max,
    "POLICY_UNAVAILABLE"
  )
  return Number(v)
}
/** Only type/constraints come from the byte-verified pinned artifact. */
export function normalizePublicationDefinition(
  raw: unknown,
  checkout: Readonly<{
    key: string
    required: boolean
    labels: { en: string; ar: string } | null
  }>,
  order: number
): RequirementsDefinition {
  const p = artifactFieldSchema.safeParse(raw)
  requireCondition(p.success && checkout.labels, "POLICY_UNAVAILABLE")
  const f = p.data,
    c = f.constraints,
    limits = { ...EMPTY_REQUIREMENTS_CONSTRAINTS },
    options = f.localizedOptions ?? []
  requireCondition(f.definitionKey === checkout.key, "POLICY_UNAVAILABLE")
  let inputType: RequirementsDefinition["inputType"] = "text"
  if (f.inputType === "text" || f.inputType === "textarea") {
    limits.minLength = bound(c.minLength, 20000)
    limits.maxLength = bound(c.maxLength, 20000)
  } else if (f.inputType === "bullets" || f.inputType === "links") {
    requireCondition(
      f.inputType !== "links" || c.fetchBehavior === "NEVER_FETCH",
      "POLICY_UNAVAILABLE"
    )
    limits.maxItems = bound(c.maxItems, 100)
    limits.itemMaxLength = bound(c.itemMaxLength, 20000)
    limits.minLength = 0
    limits.maxLength = Math.min(
      20000,
      limits.maxItems * (limits.itemMaxLength + 1)
    )
  } else if (f.inputType === "file") {
    inputType = "upload_ids"
    requireCondition(
      f.uploadPurpose === "client_brief_attachment",
      "POLICY_UNAVAILABLE"
    )
    limits.uploadPurpose = f.uploadPurpose
    limits.minSelections = 0
    limits.maxSelections = bound(c.maxFiles, 20)
    limits.maximumFileBytes = bound(c.maxBytesPerFile, 100_000_000)
    if (c.allowedMimeTypes !== undefined)
      limits.allowedMimeTypes = z
        .array(z.string().max(128))
        .max(30)
        .parse(c.allowedMimeTypes)
  } else if (f.inputType === "integer") {
    inputType = "integer"
    limits.minimumInteger = String(c.minimumInteger)
    limits.maximumInteger = String(c.maximumInteger)
  } else if (f.inputType === "boolean") inputType = "boolean"
  else {
    inputType = f.inputType === "single-select" ? "single" : "multi"
    limits.optionKeys = options.map((o) => o.key)
    requireCondition(options.length > 0, "POLICY_UNAVAILABLE")
    if (inputType === "multi") {
      limits.minSelections = bound(c.minSelections, 100)
      limits.maxSelections = bound(c.maxSelections, 100)
    }
  }
  const parsed = requirementsDefinitionSchema.safeParse({
    definitionKey: checkout.key,
    sourceKey: f.definitionKey,
    sourceKind: "publication_brief_artifact_v1",
    inputType,
    required: checkout.required,
    displayOrder: order,
    prompt: checkout.labels.en,
    labels: checkout.labels,
    help: f.helpTextLocalized ?? null,
    options,
    constraints: limits,
  })
  requireCondition(parsed.success, "POLICY_UNAVAILABLE")
  return parsed.data
}
export function customOfferDefinitions(
  input: Readonly<{
    offerId: string
    revision: number
    hash: string
    requirements: readonly string[]
  }>
): RequirementsDefinitionSnapshot {
  return requirementsDefinitionSnapshotSchema.parse({
    contractVersion: "managed-requirements-definition-v1",
    sourceKind: "custom_offer_text_v1",
    sourceRef: {
      id: input.offerId,
      version: String(input.revision),
      digest: input.hash,
    },
    definitions: input.requirements.map((prompt, displayOrder) => ({
      definitionKey: `offer-${input.offerId}-r${input.revision}-${displayOrder}`,
      sourceKind: "custom_offer_text_v1",
      inputType: "text",
      required: true,
      displayOrder,
      prompt,
      labels: null,
      help: null,
      options: [],
      sourceKey: `${input.offerId}:${input.revision}:${displayOrder}`,
      constraints: {
        ...EMPTY_REQUIREMENTS_CONSTRAINTS,
        minLength: 1,
        maxLength: 20000,
      },
    })),
  })
}
export function definitionHash(snapshot: RequirementsDefinitionSnapshot) {
  return hashCanonicalJson(requirementsDefinitionSnapshotSchema.parse(snapshot))
}
export function assertDefinitionStructure(
  snapshot: RequirementsDefinitionSnapshot
) {
  requireCondition(
    requirementsDefinitionSnapshotSchema.safeParse(snapshot).success,
    "POLICY_UNAVAILABLE"
  )
  requireCondition(
    new Set(snapshot.definitions.map((d) => d.definitionKey)).size ===
      snapshot.definitions.length,
    "POLICY_UNAVAILABLE"
  )
  requireCondition(
    snapshot.definitions.every((d, i) => d.displayOrder === i),
    "POLICY_UNAVAILABLE"
  )
  requireCondition(
    snapshot.sourceKind !== "custom_offer_text_v1" ||
      /^[1-9][0-9]*$/u.test(snapshot.sourceRef.version),
    "POLICY_UNAVAILABLE"
  )
  for (const d of snapshot.definitions) {
    requireCondition(d.sourceKind === snapshot.sourceKind, "POLICY_UNAVAILABLE")
    const c = d.constraints
    if (d.sourceKind === "custom_offer_text_v1")
      requireCondition(
        d.inputType === "text" &&
          d.required &&
          d.definitionKey ===
            `offer-${snapshot.sourceRef.id}-r${snapshot.sourceRef.version}-${d.displayOrder}` &&
          d.sourceKey ===
            `${snapshot.sourceRef.id}:${snapshot.sourceRef.version}:${d.displayOrder}`,
        "POLICY_UNAVAILABLE"
      )
    else
      requireCondition(
        d.definitionKey === d.sourceKey && d.labels !== null,
        "POLICY_UNAVAILABLE"
      )
    requireCondition(
      c.minLength === null ||
        (c.maxLength !== null && c.minLength <= c.maxLength),
      "POLICY_UNAVAILABLE"
    )
    requireCondition(
      c.minSelections === null ||
        (c.maxSelections !== null && c.minSelections <= c.maxSelections),
      "POLICY_UNAVAILABLE"
    )
    requireCondition(
      c.minimumInteger === null ||
        (c.maximumInteger !== null &&
          BigInt(c.minimumInteger) <= BigInt(c.maximumInteger)),
      "POLICY_UNAVAILABLE"
    )
    requireCondition(
      new Set(c.optionKeys).size === c.optionKeys.length &&
        hashCanonicalJson(c.optionKeys) ===
          hashCanonicalJson(d.options.map((o) => o.key)),
      "POLICY_UNAVAILABLE"
    )
    if (d.inputType === "text")
      requireCondition(
        c.minLength !== null && c.maxLength !== null && c.maxLength > 0,
        "POLICY_UNAVAILABLE"
      )
    if (d.inputType === "integer")
      requireCondition(
        c.minimumInteger !== null && c.maximumInteger !== null,
        "POLICY_UNAVAILABLE"
      )
    if (d.inputType === "single" || d.inputType === "multi")
      requireCondition(d.options.length > 0, "POLICY_UNAVAILABLE")
    if (d.inputType === "multi")
      requireCondition(
        c.minSelections !== null &&
          c.maxSelections !== null &&
          c.maxSelections <= d.options.length,
        "POLICY_UNAVAILABLE"
      )
    if (d.inputType === "upload_ids")
      requireCondition(
        c.uploadPurpose === "client_brief_attachment" &&
          c.maximumFileBytes !== null &&
          c.minSelections !== null &&
          c.maxSelections !== null &&
          c.maxSelections > 0 &&
          c.maxSelections <= 20,
        "POLICY_UNAVAILABLE"
      )
  }
}
export function assertSafeDefinitions(
  snapshot: RequirementsDefinitionSnapshot
) {
  assertDefinitionStructure(snapshot)
  for (const d of snapshot.definitions) {
    const texts = [
      d.prompt,
      d.labels?.en,
      d.labels?.ar,
      d.help?.en,
      d.help?.ar,
      ...d.options.flatMap((o) => [o.labels.en, o.labels.ar]),
    ].filter((x): x is string => typeof x === "string")
    requireCondition(
      !texts.some(
        (t) => requestsProhibitedCredential(t) || containsRecognizableSecret(t)
      ),
      "PROHIBITED_REQUIREMENT"
    )
  }
}
export function validateRequirementAnswers(
  raw: unknown,
  snapshot: RequirementsDefinitionSnapshot,
  complete = false
): RequirementsAnswer[] {
  const p = requirementsAnswersSchema.safeParse(raw)
  requireCondition(p.success)
  requireCondition(
    new Set(p.data.map((a) => a.definitionKey)).size === p.data.length
  )
  const fields = new Map(snapshot.definitions.map((d) => [d.definitionKey, d]))
  const answers = p.data
    .map((a) => {
      const d = fields.get(a.definitionKey)
      requireCondition(d && d.inputType === a.value.kind)
      const c = d.constraints,
        v = a.value
      if (v.kind === "text") {
        requireCondition(
          !containsRecognizableSecret(v.value),
          "PROHIBITED_CONTENT"
        )
        let value: string
        try {
          value = normalizePlainText(v.value, "multiline")
        } catch {
          throw new RequirementsError("VALIDATION_FAILED")
        }
        const length = Array.from(value).length
        requireCondition(
          length > 0 &&
            c.minLength !== null &&
            c.maxLength !== null &&
            length >= c.minLength &&
            length <= c.maxLength
        )
        if (c.maxItems !== null && c.itemMaxLength !== null) {
          const lines = value.split("\n").filter(Boolean)
          requireCondition(
            lines.length <= c.maxItems &&
              lines.every((line) => Array.from(line).length <= c.itemMaxLength!)
          )
        }
        return { ...a, value: { kind: "text" as const, value } }
      }
      if (v.kind === "integer") {
        requireCondition(
          !containsRecognizableSecret(v.value),
          "PROHIBITED_CONTENT"
        )
        requireCondition(c.minimumInteger !== null && c.maximumInteger !== null)
        requireCondition(
          BigInt(v.value) >= BigInt(c.minimumInteger) &&
            BigInt(v.value) <= BigInt(c.maximumInteger)
        )
      }
      if (v.kind === "single")
        requireCondition(c.optionKeys.includes(v.optionKey))
      if (v.kind === "multi" || v.kind === "upload_ids") {
        const ids = v.kind === "multi" ? v.optionKeys : v.uploadIds
        requireCondition(
          new Set(ids).size === ids.length &&
            c.minSelections !== null &&
            c.maxSelections !== null &&
            ids.length >= c.minSelections &&
            ids.length <= c.maxSelections
        )
        requireCondition(!complete || !d.required || ids.length > 0)
        if (v.kind === "multi")
          requireCondition(ids.every((id) => c.optionKeys.includes(id)))
      }
      return a
    })
    .sort(
      (a, b) =>
        fields.get(a.definitionKey)!.displayOrder -
        fields.get(b.definitionKey)!.displayOrder
    )
  if (complete)
    requireCondition(
      snapshot.definitions.every(
        (d) =>
          !d.required ||
          answers.some((a) => a.definitionKey === d.definitionKey)
      )
    )
  return answers
}
