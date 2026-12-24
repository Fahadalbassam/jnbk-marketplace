import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "JNBK Operations Wallboard",
  robots: {
    index: false,
    follow: false,
  },
}

export default function WallboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <div className="dark h-dvh bg-background text-foreground">{children}</div>
}
