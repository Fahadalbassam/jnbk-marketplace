import { closeMongo, connectMongo } from "@/lib/db/client"
import { getDatabase } from "@/lib/db/database"
import {
  readOtoAddressBindingIndexProof,
  validateOtoAddressBindingIndexBootstrapEnv,
} from "@/lib/db/oto-address-binding-index-bootstrap"
import { readOperationalAddressDatabaseActivationProof } from "@/lib/db/operational-address-activation-proof"

function assertNoArguments(): void {
  if (process.argv.slice(2).length !== 0) {
    throw new Error("OTO address binding index proof accepts no arguments")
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
    throw new Error("OTO address binding index proof target refused")
  }

  await connectMongo()
  try {
    const db = getDatabase()
    const [main, binding] = await Promise.all([
      readOperationalAddressDatabaseActivationProof(db),
      readOtoAddressBindingIndexProof(db),
    ])
    const safeForBootstrap =
      main.inventory.counters.TOTAL_V1 === 0 &&
      main.inventory.counters.TOTAL_V2 === 0 &&
      main.inventory.counters.CORRUPT_ROWS === 0 &&
      main.indexes.status === "EXACT" &&
      main.indexes.items.length === 7 &&
      main.indexes.items.every((item) => item.status === "EXACT") &&
      main.indexes.unexpectedAddressIndexes === "NONE" &&
      binding.documentCount === 0 &&
      binding.items.every((item) => item.status !== "MISMATCH") &&
      binding.unexpectedIndexes === "NONE"
    console.log(
      JSON.stringify(
        {
          status:
            safeForBootstrap && binding.exactCount === binding.requestedCount
              ? "EXACT"
              : safeForBootstrap
                ? "READY_FOR_BOOTSTRAP"
                : "REFUSED",
          appEnv: env.APP_ENV,
          databaseTarget: env.MONGODB_DB_NAME,
          mainAddressTotalV1: main.inventory.counters.TOTAL_V1,
          mainAddressTotalV2: main.inventory.counters.TOTAL_V2,
          mainAddressCorruptRows: main.inventory.counters.CORRUPT_ROWS,
          mainAddressIndexes: main.indexes.status,
          mainAddressIndexCount: main.indexes.items.filter(
            (item) => item.status === "EXACT"
          ).length,
          bindingCollection: binding.collectionStatus,
          bindingDocuments: binding.documentCount,
          bindingIndexesRequested: binding.requestedCount,
          bindingIndexesExact: binding.exactCount,
          unexpectedBindingIndexes: binding.unexpectedIndexes,
          bindingIndexes: binding.items,
          databaseMutationPerformed: false,
          piiOutput: false,
          secretOutput: false,
        },
        null,
        2
      )
    )
    if (!safeForBootstrap) process.exitCode = 1
  } finally {
    await closeMongo()
  }
}

main().catch(() => {
  console.error("OTO address binding index proof failed (<redacted>)")
  process.exit(1)
})
