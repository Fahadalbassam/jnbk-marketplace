import { describe, expect, it } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"
import { loadConfig } from "@/lib/config/load-config"
import { MongoConfigurationError } from "@/lib/db/errors"
import {
  isMongoConfigurationPolicyError,
  validateMongoUriPolicy,
} from "@/lib/db/mongo-uri-policy"

const VALID_SRV_URI =
  "mongodb+srv://<user>:<password>@cluster0.example.net/?retryWrites=true&w=majority"

const VALID_STANDARD_URI =
  "mongodb://<user>:<password>@shard-00-00.example.net:27017,shard-00-01.example.net:27017,shard-00-02.example.net:27017/?tls=true&replicaSet=atlas-example&authSource=admin"

const baseEnv = {
  NODE_ENV: "development",
  APP_ENV: "development",
  DEPLOYMENT_ENV: "local",
  APP_ORIGIN: "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  APP_VERSION: "test",
  PORT: "3000",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  JNBK_SESSION_SECRET: "x".repeat(32),
  JNBK_SESSION_COOKIE_NAME: "__Host-jnbk.session",
  JNBK_SESSION_IDLE_SECONDS: "1800",
  JNBK_SESSION_ABSOLUTE_SECONDS: "86400",
  TURNSTILE_MODE: "disabled_local",
  TURNSTILE_ALLOWED_HOSTNAMES: "localhost",
  RATE_LIMIT_ENFORCE: "false",
  SOCKET_PATH: "/socket.io",
  SOCKET_ALLOWED_ORIGINS: "http://localhost:3000",
  SOCKET_TICKET_ISSUER: "jnbk",
  SOCKET_TICKET_AUDIENCE: "jnbk.socket.v1",
  SOCKET_TICKET_SECRET: "y".repeat(32),
  SOCKET_TICKET_TTL_SECONDS: "60",
  SOCKET_RECOVERY_MAX_MS: "120000",
  AUTH0_ENABLED: "false",
} as const

describe("mongo uri policy", () => {
  it("allows mongodb+srv in development", () => {
    expect(() => validateMongoUriPolicy(VALID_SRV_URI, "development")).not.toThrow()
  })

  it("allows TLS-enabled mongodb:// Atlas-style URIs in development", () => {
    expect(() => validateMongoUriPolicy(VALID_STANDARD_URI, "development")).not.toThrow()
  })

  it("allows ssl=true for development standard URIs", () => {
    const uri =
      "mongodb://<user>:<password>@shard-00-00.example.net:27017/?ssl=true&authSource=admin"
    expect(() => validateMongoUriPolicy(uri, "development")).not.toThrow()
  })

  it("rejects mongodb:// in production", () => {
    expect(() => validateMongoUriPolicy(VALID_STANDARD_URI, "production")).toThrow(
      MongoConfigurationError
    )
  })

  it("still requires mongodb+srv in production", () => {
    expect(() => validateMongoUriPolicy(VALID_SRV_URI, "production")).not.toThrow()
  })

  it.each([
  "mongodb://<user>:<password>@localhost:27017/?tls=true",
  "mongodb://<user>:<password>@127.0.0.1:27017/?tls=true",
  "mongodb://<user>:<password>@127.0.0.2:27017/?tls=true",
  "mongodb://<user>:<password>@::1:27017/?tls=true",
  ])("rejects loopback standard URIs in development (%s)", (uri) => {
    expect(() => validateMongoUriPolicy(uri, "development")).toThrow(
      MongoConfigurationError
    )
  })

  it.each([
    "mongodb://<user>:<password>@host.example.net:27017/?tls=false",
    "mongodb://<user>:<password>@host.example.net:27017/?ssl=false",
    "mongodb+srv://<user>:<password>@cluster0.example.net/?tls=false",
    "mongodb+srv://<user>:<password>@cluster0.example.net/?ssl=false",
  ])("rejects TLS disabling options (%s)", (uri) => {
    expect(() => validateMongoUriPolicy(uri, "development")).toThrow(
      MongoConfigurationError
    )
  })

  it.each([
    "mongodb://<user>:<password>@host.example.net:27017/?tls=true&tlsAllowInvalidCertificates=true",
    "mongodb://<user>:<password>@host.example.net:27017/?tls=true&tlsAllowInvalidHostnames=true",
    "mongodb+srv://<user>:<password>@cluster0.example.net/?tlsAllowInvalidCertificates=true",
  ])("rejects TLS bypass options (%s)", (uri) => {
    expect(() => validateMongoUriPolicy(uri, "development")).toThrow(
      MongoConfigurationError
    )
  })

  it("rejects standard URIs without explicit TLS enablement", () => {
    const uri = "mongodb://<user>:<password>@host.example.net:27017/?authSource=admin"
    expect(() => validateMongoUriPolicy(uri, "development")).toThrow(
      MongoConfigurationError
    )
  })

  it("rejects empty host lists", () => {
    expect(() =>
      validateMongoUriPolicy("mongodb://<user>:<password>@/?tls=true", "development")
    ).toThrow(MongoConfigurationError)
  })

  it("does not expose URI contents in policy errors", () => {
    try {
      validateMongoUriPolicy("mongodb://localhost:27017/?tls=true", "development")
    } catch (error) {
      expect(error).toBeInstanceOf(MongoConfigurationError)
      expect((error as Error).message).not.toContain("localhost")
      expect((error as Error).message).not.toContain("mongodb://")
    }
  })

  it("classifies configuration policy errors without leaking secrets", () => {
    try {
      loadConfig({
        ...baseEnv,
        MONGODB_URI: "mongodb://localhost:27017/?tls=true",
      })
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError)
      expect(isMongoConfigurationPolicyError(error)).toBe(true)
      expect((error as Error).message).not.toContain("localhost")
      expect((error as Error).message).not.toContain("mongodb://")
    }
  })

  it("loads development config with a valid standard URI", () => {
    const config = loadConfig({
      ...baseEnv,
      MONGODB_URI: VALID_STANDARD_URI,
      MONGODB_IP_FAMILY: "4",
    })

    expect(config.mongodb.uri).toBe(VALID_STANDARD_URI)
    expect(config.mongodb.ipFamily).toBe("4")
  })
})
