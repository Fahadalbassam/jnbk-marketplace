import { z } from "zod"

/**
 * Shape-only request contracts. Every value is re-validated against the
 * governed provider input authority server-side, so these schemas deliberately
 * stay structural: they bound the payload and reject unknown fields without
 * ever becoming a second taxonomy or authority.
 */

const expectedVersion = z.number().int().positive()

/**
 * Structural transport ceiling only. The published service-type contract stays
 * the exact semantic limit, so a payload inside these bounds is still rejected
 * server-side unless every value is allowed for its own category and group.
 */
const MAX_TRANSPORT_SERVICE_TYPE_SCOPES = 5
const MAX_TRANSPORT_SERVICE_TYPE_VALUES = 20

const serviceTypeScopeSchema = z
  .object({
    categoryKey: z.string().trim().min(1).max(128),
    groupKey: z.string().trim().min(1).max(64),
    valueKeys: z
      .array(z.string().trim().min(1).max(64))
      .min(1)
      .max(MAX_TRANSPORT_SERVICE_TYPE_VALUES),
  })
  .strict()

/**
 * Both confirmation booleans are request intent only and are never persisted.
 * They independently authorize the server to drop the saved skills, or the
 * saved service-type selections, that the server alone computes as stranded by
 * the intended categories; the browser cannot name, replace, or add either.
 */
export const providerWorkFocusUpdateSchema = z
  .object({
    expectedVersion,
    providerType: z.string().max(64),
    categoryKeys: z.array(z.string().max(128)).max(20),
    deliveryMode: z.string().max(64),
    serviceTypeScopes: z
      .array(serviceTypeScopeSchema)
      .max(MAX_TRANSPORT_SERVICE_TYPE_SCOPES),
    confirmIncompatibleSkillRemoval: z.boolean().optional(),
    confirmIncompatibleServiceTypeRemoval: z.boolean().optional(),
  })
  .strict()

export const providerProfessionalProfileUpdateSchema = z
  .object({
    expectedVersion,
    publicTitle: z.string().max(4096),
    publicSummary: z.string().max(4096),
    skillIds: z.array(z.string().max(128)).max(50),
    languageCodes: z.array(z.string().max(32)).max(25),
  })
  .strict()

const workExperienceEntrySchema = z
  .object({
    title: z.string().max(4096),
    organization: z.string().max(4096),
    startYear: z.number().int(),
    endYear: z.number().int().optional(),
  })
  .strict()

const educationEntrySchema = z
  .object({
    institution: z.string().max(4096),
    degree: z.string().max(4096).optional(),
    year: z.number().int().optional(),
  })
  .strict()

const credentialEntrySchema = z
  .object({
    name: z.string().max(4096),
    issuer: z.string().max(4096).optional(),
    year: z.number().int().optional(),
  })
  .strict()

const portfolioEntrySchema = z
  .object({
    title: z.string().max(4096),
    description: z.string().max(4096).optional(),
    showcasePublicly: z.boolean(),
  })
  .strict()

/**
 * Self-submitted profile content only. Trusted verification metadata is not
 * part of this contract and is rejected as an unknown field.
 */
export const providerBackgroundUpdateSchema = z
  .object({
    expectedVersion,
    workExperience: z.array(workExperienceEntrySchema).max(20),
    education: z.array(educationEntrySchema).max(20),
    credentials: z.array(credentialEntrySchema).max(20),
    portfolio: z.array(portfolioEntrySchema).max(20),
  })
  .strict()

export const providerAvailabilityUpdateSchema = z
  .object({
    expectedVersion,
    availabilitySummary: z.union([z.string().max(4096), z.null()]),
  })
  .strict()
