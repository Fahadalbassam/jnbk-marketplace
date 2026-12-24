"use client"

import * as React from "react"
import { UserRound } from "lucide-react"

import { AccountUserText } from "@/components/jnbk/account/account-user-text"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

export type ProfileStickySection = Readonly<{
  id: string
  label: string
}>

export function ProfileStickyIdentity({
  displayName,
  avatarUrl,
  sections,
  sectionsLabel,
}: Readonly<{
  displayName: string
  avatarUrl: string | null
  sections: readonly ProfileStickySection[]
  sectionsLabel: string
}>) {
  const sentinelRef = React.useRef<HTMLDivElement | null>(null)
  const [visible, setVisible] = React.useState(false)
  const [activeSection, setActiveSection] = React.useState(sections[0]?.id ?? "")

  React.useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || typeof IntersectionObserver === "undefined") return

    const observer = new IntersectionObserver(
      ([entry]) => setVisible(!entry.isIntersecting),
      { rootMargin: "-64px 0px 0px 0px", threshold: 0 }
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => {
    if (sections.length === 0 || typeof IntersectionObserver === "undefined") {
      return
    }

    const sectionObserver = new IntersectionObserver(
      (entries) => {
        const visibleEntry = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (visibleEntry?.target.id) {
          setActiveSection(visibleEntry.target.id)
        }
      },
      { rootMargin: "-72px 0px -62% 0px", threshold: 0 }
    )

    for (const section of sections) {
      const node = document.getElementById(section.id)
      if (node) sectionObserver.observe(node)
    }

    return () => sectionObserver.disconnect()
  }, [sections])

  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
      <div
        data-profile-sticky-identity=""
        data-profile-sticky-visible={visible ? "true" : "false"}
        aria-hidden={!visible}
        className={
          "fixed inset-x-0 top-16 z-30 border-b border-border bg-background/95 shadow-sm backdrop-blur transition-[opacity,transform] duration-200 supports-[backdrop-filter]:bg-background/90 " +
          (visible
            ? "translate-y-0 opacity-100"
            : "pointer-events-none -translate-y-2 opacity-0")
        }
      >
        <div className="mx-auto flex min-h-14 w-full max-w-7xl items-center gap-3 px-4 py-2 sm:px-6 lg:px-8">
          <Avatar className="size-10 after:hidden">
            {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
            <AvatarFallback>
              <UserRound aria-hidden="true" className="size-5" />
            </AvatarFallback>
          </Avatar>
          <AccountUserText
            as="p"
            className="min-w-0 max-w-40 shrink-0 truncate text-sm font-semibold sm:max-w-56"
          >
            {displayName}
          </AccountUserText>
          <nav
            aria-label={sectionsLabel}
            className="min-w-0 flex-1 overflow-x-auto"
          >
            <div className="flex min-w-max items-center gap-4 text-sm">
              {sections.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  tabIndex={visible ? 0 : -1}
                  aria-current={activeSection === section.id ? "location" : undefined}
                  className="whitespace-nowrap border-b-2 border-transparent py-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:border-foreground focus-visible:outline-none data-[active=true]:border-foreground data-[active=true]:text-foreground"
                  data-active={activeSection === section.id ? "true" : "false"}
                >
                  {section.label}
                </a>
              ))}
            </div>
          </nav>
        </div>
      </div>
    </>
  )
}
