import { closeMongo, connectMongo } from "@/lib/db/client"
import { getDatabase } from "@/lib/db/database"
import {
  applyOtoAddressBindingIndexes,
  validateOtoAddressBindingIndexBootstrapEnv,
} from "@/lib/db/oto-address-binding-index-bootstrap"

function assertNoArguments(): void {
  if (process.argv.slice(2).length !== 0) {
    throw new Error("OTO address binding index bootstrap accepts no arguments")
  }
}

async function main(): Promise<void> {
  assertNoArguments()
  const env = {
    APP_ENV: process.env.APP_ENV,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
    MONGODB_URI: process.env.MONGODB_URI,
  }
  if (validateOtoAddressBindingIndexBootstrapEnv(env)) {
    throw new Error("OTO address binding index bootstrap target refused")
  }

  await connectMongo()
  try {
    const result = await applyOtoAddressBindingIndexes({
      db: getDatabase(),
      env,
    })
    const after = result.bindingAfter
    console.log(
      JSON.stringify(
        {
          status: result.status,
          appEnv: env.APP_ENV,
          databaseTarget: env.MONGODB_DB_NAME,
          mainAddressTotalV1:
            result.mainAddressProof?.inventory.counters.TOTAL_V1 ??
            "NOT_PROVEN",
          mainAddressTotalV2:
            result.mainAddressProof?.inventory.counters.TOTAL_V2 ??
            "NOT_PROVEN",
          mainAddressCorruptRows:
            result.mainAddressProof?.inventory.counters.CORRUPT_ROWS ??
            "NOT_PROVEN",
          mainAddressIndexes:
            result.mainAddressProof?.indexes.status ?? "NOT_PROVEN",
          bindingCollectionBefore:
            result.bindingBefore?.collectionStatus ?? "NOT_PROVEN",
          bindingCollectionAfter: after?.collectionStatus ?? "NOT_PROVEN",
          bindingDocumentsBefore:
            result.bindingBefore?.documentCount ?? "NOT_PROVEN",
          bindingDocumentsAfter: after?.documentCount ?? "NOT_PROVEN",
          indexesRequested: result.requestedCount,
          indexesCreated: result.createdCount ?? "NOT_PROVEN",
          indexesAlreadyExact: result.alreadyExactCount,
          indexesExactAfter: after?.exactCount ?? "NOT_PROVEN",
          unexpectedBindingIndexes: after?.unexpectedIndexes ?? "NOT_PROVEN",
          bindingIndexes:
            after?.items.map((item) => ({
              name: item.name,
              status: item.status,
            })) ?? [],
          refusalReason: result.refusalReason,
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
  console.error("OTO address binding index bootstrap failed (<redacted>)")
  process.exit(1)
})
