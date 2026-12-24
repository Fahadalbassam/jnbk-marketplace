import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"

const require = createRequire(import.meta.url)
const action = require("../../../scripts/provider-config/auth0/post-login-connection-claim.cjs")

const CONNECTION_CLAIM = "https://jnbk.sa/claims/connection"
const EXPECTED_CLIENT_ID = "expected-web-client-id"
const EXPECTED_NATIVE_CLIENT_ID = "expected-native-client-id"

function createApi() {
  const claims: Record<string, unknown> = {}
  const accessClaims: Record<string, unknown> = {}
  const denied: string[] = []
  return {
    api: {
      idToken: {
        setCustomClaim: (name: string, value: unknown) => {
          claims[name] = value
        },
      },
      accessToken: {
        setCustomClaim: (name: string, value: unknown) => {
          accessClaims[name] = value
        },
      },
      access: {
        deny: (code: string) => denied.push(code),
      },
    },
    claims,
    accessClaims,
    denied,
  }
}

function createEvent(overrides: Record<string, unknown> = {}) {
  return {
    secrets: {
      JNBK_WEB_CLIENT_ID: EXPECTED_CLIENT_ID,
      JNBK_NATIVE_CLIENT_ID: EXPECTED_NATIVE_CLIENT_ID,
    },
    client: { client_id: EXPECTED_CLIENT_ID },
    connection: { name: "jnbk-dev-db" },
    ...overrides,
  }
}

describe("post-login connection claim action", () => {
  it("sets only the connection claim for the expected client", async () => {
    const { api, claims } = createApi()
    await action.onExecutePostLogin(createEvent(), api)

    expect(claims).toEqual({
      [CONNECTION_CLAIM]: "jnbk-dev-db",
    })
  })

  it("ignores other client IDs", async () => {
    const { api, claims } = createApi()
    await action.onExecutePostLogin(
      createEvent({ client: { client_id: "other-client-id" } }),
      api
    )

    expect(claims).toEqual({})
  })

  it("sets the connection claim in the access token for the native client", async () => {
    const { api, accessClaims } = createApi()
    await action.onExecutePostLogin(
      createEvent({ client: { client_id: EXPECTED_NATIVE_CLIENT_ID } }),
      api
    )
    expect(accessClaims).toEqual({
      [CONNECTION_CLAIM]: "jnbk-dev-db",
    })
  })

  it("ignores missing client secret configuration", async () => {
    const { api, claims } = createApi()
    await action.onExecutePostLogin(createEvent({ secrets: {} }), api)
    expect(claims).toEqual({})
  })

  it("does not set roles, permissions, or JNBK userId", async () => {
    const { api, claims } = createApi()
    await action.onExecutePostLogin(createEvent(), api)

    expect(Object.keys(claims)).toEqual([CONNECTION_CLAIM])
    expect(claims["https://jnbk.sa/claims/userId"]).toBeUndefined()
    expect(claims.roles).toBeUndefined()
    expect(claims.permissions).toBeUndefined()
  })

  it("denies recognized clients with invalid connection names", async () => {
    const { api, claims, denied } = createApi()
    await action.onExecutePostLogin(createEvent({ connection: { name: "" } }), api)
    expect(claims).toEqual({})
    expect(denied).toEqual(["invalid_connection"])
  })
})
