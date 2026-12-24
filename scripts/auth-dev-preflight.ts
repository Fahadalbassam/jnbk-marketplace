import {
  formatAuthDevPreflightReport,
  runAuthDevPreflight,
  type AuthDevPreflightEnv,
} from "@/lib/auth/auth-dev-preflight"
import { closeMongo, connectMongo } from "@/lib/db/client"

async function main(): Promise<void> {
  const env = process.env

  const result = await runAuthDevPreflight(env as AuthDevPreflightEnv, {
    connect: connectMongo,
    disconnect: closeMongo,
  })

  console.log(formatAuthDevPreflightReport(result))
  process.exit(result.loginProofReady === "YES" ? 0 : 1)
}

main().catch(() => {
  console.log(
    formatAuthDevPreflightReport({
      auth0Config: "BLOCKED",
      connectionAllowlistCount: 0,
      mongodbConnectivity: "UNAVAILABLE",
      mongodbFailureClass: "mongodb_connection_unknown",
      databaseUsed: "unavailable",
      usersCount: null,
      identityLinksCount: null,
      databaseConsistency: "unknown",
      identityIndexesSatisfied: false,
      loginProofReady: "NO",
    })
  )
  process.exit(1)
})
