import {
  formatReconcileDevAccountStateReport,
  runReconcileDevAccountState,
} from "@/lib/auth/reconcile-dev-auth-account-state"
import { closeMongo, connectMongo } from "@/lib/db/client"

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply")
  const mode = apply ? "apply" : "dry-run"

  const result = await runReconcileDevAccountState(
    {
      APP_ENV: process.env.APP_ENV,
      MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
      MONGODB_URI: process.env.MONGODB_URI,
      JNBK_DEV_ACCOUNT_STATE_APPLY_CONFIRM: process.env.JNBK_DEV_ACCOUNT_STATE_APPLY_CONFIRM,
    },
    mode,
    {
      connect: connectMongo,
      disconnect: closeMongo,
    }
  )

  console.log(formatReconcileDevAccountStateReport(result))

  const success =
    !result.stopped &&
    (mode === "dry-run"
      ? result.readyToApply === "yes"
      : result.mutationPerformed === "yes" &&
        result.casMatchedCount === 1 &&
        result.casModifiedCount === 1)

  process.exit(success ? 0 : 1)
}

main().catch(() => {
  console.log(
    formatReconcileDevAccountStateReport({
      mode: "dry-run",
      database: "unavailable",
      usersCount: null,
      identityLinksCount: null,
      databaseConsistency: "unknown",
      currentAccountState: "unavailable",
      onboardingState: "unavailable",
      identityLinkStatus: "unavailable",
      revoked: "unavailable",
      tombstoned: "unavailable",
      rolesCapabilities: "unavailable",
      plannedTransition: "none",
      mutationPerformed: "no",
      readyToApply: "no",
      casMatchedCount: null,
      casModifiedCount: null,
      stopped: true,
      stopReason: "script failed",
    })
  )
  process.exit(1)
})
