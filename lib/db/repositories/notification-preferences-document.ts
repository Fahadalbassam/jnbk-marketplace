import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

export type NotificationPreferencesDocument = Readonly<{
  _id: string
  ownerUserId: InternalUserId
  inAppEnabled: boolean
  transactionalEmailEnabled: boolean
  securityAlertsEnabled: boolean
  shopOrderUpdatesEnabled: boolean
  shopPaymentUpdatesEnabled: boolean
  shopShippingUpdatesEnabled: boolean
  shopRefundUpdatesEnabled: boolean
  shopSettlementUpdatesEnabled: boolean
  servicesInquiryEnabled: boolean
  servicesMessageEnabled: boolean
  marketingEnabled: boolean
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type NotificationPreferencesProjection = Readonly<{
  _id: string
  ownerUserId: InternalUserId
  inAppEnabled: boolean
  transactionalEmailEnabled: boolean
  securityAlertsEnabled: boolean
  shopOrderUpdatesEnabled: boolean
  shopPaymentUpdatesEnabled: boolean
  shopShippingUpdatesEnabled: boolean
  shopRefundUpdatesEnabled: boolean
  shopSettlementUpdatesEnabled: boolean
  servicesInquiryEnabled: boolean
  servicesMessageEnabled: boolean
  marketingEnabled: boolean
  createdAt: Date
  updatedAt: Date
  version: number
}>

export const NOTIFICATION_PREFERENCES_PROJECTION = {
  _id: 1,
  ownerUserId: 1,
  inAppEnabled: 1,
  transactionalEmailEnabled: 1,
  securityAlertsEnabled: 1,
  shopOrderUpdatesEnabled: 1,
  shopPaymentUpdatesEnabled: 1,
  shopShippingUpdatesEnabled: 1,
  shopRefundUpdatesEnabled: 1,
  shopSettlementUpdatesEnabled: 1,
  servicesInquiryEnabled: 1,
  servicesMessageEnabled: 1,
  marketingEnabled: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const satisfies Record<keyof NotificationPreferencesProjection, 1>

export type AllowedNotificationPreferencesPatch = Readonly<{
  inAppEnabled?: boolean
  transactionalEmailEnabled?: boolean
  shopOrderUpdatesEnabled?: boolean
  shopPaymentUpdatesEnabled?: boolean
  shopShippingUpdatesEnabled?: boolean
  shopRefundUpdatesEnabled?: boolean
  shopSettlementUpdatesEnabled?: boolean
  servicesInquiryEnabled?: boolean
  servicesMessageEnabled?: boolean
  marketingEnabled?: boolean
}>

export type CreateNotificationPreferencesInput = Readonly<{
  preferencesId: string
  ownerUserId: InternalUserId
}>

export const DEFAULT_NOTIFICATION_PREFERENCE_VALUES = Object.freeze({
  inAppEnabled: true,
  transactionalEmailEnabled: true,
  securityAlertsEnabled: true,
  shopOrderUpdatesEnabled: true,
  shopPaymentUpdatesEnabled: true,
  shopShippingUpdatesEnabled: true,
  shopRefundUpdatesEnabled: true,
  shopSettlementUpdatesEnabled: true,
  servicesInquiryEnabled: true,
  servicesMessageEnabled: true,
  marketingEnabled: false,
})

const UNPERSISTED_NOTIFICATION_PREFERENCES_UPDATED_AT =
  "1970-01-01T00:00:00.000Z"

export type NotificationPreferencesV1 = Readonly<{
  inAppEnabled: boolean
  transactionalEmailEnabled: boolean
  securityAlertsEnabled: boolean
  shopOrderUpdatesEnabled: boolean
  shopPaymentUpdatesEnabled: boolean
  shopShippingUpdatesEnabled: boolean
  shopRefundUpdatesEnabled: boolean
  shopSettlementUpdatesEnabled: boolean
  servicesInquiryEnabled: boolean
  servicesMessageEnabled: boolean
  marketingEnabled: boolean
  version: number
  updatedAt: string
}>

export function createDefaultNotificationPreferencesV1(): NotificationPreferencesV1 {
  return Object.freeze({
    ...DEFAULT_NOTIFICATION_PREFERENCE_VALUES,
    version: 0,
    updatedAt: UNPERSISTED_NOTIFICATION_PREFERENCES_UPDATED_AT,
  })
}

export function mapNotificationPreferencesToV1(
  preferences: NotificationPreferencesProjection
): NotificationPreferencesV1 {
  return Object.freeze({
    inAppEnabled: preferences.inAppEnabled,
    transactionalEmailEnabled: preferences.transactionalEmailEnabled,
    securityAlertsEnabled: preferences.securityAlertsEnabled,
    shopOrderUpdatesEnabled: preferences.shopOrderUpdatesEnabled,
    shopPaymentUpdatesEnabled: preferences.shopPaymentUpdatesEnabled,
    shopShippingUpdatesEnabled: preferences.shopShippingUpdatesEnabled,
    shopRefundUpdatesEnabled: preferences.shopRefundUpdatesEnabled,
    shopSettlementUpdatesEnabled: preferences.shopSettlementUpdatesEnabled,
    servicesInquiryEnabled: preferences.servicesInquiryEnabled,
    servicesMessageEnabled: preferences.servicesMessageEnabled,
    marketingEnabled: preferences.marketingEnabled,
    version: preferences.version,
    updatedAt: preferences.updatedAt.toISOString(),
  })
}
