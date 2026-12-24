import { closeMongo, connectMongo } from "@/lib/db/client"
import {
  runProfileAuthorityIndexBootstrap,
  validateProfileAuthorityIndexBootstrapEnv,
  type ProfileAuthorityIndexBootstrapMode,
} from "@/lib/db/profile-authority-index-bootstrap"

function readMode(): ProfileAuthorityIndexBootstrapMode {
  const args = process.argv.slice(2)
  if (args.length === 0) return "dry-run"
  if (args.length === 1 && args[0] === "--apply") return "apply"
  throw new Error("Profile authority index tool arguments refused")
}

async function main(): Promise<void> {
  const mode = readMode()
  const env = {
    APP_ENV: process.env.APP_ENV,
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
    MONGODB_URI: process.env.MONGODB_URI,
    JNBK_DEV_PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM:
      process.env.JNBK_DEV_PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM,
  }
  const envRefusal = validateProfileAuthorityIndexBootstrapEnv(env, mode)
  if (envRefusal) {
    console.log(
      JSON.stringify(
        {
          mode,
          status: "REFUSED",
          appEnv: env.APP_ENV ?? "UNSET",
          databaseTarget: env.MONGODB_DB_NAME ?? "UNSET",
          refusalReason: envRefusal,
          documentCountsUnchanged: null,
          documentMutationPerformed: false,
          indexDeletionPerformed: false,
          piiOutput: false,
          secretOutput: false,
        },
        null,
        2
      )
    )
    process.exitCode = 1
    return
  }

  const client = await connectMongo()
  try {
    const result = await runProfileAuthorityIndexBootstrap({
      client,
      env,
      mode,
    })
    console.log(
      JSON.stringify(
        {
          mode: result.mode,
          status: result.status,
          appEnv: env.APP_ENV,
          databaseTarget: result.databaseTarget,
          inventory: result.inventory,
          indexes: result.indexProof,
          appliedIndexes: result.appliedIndexes,
          refusalReason: result.refusalReason,
          documentCountsUnchanged: result.documentCountsUnchanged,
          documentMutationPerformed: result.documentMutationPerformed,
          indexDeletionPerformed: result.indexDeletionPerformed,
          piiOutput: result.piiOutput,
          secretOutput: result.secretOutput,
        },
        null,
        2
      )
    )
    if (
      result.status !== "DRY_RUN" &&
      result.status !== "APPLIED" &&
      result.status !== "ALREADY_EXACT"
    ) {
      process.exitCode = 1
    }
  } finally {
    await closeMongo()
  }
}

main().catch(() => {
  console.error("Profile authority index tool failed (<redacted>)")
  process.exit(1)
})
