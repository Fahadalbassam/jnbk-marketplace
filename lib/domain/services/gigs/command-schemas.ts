import { z } from "zod"
import { serviceFulfillmentIntentV1Schema } from "@/lib/contracts/services/service-fulfillment-v1"

import {
  CANONICAL_IDENTIFIER_PATTERN,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"

const dangerousKeyPattern = /^(?:__proto__|prototype|constructor)$/u

const canonicalIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(CANONICAL_IDENTIFIER_PATTERN)
  .refine((value) => !dangerousKeyPattern.test(value), {
    message: "unsafe identifier",
  })

const safeObjectKeySchema = canonicalIdSchema.refine(
  (value) => !value.includes("."),
  { message: "unsafe object key" }
)

const boundedTextSchema = (maximumCodePoints: number) =>
  z
    .string()
    .max(maximumCodePoints * 2)
    .refine((value) => unicodeCodePointLength(value) <= maximumCodePoints, {
      message: "text exceeds code-point limit",
    })

const boundedDraftTextSchema = boundedTextSchema(5_000)
const expectedVersionSchema = z
  .number()
  .int()
  .positive()
  .finite()
  .refine(Number.isSafeInteger, { message: "unsafe version" })
const positiveSafeIntegerSchema = z
  .number()
  .int()
  .positive()
  .finite()
  .refine(Number.isSafeInteger, { message: "unsafe integer" })
const reasonCodeSchema = canonicalIdSchema.max(80)

export const moneyReferenceSchema = z
  .object({
    amount: z.string().min(1).max(40),
    currency: z.string().regex(/^[A-Z]{3}$/u),
  })
  .strict()

export const serviceTypeSelectionSchema = z
  .object({
    groupKey: canonicalIdSchema,
    valueKey: canonicalIdSchema,
  })
  .strict()

const metadataTextValueSchema = z
  .object({ kind: z.literal("text"), value: boundedDraftTextSchema })
  .strict()
const metadataIntegerValueSchema = z
  .object({ kind: z.literal("integer"), value: z.string().min(1).max(80) })
  .strict()
const metadataBooleanValueSchema = z
  .object({ kind: z.literal("boolean"), value: z.boolean() })
  .strict()
const metadataSingleValueSchema = z
  .object({
    kind: z.literal("single"),
    optionKey: canonicalIdSchema,
    otherText: boundedTextSchema(500).optional(),
  })
  .strict()
const metadataMultiValueSchema = z
  .object({
    kind: z.literal("multi"),
    optionKeys: z.array(canonicalIdSchema).max(100),
    otherText: boundedTextSchema(500).optional(),
  })
  .strict()

export const metadataValueSchema = z.discriminatedUnion("kind", [
  metadataTextValueSchema,
  metadataIntegerValueSchema,
  metadataBooleanValueSchema,
  metadataSingleValueSchema,
  metadataMultiValueSchema,
])

const packageFeatureValueSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("boolean"), value: z.boolean() }).strict(),
  z
    .object({ kind: z.literal("integer"), value: z.string().min(1).max(80) })
    .strict(),
  z
    .object({ kind: z.literal("single"), optionKey: canonicalIdSchema })
    .strict(),
  z
    .object({
      kind: z.literal("multi"),
      optionKeys: z.array(canonicalIdSchema).max(100),
    })
    .strict(),
])

const packageUnitSchema = z
  .object({
    unitKey: canonicalIdSchema,
    minimumQuantity: positiveSafeIntegerSchema,
    maximumQuantity: positiveSafeIntegerSchema.optional(),
  })
  .strict()

export const serviceGigPackageSchema = z
  .object({
    packageId: canonicalIdSchema,
    tierKey: z.enum(["basic", "standard", "premium", "fixed", "unit"]),
    title: boundedTextSchema(80),
    description: boundedTextSchema(1_000),
    price: moneyReferenceSchema,
    deliveryDays: z.number().int().min(0).max(365).finite(),
    revisions: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("count"),
          count: z.number().int().min(0).max(99),
        })
        .strict(),
      z.object({ kind: z.literal("not_included") }).strict(),
    ]),
    unit: packageUnitSchema.optional(),
    featureValues: z.record(safeObjectKeySchema, packageFeatureValueSchema),
  })
  .strict()

export const serviceGigExtraSchema = z
  .object({
    extraKey: canonicalIdSchema,
    priceEffect: moneyReferenceSchema,
    additionalDeliveryDays: z.number().int().min(0).max(365).finite(),
    displayOrder: z.number().int().min(0).max(19).finite(),
  })
  .strict()

export const buyerRequirementTemplateSchema = z
  .object({
    definitionKeys: z.array(canonicalIdSchema).max(100),
    selectedKeys: z.array(canonicalIdSchema).max(100),
  })
  .strict()

export const governedServiceMediaReferenceSchema = z
  .object({
    uploadId: canonicalIdSchema,
    intendedPurpose: z.literal("service_media"),
    displayOrder: z.number().int().min(0).max(9).finite(),
    caption: boundedTextSchema(500).optional(),
    altText: boundedTextSchema(500).optional(),
  })
  .strict()

const draftContentShape = {
  fulfillmentIntent: serviceFulfillmentIntentV1Schema.optional(),
  contentLocale: z.enum(["ar", "en"]),
  title: boundedDraftTextSchema,
  description: boundedDraftTextSchema,
  categoryKey: canonicalIdSchema.nullable(),
  selectedSkillIds: z.array(canonicalIdSchema).max(20),
  serviceType: serviceTypeSelectionSchema.nullable(),
  metadataValues: z
    .record(safeObjectKeySchema, metadataValueSchema)
    .refine((value) => Object.keys(value).length <= 100, {
      message: "too many metadata fields",
    }),
  packageMode: z.enum(["packages", "fixed", "fixed-unit"]),
  packages: z.array(serviceGigPackageSchema).max(3),
  extras: z.array(serviceGigExtraSchema).max(20),
  buyerRequirementTemplate: buyerRequirementTemplateSchema,
  mediaUploadIds: z.array(canonicalIdSchema).max(10),
} as const

export const serviceGigDraftContentSchema = z.object(draftContentShape).strict()

export const createServiceGigDraftInputSchema = z
  .object({
    content: z
      .object({
        fulfillmentIntent: draftContentShape.fulfillmentIntent,
        contentLocale: draftContentShape.contentLocale,
        title: draftContentShape.title,
        description: draftContentShape.description,
        categoryKey: draftContentShape.categoryKey,
        selectedSkillIds: draftContentShape.selectedSkillIds,
        serviceType: draftContentShape.serviceType,
        metadataValues: draftContentShape.metadataValues,
        packageMode: draftContentShape.packageMode,
        packages: draftContentShape.packages,
        extras: draftContentShape.extras,
        buyerRequirementTemplate: draftContentShape.buyerRequirementTemplate,
      })
      .strict(),
  })
  .strict()

export const updateServiceGigDraftPatchSchema = z
  .object({
    expectedVersion: expectedVersionSchema,
    patch: serviceGigDraftContentSchema
      .partial()
      .strict()
      .refine((value) => Object.keys(value).length > 0, {
        message: "empty patch",
      }),
  })
  .strict()

const versionOnlySchema = z
  .object({ expectedVersion: expectedVersionSchema })
  .strict()

export const validateServiceGigReadinessInputSchema = versionOnlySchema
export const submitServiceGigInputSchema = versionOnlySchema
export const pauseServiceGigInputSchema = versionOnlySchema
export const resumeServiceGigInputSchema = versionOnlySchema
export const startServiceGigReplacementInputSchema = versionOnlySchema

export const withdrawServiceGigSubmissionInputSchema = z
  .object({
    expectedVersion: expectedVersionSchema,
    reasonCode: reasonCodeSchema,
  })
  .strict()

export const archiveServiceGigInputSchema = z
  .object({
    expectedVersion: expectedVersionSchema,
    reasonCode: reasonCodeSchema,
  })
  .strict()

export const migrateServiceGigReleaseInputSchema = z
  .object({
    expectedVersion: expectedVersionSchema,
    target: z.literal("current-published"),
  })
  .strict()

const uploadIdSchema = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase())

export const attachServiceMediaInputSchema = z
  .object({
    expectedServiceVersion: expectedVersionSchema,
    uploadId: uploadIdSchema,
    position: z
      .number()
      .int()
      .min(0)
      .max(10)
      .refine(Number.isSafeInteger, { message: "unsafe position" }),
    altText: boundedTextSchema(500).optional(),
  })
  .strict()

export const detachServiceMediaInputSchema = z
  .object({
    expectedServiceVersion: expectedVersionSchema,
  })
  .strict()

export const reorderServiceMediaInputSchema = z
  .object({
    expectedServiceVersion: expectedVersionSchema,
    uploadIds: z
      .array(uploadIdSchema)
      .max(10)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "duplicate upload id",
      }),
  })
  .strict()

export type AttachServiceMediaInput = z.infer<
  typeof attachServiceMediaInputSchema
>
export type DetachServiceMediaInput = z.infer<
  typeof detachServiceMediaInputSchema
>
export type ReorderServiceMediaInput = z.infer<
  typeof reorderServiceMediaInputSchema
>

export type CreateServiceGigDraftInput = z.infer<
  typeof createServiceGigDraftInputSchema
>
export type UpdateServiceGigDraftPatch = z.infer<
  typeof updateServiceGigDraftPatchSchema
>
export type ValidateServiceGigReadinessInput = z.infer<
  typeof validateServiceGigReadinessInputSchema
>
export type SubmitServiceGigInput = z.infer<typeof submitServiceGigInputSchema>
export type PauseServiceGigInput = z.infer<typeof pauseServiceGigInputSchema>
export type ResumeServiceGigInput = z.infer<typeof resumeServiceGigInputSchema>
export type ArchiveServiceGigInput = z.infer<
  typeof archiveServiceGigInputSchema
>
export type StartServiceGigReplacementInput = z.infer<
  typeof startServiceGigReplacementInputSchema
>
export type WithdrawServiceGigSubmissionInput = z.infer<
  typeof withdrawServiceGigSubmissionInputSchema
>
export type MigrateServiceGigReleaseInput = z.infer<
  typeof migrateServiceGigReleaseInputSchema
>
