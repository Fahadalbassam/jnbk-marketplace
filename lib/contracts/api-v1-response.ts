import "server-only"

import { NextResponse } from "next/server"

import type { ApiErrorCode } from "@/lib/contracts/api-error-codes"

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const

export type ApiV1Meta = Readonly<{
  apiVersion: "v1"
  requestId: string
  serverTime: string
}>

export function createApiV1Meta(
  requestId: string,
  now: Date = new Date()
): ApiV1Meta {
  return Object.freeze({
    apiVersion: "v1",
    requestId,
    serverTime: now.toISOString(),
  })
}

export type ApiV1PageInfo = Readonly<{
  nextCursor: string | null
  hasMore: boolean
}>

export function apiV1Success<T>(
  requestId: string,
  data: T,
  status = 200
): NextResponse {
  return NextResponse.json(
    {
      data,
      meta: createApiV1Meta(requestId),
    },
    { status, headers: NO_STORE_HEADERS }
  )
}

export function apiV1PageSuccess<T>(
  requestId: string,
  data: readonly T[],
  page: ApiV1PageInfo,
  status = 200,
  now: Date = new Date()
): NextResponse {
  return NextResponse.json(
    {
      data,
      meta: {
        ...createApiV1Meta(requestId, now),
        page,
      },
    },
    { status, headers: NO_STORE_HEADERS }
  )
}

export function apiV1Error(
  requestId: string,
  code: ApiErrorCode,
  message: string,
  status: number
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        requestId,
      },
      meta: createApiV1Meta(requestId),
    },
    { status, headers: NO_STORE_HEADERS }
  )
}
