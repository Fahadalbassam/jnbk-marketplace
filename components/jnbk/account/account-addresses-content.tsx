import { AccountUserText } from "@/components/jnbk/account/account-user-text"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { Check } from "lucide-react"
import {
  CardContent,
  CardHeader,
  CardDescription,
  CardTitle,
} from "@/components/ui/card"
import type { AddressV1 } from "@/lib/db/repositories/address-document"
import type { Dictionary } from "@/lib/i18n/dictionary"

function AddressList({
  dictionary,
  addresses,
  emptyLabel,
}: {
  dictionary: Dictionary
  addresses: readonly AddressV1[]
  emptyLabel: string
}) {
  if (addresses.length === 0) {
    return (
      <p className="py-3 text-sm text-[var(--marketplace-muted-foreground)]">
        {emptyLabel}
      </p>
    )
  }

  return (
    <ul>
      {addresses.map((address) => (
        <li
          key={address.addressId}
          className="border-b border-[var(--marketplace-border)] py-4 text-sm last:border-b-0"
        >
          <div className="flex flex-wrap items-center gap-2">
            <AccountUserText as="span" className="font-medium">
              {address.label}
            </AccountUserText>
            {address.isDefault ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Check aria-hidden="true" className="size-3.5" />
                {dictionary.accountAddressDefault}
              </span>
            ) : null}
          </div>
          <AccountUserText
            as="p"
            className="mt-2 text-[var(--marketplace-muted-foreground)]"
          >
            {address.recipientName}
          </AccountUserText>
          <AccountUserText
            as="p"
            className="text-[var(--marketplace-muted-foreground)]"
          >
            {address.line1}
            {address.line2 ? `, ${address.line2}` : ""}
          </AccountUserText>
          <AccountUserText
            as="p"
            className="text-[var(--marketplace-muted-foreground)]"
          >
            {address.district}, {address.city}
            {address.postalCode ? ` ${address.postalCode}` : ""}
          </AccountUserText>
          <AccountUserText
            as="p"
            className="text-[var(--marketplace-muted-foreground)]"
          >
            {address.phone}
          </AccountUserText>
        </li>
      ))}
    </ul>
  )
}

export function AccountAddressesContent({
  dictionary,
  buyerAddresses,
  sellerAddresses,
}: {
  dictionary: Dictionary
  buyerAddresses: readonly AddressV1[]
  sellerAddresses: readonly AddressV1[]
}) {
  return (
    <div className="grid gap-6">
      <WorkspaceCard>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            {dictionary.accountAddressesBuyerSection}
          </CardTitle>
          <CardDescription>
            {dictionary.dashboardBuyerAddressReadiness}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AddressList
            dictionary={dictionary}
            addresses={buyerAddresses}
            emptyLabel={dictionary.accountAddressesEmpty}
          />
        </CardContent>
      </WorkspaceCard>
      <WorkspaceCard>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            {dictionary.accountAddressesSellerSection}
          </CardTitle>
          <CardDescription>
            {dictionary.dashboardSellerAddressReadiness}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AddressList
            dictionary={dictionary}
            addresses={sellerAddresses}
            emptyLabel={dictionary.accountAddressesEmpty}
          />
        </CardContent>
      </WorkspaceCard>
    </div>
  )
}
