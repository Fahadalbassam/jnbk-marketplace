import { describe, expect, it } from "vitest"

import { buildMongoClientOptions } from "@/lib/db/mongo-client-options"
import {
  parseMongoIpFamilySetting,
  resolveMongoIpFamily,
} from "@/lib/db/mongo-ip-family"
import { MongoConfigurationError } from "@/lib/db/errors"
import { classifyMongoFailureClass } from "@/lib/db/mongo-failure-classification"

describe("mongo ip family", () => {
  it("defaults to auto", () => {
    expect(parseMongoIpFamilySetting(undefined)).toBe("auto")
    expect(resolveMongoIpFamily("auto")).toBeUndefined()
  })

  it("resolves explicit families", () => {
    expect(parseMongoIpFamilySetting("4")).toBe("4")
    expect(parseMongoIpFamilySetting("6")).toBe("6")
    expect(resolveMongoIpFamily("4")).toBe(4)
    expect(resolveMongoIpFamily("6")).toBe(6)
  })

  it("fails closed for invalid values", () => {
    expect(() => parseMongoIpFamilySetting("5")).toThrow("MONGODB_IP_FAMILY")
  })
})

describe("mongo client options", () => {
  it("passes family 4 only when configured", () => {
    expect(
      buildMongoClientOptions({ appEnv: "development", ipFamily: 4 })
    ).toMatchObject({
      family: 4,
      serverSelectionTimeoutMS: 10_000,
      connectTimeoutMS: 10_000,
      socketTimeoutMS: 20_000,
    })
  })

  it("does not force family in auto mode", () => {
    expect(buildMongoClientOptions({ appEnv: "development" })).not.toHaveProperty(
      "family"
    )
  })

  it("does not weaken TLS settings", () => {
    const options = buildMongoClientOptions({ appEnv: "development", ipFamily: 4 })
    expect(options).not.toHaveProperty("tlsAllowInvalidCertificates")
    expect(options).not.toHaveProperty("tlsAllowInvalidHostnames")
  })
})

describe("mongo failure classification", () => {
  it("maps bounded error classes without raw messages", () => {
    expect(classifyMongoFailureClass(new MongoConfigurationError("policy"))).toBe(
      "mongodb_configuration_invalid"
    )

    expect(
      classifyMongoFailureClass({
        name: "MongoServerSelectionError",
        cause: { syscall: "querySrv", code: "ENOTFOUND" },
      })
    ).toBe("mongodb_dns_srv_failed")

    expect(
      classifyMongoFailureClass({
        name: "MongoServerSelectionError",
        cause: { syscall: "getaddrinfo", code: "ENOTFOUND" },
      })
    ).toBe("mongodb_dns_host_failed")

    expect(
      classifyMongoFailureClass({
        name: "MongoServerSelectionError",
        cause: { code: "ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR" },
      })
    ).toBe("mongodb_tls_failed")

    expect(
      classifyMongoFailureClass({
        name: "MongoServerSelectionError",
        code: 18,
        codeName: "AuthenticationFailed",
      })
    ).toBe("mongodb_auth_failed")

    expect(
      classifyMongoFailureClass({
        name: "MongoServerSelectionError",
        cause: { code: "ENETUNREACH" },
      })
    ).toBe("mongodb_ipv4_connect_failed")

    expect(
      classifyMongoFailureClass({
        name: "MongoServerSelectionError",
        cause: { code: "EAFNOSUPPORT" },
      })
    ).toBe("mongodb_ipv6_connect_failed")

    expect(classifyMongoFailureClass({ code: 11000 })).toBe(
      "mongodb_connection_unknown"
    )
  })
})
