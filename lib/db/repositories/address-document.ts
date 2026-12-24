import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

export type AddressPurpose = "buyer_destination" | "seller_origin"
export type AddressState = "active" | "superseded" | "deleted"

export type AddressDocument = Readonly<{
  _id: string
  ownerUserId: InternalUserId
  purpose: AddressPurpose
  label: string
  recipientName: string
  phone: string
  line1: string
  line2: string | null
  district: string
  city: string
  postalCode: string | null
  country: "SA"
  isDefault: boolean
  state: AddressState
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type AddressProjection = Readonly<{
  _id: string
  ownerUserId: InternalUserId
  purpose: AddressPurpose
  label: string
  recipientName: string
  phone: string
  line1: string
  line2: string | null
  district: string
  city: string
  postalCode: string | null
  country: "SA"
  isDefault: boolean
  state: AddressState
  createdAt: Date
  updatedAt: Date
  version: number
}>

export const ADDRESS_PROJECTION = {
  _id: 1,
  ownerUserId: 1,
  purpose: 1,
  label: 1,
  recipientName: 1,
  phone: 1,
  line1: 1,
  line2: 1,
  district: 1,
  city: 1,
  postalCode: 1,
  country: 1,
  isDefault: 1,
  state: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const satisfies Record<keyof AddressProjection, 1>

export type AllowedAddressPatch = Readonly<{
  label?: string
  recipientName?: string
  phone?: string
  line1?: string
  line2?: string | null
  district?: string
  city?: string
  postalCode?: string | null
  isDefault?: boolean
  state?: AddressState
}>

export type CreateAddressInput = Readonly<{
  addressId: string
  ownerUserId: InternalUserId
  purpose: AddressPurpose
  label: string
  recipientName: string
  phone: string
  line1: string
  line2?: string | null
  district: string
  city: string
  postalCode?: string | null
  isDefault?: boolean
}>

export type AddressV1 = Readonly<{
  addressId: string
  purpose: AddressPurpose
  label: string
  recipientName: string
  phone: string
  line1: string
  line2: string | null
  district: string
  city: string
  postalCode: string | null
  country: "SA"
  isDefault: boolean
  version: number
  createdAt: string
  updatedAt: string
}>

export function mapAddressToV1(address: AddressProjection): AddressV1 {
  if (
    "schemaVersion" in (address as unknown as Readonly<Record<string, unknown>>)
  ) {
    throw new TypeError("Versioned address documents cannot use the V1 mapper")
  }
  return Object.freeze({
    addressId: address._id,
    purpose: address.purpose,
    label: address.label,
    recipientName: address.recipientName,
    phone: address.phone,
    line1: address.line1,
    line2: address.line2,
    district: address.district,
    city: address.city,
    postalCode: address.postalCode,
    country: address.country,
    isDefault: address.isDefault,
    version: address.version,
    createdAt: address.createdAt.toISOString(),
    updatedAt: address.updatedAt.toISOString(),
  })
}
