import "server-only"

import { getAccountApiContext } from "@/lib/api/v1/account-route-context"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { Locale } from "@/lib/i18n/locales"
import {
  createProviderActiveProfileMutationDependencies,
  loadActiveProviderPrivateProfile,
} from "@/lib/providers/profile/application"
import type { ProviderActiveProfileEditorV1 } from "@/lib/providers/profile/private-projection"
import {
  buildProviderActiveProfilePresentationBootstrap,
  type ProviderActiveProfilePresentationBootstrap,
} from "@/lib/providers/profile/presentation-bootstrap"

export type ActiveProviderProfilePageData = Readonly<{
  editor: ProviderActiveProfileEditorV1
  bootstrap: ProviderActiveProfilePresentationBootstrap
}>

/**
 * Uses the same active-provider read authority as `GET /api/v1/providers/profile`.
 * Never weakens grant, restriction, or ownership checks based on workspace summary.
 */
export async function loadActiveProviderProfilePageData(
  principal: JnbkPrincipal,
  locale: Locale
): Promise<ActiveProviderProfilePageData | null> {
  const { repositories, repositoryContext: baseContext } =
    await getAccountApiContext()
  const repositoryContext = Object.freeze({
    ...baseContext,
    actorUserId: principal.userId,
  })

  let result
  try {
    result = await loadActiveProviderPrivateProfile(
      { principal, repositoryContext, locale },
      createProviderActiveProfileMutationDependencies(repositories)
    )
  } catch {
    return null
  }

  if (!result.ok) {
    return null
  }

  return Object.freeze({
    editor: result.value,
    bootstrap: buildProviderActiveProfilePresentationBootstrap(locale),
  })
}
