import { z } from "zod"

export const canonicalLowercaseUuidV4Schema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)

export const mobileSessionBootstrapSchema = z
  .object({
    installationId: canonicalLowercaseUuidV4Schema,
    platform: z.enum(["ios", "android"]),
    appVersion: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9][A-Za-z0-9._+()-]*$/),
  })
  .strict()

export type MobileSessionBootstrapInput = z.infer<
  typeof mobileSessionBootstrapSchema
>

export type MobileSessionResponse = Readonly<{
  deviceSessionId: string
  idleExpiresAt: string
  absoluteExpiresAt: string
  securityVersion: number
  version: number
}>
