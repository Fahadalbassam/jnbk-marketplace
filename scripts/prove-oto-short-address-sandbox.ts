import {
  OtoSandboxProofRefusal,
  proveOtoSandboxShortAddress,
} from "@/lib/shipping/oto/sandbox-short-address-proof"

function assertNoArguments(): void {
  if (process.argv.slice(2).length !== 0) {
    throw new OtoSandboxProofRefusal("OTO_PROOF_CONFIGURATION_INVALID")
  }
}

async function main(): Promise<void> {
  assertNoArguments()
  const result = await proveOtoSandboxShortAddress(process.env)
  console.log(JSON.stringify(result, null, 2))
  if (result.RESOLUTION !== "RESOLVED") process.exitCode = 1
}

main().catch((error: unknown) => {
  if (error instanceof OtoSandboxProofRefusal) {
    console.error(error.code)
  } else {
    console.error("OTO_SANDBOX_PROOF_FAILED")
  }
  process.exit(1)
})
