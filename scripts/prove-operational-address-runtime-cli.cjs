const path = require("node:path")

require("./prepare-script-env.cjs")
require("./register-server-only.cjs")

const scriptPath = path.join(
  process.cwd(),
  "scripts",
  "prove-operational-address-runtime.ts"
)

process.argv = [process.argv[0], scriptPath, ...process.argv.slice(2)]

require("tsx/cjs")
require(scriptPath)
