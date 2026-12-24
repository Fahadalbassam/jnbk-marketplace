import "server-only"

import type { Db } from "mongodb"

import {
  createProviderAgreementRepositorySource,
  createFirstPrivateGigRepositorySource,
  createProviderPhoneVerificationRepositorySource,
  createProviderProfileRepositorySource,
  createProviderRestrictionRepositorySource,
  type ProviderAgreementPolicySource,
  type ProviderFirstPrivateGigPolicySource,
  type ProviderPhoneVerificationPolicySource,
  type ProviderPolicyReadContext,
  type ProviderPolicySourceResult,
  type ProviderProfileReadSource,
  type ProviderRestrictionPolicySource,
} from "@/lib/account/marketplace-workspace-policy-sources"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import type { Locale } from "@/lib/i18n/locales"
import {
  projectProviderOnboardingV1,
  type ProviderOnboardingProjectionResult,
} from "@/lib/providers/onboarding/private-projection"

export type ProviderOnboardingReadDependencies = Readonly<{
  providerProfiles: ProviderProfileReadSource
  providerRestrictions: ProviderRestrictionPolicySource
  providerPhoneVerification: ProviderPhoneVerificationPolicySource
  providerAgreements: ProviderAgreementPolicySource
  providerFirstPrivateGig: ProviderFirstPrivateGigPolicySource
  now: () => Date
}>

export type ProviderOnboardingReadInput = Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
  locale: Locale
}>

export type ProviderOnboardingReadResult =
  | ProviderOnboardingProjectionResult
  | Readonly<{ ok: false; code: "DEPENDENCY_UNAVAILABLE" }>

export function createProviderOnboardingReadDependencies(
  db: Db,
  now: () => Date = () => new Date()
): ProviderOnboardingReadDependencies {
  return Object.freeze({
    providerProfiles: createProviderProfileRepositorySource(
      new ProviderProfileRepository({ db })
    ),
    providerRestrictions: createProviderRestrictionRepositorySource(
      new ProviderRestrictionRepository({ db })
    ),
    providerPhoneVerification: createProviderPhoneVerificationRepositorySource(
      new PhoneVerificationEvidenceRepository({ db })
    ),
    providerAgreements: createProviderAgreementRepositorySource({
      versions: new ProviderAgreementVersionRepository({ db }),
      acceptances: new ProviderAgreementAcceptanceRepository({ db }),
    }),
    providerFirstPrivateGig: createFirstPrivateGigRepositorySource(
      new ServiceGigRepository({ db })
    ),
    now,
  })
}

async function readOrNull<T>(
  read: () => Promise<ProviderPolicySourceResult<T>>
): Promise<T | null> {
  try {
    const result = await read()
    return result.status === "AVAILABLE" ? result.value : null
  } catch {
    return null
  }
}

/**
 * Read-only. Derives the owner from the trusted principal, never from request
 * input, and performs no write or idempotency mutation.
 */
export async function loadProviderOnboardingProjection(
  input: ProviderOnboardingReadInput,
  dependencies: ProviderOnboardingReadDependencies
): Promise<ProviderOnboardingReadResult> {
  let evaluatedAt: Date
  try {
    evaluatedAt = dependencies.now()
  } catch {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  if (
    !(evaluatedAt instanceof Date) ||
    !Number.isFinite(evaluatedAt.getTime()) ||
    input.repositoryContext.actorUserId !== input.principal.userId
  ) {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }

  const sourceContext: ProviderPolicyReadContext = Object.freeze({
    principal: input.principal,
    repositoryContext: input.repositoryContext,
    evaluatedAt,
  })

  let profileResult
  try {
    profileResult = await dependencies.providerProfiles.readCurrent(
      sourceContext
    )
  } catch {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  // `INVALID` means the persisted profile itself cannot be trusted — most
  // notably ambiguous legacy service-type data — and is reported as a bounded
  // data-integrity failure rather than a transient dependency outage.
  if (profileResult.status !== "AVAILABLE") {
    return Object.freeze(
      profileResult.status === "INVALID"
        ? { ok: false, code: "DATA_INTEGRITY_FAILURE" as const }
        : { ok: false, code: "DEPENDENCY_UNAVAILABLE" as const }
    )
  }

  const profile = profileResult.value
  if (profile !== null && profile.ownerUserId !== input.principal.userId) {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }

  if (profile === null) {
    return projectProviderOnboardingV1({
      locale: input.locale,
      profile: null,
      restrictions: null,
      phoneVerification: null,
      agreements: null,
      firstPrivateGigDraftPresent: null,
      accountState: input.principal.accountState,
      evaluatedAt,
    })
  }

  const ownedSourceContext: ProviderPolicyReadContext = Object.freeze({
    ...sourceContext,
    providerProfileId: profile.providerProfileId,
  })

  const [restrictions, phoneVerification, agreements, firstPrivateGig] =
    await Promise.all([
      readOrNull(() =>
        dependencies.providerRestrictions.readCurrent(ownedSourceContext)
      ),
      readOrNull(() =>
        dependencies.providerPhoneVerification.readCurrent(ownedSourceContext)
      ),
      readOrNull(() =>
        dependencies.providerAgreements.readCurrent(ownedSourceContext)
      ),
      readOrNull(() =>
        dependencies.providerFirstPrivateGig.readCurrent({
          ...ownedSourceContext,
          profile,
        })
      ),
    ])

  return projectProviderOnboardingV1({
    locale: input.locale,
    profile,
    restrictions,
    phoneVerification,
    agreements,
    firstPrivateGigDraftPresent: firstPrivateGig?.present ?? null,
    accountState: input.principal.accountState,
    evaluatedAt,
  })
}
