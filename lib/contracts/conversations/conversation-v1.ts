import { z } from "zod"

import { MESSAGE_ATTACHMENT_MAX_COUNT } from "@/lib/domain/conversations/types"

export const RESOURCE_REF_TYPES = ["listing", "service", "provider"] as const

export const resourceRefSchema = z
  .object({
    type: z.enum(RESOURCE_REF_TYPES),
    id: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._~-]+$/u),
  })
  .strict()

export type ResourceRefV1 = z.infer<typeof resourceRefSchema>

export const conversationIdSchema = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase())

export const conversationCreateRequestSchema = z
  .object({
    context: z
      .object({
        type: z.literal("service"),
        id: z
          .string()
          .uuid()
          .transform((value) => value.toLowerCase()),
      })
      .strict(),
    initialMessage: z.string().min(1).max(8_000).optional(),
    clientEventId: z
      .string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9._~-]+$/u),
  })
  .strict()

export type ConversationCreateRequestV1 = z.infer<
  typeof conversationCreateRequestSchema
>

export const messageCreateRequestSchema = z
  .object({
    conversationId: conversationIdSchema,
    clientEventId: z
      .string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9._~-]+$/u),
    expectedConversationVersion: z.number().int().positive(),
    body: z.string().max(8_000),
    attachmentUploadIds: z
      .array(
        z
          .string()
          .uuid()
          .transform((value) => value.toLowerCase())
      )
      .max(MESSAGE_ATTACHMENT_MAX_COUNT)
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.body.trim().length === 0 &&
      (value.attachmentUploadIds?.length ?? 0) === 0
    ) {
      context.addIssue({
        code: "custom",
        path: ["body"],
        message: "A message body or attachment is required",
      })
    }
  })

export type MessageCreateRequestV1 = z.infer<typeof messageCreateRequestSchema>

export const readReceiptCommandSchema = z
  .object({
    conversationId: conversationIdSchema,
    throughMessageId: z
      .string()
      .uuid()
      .transform((value) => value.toLowerCase()),
    clientEventId: z
      .string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9._~-]+$/u),
  })
  .strict()

export type ReadReceiptCommandV1 = z.infer<typeof readReceiptCommandSchema>

export type PublicActorRefV1 = Readonly<{
  role: "requester" | "provider"
  displayName: string
  avatarUrl: string | null
}>

export type ConversationContextSummaryV1 = Readonly<{
  type: "service"
  serviceId: string
  publicationId: string
  publicationRevision: number
  title: string
}>

export type ConversationCounterpartSummaryV1 = Readonly<{
  publicHandle: string | null
  displayName: string
  avatarUrl: string | null
  role: "requester" | "provider"
}>

export type ConversationSummaryV1 = Readonly<{
  conversationId: string
  context: ConversationContextSummaryV1
  counterpart: ConversationCounterpartSummaryV1
  lastMessagePreview: string
  unreadCount: number
  state: "active" | "restricted" | "archived"
  updatedAt: string
  version: number
}>

export type ConversationParticipantViewV1 = Readonly<{
  role: "requester" | "provider"
  displayName: string
  avatarUrl: string | null
  status: "invited" | "active" | "left" | "removed" | "blocked"
}>

export type ConversationDetailV1 = ConversationSummaryV1 &
  Readonly<{
    participants: readonly ConversationParticipantViewV1[]
    policyVersion: string
  }>

export type ConversationPageV1 = Readonly<{
  items: readonly ConversationSummaryV1[]
}>

export type MessageAttachmentV1 = Readonly<{
  attachmentId: string
  filename: string
  contentType: string
  sizeBytes: number
  deliveryUrl: string
}>

export type MessageV1 = Readonly<{
  structuredReference?: import("@/lib/contracts/services/managed-offer-v1").ManagedOfferMessageReferenceV1
  messageId: string
  conversationId: string
  sequence: number
  sender: PublicActorRefV1
  body: string
  attachments: readonly MessageAttachmentV1[]
  createdAt: string
  editedAt: string | null
  deliveryState: "accepted"
  version: number
}>

export type MessagePageV1 = Readonly<{
  items: readonly MessageV1[]
}>

export type MessageAckV1 = Readonly<{
  clientEventId: string
  messageId: string
  conversationId: string
  eventId: string
  committedAt: string
  version: number
  replayed: boolean
}>

export type ReadReceiptResultV1 = Readonly<{
  clientEventId: string
  conversationId: string
  throughMessageId: string
  throughSequence: number
  unreadCount: number
  version: number
  replayed: boolean
}>

export const CONVERSATION_LIST_DEFAULT_LIMIT = 20 as const
export const CONVERSATION_LIST_MAX_LIMIT = 50 as const
export const MESSAGE_LIST_DEFAULT_LIMIT = 20 as const
export const MESSAGE_LIST_MAX_LIMIT = 50 as const
