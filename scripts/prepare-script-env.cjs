const { loadEnvConfig } = require("@next/env")

// Keep operator scripts on the same @next/env semantics as the application:
// process.env wins, dotenv expansion is applied, and the standard .env* load
// order is used. A standalone operator process has no Next command to set
// NODE_ENV, so default it before resolving the environment files.
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "development"
}

loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development")
