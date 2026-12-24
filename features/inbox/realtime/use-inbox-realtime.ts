"use client"

import { useEffect, useRef, useMemo, useState } from "react"
import {
  createInboxTransport,
  type InboxEphemeralState,
} from "@/features/inbox/realtime/inbox-transport"
import { createInboxCommandTransport } from "@/features/inbox/realtime/command-transport"

export function useInboxRealtime(
  conversationId: string | null,
  recover: (signal: AbortSignal) => Promise<boolean | void>
) {
  const recovery = useRef(recover)
  const transport = useRef<ReturnType<typeof createInboxTransport> | null>(null)
  const [state, setState] = useState<InboxEphemeralState>({
    typing: false,
    connected: false,
  })
  const [recoveryEpoch, setRecoveryEpoch] = useState(0)
  const [commands] = useState(() => createInboxCommandTransport())
  const setTyping = useMemo(
    () => (active: boolean) => transport.current?.typing(active),
    []
  )
  useEffect(() => {
    recovery.current = recover
  }, [recover])
  useEffect(() => {
    const current = createInboxTransport({
      recover: (signal) => recovery.current(signal),
      ephemeral: setState,
      recovered: () => setRecoveryEpoch((value) => value + 1),
    })
    transport.current = current
    commands.bindEmitter(current.emitCommand)
    void current.start()
    const resume = () => {
      current.visibility(
        document.visibilityState === "visible" && document.hasFocus()
      )
      if (document.visibilityState === "visible") current.resume()
    }
    const blur = () => current.visibility(false)
    resume()
    window.addEventListener("focus", resume)
    window.addEventListener("blur", blur)
    window.addEventListener("online", resume)
    document.addEventListener("visibilitychange", resume)
    return () => {
      window.removeEventListener("focus", resume)
      window.removeEventListener("blur", blur)
      window.removeEventListener("online", resume)
      document.removeEventListener("visibilitychange", resume)
      current.close()
      commands.bindEmitter(async () => null)
      transport.current = null
    }
  }, [commands])
  useEffect(() => {
    transport.current?.select(conversationId)
  }, [conversationId])
  return useMemo(
    () => ({ ...state, commands, setTyping, recoveryEpoch }),
    [state, commands, setTyping, recoveryEpoch]
  )
}

export type InboxRealtime = ReturnType<typeof useInboxRealtime>
