"use client"

import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination"
import { BROWSE_PAGE_SIZE } from "@/features/discovery-browse/constants"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import { buildBrowseHref } from "@/features/discovery-browse/query"
import type {
  ServicesBrowseQuery,
  ShopBrowseQuery,
} from "@/features/discovery-browse/types"

export function BrowsePagination({
  pathname,
  query,
  page,
  total,
  totalPages,
  nextCursor,
  hasMore,
  copy,
}: {
  pathname: string
  query: ShopBrowseQuery | ServicesBrowseQuery
  page: number
  total: number
  totalPages: number
  nextCursor?: string | null
  hasMore?: boolean
  copy: BrowseCopy
}) {
  if (hasMore !== undefined) {
    if (!hasMore || !nextCursor) {
      return null
    }

    return (
      <Pagination aria-label={copy.pageLabel} data-browse-pagination="">
        <PaginationContent>
          <PaginationItem>
            <PaginationNext
              href={buildBrowseHref(
                pathname,
                query,
                { page: page + 1, cursor: nextCursor },
                false
              )}
              text={copy.nextPage}
              aria-label={copy.nextPage}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    )
  }

  if (total <= BROWSE_PAGE_SIZE || totalPages <= 1) {
    return null
  }

  return (
    <Pagination aria-label={copy.pageLabel} data-browse-pagination="">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            href={
              page > 1
                ? buildBrowseHref(
                    pathname,
                    query,
                    { page: page - 1 },
                    false
                  )
                : undefined
            }
            text={copy.previousPage}
            aria-label={copy.previousPage}
            aria-disabled={page <= 1}
            tabIndex={page <= 1 ? -1 : undefined}
            className={page <= 1 ? "pointer-events-none opacity-50" : undefined}
          />
        </PaginationItem>
        {Array.from({ length: totalPages }, (_, index) => index + 1).map(
          (pageNumber) => (
            <PaginationItem key={pageNumber}>
              <PaginationLink
                href={buildBrowseHref(
                  pathname,
                  query,
                  { page: pageNumber },
                  false
                )}
                isActive={pageNumber === page}
                aria-label={`${copy.pageLabel} ${pageNumber}`}
              >
                {pageNumber}
              </PaginationLink>
            </PaginationItem>
          )
        )}
        <PaginationItem>
          <PaginationNext
            href={
              page < totalPages
                ? buildBrowseHref(
                    pathname,
                    query,
                    { page: page + 1 },
                    false
                  )
                : undefined
            }
            text={copy.nextPage}
            aria-label={copy.nextPage}
            aria-disabled={page >= totalPages}
            tabIndex={page >= totalPages ? -1 : undefined}
            className={
              page >= totalPages ? "pointer-events-none opacity-50" : undefined
            }
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  )
}
