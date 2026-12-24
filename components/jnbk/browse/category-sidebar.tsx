import Link from "next/link"
import { ChevronLeft } from "lucide-react"

import { Separator } from "@/components/ui/separator"
import { SheetClose } from "@/components/ui/sheet"
import { buildBrowseHref } from "@/features/discovery-browse/query"
import type {
  BrowseCategory,
  ServicesBrowseQuery,
  ShopBrowseQuery,
} from "@/features/discovery-browse/types"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import { cn } from "@/lib/utils"

type CategorySidebarProps = {
  pathname: string
  query: ShopBrowseQuery | ServicesBrowseQuery
  categories: readonly BrowseCategory[]
  copy: BrowseCopy
  inSheet?: boolean
}

function CategoryLink({
  href,
  active,
  inSheet,
  indent = false,
  children,
}: {
  href: string
  active: boolean
  inSheet: boolean
  indent?: boolean
  children: React.ReactNode
}) {
  const link = (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-9 w-full items-center rounded-md px-2.5 py-1.5 text-sm no-underline transition-colors",
        indent && "ps-5",
        active
          ? "font-semibold text-foreground before:absolute before:start-0 before:top-1/2 before:h-4 before:w-0.5 before:-translate-y-1/2 before:rounded-full before:bg-foreground/50 before:content-['']"
          : "font-medium text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </Link>
  )

  return inSheet ? <SheetClose nativeButton={false} render={link} /> : link
}

export function BrowseCategoryList({
  pathname,
  query,
  categories,
  copy,
  inSheet = false,
}: CategorySidebarProps) {
  const selectedCategory = categories.find(
    (category) => category.id === query.category
  )
  const allHref = buildBrowseHref(
    pathname,
    query,
    { category: undefined, subcategory: undefined },
    true
  )

  if (selectedCategory) {
    const categoryHref = buildBrowseHref(
      pathname,
      query,
      { category: selectedCategory.id, subcategory: undefined },
      true
    )

    return (
      <nav aria-label={copy.browseCategories} data-browse-category-list="">
        <CategoryLink href={allHref} active={false} inSheet={inSheet}>
          <ChevronLeft
            className="me-1.5 size-4 shrink-0 opacity-70"
            aria-hidden="true"
          />
          {copy.allCategories}
        </CategoryLink>
        <Separator className="my-3" />
        <p className="px-2.5 pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {selectedCategory.label}
        </p>
        <ul className="space-y-0.5">
          <li>
            <CategoryLink
              href={categoryHref}
              active={!query.subcategory}
              inSheet={inSheet}
            >
              {selectedCategory.label}
            </CategoryLink>
          </li>
          {selectedCategory.subcategories.map((subcategory) => (
            <li key={subcategory.id}>
              <CategoryLink
                href={buildBrowseHref(
                  pathname,
                  query,
                  {
                    category: selectedCategory.id,
                    subcategory: subcategory.id,
                  },
                  true
                )}
                active={query.subcategory === subcategory.id}
                inSheet={inSheet}
                indent
              >
                {subcategory.label}
              </CategoryLink>
            </li>
          ))}
        </ul>
      </nav>
    )
  }

  return (
    <nav aria-label={copy.browseCategories} data-browse-category-list="">
      <CategoryLink href={allHref} active={!query.category} inSheet={inSheet}>
        {copy.allCategories}
      </CategoryLink>
      <Separator className="my-3" />
      <ul className="space-y-0.5">
        {categories.map((category) => {
          const categoryHref = buildBrowseHref(
            pathname,
            query,
            { category: category.id },
            true
          )

          return (
            <li key={category.id}>
              <CategoryLink
                href={categoryHref}
                active={false}
                inSheet={inSheet}
              >
                {category.label}
              </CategoryLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function DesktopCategorySidebar(props: CategorySidebarProps) {
  return (
    <aside
      className="hidden w-[220px] shrink-0 self-start lg:sticky lg:top-16 lg:block"
      data-browse-sidebar="desktop"
      data-sidebar-width="220"
    >
      <h2 className="pb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {props.copy.categories}
      </h2>
      <BrowseCategoryList {...props} />
    </aside>
  )
}
