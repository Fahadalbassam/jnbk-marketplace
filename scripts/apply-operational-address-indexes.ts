import { closeMongo, connectMongo } from "@/lib/db/client"
import { getDatabase } from "@/lib/db/database"
import {
  applyOperationalAddressIndexes,
  validateOperationalAddressIndexBootstrapEnv,
} from "@/lib/db/operational-address-index-bootstrap"

function assertNoArguments(): void {
  if (process.argv.slice(2).length !== 0) {
    throw new Error("Operational address index bootstrap accepts no arguments")
  }
}

async function main(): Promise<void> {
  assertNoArguments()
  const env = {
    APP_ENV: process.env.APP_ENV,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
    MONGODB_URI: process.env.MONGODB_URI,
  }
  if (validateOperationalAddressIndexBootstrapEnv(env)) {
    throw new Error("Operational address index bootstrap target refused")
  }
  await connectMongo()
  try {
    const result = await applyOperationalAddressIndexes({
      db: getDatabase(),
      env,
    })
    const post = result.postApplyProof
    console.log(
      JSON.stringify(
        {
          status: result.status,
          appEnv: env.APP_ENV,
          databaseTarget: env.MONGODB_DB_NAME,
          collectionBefore: result.collectionBefore,
          collectionAfter: result.collectionAfter,
          indexesRequested: result.requestedCount,
          indexesCreated: result.createdCount ?? "NOT_PROVEN",
          indexesAlreadyExact: result.alreadyExactCount,
          indexesExactAfter: result.exactAfterCount ?? "NOT_PROVEN",
          refusalReason: result.refusalReason,
          globalUniqueDefaultIndex:
            post?.indexes.globalUniqueDefaultIndex ?? "NOT_PROVEN",
          baselineAddressIndexes:
            post?.indexes.baselineAddressIndexes ?? "NOT_PROVEN",
          v2RequiredIndexes: post?.indexes.v2RequiredIndexes ?? "NOT_PROVEN",
          unexpectedAddressIndexes:
            post?.indexes.unexpectedAddressIndexes ?? "NOT_PROVEN",
          documentMutationPerformed: false,
          indexDeletionPerformed: false,
          createIndexesExecutions: result.createIndexesExecutions,
          piiOutput: false,
          secretOutput: false,
        },
        null,
        2
      )
    )
    if (result.status !== "APPLIED" && result.status !== "ALREADY_EXACT") {
      process.exitCode = 1
    }
  } finally {
    await closeMongo()
  }
}

main().catch(() => {
  console.error("Operational address index bootstrap failed (<redacted>)")
  process.exit(1)
})
