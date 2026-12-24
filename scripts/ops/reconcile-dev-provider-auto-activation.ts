import {
  formatReconcileDevProviderActivationReport,
  runReconcileDevProviderActivation,
} from "@/lib/providers/activation/reconcile-dev-provider-activation"
import { closeMongo, connectMongo } from "@/lib/db/client"

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply")
  const mode = apply ? "apply" : "dry-run"

  const result = await runReconcileDevProviderActivation(
    {
      APP_ENV: process.env.APP_ENV,
      MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
      MONGODB_URI: process.env.MONGODB_URI,
      JNBK_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM:
        process.env.JNBK_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM,
      JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID:
        process.env.JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID,
    },
    mode,
    {
      connect: connectMongo,
      disconnect: closeMongo,
    }
  )

  console.log(formatReconcileDevProviderActivationReport(result))

  const success =
    !result.stopped ||
    result.convergedStatus === "already-active" ||
    (mode === "dry-run" && result.readyToApply === "yes")

  process.exit(success ? 0 : 1)
}

main().catch(() => {
  console.log(
    formatReconcileDevProviderActivationReport({
      mode: "dry-run",
      database: "unavailable",
      ownerUserId: "missing",
      profileState: "missing",
      readyForActivation: "unknown",
      plannedTransition: "none",
      mutationPerformed: "no",
      readyToApply: "no",
      convergedStatus: "unknown",
      stopped: true,
      stopReason: "script failed",
    })
  )
  process.exit(1)
})
