'use strict'
/**
 * JNBK v2 container liveness probe.
 *
 * Sends a trusted-proxy-conformant GET /health/live to the loopback server
 * and exits 0 on HTTP 200 + expected JSON body.
 *
 * Required env:
 *   APP_ORIGIN                           – canonical origin (e.g. https://jnbk.sa)
 *   JNBK_TRUSTED_PROXY_INGRESS_MARKER   – shared secret between nginx and app
 *
 * Optional env:
 *   PORT  – defaults to 3000
 *
 * Exits:
 *   0   healthy
 *   1   unhealthy (wrong status / wrong body / timeout / connection error)
 *   2   misconfigured (missing or invalid required env)
 *
 * Security invariants:
 *   - Never prints the marker value.
 *   - Only connects to 127.0.0.1; no external network calls.
 *   - Does not bypass trusted-proxy validation — it conforms to it.
 */

const http = require('node:http')
const { URL } = require('node:url')

// ── Configuration ────────────────────────────────────────────────────────────

const LIVENESS_PATH = '/health/live'
const EXPECTED_STATUS = 'live'
const TIMEOUT_MS = 4500

const rawPort = process.env.PORT ?? '3000'
const PORT = Number(rawPort)
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  process.stderr.write('container-healthcheck: invalid PORT\n')
  process.exit(2)
}

const appOrigin = process.env.APP_ORIGIN
if (!appOrigin) {
  process.stderr.write(
    'container-healthcheck: APP_ORIGIN is required but not set\n'
  )
  process.exit(2)
}

/** @type {URL} */
let originUrl
try {
  originUrl = new URL(appOrigin)
} catch {
  process.stderr.write(
    'container-healthcheck: APP_ORIGIN is not a valid URL\n'
  )
  process.exit(2)
}

// Derive the canonical Host header from the origin (host = hostname + optional port).
const canonicalHost = originUrl.host

const marker = process.env.JNBK_TRUSTED_PROXY_INGRESS_MARKER
if (!marker || marker.trim().length === 0) {
  process.stderr.write(
    'container-healthcheck: JNBK_TRUSTED_PROXY_INGRESS_MARKER is required but not set\n'
  )
  process.exit(2)
}

// ── Request ──────────────────────────────────────────────────────────────────

let exited = false
/**
 * @param {number} code
 * @param {string | null} message
 */
function exitOnce(code, message) {
  if (exited) return
  exited = true
  if (message) process.stderr.write(`container-healthcheck: ${message}\n`)
  process.exit(code)
}

const options = {
  hostname: '127.0.0.1',
  port: PORT,
  path: LIVENESS_PATH,
  method: 'GET',
  headers: {
    Host: canonicalHost,
    'x-jnbk-ingress': marker,
    'x-forwarded-proto': 'https',
  },
  timeout: TIMEOUT_MS,
}

const req = http.request(options, (res) => {
  const status = res.statusCode
  if (status !== 200) {
    exitOnce(1, `unexpected HTTP status ${String(status)}`)
    res.resume()
    return
  }

  /** @type {Buffer[]} */
  const chunks = []
  res.on('data', (chunk) => chunks.push(/** @type {Buffer} */ (chunk)))
  res.on('end', () => {
    let body
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      exitOnce(1, 'response body is not valid JSON')
      return
    }
    if (
      body !== null &&
      typeof body === 'object' &&
      body.status === EXPECTED_STATUS
    ) {
      exitOnce(0, null)
    } else {
      exitOnce(1, 'unexpected response body shape')
    }
  })
})

req.on('timeout', () => {
  req.destroy()
  exitOnce(1, 'request timed out')
})

req.on('error', (err) => {
  exitOnce(1, `connection error: ${/** @type {NodeJS.ErrnoException} */ (err).code ?? err.message}`)
})

req.end()
