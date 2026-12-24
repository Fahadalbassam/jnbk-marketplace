import path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  envDir: false,
  test: {
    environment: "node",
    include: [
      "tests/integration/p5c1b-browser-attachment-seed.integration.test.ts",
    ],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 120_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "../.."),
      "server-only": path.resolve(__dirname, "../mocks/server-only.ts"),
    },
  },
})
