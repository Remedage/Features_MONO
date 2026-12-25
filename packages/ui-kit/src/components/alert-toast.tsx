import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { cn } from "../lib/cn"

export type AlertTone = "success" | "error" | "info"

export interface AlertShowOptions {
  tone?: AlertTone
  durationMs?: number
}

export interface AlertApi {
  show: (text: string, options?: AlertShowOptions) => void
  success: (text: string) => void
  error: (text: string) => void
  info: (text: string) => void
  dismiss: () => void
}

type AlertItem = {
  id: number
  text: string
  tone: AlertTone
  durationMs: number
}

const AlertContext = createContext<AlertApi | null>(null)

const DEFAULT_DURATION_MS = 4000
const EXIT_MS = 220

const toneClasses: Record<AlertTone, string> = {
  error: "border-destructive/30 bg-destructive/10 text-destructive",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  info: "border-border bg-card text-foreground",
}

/**
 * Fixed top dropdown for brief success, error, and info feedback.
 * Mount once near each app root so useAlert works anywhere below.
 */
export function AlertProvider({ children }: { children: ReactNode }) {
  const [alert, setAlert] = useState<AlertItem | null>(null)
  const [visible, setVisible] = useState(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const enterTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const idRef = useRef(0)

  const clearTimers = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    if (exitTimer.current) clearTimeout(exitTimer.current)
    if (enterTimer.current) clearTimeout(enterTimer.current)
    hideTimer.current = null
    exitTimer.current = null
    enterTimer.current = null
  }, [])

  const dismiss = useCallback(() => {
    clearTimers()
    setVisible(false)
    exitTimer.current = setTimeout(() => setAlert(null), EXIT_MS)
  }, [clearTimers])

  const show = useCallback((text: string, options?: AlertShowOptions) => {
    const trimmed = text.trim()
    if (!trimmed) return
    clearTimers()
    setVisible(false)
    const id = ++idRef.current
    const tone = options?.tone ?? "info"
    const durationMs = options?.durationMs ?? DEFAULT_DURATION_MS
    setAlert({ id, text: trimmed, tone, durationMs })
    enterTimer.current = setTimeout(() => {
      setVisible(true)
      hideTimer.current = setTimeout(() => {
        setVisible(false)
        exitTimer.current = setTimeout(() => setAlert(null), EXIT_MS)
      }, durationMs)
    }, 16)
  }, [clearTimers])

  const api = useMemo<AlertApi>(
    () => ({
      show,
      success: (text) => show(text, { tone: "success" }),
      error: (text) => show(text, { tone: "error" }),
      info: (text) => show(text, { tone: "info" }),
      dismiss,
    }),
    [show, dismiss],
  )

  useEffect(() => () => clearTimers(), [clearTimers])

  return (
    <AlertContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-[100] flex justify-center px-4 pt-3 sm:px-6"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {alert && (
          <div
            key={alert.id}
            role={alert.tone === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto w-full max-w-lg rounded-xl border px-4 py-3 text-sm shadow-md transition-[transform,opacity] duration-200 ease-out",
              toneClasses[alert.tone],
              visible ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0",
            )}
          >
            <div className="flex items-start gap-3">
              <p className="min-w-0 flex-1 leading-snug">{alert.text}</p>
              <button
                type="button"
                onClick={dismiss}
                className="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium opacity-70 hover:opacity-100"
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          </div>
        )}
      </div>
    </AlertContext.Provider>
  )
}

/** Returns the shared dropdown alert API; must be used under AlertProvider. */
export function useAlert(): AlertApi {
  const ctx = useContext(AlertContext)
  if (!ctx) {
    throw new Error("useAlert must be used within an AlertProvider")
  }
  return ctx
}
