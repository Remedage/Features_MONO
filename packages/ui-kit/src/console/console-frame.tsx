import { useCallback, useEffect, useState, type ReactNode } from "react"
import { createConsoleApi, ConsoleApiError, type AnyConsoleApi } from "./api"
import type { ConsoleMessage, ConsoleSession } from "./types"

export interface ConsoleContext {
  api: AnyConsoleApi
  session: ConsoleSession
  csrf: string
  message: ConsoleMessage | null
  setMessage: (message: ConsoleMessage | null) => void
  reload: () => Promise<void>
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed. Try again."
}

/**
 * Shared shell for the management consoles: loads the platform session,
 * enforces superadmin access, and provides action/message helpers.
 */
export function ConsoleFrame({
  apiBaseUrl,
  title,
  eyebrow,
  showStaffPortalLink = true,
  requireHospitalAdmin = false,
  requireSuperadmin = false,
  createApi,
  loginLinks = [],
  brandMark = false,
  children,
}: {
  apiBaseUrl: string
  title: string
  eyebrow: string
  showStaffPortalLink?: boolean
  requireHospitalAdmin?: boolean
  requireSuperadmin?: boolean
  createApi?: (baseUrl: string) => AnyConsoleApi
  loginLinks?: { label: string; href: string }[]
  brandMark?: boolean
  children: (context: ConsoleContext) => ReactNode
}) {
  const [api] = useState(() => (createApi ?? createConsoleApi)(apiBaseUrl))
  const [session, setSession] = useState<ConsoleSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const [message, setMessage] = useState<ConsoleMessage | null>(null)

  const load = useCallback(async () => {
    const current = await api.getSession()
    setSession(current)
  }, [api])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await load()
        if (active) setUnavailable(null)
      } catch (error) {
        if (active && (!(error instanceof ConsoleApiError) || error.status !== 401)) {
          setUnavailable(errorText(error))
        }
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [load])

  const runAction = useCallback(async (action: () => Promise<unknown>, successMessage: string): Promise<boolean> => {
    setMessage(null)
    try {
      await action()
      await load()
      setMessage({ text: successMessage, tone: "success" })
      return true
    } catch (error) {
      setMessage({ text: errorText(error), tone: "error" })
      return false
    }
  }, [load])

  const authLoginUrl = `${apiBaseUrl}/auth/login?return_to=${encodeURIComponent(window.location.origin)}`

  const signOut = async () => {
    if (!session) return
    try {
      const result = await api.logout(session.csrf_token, window.location.origin)
      window.location.assign(result.logout_url)
    } catch (error) {
      setMessage({ text: errorText(error), tone: "error" })
    }
  }

  const adminDenied = requireHospitalAdmin && session !== null && session.hospital_admin == null
  const superadminDenied = requireSuperadmin && session !== null && session.user.global_role !== "platform_superadmin"
  const consoleUrl = session?.hospital_console_url || session?.dev_console_url
  const accessDenied = adminDenied || superadminDenied

  const body = loading ? (
    <section className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">Loading…</section>
  ) : session && accessDenied ? (
    <section className="rounded-xl border border-border bg-card p-8">
      <h1 className="text-xl font-bold">
        {superadminDenied ? "Creator console access required" : "Hospital administrator access required"}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {superadminDenied
          ? "This console is available to the platform superadmin only."
          : "This console is available to the administrator of a registered hospital. Your account does not administer a hospital."}
      </p>
      {showStaffPortalLink && session.portal_url && (
        <a href={session.portal_url} className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Go to staff portal</a>
      )}
    </section>
  ) : session ? (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">{eyebrow}</p>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {session.user.display_name} · {session.user.email || "no email"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {consoleUrl && (
            <a href={consoleUrl} className="text-sm font-medium text-primary hover:underline">Hospital console →</a>
          )}
          {showStaffPortalLink && session.portal_url && (
            <a href={session.portal_url} className="text-sm font-medium text-primary hover:underline">Staff portal →</a>
          )}
          <button type="button" onClick={() => void signOut()} className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted">
            Sign out
          </button>
        </div>
      </header>
      {message && (
        <p className={`mb-4 rounded-lg border px-4 py-2 text-sm ${message.tone === "error" ? "border-red-200 bg-red-50 text-red-700" : message.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-border bg-muted text-foreground"}`}>
          {message.text}
        </p>
      )}
      {children({ api, session, csrf: session.csrf_token, message, setMessage, reload: load, runAction })}
    </>
  ) : unavailable ? (
    <section className="rounded-xl border border-border bg-card p-8">
      <h1 className="text-xl font-bold">Console unavailable</h1>
      <p className="mt-2 text-sm text-muted-foreground">{unavailable}</p>
      <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Try again</button>
    </section>
  ) : (
    <section className="mx-auto max-w-md rounded-xl border border-border bg-card p-8 text-center">
      {brandMark ? (
        <p className="text-5xl font-black tracking-tight text-primary">Remedage</p>
      ) : (
        <p className="text-xs font-semibold uppercase tracking-widest text-primary">{eyebrow}</p>
      )}
      <h1 className="mt-1 text-xl font-bold">Sign in to continue</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Use your Remedage account to access the {eyebrow.toLowerCase()}.
      </p>
      <a href={authLoginUrl} className="mt-5 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
        Sign in
      </a>
      {loginLinks.length > 0 && (
        <div className="mt-5 border-t border-border pt-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Looking for a different sign-in?</p>
          <div className="mt-2 flex flex-col gap-1.5">
            {loginLinks.map((link) => (
              <a key={link.href} href={link.href} className="text-sm font-medium text-primary hover:underline">{link.label} →</a>
            ))}
          </div>
        </div>
      )}
    </section>
  )

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <a href={apiBaseUrl} className="text-lg font-bold tracking-tight text-primary">Remedage</a>
          <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{eyebrow}</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{body}</main>
    </div>
  )
}

export function SectionCard({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <section className="mb-6 rounded-xl border border-border bg-card p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {help && <p className="mt-1 text-sm text-muted-foreground">{help}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium">
      <span className="mb-1 block text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

export const inputClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
export const buttonClass = "rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
export const secondaryButtonClass = "rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
export const dangerButtonClass = "rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
