/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS bootstrap must register the TS loader before importing the harness. */
const path = require("node:path")

const cliArgs = process.argv.slice(2)
const waveERequested = cliArgs.some(
  (argument, index) =>
    argument === "--wave=E" ||
    (argument === "--wave" && cliArgs[index + 1] === "E")
)

// Wave E is launched only by the disposable-resource wrapper. Its child
// process starts from an empty environment and injects an exact allowlist.
// Loading dotenv here would silently reintroduce production Mongo or unrelated
// credentials from .env.local, defeating that isolation boundary.
if (!waveERequested) {
  require("./prepare-script-env.cjs")
} else {
  const waveEEnvironmentAllowlist = new Set(
    [
      "Path",
      "PATH",
      "SystemRoot",
      "WINDIR",
      "TEMP",
      "TMP",
      "ComSpec",
      "PATHEXT",
      "NODE_ENV",
      "APP_ENV",
      "AWS_EC2_METADATA_DISABLED",
      "JNBK_REPOSITORY_SHA",
      "JNBK_REPOSITORY_BRANCH",
      "JNBK_P3_4_PROOF_RUN_ID",
      "JNBK_P3_4_E_MONGODB_URI",
      "JNBK_P3_4_E_MONGODB_DB_NAME",
      "JNBK_P3_4_E_TARGET_CLASSIFICATION",
      "JNBK_P3_4_E_SOURCE_R2_ACCOUNT_ID",
      "JNBK_P3_4_E_SOURCE_R2_JURISDICTION",
      "JNBK_P3_4_E_SOURCE_R2_BUCKET",
      "JNBK_P3_4_E_SOURCE_R2_ACCESS_KEY_ID",
      "JNBK_P3_4_E_SOURCE_R2_SECRET_ACCESS_KEY",
      "JNBK_P3_4_E_SOURCE_R2_RESOURCE_CLASSIFICATION",
      "JNBK_P3_4_E_R2_RECOVERY_FILE_PATH",
      "JNBK_P3_4_E_DURABLE_RECEIPT_DIRECTORY_PATH",
      "JNBK_P3_4_E_OWNER_CONFIRM_SSH",
      "JNBK_P3_4_E_OWNER_CONFIRM_DOCKER",
      "JNBK_P3_4_E_OWNER_CONFIRM_MONGO",
      "JNBK_P3_4_E_OWNER_CONFIRM_INDEX",
      "JNBK_P3_4_E_OWNER_CONFIRM_R2",
      "JNBK_P3_4_E_OWNER_CONFIRM_CLEANUP",
      "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
      "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
      "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
      "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
      "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED",
    ].map((environmentName) => environmentName.toUpperCase())
  )
  for (const environmentName of Object.keys(process.env)) {
    if (!waveEEnvironmentAllowlist.has(environmentName.toUpperCase())) {
      delete process.env[environmentName]
    }
  }
}
require("./register-server-only.cjs")

const scriptPath = path.join(
  process.cwd(),
  "scripts",
  "ops",
  "service-media-p3-4-physical-proof.ts"
)

process.argv = [process.argv[0], scriptPath, ...process.argv.slice(2)]

require("tsx/cjs")
const { runCliMain } = require(scriptPath)

runCliMain().catch(() => {
  process.stderr.write(
    `${JSON.stringify({ status: "FAILED", message: "P34_PROOF_FAILED" })}\n`
  )
  process.exitCode = 1
})
