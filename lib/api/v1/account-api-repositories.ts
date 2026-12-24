import "server-only"

import type { Db } from "mongodb"

import { AddressRepository } from "@/lib/db/repositories/address.repository"
import { AccountSecurityEventRepository } from "@/lib/db/repositories/account-security-event.repository"
import { AuthCallbackIdempotencyRepository } from "@/lib/db/repositories/auth-callback-idempotency.repository"
import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { MobileDeviceSessionRepository } from "@/lib/db/repositories/mobile-device-session.repository"
import { NotificationPreferencesRepository } from "@/lib/db/repositories/notification-preferences.repository"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { ProviderOnboardingAuditRepository } from "@/lib/db/repositories/provider-onboarding-audit.repository"
import { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import { ProviderAgreementAuditRepository } from "@/lib/db/repositories/provider-agreement-audit.repository"
import { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import { SettlementBeneficiaryNotificationRepository } from "@/lib/db/repositories/settlement-beneficiary-notification.repository"
import { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"

export type AccountApiRepositories = Readonly<{
  users: UserRepository
  identityLinks: IdentityLinkRepository
  profiles: ProfileRepository
  addresses: AddressRepository
  settlementBeneficiaries: SettlementBeneficiaryRepository
  settlementBeneficiaryNotifications: SettlementBeneficiaryNotificationRepository
  accountSecurityEvents: AccountSecurityEventRepository
  notificationPreferences: NotificationPreferencesRepository
  authCallbackIdempotency: AuthCallbackIdempotencyRepository
  unsafeCommandIdempotency: UnsafeCommandIdempotencyRepository
  mobileDeviceSessions: MobileDeviceSessionRepository
  webSessions: WebSessionRepository
  providerProfiles: ProviderProfileRepository
  providerRestrictions: ProviderRestrictionRepository
  capabilityGrants: CapabilityGrantRepository
  providerOnboardingAudit: ProviderOnboardingAuditRepository
  providerAgreementVersions: ProviderAgreementVersionRepository
  providerAgreementAcceptances: ProviderAgreementAcceptanceRepository
  providerAgreementAudit: ProviderAgreementAuditRepository
  phoneVerificationEvidence: PhoneVerificationEvidenceRepository
}>

export function createAccountRepositories(db: Db): AccountApiRepositories {
  return Object.freeze({
    users: new UserRepository({ db }),
    identityLinks: new IdentityLinkRepository({ db }),
    profiles: new ProfileRepository({ db }),
    addresses: new AddressRepository({ db }),
    settlementBeneficiaries: new SettlementBeneficiaryRepository({ db }),
    settlementBeneficiaryNotifications:
      new SettlementBeneficiaryNotificationRepository({ db }),
    accountSecurityEvents: new AccountSecurityEventRepository({ db }),
    notificationPreferences: new NotificationPreferencesRepository({ db }),
    authCallbackIdempotency: new AuthCallbackIdempotencyRepository({ db }),
    unsafeCommandIdempotency: new UnsafeCommandIdempotencyRepository({ db }),
    mobileDeviceSessions: new MobileDeviceSessionRepository({ db }),
    webSessions: new WebSessionRepository({ db }),
    providerProfiles: new ProviderProfileRepository({ db }),
    providerRestrictions: new ProviderRestrictionRepository({ db }),
    capabilityGrants: new CapabilityGrantRepository({ db }),
    providerOnboardingAudit: new ProviderOnboardingAuditRepository({ db }),
    providerAgreementVersions: new ProviderAgreementVersionRepository({ db }),
    providerAgreementAcceptances: new ProviderAgreementAcceptanceRepository({
      db,
    }),
    providerAgreementAudit: new ProviderAgreementAuditRepository({ db }),
    phoneVerificationEvidence: new PhoneVerificationEvidenceRepository({ db }),
  })
}
