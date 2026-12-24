import { closeMongo, connectMongo } from "@/lib/db/client"
import { getDatabase } from "@/lib/db/database"
import { validateOperationalAddressIndexBootstrapEnv } from "@/lib/db/operational-address-index-bootstrap"
import {
  proveMongoTransactionCapabilityRuntime,
  proveOperationalAddressCryptoRuntime,
  proveOperationalAddressRetentionRuntime,
} from "@/lib/db/operational-address-runtime-proof"

function assertNoArguments(): void {
  if (process.argv.slice(2).length !== 0) {
    throw new Error("Operational address runtime proof accepts no arguments")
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
    throw new Error("Operational address runtime proof target refused")
  }

  const client = await connectMongo()
  try {
    const transaction = await proveMongoTransactionCapabilityRuntime({
      client,
      db: getDatabase(),
    })
    const crypto = proveOperationalAddressCryptoRuntime()
    const retention = proveOperationalAddressRetentionRuntime()
    console.log(
      JSON.stringify(
        {
          appEnv: env.APP_ENV,
          databaseTarget: env.MONGODB_DB_NAME,
          transactionCapability: transaction.proof.status,
          ...transaction.facts,
          boundedReadCompleted: transaction.boundedReadCompleted,
          ...crypto,
          ...retention,
          databaseMutationPerformed: false,
          piiOutput: false,
          secretOutput: false,
        },
        null,
        2
      )
    )
    if (
      transaction.proof.status !== "PROVEN" ||
      crypto.FIELD_ENCRYPTION_KEY !== "CONFIGURED_VALID" ||
      crypto.FIELD_HMAC_KEY !== "CONFIGURED_VALID" ||
      retention.RETENTION !== "CONFIGURED_VALID" ||
      retention.BACKUP_RETENTION_POLICY !== "PROVEN"
    ) {
      process.exitCode = 1
    }
  } finally {
    await closeMongo()
  }
}

main().catch(() => {
  console.error("Operational address runtime proof failed (<redacted>)")
  process.exit(1)
})
