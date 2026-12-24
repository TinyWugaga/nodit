import { useEffect, useRef, useState } from 'react'

export function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000))
  return <span className="mono">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</span>
}

/**
 * Keeps keyboard focus near an AI job whose start and cancel buttons replace each other. Spread `hold`
 * on both buttons. Focus never lands on the start button: a stray Space would spend quota on another run.
 */
export function useJobFocus(status: string | undefined) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const statusRef = useRef<HTMLParagraphElement>(null)
  /** one of the buttons holds focus; React fires no blur when it removes the button */
  const held = useRef(false)
  const shown = useRef(status)
  useEffect(() => {
    if (shown.current === status) return
    shown.current = status
    if (!held.current || document.activeElement !== document.body) return
    const next = cancelRef.current ?? statusRef.current
    next?.focus()
  }, [status])
  const hold = { onFocus: () => void (held.current = true), onBlur: () => void (held.current = false) }
  return { cancelRef, statusRef, hold }
}
