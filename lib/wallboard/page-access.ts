import "server-only"

import { headers } from "next/headers"

import { loadConfig } from "@/lib/config/load-config"
import { hasWallboardCapability } from "@/lib/wallboard/capability"

export async function assertWallboardPageAccess(): Promise<boolean> {
  const config = loadConfig()
  if (!config.wallboard.enabled) {
    return false
  }

  const headerStore = await headers()
  return hasWallboardCapability(
    headerStore,
    config.wallboard,
    config.requestSecurity
  )
}
