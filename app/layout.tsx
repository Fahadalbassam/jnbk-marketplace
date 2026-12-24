import type { Metadata } from "next"

import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { loadPublicAppUrl } from "@/lib/config"
import { fontClassNames } from "@/lib/fonts"
import { getDirection } from "@/lib/i18n/locales"
import { getRequestLocale } from "@/lib/i18n/server-locale"
import { getServerResolvedTheme } from "@/lib/theme/server"
import { getThemeRootClassName } from "@/lib/theme/resolve-theme"
import { THEME_STORAGE_SYNC_SCRIPT } from "@/lib/theme/theme-storage-sync"
import { cn } from "@/lib/utils"

import "./globals.css"

export function generateMetadata(): Metadata {
  return {
    metadataBase: loadPublicAppUrl(),
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = await getRequestLocale()
  const direction = getDirection(locale)
  const resolvedTheme = await getServerResolvedTheme()

  return (
    <html
      lang={locale}
      dir={direction}
      suppressHydrationWarning
      className={getThemeRootClassName(
        cn("antialiased", fontClassNames),
        resolvedTheme
      )}
      style={{ colorScheme: resolvedTheme }}
    >
      <body>
        <script
          id="jnbk-theme-storage-sync"
          dangerouslySetInnerHTML={{ __html: THEME_STORAGE_SYNC_SCRIPT }}
        />
        <ThemeProvider defaultTheme={resolvedTheme} enableSystem={false}>
          <TooltipProvider>{children}</TooltipProvider>
          <Toaster
            dir={direction}
            position={direction === "rtl" ? "bottom-left" : "bottom-right"}
          />
        </ThemeProvider>
      </body>
    </html>
  )
}
