"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import {
  fetchAccountPhoneVerificationStatus,
  isConvenientPhoneOtp,
  isConvenientSaudiMobileInput,
  sendAccountPhoneVerification,
  verifyAccountPhoneVerification,
  type AccountPhoneVerificationStatus,
  type PhoneVerificationUserError,
} from "@/lib/account/phone-verification/browser"

export type PhoneVerificationController = ReturnType<typeof usePhoneVerification>

function canSendFromStatus(
  status: AccountPhoneVerificationStatus | null
): boolean {
  return status?.canSend === true
}

export function usePhoneVerification() {
  const [status, setStatus] = useState<AccountPhoneVerificationStatus | null>(
    null
  )
  const [statusLoading, setStatusLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [error, setError] = useState<PhoneVerificationUserError | null>(null)
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<
    number | undefined
  >(undefined)
  const [challengeId, setChallengeId] = useState<string | null>(null)
  const [pendingMaskedPhone, setPendingMaskedPhone] = useState<
    string | undefined
  >(undefined)

  const sendLock = useRef(false)
  const verifyLock = useRef(false)
  const mounted = useRef(true)
  const challengeIdRef = useRef<string | null>(null)

  const rememberChallengeId = useCallback((value: string | null) => {
    challengeIdRef.current = value
    setChallengeId(value)
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const applyFailure = useCallback(
    (failure: {
      error: PhoneVerificationUserError
      retryAfterSeconds?: number
    }) => {
      if (!mounted.current) return
      setError(failure.error)
      setRetryAfterSeconds(failure.retryAfterSeconds)
      if (failure.error === "expired") {
        rememberChallengeId(null)
      }
    },
    [rememberChallengeId]
  )

  const loadStatus = useCallback(
    async (options?: {
      silent?: boolean
    }): Promise<AccountPhoneVerificationStatus | null> => {
      if (!options?.silent) setStatusLoading(true)
      const result = await fetchAccountPhoneVerificationStatus()
      if (!mounted.current) return null
      if (!options?.silent) setStatusLoading(false)
      if (!result.ok) {
        applyFailure(result)
        return null
      }
      setError(null)
      setStatus(result.status)
      if (result.status.status === "PENDING") {
        setRetryAfterSeconds(result.status.retryAfterSeconds)
        setPendingMaskedPhone(result.status.pendingMaskedPhone)
      } else {
        rememberChallengeId(null)
        if (result.status.status === "UNVERIFIED") {
          setRetryAfterSeconds(undefined)
        }
      }
      return result.status
    },
    [applyFailure, rememberChallengeId]
  )

  const sendCode = useCallback(
    async (phone: string): Promise<"pending" | "verified" | false> => {
      if (sendLock.current) return false
      if (!isConvenientSaudiMobileInput(phone)) {
        setError("validation")
        return false
      }
      sendLock.current = true
      setSending(true)
      setError(null)
      try {
        const latest = await loadStatus({ silent: true })
        if (!canSendFromStatus(latest)) {
          if (latest?.status === "PENDING") {
            setRetryAfterSeconds(latest.retryAfterSeconds)
          } else if (latest?.status !== "VERIFIED") {
            applyFailure({ error: "provider_unavailable" })
          }
          return latest?.status === "VERIFIED" ? "verified" : false
        }
        const result = await sendAccountPhoneVerification(phone)
        if (!mounted.current) return false
        if (!result.ok) {
          applyFailure(result)
          const refreshed = await fetchAccountPhoneVerificationStatus()
          if (mounted.current && refreshed.ok) setStatus(refreshed.status)
          return false
        }
        if (result.value.status === "VERIFIED") {
          const confirmed = await fetchAccountPhoneVerificationStatus()
          if (!mounted.current) return false
          if (!confirmed.ok || confirmed.status.status !== "VERIFIED") {
            applyFailure({ error: "provider_unavailable" })
            return false
          }
          setStatus(confirmed.status)
          rememberChallengeId(null)
          return "verified"
        }
        rememberChallengeId(result.value.challengeId)
        setPendingMaskedPhone(result.value.pendingMaskedPhone)
        setRetryAfterSeconds(result.value.retryAfterSeconds)
        setStatus(
          Object.freeze({
            status: "PENDING" as const,
            canSend: false as const,
            retryAfterSeconds: result.value.retryAfterSeconds,
            challengeExpiresAt: result.value.challengeExpiresAt,
            ...(result.value.pendingMaskedPhone
              ? { pendingMaskedPhone: result.value.pendingMaskedPhone }
              : {}),
          })
        )
        return "pending"
      } finally {
        sendLock.current = false
        if (mounted.current) setSending(false)
      }
    },
    [applyFailure, loadStatus, rememberChallengeId]
  )

  const verifyCode = useCallback(
    async (code: string): Promise<boolean> => {
      if (verifyLock.current) return false
      const activeChallengeId = challengeIdRef.current
      if (!activeChallengeId) {
        setError("expired")
        return false
      }
      if (!isConvenientPhoneOtp(code)) {
        setError("invalid_code")
        return false
      }
      verifyLock.current = true
      setVerifying(true)
      setError(null)
      try {
        const result = await verifyAccountPhoneVerification(
          activeChallengeId,
          code
        )
        if (!mounted.current) return false
        if (!result.ok) {
          applyFailure(result)
          return false
        }
        const confirmed = await fetchAccountPhoneVerificationStatus()
        if (!mounted.current) return false
        if (!confirmed.ok || confirmed.status.status !== "VERIFIED") {
          applyFailure({ error: "provider_unavailable" })
          return false
        }
        setStatus(confirmed.status)
        rememberChallengeId(null)
        return true
      } finally {
        verifyLock.current = false
        if (mounted.current) setVerifying(false)
      }
    },
    [applyFailure, rememberChallengeId]
  )

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  const clearEphemeral = useCallback(() => {
    rememberChallengeId(null)
    setError(null)
  }, [rememberChallengeId])

  return {
    status,
    statusLoading,
    sending,
    verifying,
    error,
    retryAfterSeconds,
    challengeId,
    pendingMaskedPhone,
    canSend: canSendFromStatus(status),
    loadStatus,
    sendCode,
    verifyCode,
    clearError,
    clearEphemeral,
  }
}
