import Link from "next/link"
import { ArrowLeft } from "lucide-react"

import { PublicMarketplaceProfileView } from "@/components/jnbk/profile/public-marketplace-profile-view"
import { Button } from "@/components/ui/button"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { projectBaseProfilePreview } from "@/lib/profile/public-marketplace-profile"

export type AccountProfilePreviewViewV1 = Readonly<{
  displayName: string
  bio: string
  avatarUrl: string | null
}>

export type AccountProfilePreviewCopy = Dictionary

export function AccountProfilePreviewContent({
  locale,
  dictionary,
  profile,
}: Readonly<{
  locale: Locale
  dictionary: AccountProfilePreviewCopy
  profile: AccountProfilePreviewViewV1
}>) {
  return (
    <div data-owner-profile-preview="">
      <div
        className="border-b border-[var(--marketplace-border)] bg-[var(--marketplace-muted)]/35 text-[var(--marketplace-foreground)]"
        data-owner-preview-banner=""
        role="status"
      >
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div>
            <p className="text-sm font-semibold">{dictionary.profilePreviewNotice}</p>
            <p className="mt-0.5 text-xs text-[var(--marketplace-muted-foreground)]">
              {dictionary.profilePreviewDescription}
            </p>
          </div>
          <Button
            nativeButton={false}
            render={<Link href={`/${locale}/dashboard/profile`} />}
            variant="outline"
            size="sm"
            className="min-h-9 w-fit bg-transparent"
          >
            <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            {dictionary.profilePreviewBackToProfile}
          </Button>
        </div>
      </div>

      <PublicMarketplaceProfileView
        locale={locale}
        dictionary={dictionary}
        profile={projectBaseProfilePreview(profile)}
      />
    </div>
  )
}
