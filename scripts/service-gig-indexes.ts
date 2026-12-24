import { closeMongo, connectMongo } from "@/lib/db/client"
import { getDatabase } from "@/lib/db/database"
import {
  runServiceGigIndexBootstrap,
  serviceGigIndexExitCode,
  type ServiceGigIndexMode,
} from "@/lib/db/service-gig-index-bootstrap"

const MODES: readonly ServiceGigIndexMode[] = ["dry-run", "apply", "verify"]

function readMode(): ServiceGigIndexMode {
  const args = process.argv.slice(2)
  if (args.length > 1) {
    throw new Error("Service index bootstrap accepts at most one mode argument")
  }
  const requested = args[0] ?? "dry-run"
  const mode = MODES.find((entry) => `--${entry}` === requested || entry === requested)
  if (!mode) {
    throw new Error(
      `Service index bootstrap mode must be one of: ${MODES.join(", ")}`
    )
  }
  return mode
}

async function main(): Promise<void> {
  const mode = readMode()
  const env = {
    APP_ENV: process.env.APP_ENV,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
    MONGODB_URI: process.env.MONGODB_URI,
  }

  await connectMongo()
  try {
    const result = await runServiceGigIndexBootstrap({
      db: getDatabase(),
      env,
      mode,
    })

    // Machine-readable. The connection string is never part of this output.
    console.log(
      JSON.stringify(
        {
          status: result.status,
          mode: result.mode,
          appEnv: env.APP_ENV,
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
        },
        null,
        2
      )
    )

    // Human-readable summary.
    console.error(
      [
        `Service index bootstrap: ${result.status} (${result.mode})`,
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

    process.exitCode = serviceGigIndexExitCode(result)
  } finally {
    await closeMongo()
  }
}

main().catch((error: unknown) => {
  console.error(
    `Service index bootstrap failed: ${
      error instanceof Error ? error.message : "unknown error"
    }`
  )
  process.exitCode = 1
})
