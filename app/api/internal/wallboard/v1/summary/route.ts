import "server-only"

import { NextResponse } from "next/server"

import { loadConfig } from "@/lib/config/load-config"
import {
  handleWallboardSummaryRequest,
  wallboardSummaryHeaders,
} from "@/lib/wallboard/summary-handler"
import { buildWallboardSummary } from "@/lib/wallboard/summary-service"

export async function GET(request: Request): Promise<NextResponse> {
  const result = await handleWallboardSummaryRequest(request.headers, {
    loadConfig,
    buildSummary: buildWallboardSummary,
  })

  if (result.status === "not_found") {
    return new NextResponse(null, { status: 404, headers: wallboardSummaryHeaders() })
  }

  if (result.status === "forbidden") {
    return new NextResponse(null, { status: 403, headers: wallboardSummaryHeaders() })
  }

  if (result.status === "error") {
    return new NextResponse(null, { status: 503, headers: wallboardSummaryHeaders() })
  }

  return NextResponse.json(result.summary, {
    status: 200,
    headers: wallboardSummaryHeaders(),
  })
}

export async function POST(): Promise<NextResponse> {
  return new NextResponse(null, {
    status: 405,
    headers: { ...wallboardSummaryHeaders(), Allow: "GET" },
  })
}

export async function PUT(): Promise<NextResponse> {
  return POST()
}

export async function PATCH(): Promise<NextResponse> {
  return POST()
}

export async function DELETE(): Promise<NextResponse> {
  return POST()
}
