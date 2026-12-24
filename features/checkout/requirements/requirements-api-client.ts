import { z } from "zod"
import {
  requirementsClientDtoSchema,
  requirementsCommandResultSchema,
  requirementsStartSchema,
  requirementsSaveSchema,
  requirementsSubmitSchema,
  requirementsActionSchema,
  type RequirementsOperation,
} from "@/lib/contracts/services/managed-requirements-v2"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"
import { containsRecognizableSecret } from "@/lib/domain/services/requirements/secrets"
import type {
  RequirementsClientDto,
  RequirementsAnswer,
} from "@/lib/contracts/services/managed-requirements-v2"

export function invalidRequirementsFields(
  definitions: RequirementsClientDto["definitions"],
  answers: RequirementsAnswer[]
): string[] {
  return answers.flatMap((a) => {
    const d = definitions.find((d) => d.definitionKey === a.definitionKey),
      v = a.value
    if (!d || d.inputType !== v.kind) return [a.definitionKey]
    const c = d.constraints
    if (v.kind === "text") {
      const value = v.value.trim(),
        length = Array.from(value).length,
        lines = value.split("\n").filter(Boolean)
      if (
        !length ||
        length < (c.minLength ?? 0) ||
        length > (c.maxLength ?? 20000) ||
        (c.maxItems !== null && lines.length > c.maxItems) ||
        (c.itemMaxLength !== null &&
          lines.some((l) => Array.from(l).length > c.itemMaxLength!))
      )
        return [a.definitionKey]
    }
    if (v.kind === "integer") {
      if (
        !/^(0|-?[1-9][0-9]{0,18})$/u.test(v.value) ||
        c.minimumInteger === null ||
        c.maximumInteger === null
      )
        return [a.definitionKey]
      if (
        BigInt(v.value) < BigInt(c.minimumInteger) ||
        BigInt(v.value) > BigInt(c.maximumInteger)
      )
        return [a.definitionKey]
    }
    if (v.kind === "single" && !c.optionKeys.includes(v.optionKey))
      return [a.definitionKey]
    if (
      v.kind === "multi" &&
      (v.optionKeys.length < (c.minSelections ?? 0) ||
        v.optionKeys.length > (c.maxSelections ?? 100) ||
        new Set(v.optionKeys).size !== v.optionKeys.length ||
        v.optionKeys.some((k) => !c.optionKeys.includes(k)))
    )
      return [a.definitionKey]
    return []
  })
}

const commandSchema = z
  .object({
    operation: z.enum(["start", "save", "submit", "amend", "withdraw"]),
    resourceId: z.uuid(),
    checkoutSessionId: z.uuid(),
    idempotencyKey: z.uuid(),
    body: z
      .string()
      .max(128 * 1024)
      .refine(
        (body) => new TextEncoder().encode(body).byteLength <= 128 * 1024
      ),
  })
  .strict()
export type PendingRequirementsCommand = Readonly<z.infer<typeof commandSchema>>
type Result<T> =
  { ok: true; value: T } | { ok: false; code: string; uncertain: boolean }
const schemas = {
  start: requirementsStartSchema,
  save: requirementsSaveSchema,
  submit: requirementsSubmitSchema,
  amend: requirementsActionSchema,
  withdraw: requirementsActionSchema,
}
export function newRequirementsCommand(
  operation: RequirementsOperation,
  resourceId: string,
  checkoutSessionId: string,
  body: unknown
): PendingRequirementsCommand {
  if (
    operation === "save" &&
    requirementsSaveSchema
      .parse(body)
      .answers.some(
        (a) =>
          (a.value.kind === "text" || a.value.kind === "integer") &&
          containsRecognizableSecret(a.value.value)
      )
  )
    throw new Error("PROHIBITED_CONTENT")
  return Object.freeze(
    commandSchema.parse({
      operation,
      resourceId,
      checkoutSessionId,
      idempotencyKey: crypto.randomUUID(),
      body: JSON.stringify(schemas[operation].parse(body)),
    })
  )
}
export function restoreRequirementsCommand(
  raw: string | null,
  checkoutSessionId: string
): PendingRequirementsCommand | null {
  try {
    if (!raw || raw.length > 2 * 128 * 1024 + 4096) return null
    const command = commandSchema.parse(JSON.parse(raw))
    schemas[command.operation].parse(JSON.parse(command.body))
    return command.checkoutSessionId === checkoutSessionId
      ? Object.freeze(command)
      : null
  } catch {
    return null
  }
}
async function parse<T>(
  response: Response,
  schema: z.ZodType<T>,
  mutation: boolean
): Promise<Result<T>> {
  const raw: unknown = await response.json()
  if (response.ok) {
    const p = z.object({ data: schema }).safeParse(raw)
    if (p.success) return { ok: true, value: p.data.data }
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE", uncertain: mutation }
  }
  const error = z
    .object({ error: z.object({ code: z.string().max(128) }) })
    .safeParse(raw)
  const reason = response.headers.get("X-JNBK-Requirements-Reason")
  const allowed =
    /^(RESOURCE_NOT_FOUND|VALIDATION_FAILED|VERSION_CONFLICT|STATE_CONFLICT|IDEMPOTENCY_CONFLICT|POLICY_UNAVAILABLE|ATTACHMENT_PURPOSE_UNAVAILABLE|PROHIBITED_REQUIREMENT|PROHIBITED_CONTENT|CHECKOUT_UNAVAILABLE|PAYMENT_STATE_LOCKED|COPY_CHANGED|DEPENDENCY_UNAVAILABLE|WRITE_OUTCOME_UNCERTAIN)$/u
  const code =
    reason && allowed.test(reason)
      ? reason
      : error.success
        ? error.data.error.code
        : "DEPENDENCY_UNAVAILABLE"
  return {
    ok: false,
    code,
    uncertain:
      mutation &&
      (["WRITE_OUTCOME_UNCERTAIN", "DEPENDENCY_UNAVAILABLE"].includes(code) ||
        (response.status >= 500 && !reason)),
  }
}
export async function readRequirementsCheckout(
  id: string,
  signal?: AbortSignal
) {
  try {
    return await parse(
      await fetch(
        `/api/v1/checkout-sessions/${encodeURIComponent(id)}/requirements`,
        {
          credentials: "same-origin",
          cache: "no-store",
          signal,
          headers: { Accept: "application/json" },
        }
      ),
      requirementsClientDtoSchema,
      false
    )
  } catch {
    return {
      ok: false as const,
      code: "DEPENDENCY_UNAVAILABLE",
      uncertain: false,
    }
  }
}
export async function executeRequirements(command: PendingRequirementsCommand) {
  try {
    const valid = restoreRequirementsCommand(
      JSON.stringify(command),
      command.checkoutSessionId
    )
    if (!valid)
      return { ok: false as const, code: "VALIDATION_FAILED", uncertain: false }
    const signal = AbortSignal.timeout(15000),
      csrf = await getBrowserMutationCsrfHeader(signal),
      url =
        command.operation === "start"
          ? `/api/v1/checkout-sessions/${command.resourceId}/requirements/start`
          : `/api/v1/client-briefs/${command.resourceId}/${command.operation}`
    return await parse(
      await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        signal,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Idempotency-Key": command.idempotencyKey,
          ...csrf,
        },
        body: command.body,
      }),
      requirementsCommandResultSchema,
      true
    )
  } catch {
    return {
      ok: false as const,
      code: "WRITE_OUTCOME_UNCERTAIN",
      uncertain: true,
    }
  }
}
