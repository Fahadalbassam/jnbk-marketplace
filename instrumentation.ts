export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Custom server.ts registers the realtime runtime after app.prepare().
    // Instrumentation may run during build or compile-only tooling without the
    // custom owner installed; keep this hook side-effect free and idempotent.
  }
}
