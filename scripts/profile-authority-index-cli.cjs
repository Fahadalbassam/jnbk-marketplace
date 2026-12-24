const path = require("node:path")

require("./prepare-script-env.cjs")
require("./register-server-only.cjs")

const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== "--apply")) {
  console.error("Profile authority index tool arguments refused")
  process.exit(1)
}

const scriptPath = path.join(
  process.cwd(),
  "scripts",
  "db-profile-authority-indexes.ts"
)

process.argv = [process.argv[0], scriptPath, ...args]

require("tsx/cjs")
require(scriptPath)
