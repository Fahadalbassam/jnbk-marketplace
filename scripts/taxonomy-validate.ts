import { createRequire } from "node:module"

createRequire(import.meta.url)("./register-server-only.cjs")

async function main(): Promise<void> {
  const { validateCandidateTaxonomyData } = await import("@/lib/taxonomy/validation")

  const issues = validateCandidateTaxonomyData()
  if (issues.length > 0) {
    console.error(JSON.stringify({ ok: false, issueCount: issues.length, issues }, null, 2))
    process.exitCode = 1
    return
  }
  console.log(JSON.stringify({ ok: true, issueCount: 0 }, null, 2))
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
