import { z } from "zod"

const PROVIDER_AGREEMENT_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
const PROVIDER_AGREEMENT_CONTENT_HASH_PATTERN = /^[a-f0-9]{64}$/u

/**
 * The browser submits only stale-view binding. Ownership, candidate identity,
 * current version, acceptance time, and all evidence context are server-owned.
 */
export const providerAgreementAcceptanceSchema = z
  .object({
    version: z.string().trim().regex(PROVIDER_AGREEMENT_VERSION_PATTERN),
    contentHash: z
      .string()
      .trim()
      .regex(PROVIDER_AGREEMENT_CONTENT_HASH_PATTERN),
  })
  .strict()
