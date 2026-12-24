import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"
import {
  CLOUDMERSIVE_VIRUS_ORIGIN,
  deriveCanonicalR2Origin,
  loadServiceMediaGovernanceRuntimeConfig,
  openCloudmersiveMalwareCredential,
  openDerivativeObjectKeyHmacCredential,
  openR2DerivativeWriteCredential,
  openR2ReadCredential,
  type SecretHandle,
} from "@/lib/config/service-media-governance-runtime"
import {
  SERVICE_MEDIA_EXAMPLE_KEYS,
  validateEnvironmentExampleContent,
} from "../../../scripts/validate-env-examples.mjs"

const HMAC_SECRET = Buffer.alloc(32, 7).toString("base64url")
const MALWARE_API_KEY_ENV = "SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_" + "KEY"
const SOURCE_READ_ACCESS_KEY_ID_ENV =
  "SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_" + "ID"
const SOURCE_READ_SECRET_ACCESS_KEY_ENV =
  "SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_" + "KEY"
const DERIVATIVE_WRITE_ACCESS_KEY_ID_ENV =
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_" + "ID"
const DERIVATIVE_WRITE_SECRET_ACCESS_KEY_ENV =
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_" + "KEY"
const DERIVATIVE_HMAC_SECRET_ENV =
  "SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_" + "SECRET"

const PREPROVISIONED_ENV: Readonly<Record<string, string>> = Object.freeze({
  [MALWARE_API_KEY_ENV]: "test-malware-key-12345",
  SERVICE_MEDIA_R2_ACCOUNT_ID: "abcd1234abcd1234",
  SERVICE_MEDIA_R2_SOURCE_BUCKET: "jnbk-source-quarantine",
  SERVICE_MEDIA_R2_DERIVATIVE_BUCKET: "jnbk-private-derivative",
  [SOURCE_READ_ACCESS_KEY_ID_ENV]: "source-read-key",
  [SOURCE_READ_SECRET_ACCESS_KEY_ENV]: "source-read-secret",
  [DERIVATIVE_WRITE_ACCESS_KEY_ID_ENV]: "derivative-write-key",
  [DERIVATIVE_WRITE_SECRET_ACCESS_KEY_ENV]: "derivative-write-secret",
  [DERIVATIVE_HMAC_SECRET_ENV]: HMAC_SECRET,
})

const RUNTIME_FLAG_KEYS = [
  "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
  "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
  "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED",
] as const

const ENV_EXAMPLE_FILES = [
  ".env.example",
  ".env.production.example",
  ".env.test.example",
] as const

describe("service media governance runtime config", () => {
  it("defaults every requested and effective flag to false", () => {
    const config = loadServiceMediaGovernanceRuntimeConfig({
      NODE_ENV: "test",
    })

    expect(config.requested).toEqual({
      governance: false,
      r2: false,
      malware: false,
      imageSafety: false,
      contentModeration: false,
    })
    expect(config.effective).toEqual({
      governance: false,
      r2: false,
      malware: false,
      imageSafety: false,
      contentModeration: false,
    })
    expect(config.cloudmersiveOrigin).toBe(CLOUDMERSIVE_VIRUS_ORIGIN)
    expect(config.cloudmersiveMalwareCredential).toBeNull()
  })

  it("rejects legacy coarse R2 and Cloudmersive env keys", () => {
    expect(() =>
      loadServiceMediaGovernanceRuntimeConfig({ R2_ENABLED: "false" })
    ).toThrow(ConfigValidationError)
    expect(() =>
      loadServiceMediaGovernanceRuntimeConfig({
        CLOUDMERSIVE_ENABLED: "false",
      })
    ).toThrow(ConfigValidationError)
  })

  it.each(RUNTIME_FLAG_KEYS)("rejects %s=true explicitly", (flag) => {
    expect(() =>
      loadServiceMediaGovernanceRuntimeConfig({
        ...PREPROVISIONED_ENV,
        [flag]: "true",
      })
    ).toThrow(flag)
  })

  it("accepts opaque pre-provisioned handles without enabling runtime", () => {
    const config = loadServiceMediaGovernanceRuntimeConfig({
      ...PREPROVISIONED_ENV,
    })

    expect(config.effective.malware).toBe(false)
    expect(config.effective.r2).toBe(false)
    expect(
      openCloudmersiveMalwareCredential(config.cloudmersiveMalwareCredential!)
    ).toBe("test-malware-key-12345")
    expect(
      openDerivativeObjectKeyHmacCredential(
        config.derivativeObjectKeyHmacCredential!
      )
    ).toBe(HMAC_SECRET)
    expect(JSON.stringify(config)).not.toContain("test-malware-key-12345")
    expect(JSON.stringify(config)).not.toContain("source-read-secret")
    expect(JSON.stringify(config.cloudmersiveMalwareCredential)).toContain(
      "redacted"
    )
    expect(Object.keys(config.cloudmersiveMalwareCredential!)).toEqual([
      "purpose",
      "toJSON",
    ])
  })

  it("rejects forged and cross-purpose secret handles at runtime", () => {
    const config = loadServiceMediaGovernanceRuntimeConfig({
      ...PREPROVISIONED_ENV,
    })
    const forgedCloudmersiveHandle = Object.freeze({
      purpose: "cloudmersive-malware" as const,
      toJSON: () => "[redacted-secret]",
    }) as SecretHandle<"cloudmersive-malware">

    expect(() =>
      openCloudmersiveMalwareCredential(forgedCloudmersiveHandle)
    ).toThrow(TypeError)
    expect(() =>
      openDerivativeObjectKeyHmacCredential(
        config.cloudmersiveMalwareCredential as unknown as SecretHandle<"derivative-key-hmac">
      )
    ).toThrow(TypeError)
    expect(() =>
      openCloudmersiveMalwareCredential(
        config.derivativeObjectKeyHmacCredential as unknown as SecretHandle<"cloudmersive-malware">
      )
    ).toThrow(TypeError)
  })

  it("rejects forged and cross-purpose R2 handles and returns frozen copies", () => {
    const config = loadServiceMediaGovernanceRuntimeConfig({
      ...PREPROVISIONED_ENV,
    })
    const forgedReadHandle = Object.freeze({
      purpose: "r2-source-read" as const,
      toJSON: () => "[redacted-secret]",
    }) as SecretHandle<"r2-source-read">

    expect(() => openR2ReadCredential(forgedReadHandle)).toThrow(TypeError)
    expect(() =>
      openR2DerivativeWriteCredential(
        config.r2SourceReadCredential as unknown as SecretHandle<"r2-derivative-write">
      )
    ).toThrow(TypeError)
    expect(() =>
      openR2ReadCredential(
        config.r2DerivativeWriteCredential as unknown as SecretHandle<"r2-source-read">
      )
    ).toThrow(TypeError)

    const first = openR2ReadCredential(config.r2SourceReadCredential!)
    const second = openR2ReadCredential(config.r2SourceReadCredential!)
    expect(first).toEqual({
      accessKeyId: "source-read-key",
      secretAccessKey: "source-read-secret",
    })
    expect(first).not.toBe(second)
    expect(Object.isFrozen(first)).toBe(true)
    expect(Reflect.set(first, "accessKeyId", "changed")).toBe(false)
  })

  it("rejects malformed or internally inconsistent pre-provisioned values", () => {
    expect(() =>
      loadServiceMediaGovernanceRuntimeConfig({
        [SOURCE_READ_ACCESS_KEY_ID_ENV]: "source-read-key",
      })
    ).toThrow(ConfigValidationError)
    expect(() =>
      loadServiceMediaGovernanceRuntimeConfig({
        SERVICE_MEDIA_R2_ACCOUNT_ID: "UPPERCASE-NOT-A-DNS-LABEL",
      })
    ).toThrow(ConfigValidationError)
    expect(() =>
      loadServiceMediaGovernanceRuntimeConfig({
        SERVICE_MEDIA_R2_SOURCE_BUCKET: "same-bucket",
        SERVICE_MEDIA_R2_DERIVATIVE_BUCKET: "same-bucket",
      })
    ).toThrow(ConfigValidationError)
    expect(() =>
      loadServiceMediaGovernanceRuntimeConfig({
        [DERIVATIVE_HMAC_SECRET_ENV]: "not-base64url-32-bytes",
      })
    ).toThrow(ConfigValidationError)
  })

  it("derives canonical R2 origins from account and jurisdiction", () => {
    expect(deriveCanonicalR2Origin("abcd1234abcd1234", "default")).toBe(
      "https://abcd1234abcd1234.r2.cloudflarestorage.com"
    )
    expect(deriveCanonicalR2Origin("abcd1234abcd1234", "eu")).toBe(
      "https://abcd1234abcd1234.eu.r2.cloudflarestorage.com"
    )
  })

  it("validates the exact service-media surface in every checked-in example", () => {
    expect(SERVICE_MEDIA_EXAMPLE_KEYS).toHaveLength(25)

    for (const file of ENV_EXAMPLE_FILES) {
      const content = readFileSync(path.join(process.cwd(), file), "utf8")
      expect(validateEnvironmentExampleContent(file, content)).toEqual([])
    }
  })

  it("rejects unsafe service-media example mutations", () => {
    const file = ".env.example"
    const clean = readFileSync(path.join(process.cwd(), file), "utf8")
    const mutations = [
      clean.replace(
        "SERVICE_MEDIA_R2_RUNTIME_ENABLED=false",
        "SERVICE_MEDIA_R2_RUNTIME_ENABLED=true"
      ),
      clean.replace(
        `${MALWARE_API_KEY_ENV}=`,
        `${MALWARE_API_KEY_ENV}=private-value`
      ),
      clean.replace(/^SERVICE_MEDIA_R2_ACCOUNT_ID=.*\r?\n/mu, ""),
      `${clean}\nSERVICE_MEDIA_UNREVIEWED_FIELD=\n`,
      `${clean}\nR2_ENABLED=false\n`,
      `${clean}\nNEXT_PUBLIC_SERVICE_MEDIA_R2_ACCOUNT_ID=\n`,
    ]

    for (const mutation of mutations) {
      expect(validateEnvironmentExampleContent(file, mutation)).not.toEqual([])
    }
  })
})
