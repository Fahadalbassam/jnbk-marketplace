import { parseInternalUserId } from "@/lib/db/object-id"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

export type PublicReadRepositoryContext = Readonly<{
  requestId: string
  correlationId: string
  session?: RepositoryContext["session"]
}>

const ANONYMOUS_PUBLIC_READ_ACTOR = parseInternalUserId(
  "00000000-0000-4000-8000-000000000000"
)

export function createPublicReadRepositoryContext(
  input: PublicReadRepositoryContext
): RepositoryContext {
  return Object.freeze({
    requestId: input.requestId,
    correlationId: input.correlationId,
    actorUserId: ANONYMOUS_PUBLIC_READ_ACTOR,
    securityVersion: 0,
    session: input.session,
  })
}
