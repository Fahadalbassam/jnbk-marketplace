import { closeMongo, connectMongo } from "@/lib/db/client"
import { getDatabase } from "@/lib/db/database"
import { loadConfig } from "@/lib/config/load-config"
import {
  createProviderAgreementV1RegistrationStore,
  loadProviderAgreementV1Authority,
  registerProviderAgreementV1,
  type ProviderAgreementV1RegistrationMode,
} from "@/lib/providers/agreement/registration"

function readMode(): ProviderAgreementV1RegistrationMode {
  const args = process.argv.slice(2)
  if (args.length === 0) return "dry-run"
  if (args.length === 1 && args[0] === "--apply") return "apply"
  throw new Error("Provider Agreement v1 registration arguments refused")
}

function environmentClassification(
  appEnv: "development" | "test" | "production"
): string {
  return {
    development: "APPROVED_DEVELOPMENT_DATABASE",
    test: "APPROVED_TEST_DATABASE",
    production: "APPROVED_PRODUCTION_DATABASE",
  }[appEnv]
}

async function main(): Promise<void> {
  const mode = readMode()
  const config = loadConfig()
  const authority = await loadProviderAgreementV1Authority()
  await connectMongo()

  try {
    const result = await registerProviderAgreementV1({
      mode,
      authority,
      store: createProviderAgreementV1RegistrationStore(getDatabase()),
    })

    console.log(
      JSON.stringify(
        {
          agreementKey: result.agreementKey,
          version: result.version,
          contentHash: result.contentHash,
          effectiveAt: result.effectiveAt,
          targetEnvironmentClassification: environmentClassification(
            config.runtime.appEnv
          ),
          targetDatabaseLogicalName: config.mongodb.dbName,
          collection: "provider_agreement_versions",
          mode: result.mode,
          status: result.status,
          code: result.ok ? null : result.code,
          existingState: result.existingState,
          runtimeIndexPreconditionProven: result.runtimeIndexPreconditionProven,
          wouldInsert: result.wouldInsert,
          dbMutationPerformed: result.dbMutationPerformed,
        },
        null,
        2
      )
    )

    if (!result.ok) process.exitCode = 1
  } finally {
    await closeMongo()
  }
}

main().catch(() => {
  console.error("Provider Agreement v1 registration failed (<redacted>)")
  process.exitCode = 1
})
