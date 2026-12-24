import { z } from "zod"

import {
  normalizeOnboardingCompletionInput,
  normalizeOnboardingDisplayName,
} from "@/lib/account/onboarding/normalization"
import { ONBOARDING_INTENTS } from "@/lib/account/onboarding/preferences"

export const profilePatchSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    displayName: z.string().trim().min(1).max(80).optional(),
    bio: z.string().trim().max(500).optional(),
    locale: z.enum(["en", "ar-SA"]).optional(),
    avatarUploadId: z.string().min(1).max(128).nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.displayName !== undefined &&
      normalizeOnboardingDisplayName(value.displayName) === null
    ) {
      context.addIssue({
        code: "custom",
        path: ["displayName"],
        message: "Profile display name is invalid",
      })
    }
  })

export const onboardingCompleteSchema = z
  .object({
    expectedUserVersion: z.number().int().positive(),
    expectedProfileVersion: z.number().int().positive(),
    displayName: z.string(),
    bio: z.string().optional(),
    locale: z.enum(["en", "ar"]),
    intents: z.array(z.enum(ONBOARDING_INTENTS)),
  })
  .strict()
  .superRefine((value, context) => {
    if (normalizeOnboardingCompletionInput(value) === null) {
      context.addIssue({
        code: "custom",
        message: "Onboarding completion input is invalid",
      })
    }
  })

export const addressPurposeSchema = z.enum([
  "buyer_destination",
  "seller_origin",
])

export const addressCreateSchema = z
  .object({
    purpose: addressPurposeSchema,
    label: z.string().trim().min(1).max(80),
    recipientName: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(8).max(20),
    line1: z.string().trim().min(1).max(200),
    line2: z.string().trim().max(200).nullable().optional(),
    district: z.string().trim().min(1).max(120),
    city: z.string().trim().min(1).max(120),
    postalCode: z.string().trim().max(20).nullable().optional(),
    isDefault: z.boolean().optional(),
  })
  .strict()

export const addressPatchSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    label: z.string().trim().min(1).max(80).optional(),
    recipientName: z.string().trim().min(1).max(120).optional(),
    phone: z.string().trim().min(8).max(20).optional(),
    line1: z.string().trim().min(1).max(200).optional(),
    line2: z.string().trim().max(200).nullable().optional(),
    district: z.string().trim().min(1).max(120).optional(),
    city: z.string().trim().min(1).max(120).optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    isDefault: z.boolean().optional(),
  })
  .strict()

export const settlementBeneficiaryCreateSchema = z
  .object({
    iban: z.string().trim().min(15).max(40),
    beneficiaryName: z.string().min(1).max(120),
    ownerAttestationAccepted: z.literal(true),
  })
  .strict()

export const notificationPreferencesPatchSchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    inAppEnabled: z.boolean().optional(),
    transactionalEmailEnabled: z.boolean().optional(),
    shopOrderUpdatesEnabled: z.boolean().optional(),
    shopPaymentUpdatesEnabled: z.boolean().optional(),
    shopShippingUpdatesEnabled: z.boolean().optional(),
    shopRefundUpdatesEnabled: z.boolean().optional(),
    shopSettlementUpdatesEnabled: z.boolean().optional(),
    servicesInquiryEnabled: z.boolean().optional(),
    servicesMessageEnabled: z.boolean().optional(),
    marketingEnabled: z.boolean().optional(),
  })
  .strict()
