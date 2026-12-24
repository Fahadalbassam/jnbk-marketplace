import { closeMongo, connectMongo } from "@/lib/db/client"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { selectIdentityIndexes } from "@/lib/db/identity-index-selection"
import {
  runIdentityIndexTool,
  validateIdentityIndexToolEnv,
} from "@/lib/db/identity-index-tool"

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply")
  const mode = apply ? "apply" : "dry-run"
  const env = process.env

  const validationError = validateIdentityIndexToolEnv(
    {
      APP_ENV: env.APP_ENV,
      MONGODB_DB_NAME: env.MONGODB_DB_NAME,
      MONGODB_URI: env.MONGODB_URI,
      JNBK_DEV_IDENTITY_INDEX_APPLY_CONFIRM: env.JNBK_DEV_IDENTITY_INDEX_APPLY_CONFIRM,
    },
    apply
  )
  if (validationError) {
    console.error(`Identity index tool refused: ${validationError}`)
    process.exit(1)
  }

  const manifest = selectIdentityIndexes(INDEX_MANIFEST)
  const client = await connectMongo()

  try {
    const result = await runIdentityIndexTool({
      client,
      dbName: env.MONGODB_DB_NAME!,
      manifest,
      mode,
    })

    console.log(
      JSON.stringify(
        {
          mode: result.mode,
          dbName: result.dbName,
          selectedCount: manifest.length,
          summary: result.plan.summary,
          applied: result.applied,
          stopped: result.stopped,
          stopReason: result.stopReason,
        },
        null,
        2
      )
    )

    if (result.stopped) {
      process.exit(1)
    }
  } finally {
    await closeMongo()
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "Identity index tool failed"
  console.error(message.replace(/mongodb(\+srv)?:\/\/\S+/gi, "mongodb+srv://<redacted>"))
  process.exit(1)
})
