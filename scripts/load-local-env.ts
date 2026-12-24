import { loadEnvConfig } from "@next/env"

const moduleState = { loaded: false }

export function resetLocalEnvLoaderForTests(): void {
  moduleState.loaded = false
}

export function loadLocalEnvForScripts(projectDir = process.cwd()): void {
  if (moduleState.loaded) {
    return
  }

  const environment = process.env as Record<string, string | undefined>
  if (!environment.NODE_ENV) {
    environment.NODE_ENV = "development"
  }

  loadEnvConfig(
    projectDir,
    environment.NODE_ENV === "development",
    undefined,
    true
  )

  moduleState.loaded = true
}
