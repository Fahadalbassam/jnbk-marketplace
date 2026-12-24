import "server-only"

import {
  buildCredentialMethodSummary,
  buildUnknownCredentialMethodSummary,
  type CredentialMethodSummaryV1,
} from "@/lib/account/credential-method"
import { getAccountApiContext } from "@/lib/api/v1/account-route-context"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { AddressV1 } from "@/lib/db/repositories/address-document"
import { mapAddressToV1 } from "@/lib/db/repositories/address-document"
import {
  createDefaultNotificationPreferencesV1,
  mapNotificationPreferencesToV1,
  type NotificationPreferencesV1,
} from "@/lib/db/repositories/notification-preferences-document"
import {
  mapProfileToPrivateResponse,
  type PrivateProfileResponseV1,
} from "@/lib/db/repositories/profile-document"
import { type RepositoryContext } from "@/lib/db/repositories/repository.types"
import type { AccountApiRepositories } from "@/lib/api/v1/account-route-context"

type AccountDataContext = Readonly<{
  principal: JnbkPrincipal
  repositories: AccountApiRepositories
  repositoryContext: RepositoryContext
}>

async function createAccountDataContext(
  principal: JnbkPrincipal
): Promise<AccountDataContext> {
  const { repositories, repositoryContext } = await getAccountApiContext()
  return { principal, repositories, repositoryContext }
}

export async function loadAccountProfileData(
  principal: JnbkPrincipal
): Promise<PrivateProfileResponseV1 | null> {
  const ctx = await createAccountDataContext(principal)
  const profile = await ctx.repositories.profiles.findByOwner(
    ctx.repositoryContext,
    { ownerUserId: principal.userId }
  )

  if (!profile.ok) {
    throw new Error("Private profile could not be loaded.")
  }

  if (!profile.value) {
    return null
  }

  return mapProfileToPrivateResponse(profile.value)
}

export async function loadCredentialMethodData(
  principal: JnbkPrincipal
): Promise<CredentialMethodSummaryV1> {
  const ctx = await createAccountDataContext(principal)
  const link = await ctx.repositories.identityLinks.findByLinkId(
    ctx.repositoryContext,
    principal.identityLinkId
  )

  if (!link.ok) {
    throw new Error("Credential method could not be loaded.")
  }

  if (link.value?.status === "active") {
    return buildCredentialMethodSummary(link.value.connection)
  }

  return buildUnknownCredentialMethodSummary()
}

export async function loadAccountAddressesData(
  principal: JnbkPrincipal,
  purpose: "buyer_destination" | "seller_origin"
): Promise<readonly AddressV1[]> {
  const ctx = await createAccountDataContext(principal)
  const addresses = await ctx.repositories.addresses.listByOwnerAndPurpose(
    ctx.repositoryContext,
    { ownerUserId: principal.userId },
    purpose
  )

  if (!addresses.ok) {
    throw new Error("Addresses could not be loaded.")
  }

  return addresses.value.map(mapAddressToV1)
}

export async function loadNotificationPreferencesData(
  principal: JnbkPrincipal
): Promise<NotificationPreferencesV1> {
  const ctx = await createAccountDataContext(principal)
  const preferences =
    await ctx.repositories.notificationPreferences.findByOwner(
      ctx.repositoryContext,
      { ownerUserId: principal.userId }
    )

  if (!preferences.ok) {
    throw new Error("Notification preferences could not be loaded.")
  }

  if (!preferences.value) {
    return createDefaultNotificationPreferencesV1()
  }

  return mapNotificationPreferencesToV1(preferences.value)
}
