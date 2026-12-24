"use client"

import * as React from "react"
import Link from "next/link"
import { BriefcaseBusiness, UsersRound, type LucideIcon } from "lucide-react"

import { ImagePattern } from "@/components/jnbk/pattern/image-pattern"
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel"
import { Button } from "@/components/ui/button"
import {
  PATTERN_MARK_ON_DARK,
  PATTERN_MARK_ON_LIGHT,
} from "@/lib/brand/pattern-mark-paths"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

type HomeCarouselSlide = {
  id: "shop" | "services" | "about"
  eyebrow: string
  title: string
  description: string
  action: string
  href: string
  icon?: LucideIcon
}

type HomeCarouselCopy = Pick<
  Dictionary,
  | "homeCarouselLabel"
  | "homeCarouselPrevious"
  | "homeCarouselNext"
  | "homeCarouselSlideStatus"
  | "homeCarouselShopEyebrow"
  | "homeCarouselShopTitle"
  | "homeCarouselShopDescription"
  | "homeCarouselShopAction"
  | "homeCarouselServicesEyebrow"
  | "homeCarouselServicesTitle"
  | "homeCarouselServicesDescription"
  | "homeCarouselServicesAction"
  | "homeCarouselAboutEyebrow"
  | "homeCarouselAboutTitle"
  | "homeCarouselAboutDescription"
  | "homeCarouselAboutAction"
>

const HEADING_CLASS =
  "max-w-2xl text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl lg:text-5xl"

function formatSlideStatus(template: string, current: number, total: number) {
  return template
    .replace("{current}", String(current))
    .replace("{total}", String(total))
}

export function HomeCarousel({
  copy,
  locale,
}: {
  copy: HomeCarouselCopy
  locale: Locale
}) {
  const direction = locale === "ar" ? "rtl" : "ltr"
  const [api, setApi] = React.useState<CarouselApi>()
  const [selectedIndex, setSelectedIndex] = React.useState(0)
  const slides: readonly HomeCarouselSlide[] = [
    {
      id: "shop",
      eyebrow: copy.homeCarouselShopEyebrow,
      title: copy.homeCarouselShopTitle,
      description: copy.homeCarouselShopDescription,
      action: copy.homeCarouselShopAction,
      href: `/${locale}/shop`,
    },
    {
      id: "services",
      eyebrow: copy.homeCarouselServicesEyebrow,
      title: copy.homeCarouselServicesTitle,
      description: copy.homeCarouselServicesDescription,
      action: copy.homeCarouselServicesAction,
      href: `/${locale}/services`,
      icon: BriefcaseBusiness,
    },
    {
      id: "about",
      eyebrow: copy.homeCarouselAboutEyebrow,
      title: copy.homeCarouselAboutTitle,
      description: copy.homeCarouselAboutDescription,
      action: copy.homeCarouselAboutAction,
      href: `/${locale}/about`,
      icon: UsersRound,
    },
  ]
  const selectedSlideStatus = formatSlideStatus(
    copy.homeCarouselSlideStatus,
    selectedIndex + 1,
    slides.length
  )

  React.useEffect(() => {
    if (!api) {
      return
    }

    const updateSelectedIndex = () => {
      setSelectedIndex(api.selectedScrollSnap())
    }

    updateSelectedIndex()
    api.on("select", updateSelectedIndex)
    api.on("reInit", updateSelectedIndex)

    return () => {
      api.off("select", updateSelectedIndex)
      api.off("reInit", updateSelectedIndex)
    }
  }, [api])

  return (
    <div
      data-home-carousel=""
      data-home-carousel-autoplay="off"
      data-home-carousel-legacy-classification="REUSE_PRESENTATION_REBUILD_DATA"
      data-home-carousel-legacy-source="pivot/trust-discovery-platform@a7436c65acbc75ee8783777d14f6421d71a85b4a:app/components/HomeBannerCarousel.tsx"
      className="relative isolate mx-auto w-full max-w-7xl overflow-hidden border-y border-border bg-card"
    >
      <div
        aria-hidden="true"
        data-home-carousel-pattern=""
        data-home-carousel-pattern-fade="top-right-to-bottom-left"
        className="pointer-events-none absolute inset-0 z-0 opacity-[0.05] dark:opacity-[0.055]"
        style={{
          WebkitMaskImage:
            "linear-gradient(to bottom left, black 0%, rgba(0, 0, 0, 0.72) 32%, rgba(0, 0, 0, 0.2) 64%, transparent 100%)",
          maskImage:
            "linear-gradient(to bottom left, black 0%, rgba(0, 0, 0, 0.72) 32%, rgba(0, 0, 0, 0.2) 64%, transparent 100%)",
        }}
      >
        <ImagePattern
          darkSrc={PATTERN_MARK_ON_DARK}
          lightSrc={PATTERN_MARK_ON_LIGHT}
          imageWidth={86}
          imageHeight={112}
          rows={5}
          columns={16}
          rowShift={38}
          className="absolute inset-0"
        />
      </div>

      <Carousel
        aria-label={copy.homeCarouselLabel}
        dir={direction}
        setApi={setApi}
        opts={{
          align: "start",
          direction,
          dragFree: false,
          loop: false,
        }}
        className="relative z-10 w-full"
      >
        <CarouselContent className="ms-0">
          {slides.map((slide, index) => {
            const SlideIcon = slide.icon

            return (
              <CarouselItem
                key={slide.id}
                aria-current={index === selectedIndex ? "true" : undefined}
                aria-hidden={index !== selectedIndex}
                aria-label={`${formatSlideStatus(
                  copy.homeCarouselSlideStatus,
                  index + 1,
                  slides.length
                )}: ${slide.eyebrow}`}
                className="ps-0"
                data-home-carousel-slide={slide.id}
                inert={index !== selectedIndex}
              >
                <div className="relative isolate min-h-[420px] overflow-hidden bg-transparent text-card-foreground sm:min-h-[460px] lg:min-h-[500px]">
                  <div className="relative z-10 flex min-h-[420px] items-end px-6 pt-10 pb-24 sm:min-h-[460px] sm:items-center sm:px-10 sm:py-16 lg:min-h-[500px] lg:px-14">
                    <div className="w-full max-w-2xl sm:w-[58%]">
                      <p className="mb-4 text-sm font-semibold tracking-wide text-primary">
                        {slide.eyebrow}
                      </p>
                      {index === 0 ? (
                        <h1
                          id="home-carousel-heading"
                          className={HEADING_CLASS}
                        >
                          {slide.title}
                        </h1>
                      ) : (
                        <h2 className={HEADING_CLASS}>{slide.title}</h2>
                      )}
                      <p className="mt-5 max-w-xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
                        {slide.description}
                      </p>
                      <Button
                        render={<Link href={slide.href} role="link" />}
                        nativeButton={false}
                        size="lg"
                        className="mt-7 h-11 min-w-32 px-5 text-sm"
                      >
                        {slide.action}
                      </Button>
                    </div>
                  </div>

                  {SlideIcon ? (
                    <>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 end-0 hidden w-[42%] items-center justify-center overflow-hidden sm:flex"
                      >
                        <div className="relative flex size-[17rem] items-center justify-center rounded-full border border-border/70 bg-background/45 lg:size-[21rem]">
                          <SlideIcon className="size-28 text-primary lg:size-36" />
                        </div>
                      </div>
                      <SlideIcon
                        aria-hidden="true"
                        className="pointer-events-none absolute end-6 top-8 size-20 text-primary/15 sm:hidden"
                      />
                    </>
                  ) : null}
                </div>
              </CarouselItem>
            )
          })}
        </CarouselContent>
        <p
          aria-atomic="true"
          aria-live="polite"
          className="sr-only"
          data-home-carousel-status=""
        >
          {selectedSlideStatus}
        </p>
        <CarouselPrevious
          aria-label={copy.homeCarouselPrevious}
          title={copy.homeCarouselPrevious}
          size="icon-lg"
          className="inset-y-auto start-auto end-16 bottom-4 my-0 size-11 border-border bg-card/95 text-foreground shadow-sm hover:bg-card"
        />
        <CarouselNext
          aria-label={copy.homeCarouselNext}
          title={copy.homeCarouselNext}
          size="icon-lg"
          className="inset-y-auto end-4 bottom-4 my-0 size-11 border-border bg-card/95 text-foreground shadow-sm hover:bg-card"
        />
      </Carousel>
    </div>
  )
}
