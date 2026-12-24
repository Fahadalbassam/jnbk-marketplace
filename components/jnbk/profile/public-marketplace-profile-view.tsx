import type { ReactNode } from "react"
import {
  BadgeCheck,
  Building2,
  FolderKanban,
  GraduationCap,
  Languages,
  MapPin,
  Medal,
  UserRound,
} from "lucide-react"

import { AccountUserText } from "@/components/jnbk/account/account-user-text"
import { ProfileStickyIdentity } from "@/components/jnbk/profile/profile-sticky-identity"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { toSafeProfileDisplayName } from "@/lib/profile/display-name"
import {
  profileIdentityAvatarClassName,
  profileIdentityAvatarFallbackIconClassName,
} from "@/lib/profile/profile-identity-avatar"
import type { PublicMarketplaceProfileViewV1 } from "@/lib/profile/public-marketplace-profile"

function ProfileItemIcon({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--marketplace-secondary)] text-[var(--marketplace-muted-foreground)]">
      {children}
    </span>
  )
}

function formatYearRange(
  locale: Locale,
  startYear: number,
  endYear: number | null,
  present: string
): string {
  const formatter = new Intl.NumberFormat(locale === "ar" ? "ar-SA" : "en-US", {
    useGrouping: false,
  })
  return `${formatter.format(startYear)} – ${
    endYear === null ? present : formatter.format(endYear)
  }`
}

export function PublicMarketplaceProfileView({
  locale,
  dictionary,
  profile,
}: Readonly<{
  locale: Locale
  dictionary: Dictionary
  profile: PublicMarketplaceProfileViewV1
}>) {
  const displayName =
    toSafeProfileDisplayName(profile.displayName) ??
    dictionary.profileCenterIncomplete
  const sectionLinks = [
    { id: "public-profile-about", label: dictionary.profilePreviewAbout },
    ...(profile.skills.length > 0
      ? [{ id: "public-profile-skills", label: dictionary.publicProfileSkills }]
      : []),
    ...(profile.portfolio.length > 0
      ? [{ id: "public-profile-portfolio", label: dictionary.publicProfilePortfolio }]
      : []),
    ...(profile.workExperience.length > 0
      ? [{ id: "public-profile-work", label: dictionary.publicProfileWorkExperience }]
      : []),
    ...(profile.education.length > 0
      ? [{ id: "public-profile-education", label: dictionary.publicProfileEducation }]
      : []),
    ...(profile.credentials.length > 0
      ? [{ id: "public-profile-credentials", label: dictionary.publicProfileCredentials }]
      : []),
  ]

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-7xl px-4 py-8 [overflow-wrap:anywhere] sm:px-6 lg:px-8 lg:py-12"
      data-public-profile-body=""
    >
      <ProfileStickyIdentity
        displayName={displayName}
        avatarUrl={profile.avatarUrl}
        sections={sectionLinks}
        sectionsLabel={dictionary.profilePreviewSectionsLabel}
      />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-8">
          <section
            className="flex flex-col gap-6 sm:flex-row sm:items-start"
            data-public-profile-identity=""
          >
            <Avatar className={profileIdentityAvatarClassName}>
              {profile.avatarUrl ? (
                <AvatarImage src={profile.avatarUrl} alt={displayName} />
              ) : null}
              <AvatarFallback>
                <UserRound
                  aria-hidden="true"
                  className={profileIdentityAvatarFallbackIconClassName}
                />
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                  <AccountUserText>{displayName}</AccountUserText>
                </h1>
                {profile.verifiedBadgeActive ? (
                  <Badge className="gap-1">
                    <BadgeCheck aria-hidden="true" className="size-3.5" />
                    {dictionary.publicProfileVerified}
                  </Badge>
                ) : null}
              </div>
              {profile.publicHandle ? (
                <AccountUserText
                  as="p"
                  className="mt-1 text-sm text-[var(--marketplace-muted-foreground)]"
                >
                  @{profile.publicHandle}
                </AccountUserText>
              ) : null}
              {profile.headline ? (
                <AccountUserText
                  as="p"
                  className="mt-4 max-w-3xl text-lg leading-7"
                >
                  {profile.headline}
                </AccountUserText>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-[var(--marketplace-muted-foreground)]">
                {profile.languages.length > 0 ? (
                  <span className="inline-flex items-center gap-2">
                    <Languages aria-hidden="true" className="size-4" />
                    <AccountUserText>{profile.languages.join(" · ")}</AccountUserText>
                  </span>
                ) : null}
                {profile.location ? (
                  <span className="inline-flex items-center gap-2">
                    <MapPin aria-hidden="true" className="size-4" />
                    <AccountUserText>{profile.location}</AccountUserText>
                  </span>
                ) : null}
              </div>
              {profile.categories.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {profile.categories.map((category) => (
                    <Badge
                      key={category}
                      variant="secondary"
                      className="h-auto min-h-5 max-w-full whitespace-normal font-normal"
                    >
                      <AccountUserText>{category}</AccountUserText>
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          </section>

          <section aria-labelledby="public-profile-about" className="space-y-3">
            <h2 id="public-profile-about" className="text-xl font-semibold">
              {dictionary.profilePreviewAbout}
            </h2>
            <AccountUserText
              as="p"
              className="max-w-3xl whitespace-pre-wrap text-base leading-7 text-[var(--marketplace-muted-foreground)]"
            >
              {profile.about.trim().length > 0
                ? profile.about
                : dictionary.accountProfileEmptyBio}
            </AccountUserText>
          </section>

          {profile.skills.length > 0 ? (
            <section aria-labelledby="public-profile-skills" className="space-y-3">
              <h2 id="public-profile-skills" className="text-xl font-semibold">
                {dictionary.publicProfileSkills}
              </h2>
              <div className="flex flex-wrap gap-2">
                {profile.skills.map((skill) => (
                  <Badge
                    key={skill}
                    variant="outline"
                    className="h-auto min-h-5 max-w-full whitespace-normal font-normal"
                  >
                    <AccountUserText>{skill}</AccountUserText>
                  </Badge>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <Card className="marketplace-card rounded-[8px] shadow-none! lg:sticky lg:top-20">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <Avatar size="lg" className="size-12 after:hidden">
                {profile.avatarUrl ? (
                  <AvatarImage src={profile.avatarUrl} alt={displayName} />
                ) : null}
                <AvatarFallback>
                  <UserRound aria-hidden="true" className="size-5" />
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <CardTitle className="truncate text-base">
                  <AccountUserText>{displayName}</AccountUserText>
                </CardTitle>
                {profile.headline ? (
                  <AccountUserText
                    as="p"
                    className="mt-1 line-clamp-2 text-xs text-[var(--marketplace-muted-foreground)]"
                  >
                    {profile.headline}
                  </AccountUserText>
                ) : null}
              </div>
            </div>
          </CardHeader>
          {(profile.availabilitySummary || profile.location || profile.languages.length > 0) ? (
            <CardContent className="grid gap-4 pt-0 text-sm">
              {profile.availabilitySummary ? (
                <div>
                  <p className="font-semibold">{dictionary.publicProfileAvailability}</p>
                  <AccountUserText
                    as="p"
                    className="mt-1 text-[var(--marketplace-muted-foreground)]"
                  >
                    {profile.availabilitySummary}
                  </AccountUserText>
                </div>
              ) : null}
              {profile.location ? (
                <>
                  <Separator />
                  <div>
                    <p className="font-semibold">{dictionary.publicProfileLocation}</p>
                    <AccountUserText
                      as="p"
                      className="mt-1 text-[var(--marketplace-muted-foreground)]"
                    >
                      {profile.location}
                    </AccountUserText>
                  </div>
                </>
              ) : null}
              {profile.languages.length > 0 ? (
                <>
                  <Separator />
                  <div>
                    <p className="font-semibold">{dictionary.publicProfileLanguages}</p>
                    <AccountUserText
                      as="p"
                      className="mt-1 text-[var(--marketplace-muted-foreground)]"
                    >
                      {profile.languages.join(" · ")}
                    </AccountUserText>
                  </div>
                </>
              ) : null}
            </CardContent>
          ) : null}
        </Card>
      </div>

      {profile.portfolio.length > 0 ? (
        <section className="mt-12 space-y-4" aria-labelledby="public-profile-portfolio">
          <h2 id="public-profile-portfolio" className="text-xl font-semibold">
            {dictionary.publicProfilePortfolio}
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {profile.portfolio.map((item, index) => (
              <Card
                key={`${item.title}-${index}`}
                className="marketplace-card-subtle rounded-[8px] shadow-none!"
              >
                <CardContent className="flex gap-3 pt-1">
                  <ProfileItemIcon>
                    <FolderKanban aria-hidden="true" className="size-5" />
                  </ProfileItemIcon>
                  <div className="min-w-0">
                    <AccountUserText as="p" className="font-semibold">
                      {item.title}
                    </AccountUserText>
                    {item.description ? (
                      <AccountUserText
                        as="p"
                        className="mt-2 text-sm text-[var(--marketplace-muted-foreground)]"
                      >
                        {item.description}
                      </AccountUserText>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      {profile.workExperience.length > 0 ? (
        <section className="mt-12 space-y-4" aria-labelledby="public-profile-work">
          <h2 id="public-profile-work" className="text-xl font-semibold">
            {dictionary.publicProfileWorkExperience}
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {profile.workExperience.map((item, index) => (
              <Card key={`${item.title}-${item.organization}-${index}`} className="rounded-[8px] shadow-none!">
                <CardContent className="flex gap-3 pt-1">
                  <ProfileItemIcon>
                    <Building2 aria-hidden="true" className="size-5" />
                  </ProfileItemIcon>
                  <div className="min-w-0">
                    <AccountUserText as="p" className="font-semibold">
                      {item.title}
                    </AccountUserText>
                    <AccountUserText
                      as="p"
                      className="mt-1 text-sm text-[var(--marketplace-muted-foreground)]"
                    >
                      {item.organization}
                    </AccountUserText>
                    <p className="mt-1 text-xs text-[var(--marketplace-muted-foreground)]">
                      {formatYearRange(
                        locale,
                        item.startYear,
                        item.endYear,
                        dictionary.publicProfilePresent
                      )}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      {(profile.education.length > 0 || profile.credentials.length > 0) ? (
        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          {profile.education.length > 0 ? (
            <section className="space-y-4" aria-labelledby="public-profile-education">
              <h2 id="public-profile-education" className="text-xl font-semibold">
                {dictionary.publicProfileEducation}
              </h2>
              <div className="grid gap-4">
                {profile.education.map((item, index) => (
                  <Card key={`${item.institution}-${index}`} className="rounded-[8px] shadow-none!">
                    <CardContent className="flex gap-3 pt-1">
                      <ProfileItemIcon>
                        <GraduationCap aria-hidden="true" className="size-5" />
                      </ProfileItemIcon>
                      <div className="min-w-0">
                        <AccountUserText as="p" className="font-semibold">
                          {item.institution}
                        </AccountUserText>
                        {item.degree ? (
                          <AccountUserText
                            as="p"
                            className="mt-1 text-sm text-[var(--marketplace-muted-foreground)]"
                          >
                            {item.degree}
                          </AccountUserText>
                        ) : null}
                        {item.year ? (
                          <p className="mt-1 text-xs text-[var(--marketplace-muted-foreground)]">
                            {new Intl.NumberFormat(locale === "ar" ? "ar-SA" : "en-US", {
                              useGrouping: false,
                            }).format(item.year)}
                          </p>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          ) : null}

          {profile.credentials.length > 0 ? (
            <section className="space-y-4" aria-labelledby="public-profile-credentials">
              <h2 id="public-profile-credentials" className="text-xl font-semibold">
                {dictionary.publicProfileCredentials}
              </h2>
              <div className="grid gap-4">
                {profile.credentials.map((item, index) => (
                  <Card key={`${item.name}-${index}`} className="rounded-[8px] shadow-none!">
                    <CardContent className="flex gap-3 pt-1">
                      <ProfileItemIcon>
                        <Medal aria-hidden="true" className="size-5" />
                      </ProfileItemIcon>
                      <div className="min-w-0">
                        <AccountUserText as="p" className="font-semibold">
                          {item.name}
                        </AccountUserText>
                        {item.issuer ? (
                          <AccountUserText
                            as="p"
                            className="mt-1 text-sm text-[var(--marketplace-muted-foreground)]"
                          >
                            {item.issuer}
                          </AccountUserText>
                        ) : null}
                        <p className="mt-2 text-xs text-[var(--marketplace-muted-foreground)]">
                          {dictionary.publicProfileProviderSubmittedCredential}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </main>
  )
}
