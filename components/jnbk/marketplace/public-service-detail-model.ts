export type ServiceDetailPackageView = Readonly<{
  title: string
  description: string
  price: string
  deliveryDays: number
}>

export type ServiceDetailExtraView = Readonly<{
  key: string
  price: string
  additionalDeliveryDays: number
}>

export type ServiceDetailViewModel = Readonly<{
  selection?: Pick<
    ServicePublicDetailV1,
    | "serviceId"
    | "sourceToken"
    | "packageMode"
    | "packages"
    | "extras"
    | "requirements"
    | "fulfillmentMode"
  >
  serviceId: string
  title: string
  description: string
  category: string
  providerName: string
  providerHandle: string
  priceReference: string
  deliveryReference: string
  scope: readonly string[]
  packages: readonly ServiceDetailPackageView[]
  extras: readonly ServiceDetailExtraView[]
  skillLabels: readonly string[]
  imageUrl?: string
  imageAlt?: string | null
}>
import type { ServicePublicDetailV1 } from "@/lib/contracts/services/public-service-v1"
