const path = require("node:path")

require("./prepare-script-env.cjs")
require("./register-server-only.cjs")
require("tsx/cjs")

const scriptPath = path.join(
  process.cwd(),
  "scripts",
  "ops",
  "authentica-phone-live-proof.ts"
)

Promise.resolve(require(scriptPath).main()).then(
  (exitCode) => {
    process.exitCode = exitCode
  },
  () => {
    console.log("LIVE_PROOF_STOP: UNEXPECTED_FAILURE")
    process.exitCode = 1
  }
)
