const path = require("node:path")

require("./prepare-script-env.cjs")
require("./register-server-only.cjs")

const apply = process.argv.includes("--apply")
const scriptPath = path.join(
  process.cwd(),
  "scripts",
  "ops",
  "reconcile-dev-auth-account-state.ts"
)

process.argv = [process.argv[0], scriptPath, ...(apply ? ["--apply"] : [])]

require("tsx/cjs")
require(scriptPath)
