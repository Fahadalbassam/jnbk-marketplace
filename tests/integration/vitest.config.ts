import path from "node:path"
import { defineConfig } from "vitest/config"

/**
 * Isolated configuration for disposable MongoDB integration tests. This stays
 * separate from the root unit-test configuration so a real database is never
 * selected by `npm run test`.
 */
export default defineConfig({
  envDir: false,
  test: {
    environment: "node",
    include: ["tests/integration/**/*.integration.test.ts"],
    setupFiles: [path.resolve(__dirname, "disposable-mongo-target.ts")],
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
