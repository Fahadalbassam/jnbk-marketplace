import { createHash } from "node:crypto"

import type { InternalUserId } from "@/lib/db/object-id"

export function computeParticipantSetHash(
  participantUserIds: readonly InternalUserId[]
): string {
  if (participantUserIds.length === 0) {
    throw new TypeError("Participant set must not be empty")
  }
  const sorted = [...participantUserIds].sort((left, right) =>
    left.localeCompare(right)
  )
  return createHash("sha256").update(sorted.join(":"), "utf8").digest("hex")
}
