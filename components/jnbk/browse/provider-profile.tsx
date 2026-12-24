import { PublicMarketplaceProfileView } from "@/components/jnbk/profile/public-marketplace-profile-view"
import type { PublicProviderProfile } from "@/features/discovery-browse/types"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { projectBrowseFixtureToMarketplaceProfile } from "@/lib/profile/public-marketplace-profile"

export function ProviderProfile({
  locale,
  dictionary,
  provider,
}: Readonly<{
  locale: Locale
  dictionary: Dictionary
  provider: PublicProviderProfile
}>) {
  return (
    <PublicMarketplaceProfileView
      locale={locale}
      dictionary={dictionary}
      profile={projectBrowseFixtureToMarketplaceProfile(provider)}
    />
  )
}
