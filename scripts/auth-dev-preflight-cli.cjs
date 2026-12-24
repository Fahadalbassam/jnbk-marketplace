const path = require("node:path")

require("./prepare-script-env.cjs")
require("./register-server-only.cjs")

const scriptPath = path.join(process.cwd(), "scripts", "auth-dev-preflight.ts")

process.argv = [process.argv[0], scriptPath]

require("tsx/cjs")
require(scriptPath)
