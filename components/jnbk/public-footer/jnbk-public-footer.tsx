import Link from "next/link"

import { ThemeAwareJNBKWordmark } from "@/components/jnbk/public-header/theme-aware-jnbk-wordmark"
import { Separator } from "@/components/ui/separator"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

type FooterLink = {
  href: string
  label: string
}

function FooterLinkGroup({
  label,
  links,
}: {
  label: string
  links: readonly FooterLink[]
}) {
  return (
    <nav aria-label={label} className="space-y-3">
      <h2 className="text-sm font-semibold text-foreground">{label}</h2>
      <ul className="space-y-2 text-sm">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className="text-muted-foreground no-underline transition-colors hover:text-foreground"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function JNBKPublicFooter({
  locale,
  dictionary,
}: {
  locale: Locale
  dictionary: Dictionary
}) {
  const year = new Date().getUTCFullYear()
  const exploreLinks: readonly FooterLink[] = [
    { href: `/${locale}`, label: dictionary.navHome },
    { href: `/${locale}/shop`, label: dictionary.navShop },
    { href: `/${locale}/services`, label: dictionary.navServices },
  ]
  const companyLinks: readonly FooterLink[] = [
    { href: `/${locale}/about`, label: dictionary.navAbout },
  ]
  const userLinks: readonly FooterLink[] = [
    { href: `/${locale}/cart`, label: dictionary.navCart },
  ]

  return (
    <footer className="bg-background text-foreground">
      <Separator />
      <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <div className="max-w-md space-y-4">
            <ThemeAwareJNBKWordmark locale={locale} dictionary={dictionary} />
            <p className="text-sm leading-6 text-muted-foreground">
              {dictionary.footerDescription}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:contents">
            <FooterLinkGroup
              label={dictionary.footerExplore}
              links={exploreLinks}
            />
            <FooterLinkGroup
              label={dictionary.footerCompany}
              links={companyLinks}
            />
            <FooterLinkGroup label={dictionary.footerUser} links={userLinks} />
          </div>
        </div>
        <Separator className="my-8" />
        <p className="text-xs text-muted-foreground">
          © {year} JNBK. {dictionary.footerCopyright}
        </p>
      </div>
    </footer>
  )
}
