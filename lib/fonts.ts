import { Geist, Geist_Mono, Noto_Sans_Arabic } from "next/font/google"

/**
 * English UI: Geist 400/500/600, latin subset, swap display.
 * Loaded via next/font — no runtime remote CSS request.
 */
export const fontGeistSans = Geist({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-geist-sans",
  display: "swap",
})

/**
 * Arabic UI: Noto Sans Arabic 400/500/600, arabic subset, swap display.
 */
export const fontNotoSansArabic = Noto_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600"],
  variable: "--font-noto-sans-arabic",
  display: "swap",
})

/**
 * Technical / identifier text: Geist Mono 400/500, latin subset.
 */
export const fontGeistMono = Geist_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-geist-mono",
  display: "swap",
})

export const fontClassNames = [
  fontGeistSans.variable,
  fontNotoSansArabic.variable,
  fontGeistMono.variable,
].join(" ")
