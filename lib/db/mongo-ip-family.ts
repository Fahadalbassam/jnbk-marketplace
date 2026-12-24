import "server-only"

export const MONGODB_IP_FAMILY_VALUES = ["auto", "4", "6"] as const

export type MongoIpFamilySetting = (typeof MONGODB_IP_FAMILY_VALUES)[number]
export type MongoIpFamily = 4 | 6

export function parseMongoIpFamilySetting(
  value: string | undefined
): MongoIpFamilySetting {
  if (!value || value === "auto") {
    return "auto"
  }
  if (value === "4" || value === "6") {
    return value
  }
  throw new Error("MONGODB_IP_FAMILY")
}

export function resolveMongoIpFamily(
  setting: MongoIpFamilySetting
): MongoIpFamily | undefined {
  if (setting === "auto") {
    return undefined
  }
  return Number(setting) as MongoIpFamily
}
