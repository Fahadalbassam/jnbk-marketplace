import Link from "next/link"
import { ArrowUpRight, Bell, MapPin, ShieldCheck } from "lucide-react"

import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

export function AccountSettingsContent({
  locale,
  dictionary,
}: {
  locale: Locale
  dictionary: Dictionary
}) {
  const base = `/${locale}/dashboard/settings`
  const rows = [
    {
      id: "security",
      label: dictionary.accountSecurityTitle,
      description: dictionary.accountSecurityDescription,
      href: `${base}/security`,
      icon: ShieldCheck,
    },
    {
      id: "addresses",
      label: dictionary.accountAddressesTitle,
      description: dictionary.accountAddressesDescription,
      href: `${base}/addresses`,
      icon: MapPin,
    },
    {
      id: "notifications",
      label: dictionary.accountNotificationsTitle,
      description: dictionary.accountNotificationsDescription,
      href: `${base}/notifications`,
      icon: Bell,
    },
  ] as const

  return (
    <WorkspaceCard>
      <CardHeader className="border-b border-[var(--marketplace-border)]">
        <CardTitle role="heading" aria-level={2}>
          {dictionary.dashboardSettingsTitle}
        </CardTitle>
        <CardDescription>
          {dictionary.dashboardSettingsDescription}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul>
          {rows.map((row) => {
            const Icon = row.icon
            return (
              <li
                key={row.id}
                className="border-b border-[var(--marketplace-border)] last:border-b-0"
              >
                <Link
                  href={row.href}
                  className="flex min-h-16 items-center gap-3 py-3 text-foreground no-underline outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">
                      {row.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-[var(--marketplace-muted-foreground)]">
                      {row.description}
                    </span>
                  </span>
                  <ArrowUpRight
                    aria-hidden="true"
                    className="size-4 shrink-0 rtl:-scale-x-100"
                  />
                </Link>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </WorkspaceCard>
  )
}
