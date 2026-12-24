import path from "node:path"
import { defineConfig } from "vitest/config"

/**
 * Dedicated configuration for the P5C1A disposable replica-set proof. The
 * general integration setup intentionally requires the legacy disposable
 * Mongo variables, while this proof uses a separately named, loopback-only
 * target contract.
 */
export default defineConfig({
  envDir: false,
  test: {
    environment: "node",
    include: ["tests/integration/p5c1a-service-inquiry.integration.test.ts"],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 30_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "../.."),
      "server-only": path.resolve(__dirname, "../mocks/server-only.ts"),
    },
  },
})
