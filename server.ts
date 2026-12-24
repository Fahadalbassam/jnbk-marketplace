import { createServer } from "node:http"
import { pathToFileURL } from "node:url"
import next from "next"
import nextEnvironment from "@next/env"
import { attachSocketServer } from "@/lib/realtime/socket-server"
import {
  getRealtimeRuntime,
  installRealtimeOwner,
  registerRealtimeRuntime,
} from "@/lib/realtime/runtime-port"

/** The single HTTP/upgrade owner. Authority is registered here after prepare. */
export async function startJnbkServer(options: {
  dev: boolean
  port: number
  hostname?: string
  automaticDispatch?: boolean
}) {
  if (
    options.automaticDispatch === false &&
    (!options.dev || process.env.APP_ENV !== "test")
  )
    throw new Error("Manual dispatcher requires an owned local proof")
  const hostname = options.hostname ?? "0.0.0.0"
  const disposeOwner = installRealtimeOwner()
  const http = createServer()
  http.requestTimeout = 30_000
  http.headersTimeout = 15_000
  const app = next({
    dev: options.dev,
    port: options.port,
    hostname,
    httpServer: http,
  })
  try {
    await app.prepare()
    const { createRealtimeApplicationRuntime } =
      await import("@/lib/realtime/application-runtime")
    registerRealtimeRuntime(await createRealtimeApplicationRuntime())
    const runtime = getRealtimeRuntime()
    const handler = app.getRequestHandler()
    http.on("request", (req, res) => {
      void handler(req, res).catch(() => {
        if (!res.headersSent)
          res.writeHead(503, { "Cache-Control": "no-store" })
        res.end()
      })
    })
    const transport = attachSocketServer(http, runtime, {
      automaticDispatch: options.automaticDispatch,
    })
    await new Promise<void>((resolve, reject) => {
      http.once("error", reject)
      http.listen(options.port, hostname, () => {
        http.off("error", reject)
        resolve()
      })
    })
    let closing: Promise<void> | null = null
    const close = () => {
      if (!closing)
        closing = (async () => {
          runtime.drain()
          await transport.close()
          http.closeAllConnections()
          await app.close()
          await runtime.close()
          disposeOwner()
        })()
      return closing
    }
    return Object.freeze({ http, transport, close })
  } catch (error) {
    http.closeAllConnections()
    http.close()
    await app.close().catch(() => undefined)
    try {
      await getRealtimeRuntime().close()
    } catch {
      /* No runtime was registered. */
    }
    disposeOwner()
    throw error
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const dev = process.argv.includes("--dev")
  if (!process.env.NODE_ENV)
    Object.assign(process.env, { NODE_ENV: dev ? "development" : "production" })
  nextEnvironment.loadEnvConfig(process.cwd(), dev)
  const port = Number(process.env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid server port")
  void startJnbkServer({ dev, port })
    .then((server) => {
      let shuttingDown = false
      const shutdown = () => {
        if (shuttingDown) return
        shuttingDown = true
        const deadline = setTimeout(() => process.exit(1), 25_000)
        deadline.unref()
        void server.close().then(
          () => {
            clearTimeout(deadline)
            process.exit(0)
          },
          () => process.exit(1)
        )
      }
      process.once("SIGINT", shutdown)
      process.once("SIGTERM", shutdown)
      process.stdout.write(`JNBK server ready on port ${port}\n`)
    })
    .catch(() => {
      process.stderr.write("JNBK server initialization failed\n")
      process.exitCode = 1
    })
}
