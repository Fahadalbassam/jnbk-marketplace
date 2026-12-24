import { closeMongo, connectMongo } from "@/lib/db/client"
import { getDatabase } from "@/lib/db/database"
import {
  buildOperationalAddressActivationGateFacts,
  evaluateOperationalAddressDecisionCase,
  evaluateMongoTransactionCapabilityProof,
  evaluateOperationalAddressRouteActivation,
  MONGO_TRANSACTION_CAPABILITY_REQUIREMENTS,
  readOperationalAddressDatabaseActivationProof,
  type MongoTransactionCapabilityFacts,
  type OperationalAddressConfigProof,
} from "@/lib/db/operational-address-activation-proof"

const noTransactionRuntimeProof = Object.fromEntries(
  MONGO_TRANSACTION_CAPABILITY_REQUIREMENTS.map((requirement) => [
    requirement,
    "NOT_PROVEN",
  ])
) as MongoTransactionCapabilityFacts

const noConfigRuntimeProof: OperationalAddressConfigProof = Object.freeze({
  FIELD_ENCRYPTION_KEY: "MISSING",
  FIELD_HMAC_KEY: "MISSING",
  RETENTION: "MISSING",
  BACKUP_RETENTION: "MISSING",
})

function assertDryRunOnly(): void {
  if (process.argv.slice(2).length > 0) {
    throw new Error("Operational address proof accepts no command arguments")
  }
}

async function main(): Promise<void> {
  assertDryRunOnly()
  await connectMongo()
  try {
    const databaseProof =
      await readOperationalAddressDatabaseActivationProof(getDatabase())
    const transactionProof = evaluateMongoTransactionCapabilityProof(
      noTransactionRuntimeProof
    )
    const gateFacts = buildOperationalAddressActivationGateFacts({
      inventory: databaseProof.inventory,
      indexes: databaseProof.indexes,
      transactionCapability: transactionProof,
      config: noConfigRuntimeProof,
      v1WriteFreeze: "NOT_PROVEN",
      v2FeatureFlag: "NOT_PROVEN",
    })
    const activation = evaluateOperationalAddressRouteActivation(gateFacts)
    const decisionCase = evaluateOperationalAddressDecisionCase(
      databaseProof.inventory
    )

    console.log(
      JSON.stringify(
        {
          mode: "DRY_RUN_ONLY",
          collectionStatus: databaseProof.collectionStatus,
          counters: databaseProof.inventory.counters,
          inventoryStatus: databaseProof.inventory.status,
          coexistenceStatus: databaseProof.inventory.coexistenceStatus,
          decisionCase,
          currentDevLegacyMigrationRequired:
            databaseProof.inventory.counters.TOTAL_V1 === 0 ? "NO" : "YES",
          currentDevReconfirmationFlowRequired:
            databaseProof.inventory.counters.RECONFIRM_REQUIRED === 0
              ? "NO"
              : "YES",
          legacyMigrationCode: "RETAIN_AS_SAFETY_TOOLING",
          globalUniqueIndexProof:
            databaseProof.indexes.globalUniqueDefaultIndex,
          baselineAddressIndexProof:
            databaseProof.indexes.baselineAddressIndexes,
          v2RequiredIndexProof: databaseProof.indexes.v2RequiredIndexes,
          addressIndexItems: databaseProof.indexes.items,
          transactionCapabilityProof: transactionProof.status,
          activationStatus: activation.status,
          activationReasonCodes: activation.reasonCodes,
          containsRawPii: false,
          containsIdentifiers: false,
          databaseMutationPerformed: false,
        },
        null,
        2
      )
    )
  } finally {
    await closeMongo()
  }
}

main().catch(() => {
  console.error(
    "Operational address dry-run proof execution failed (<redacted>)"
  )
  process.exit(1)
})
