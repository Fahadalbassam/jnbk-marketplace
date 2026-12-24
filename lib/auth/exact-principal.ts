import "server-only"

import { isPrincipalAllowedAccountState } from "@/lib/auth/account-state"
import type { IdentityLinkLookupProjection } from "@/lib/db/repositories/identity-link-document"
import type { RepositoryResult } from "@/lib/db/repositories/repository.types"
import type { UserProjection } from "@/lib/db/repositories/user-document"

export type ExactPrincipalReasonCode =
  | "MAPPING_MISSING"
  | "MAPPING_AMBIGUOUS"
  | "MAPPING_TOMBSTONED"
  | "MAPPING_REVOKED"
  | "USER_LOOKUP_FAILED"
  | "USER_MISSING"
  | "USER_MISMATCH"
  | "ACCOUNT_STATE_DENIED"

export type ExactPrincipalLinkResult =
  | { ok: true; link: IdentityLinkLookupProjection }
  | { ok: false; reasonCode: ExactPrincipalReasonCode }

export type ExactPrincipalResolution =
  | {
      ok: true
      link: IdentityLinkLookupProjection
      user: UserProjection
    }
  | { ok: false; reasonCode: ExactPrincipalReasonCode }

export function classifyExactPrincipalLinks(
  links: readonly IdentityLinkLookupProjection[]
): ExactPrincipalLinkResult {
  if (links.length === 0) {
    return { ok: false, reasonCode: "MAPPING_MISSING" }
  }

  if (links.length !== 1) {
    return { ok: false, reasonCode: "MAPPING_AMBIGUOUS" }
  }

  const link = links[0]!
  if (link.status === "tombstoned") {
    return { ok: false, reasonCode: "MAPPING_TOMBSTONED" }
  }

  if (link.status !== "active") {
    return { ok: false, reasonCode: "MAPPING_REVOKED" }
  }

  return { ok: true, link }
}

export async function resolveExactPrincipal(
  links: readonly IdentityLinkLookupProjection[],
  findUserById: (
    userId: IdentityLinkLookupProjection["userId"]
  ) => Promise<RepositoryResult<UserProjection | null>>
): Promise<ExactPrincipalResolution> {
  const linkResult = classifyExactPrincipalLinks(links)
  if (!linkResult.ok) {
    return linkResult
  }

  const userResult = await findUserById(linkResult.link.userId)
  if (!userResult.ok) {
    return { ok: false, reasonCode: "USER_LOOKUP_FAILED" }
  }

  const user = userResult.value
  if (!user || user.deletedAt) {
    return { ok: false, reasonCode: "USER_MISSING" }
  }

  if (user._id !== linkResult.link.userId) {
    return { ok: false, reasonCode: "USER_MISMATCH" }
  }

  if (!isPrincipalAllowedAccountState(user.accountState)) {
    return { ok: false, reasonCode: "ACCOUNT_STATE_DENIED" }
  }

  return { ok: true, link: linkResult.link, user }
}
