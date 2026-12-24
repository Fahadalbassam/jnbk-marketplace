const path = require("node:path")

require("./prepare-script-env.cjs")
require("./register-server-only.cjs")

const apply = process.argv.includes("--apply")
const scriptPath = path.join(process.cwd(), "scripts", "db-identity-indexes.ts")

process.argv = [process.argv[0], scriptPath, ...(apply ? ["--apply"] : [])]

require("tsx/cjs")
require(scriptPath)
