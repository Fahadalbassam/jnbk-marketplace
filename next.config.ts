import type { NextConfig } from "next"
import path from "node:path"
import { fileURLToPath } from "node:url"

const rootDir = path.dirname(fileURLToPath(import.meta.url))

const nextConfig: NextConfig = {
  experimental: {
    // Disposable proofs restart multiple compiler owners in one parent process.
    // Keep their caches in memory instead of sharing writable Turbopack files.
    turbopackFileSystemCacheForDev: process.env.NODE_ENV !== "test",
  },
  // Private resource paths and server-function arguments must not enter broad dev logs.
  logging: {
    incomingRequests: false,
    serverFunctions: false,
    browserToTerminal: false,
  },
  turbopack: {
    root: rootDir,
  },
}

export default nextConfig
