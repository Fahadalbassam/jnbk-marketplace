import "server-only"

import type { OnboardingPreferencesV1 } from "@/lib/account/onboarding/preferences"
import type { AccountState, OnboardingState } from "@/lib/auth/account-state"
import type { InternalUserId } from "@/lib/db/object-id"
import type { Locale } from "@/lib/i18n/locales"

export type UserDocument = Readonly<{
  _id: InternalUserId
  accountState: AccountState
  onboardingState: OnboardingState
  defaultLocale: string
  /** Private first-login choices. Never include in principal/capability reads. */
  onboardingPreferences?: OnboardingPreferencesV1
  /** Missing only on pre-BE1 records; repository reads it as legacy version 1. */
  securityVersion?: unknown
  createdAt: Date
  updatedAt: Date
  version: number
  deletedAt?: Date
}>

export type UserOnboardingProjection = Readonly<{
  _id: InternalUserId
  accountState: AccountState
  onboardingState: OnboardingState
  defaultLocale: string
  onboardingPreferences?: OnboardingPreferencesV1
  securityVersion: number
  version: number
  deletedAt?: Date
}>

export type UserProjection = Readonly<{
  _id: InternalUserId
  accountState: AccountState
  onboardingState: OnboardingState
  defaultLocale: string
  securityVersion: number
  version: number
  deletedAt?: Date
}>

export const USER_PROJECTION = {
  _id: 1,
  accountState: 1,
  onboardingState: 1,
  defaultLocale: 1,
  securityVersion: 1,
  version: 1,
  deletedAt: 1,
} as const satisfies Record<keyof UserProjection, 1>

export const USER_ONBOARDING_PROJECTION = {
  _id: 1,
  accountState: 1,
  onboardingState: 1,
  defaultLocale: 1,
  onboardingPreferences: 1,
  securityVersion: 1,
  version: 1,
  deletedAt: 1,
} as const satisfies Record<keyof UserOnboardingProjection, 1>

export type AllowedUserPatch = Readonly<{
  accountState?: AccountState
  onboardingState?: OnboardingState
  defaultLocale?: string
  deletedAt?: Date
  version?: number
}>

export type CreateUserInput = Readonly<{
  userId: InternalUserId
  accountState: AccountState
  onboardingState: OnboardingState
  defaultLocale: string
}>

export type CompleteUserOnboardingInput = Readonly<{
  ownerUserId: InternalUserId
  expectedVersion: number
  expectedSecurityVersion: number
  locale: Locale
  preferences: OnboardingPreferencesV1
}>
