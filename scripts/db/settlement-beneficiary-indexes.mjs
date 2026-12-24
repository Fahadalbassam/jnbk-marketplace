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
  getSettlementBeneficiaryIndexManifest,
  parseSettlementBeneficiaryIndexCliArgs,
  runSettlementBeneficiaryIndexTool,
  settlementBeneficiaryIndexExitCode,
  validateSettlementBeneficiaryIndexToolEnv,
} = require(
  path.join(
    process.cwd(),
    "lib",
    "db",
    "settlement-beneficiary-index-selection.ts"
  )
)

function printResult(result, appEnv) {
  console.log(
    JSON.stringify(
      {
        status: result.status,
        mode: result.mode,
        scope: result.scope,
        appEnv,
        databaseTarget: result.databaseTarget,
        collections: result.collections,
        requiredCount: result.requiredCount,
        approvedApplyCount: result.approvedApplyCount,
        selectedAlreadyExact: result.selectedAlreadyExact,
        plannedMissing: result.plannedMissing,
        appliedThisRun: result.appliedThisRun,
        attemptedUncertain: result.attemptedUncertain,
        remainingMissing: result.remainingMissing,
        mismatched: result.mismatched,
        unexpectedConflicts: result.unexpectedConflicts,
        exactValidSiblings: result.exactValidSiblings,
        preflightCounts: result.preflightCounts,
        preflightRefusal: result.preflightRefusal,
        verification: result.verification,
        indexesSatisfied: result.satisfied,
        indexesMissing: result.missing,
        indexesConflicting: result.conflicting,
        indexesUnexpected: result.unexpected,
        indexesCreated: result.createdCount,
        indexesExactAfter: result.exactAfterCount,
        refusalReason: result.refusalReason,
        documentMutationPerformed: result.documentMutationPerformed,
        indexDeletionPerformed: result.indexDeletionPerformed,
        dropOrReplaceAllowed: result.dropOrReplaceAllowed,
        dataBackfillIncluded: result.dataBackfillIncluded,
        createIndexCalls: result.createIndexCalls,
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
      `Settlement beneficiary indexes: ${result.status} (${result.mode}/${result.scope})`,
      `  database:   ${result.databaseTarget}`,
      `  required:   ${result.verification?.exact ?? 0}/${result.requiredCount} exact`,
      `  approved:   ${result.selectedAlreadyExact.length}/${result.approvedApplyCount} already exact`,
      `  planned:    ${
        result.plannedMissing.length ? result.plannedMissing.join(", ") : "none"
      }`,
      `  applied:    ${
        result.appliedThisRun.length ? result.appliedThisRun.join(", ") : "none"
      }`,
      `  remaining:  ${
        result.remainingMissing.length
          ? result.remainingMissing.join(", ")
          : "none"
      }`,
      `  conflicts:  ${
        result.mismatched.length
          ? result.mismatched.map((item) => item.name).join(", ")
          : "none"
      }`,
      `  unexpected: ${
        result.unexpectedConflicts.length
          ? result.unexpectedConflicts.map((item) => item.name).join(", ")
          : "none"
      }`,
      `  created:    ${result.createdCount ?? "not applicable"}`,
      result.preflightRefusal ? `  preflight:  ${result.preflightRefusal}` : "",
      result.refusalReason ? `  refused:    ${result.refusalReason}` : "",
    ]
      .filter(Boolean)
      .join("\n")
  )
}

async function main() {
  const { mode, scope, applyAcknowledgement } =
    parseSettlementBeneficiaryIndexCliArgs(process.argv.slice(2))
  const env = Object.freeze({
    APP_ENV: process.env.APP_ENV,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
    MONGODB_URI: process.env.MONGODB_URI,
  })

  const envRefusal = validateSettlementBeneficiaryIndexToolEnv(env)
  if (envRefusal !== null) {
    console.error(`Settlement beneficiary index tool refused: ${envRefusal}`)
    process.exitCode = 1
    return
  }

  const selected = getSettlementBeneficiaryIndexManifest(scope)
  if (selected.length === 0) {
    throw new Error("Settlement beneficiary index manifest selection is empty")
  }

  const client = await connectMongo()
  try {
    const result = await runSettlementBeneficiaryIndexTool({
      db: client.db(env.MONGODB_DB_NAME),
      env,
      mode,
      scope,
      applyAcknowledgement,
    })
    printResult(result, env.APP_ENV)
    process.exitCode = settlementBeneficiaryIndexExitCode(result)
  } finally {
    await closeMongo()
  }
}

main().catch(() => {
  console.error(
    "Settlement beneficiary index tool failed: DEPENDENCY_UNAVAILABLE"
  )
  process.exitCode = 1
})
