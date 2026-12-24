import "server-only"

import { lookupSaudiBankByCode } from "@/lib/finance/saudi-bank-registry"

const SAUDI_IBAN_LENGTH = 24
const SAUDI_COUNTRY_CODE = "SA"

export type NormalizedSaudiIban = Readonly<{
  iban: string
  bankCode: string
  accountNumber: string
}>

export type SaudiIbanValidationResult =
  | { ok: true; value: NormalizedSaudiIban }
  | { ok: false; code: "IBAN_INVALID" | "IBAN_BANK_UNKNOWN"; message: string }

function expandIbanForMod97(iban: string): string {
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`
  let expanded = ""
  for (const char of rearranged) {
    if (char >= "A" && char <= "Z") {
      expanded += String(char.charCodeAt(0) - 55)
    } else {
      expanded += char
    }
  }
  return expanded
}

export function mod97Check(iban: string): boolean {
  const expanded = expandIbanForMod97(iban)
  let remainder = 0
  for (let index = 0; index < expanded.length; index += 7) {
    const block = String(remainder) + expanded.slice(index, index + 7)
    remainder = Number(block) % 97
  }
  return remainder === 1
}

export function normalizeSaudiIban(input: string): SaudiIbanValidationResult {
  const iban = input.replace(/[\s-]/g, "").toUpperCase()

  if (!iban.startsWith(SAUDI_COUNTRY_CODE)) {
    return { ok: false, code: "IBAN_INVALID", message: "IBAN country must be SA" }
  }

  if (iban.length !== SAUDI_IBAN_LENGTH) {
    return { ok: false, code: "IBAN_INVALID", message: "Saudi IBAN length is invalid" }
  }

  if (!/^SA[0-9]{22}$/.test(iban)) {
    return { ok: false, code: "IBAN_INVALID", message: "IBAN contains invalid characters" }
  }

  if (!mod97Check(iban)) {
    return { ok: false, code: "IBAN_INVALID", message: "IBAN checksum failed" }
  }

  const bankCode = iban.slice(4, 6)
  const accountNumber = iban.slice(6)
  const bank = lookupSaudiBankByCode(bankCode)
  if (!bank) {
    return { ok: false, code: "IBAN_BANK_UNKNOWN", message: "Bank code is not in reviewed registry" }
  }

  return {
    ok: true,
    value: Object.freeze({ iban, bankCode, accountNumber }),
  }
}

export function maskSaudiIban(iban: string): string {
  const normalized = iban.replace(/[\s-]/g, "").toUpperCase()
  if (normalized.length < 8) {
    return "****"
  }
  return `${normalized.slice(0, 4)} **** **** ${normalized.slice(-4)}`
}

export function extractIbanLastFour(iban: string): string {
  const normalized = iban.replace(/[\s-]/g, "").toUpperCase()
  return normalized.slice(-4)
}

export function generateSyntheticSaudiIban(seed: string, bankCode = "80"): string {
  const account = createHmacSeedAccount(seed)
  const checkDigits = computeIbanCheckDigits(bankCode, account)
  return `SA${checkDigits}${bankCode}${account}`
}

function createHmacSeedAccount(seed: string): string {
  let hash = 0
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 1_000_000_000
  }
  return String(hash).padStart(18, "0").slice(-18)
}

function computeIbanCheckDigits(bankCode: string, account: string): string {
  const provisional = `SA00${bankCode}${account}`
  const rearranged = `${provisional.slice(4)}${provisional.slice(0, 4)}`
  let expanded = ""
  for (const char of rearranged) {
    if (char >= "A" && char <= "Z") {
      expanded += String(char.charCodeAt(0) - 55)
    } else {
      expanded += char
    }
  }

  let remainder = 0
  for (let index = 0; index < expanded.length; index += 7) {
    const block = String(remainder) + expanded.slice(index, index + 7)
    remainder = Number(block) % 97
  }

  const check = 98 - remainder
  return String(check).padStart(2, "0")
}
