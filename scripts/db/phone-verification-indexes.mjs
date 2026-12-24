import path from "node:path"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)

require(path.join(process.cwd(), "scripts", "prepare-script-env.cjs"))
require(path.join(process.cwd(), "scripts", "register-server-only.cjs"))
require("tsx/cjs")

const { closeMongo, connectMongo } = require(
  path.join(process.cwd(), "lib", "db", "client.ts")
)
const {
  getPhoneVerificationIndexManifest,
  phoneVerificationIndexExitCode,
  runPhoneVerificationIndexTool,
  validatePhoneVerificationIndexToolEnv,
} = require(
  path.join(
    process.cwd(),
    "lib",
    "db",
    "phone-verification-index-selection.ts"
  )
)

const MODES = Object.freeze(["dry-run", "apply", "verify"])
const SCOPES = Object.freeze(["challenges", "evidence"])

function readArguments() {
  const args = process.argv.slice(2).map((value) => value.replace(/^--/, ""))
  if (args.length > 2) {
    throw new Error(
      "Phone verification index tool accepts at most a mode and a scope"
    )
  }

  const mode = args[0] ?? "dry-run"
  const scope = args[1] ?? "challenges"
  if (!MODES.includes(mode)) {
    throw new Error(
      `Phone verification index mode must be one of: ${MODES.join(", ")}`
    )
  }
  if (!SCOPES.includes(scope)) {
    throw new Error(
      `Phone verification index scope must be one of: ${SCOPES.join(", ")}`
    )
  }

  return Object.freeze({ mode, scope })
}

function sanitizeFailure(error) {
  const message = error instanceof Error ? error.message : "unknown error"
  return message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "mongodb://<redacted>")
}

function printResult(result, appEnv) {
  // Machine-readable and intentionally free of connection strings and PII.
  console.log(
    JSON.stringify(
      {
        status: result.status,
        mode: result.mode,
        scope: result.scope,
        appEnv,
        databaseTarget: result.databaseTarget,
        collection: result.collection,
        collectionBefore: result.collectionBefore,
        indexesRequested: result.requestedCount,
        indexesSatisfied: result.satisfied,
        indexesMissing: result.missing,
        indexesConflicting: result.conflicting,
        indexesUnexpected: result.unexpected,
        indexesCreated: result.createdCount,
        indexesExactAfter: result.exactAfterCount,
        refusalReason: result.refusalReason,
        documentMutationPerformed: result.documentMutationPerformed,
        indexDeletionPerformed: result.indexDeletionPerformed,
        createIndexesExecutions: result.createIndexesExecutions,
        uriOutput: false,
        secretOutput: false,
        piiOutput: false,
      },
      null,
      2
    )
  )

  console.error(
    [
      `Phone verification indexes: ${result.status} (${result.mode}/${result.scope})`,
      `  database:   ${result.databaseTarget}`,
      `  collection: ${result.collection} (${result.collectionBefore})`,
      `  satisfied:  ${result.satisfied.length}/${result.requestedCount}`,
      `  missing:    ${result.missing.length ? result.missing.join(", ") : "none"}`,
      `  conflicts:  ${
        result.conflicting.length
          ? result.conflicting.map((item) => item.name).join(", ")
          : "none"
      }`,
      `  unexpected: ${result.unexpected.length ? result.unexpected.join(", ") : "none"}`,
      `  created:    ${result.createdCount ?? "not applicable"}`,
      result.refusalReason ? `  refused:    ${result.refusalReason}` : "",
    ]
      .filter(Boolean)
      .join("\n")
  )
}

async function main() {
  const { mode, scope } = readArguments()
  const env = Object.freeze({
    APP_ENV: process.env.APP_ENV,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
    MONGODB_URI: process.env.MONGODB_URI,
  })

  const envRefusal = validatePhoneVerificationIndexToolEnv(env)
  if (envRefusal !== null) {
    console.error(`Phone verification index tool refused: ${envRefusal}`)
    process.exitCode = 1
    return
  }
  // Resolve the selection before connecting so an empty or widened manifest
  // cannot accidentally become an operator surprise.
  const selected = getPhoneVerificationIndexManifest(scope)
  if (selected.length === 0) {
    throw new Error("Phone verification index manifest selection is empty")
  }

  const client = await connectMongo()
  try {
    const result = await runPhoneVerificationIndexTool({
      db: client.db(env.MONGODB_DB_NAME),
      env,
      mode,
      scope,
    })
    printResult(result, env.APP_ENV)
    process.exitCode = phoneVerificationIndexExitCode(result)
  } finally {
    await closeMongo()
  }
}

main().catch((error) => {
  console.error(`Phone verification index tool failed: ${sanitizeFailure(error)}`)
  process.exitCode = 1
})
