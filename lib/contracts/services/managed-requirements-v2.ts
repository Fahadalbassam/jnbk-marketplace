import { z } from "zod"
import { offerHashSchema, offerIdSchema } from "./managed-offer-v1"
import { bilingualLabelSchema, selectionKeySchema } from "./managed-checkout-v2"

export const requirementsVersionSchema = z
  .number()
  .int()
  .min(1)
  .max(Number.MAX_SAFE_INTEGER)
const nullableBound = z.number().int().min(0).max(20000).nullable()
export const requirementsConstraintsSchema = z
  .object({
    minLength: nullableBound,
    maxLength: nullableBound,
    minimumInteger: z
      .string()
      .regex(/^-?(0|[1-9][0-9]{0,18})$/u)
      .nullable(),
    maximumInteger: z
      .string()
      .regex(/^-?(0|[1-9][0-9]{0,18})$/u)
      .nullable(),
    optionKeys: z.array(selectionKeySchema).max(100),
    minSelections: nullableBound,
    maxSelections: nullableBound,
    maxItems: nullableBound,
    itemMaxLength: nullableBound,
    uploadPurpose: z.literal("client_brief_attachment").nullable(),
    maximumFileBytes: z.number().int().positive().max(100_000_000).nullable(),
    allowedMimeTypes: z.array(z.string().min(1).max(128)).max(30),
  })
  .strict()
export const requirementsDefinitionSchema = z
  .object({
    definitionKey: selectionKeySchema,
    sourceKind: z.enum([
      "publication_brief_artifact_v1",
      "custom_offer_text_v1",
    ]),
    inputType: z.enum([
      "text",
      "integer",
      "boolean",
      "single",
      "multi",
      "upload_ids",
    ]),
    required: z.boolean(),
    displayOrder: z.number().int().min(0).max(99),
    prompt: z.string().min(1).max(5000),
    labels: bilingualLabelSchema.nullable(),
    help: bilingualLabelSchema.nullable(),
    options: z
      .array(
        z
          .object({ key: selectionKeySchema, labels: bilingualLabelSchema })
          .strict()
      )
      .max(100),
    constraints: requirementsConstraintsSchema,
    sourceKey: z.string().min(1).max(256),
  })
  .strict()
export const requirementsDefinitionSnapshotSchema = z
  .object({
    contractVersion: z.literal("managed-requirements-definition-v1"),
    sourceKind: z.enum([
      "publication_brief_artifact_v1",
      "custom_offer_text_v1",
    ]),
    sourceRef: z
      .object({
        id: z.string().min(1).max(128),
        version: z.string().min(1).max(128),
        digest: offerHashSchema,
      })
      .strict(),
    definitions: z.array(requirementsDefinitionSchema).max(100),
  })
  .strict()
export type RequirementsDefinition = z.infer<
  typeof requirementsDefinitionSchema
>
export type RequirementsDefinitionSnapshot = z.infer<
  typeof requirementsDefinitionSnapshotSchema
>
export const requirementsAnswerSchema = z
  .object({
    definitionKey: selectionKeySchema,
    value: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("text"),
          value: z.string().min(1).max(20000),
        })
        .strict(),
      z
        .object({
          kind: z.literal("integer"),
          value: z.string().regex(/^(0|-?[1-9][0-9]{0,18})$/u),
        })
        .strict(),
      z.object({ kind: z.literal("boolean"), value: z.boolean() }).strict(),
      z
        .object({ kind: z.literal("single"), optionKey: selectionKeySchema })
        .strict(),
      z
        .object({
          kind: z.literal("multi"),
          optionKeys: z.array(selectionKeySchema).max(100),
        })
        .strict(),
      z
        .object({
          kind: z.literal("upload_ids"),
          uploadIds: z.array(offerIdSchema).max(20),
        })
        .strict(),
    ]),
  })
  .strict()
export const requirementsAnswersSchema = z
  .array(requirementsAnswerSchema)
  .max(100)
export type RequirementsAnswer = z.infer<typeof requirementsAnswerSchema>
export const requirementsReadinessSchema = z.enum([
  "NOT_REQUIRED",
  "DRAFT_NOT_STARTED",
  "DRAFT_INCOMPLETE",
  "DRAFT_COMPLETE_NOT_SUBMITTED",
  "SUBMITTED_READY",
  "SUBMISSION_WITHDRAWN",
  "AMENDMENT_IN_PROGRESS",
  "CHECKOUT_UNAVAILABLE",
  "POLICY_UNAVAILABLE",
  "ATTACHMENT_PURPOSE_UNAVAILABLE",
  "PROHIBITED_REQUIREMENT",
  "PAYMENT_STATE_LOCKED",
])
export type RequirementsReadiness = z.infer<typeof requirementsReadinessSchema>
export const requirementsStartSchema = z
  .object({ expectedCheckoutVersion: requirementsVersionSchema })
  .strict()
export const requirementsActionSchema = z
  .object({ expectedVersion: requirementsVersionSchema })
  .strict()
export const requirementsSaveSchema = requirementsActionSchema
  .extend({ answers: requirementsAnswersSchema })
  .strict()
export const requirementsSubmitSchema = requirementsActionSchema
  .extend({
    expectedNoticeVersion: z.string().min(1).max(128),
    expectedDeclarationVersion: z.string().min(1).max(128),
  })
  .strict()
export type RequirementsOperation =
  "start" | "save" | "submit" | "amend" | "withdraw"
export const requirementsCommandResultSchema = z
  .object({
    briefId: offerIdSchema,
    checkoutSessionId: offerIdSchema,
    version: requirementsVersionSchema,
    state: z.enum(["DRAFT", "SUBMITTED", "WITHDRAWN"]),
    submissionId: offerIdSchema.nullable(),
    revision: z.number().int().min(0),
    submissionSnapshotHash: offerHashSchema.nullable(),
    replayed: z.boolean(),
  })
  .strict()
export type RequirementsCommandResult = z.infer<
  typeof requirementsCommandResultSchema
>
export const requirementsCopyEvidenceSchema = z
  .object({
    collectionNoticeVersion: z.string().min(1).max(128),
    collectionNoticeDigest: offerHashSchema,
    submissionDeclarationVersion: z.string().min(1).max(128),
    submissionDeclarationDigest: offerHashSchema,
  })
  .strict()
export const requirementsClientDtoSchema = z
  .object({
    checkoutSessionId: offerIdSchema,
    checkoutVersion: requirementsVersionSchema,
    briefId: offerIdSchema.nullable(),
    state: z.enum(["DRAFT", "SUBMITTED", "WITHDRAWN"]).nullable(),
    version: requirementsVersionSchema.nullable(),
    readiness: requirementsReadinessSchema,
    definitions: z
      .array(
        requirementsDefinitionSchema.omit({ sourceKind: true, sourceKey: true })
      )
      .max(100),
    answers: requirementsAnswersSchema,
    latestSubmission: z
      .object({
        submissionId: offerIdSchema,
        revision: requirementsVersionSchema,
        snapshotHash: offerHashSchema,
        submittedAt: z.iso.datetime(),
      })
      .strict()
      .nullable(),
    canStart: z.boolean(),
    canSave: z.boolean(),
    canSubmit: z.boolean(),
    canAmend: z.boolean(),
    canWithdraw: z.boolean(),
    attachmentCapability: z.literal("unavailable"),
    copy: requirementsCopyEvidenceSchema,
  })
  .strict()
export type RequirementsClientDto = z.infer<typeof requirementsClientDtoSchema>
