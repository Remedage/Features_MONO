import { useEffect, useState, type FormEvent } from "react"
import { ArrowRight, ClipboardCheck, LockKeyhole } from "lucide-react"
import { Link, Navigate, useSearchParams } from "react-router"
import { api } from "@/api"
import { useAuth } from "@/components/AuthContext"

const inputClass = "auth-input mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
const googleAuthErrors: Record<string, string> = {
  account: "This Google account is not linked to the workspace. Try the Google account that matches your practice sign-in.",
  cancelled: "Google sign-in was cancelled. You can try again or use your practice account.",
  provider: "Google could not complete sign-in. Check your connection and try again.",
  state: "Google sign-in could not be verified. Please try again.",
  unavailable: "Google sign-in is not configured on this server. Use your practice account or contact your administrator.",
  unverified: "Google did not provide a verified email address. Try a Google account with a verified email.",
}

/** Renders first-admin setup or staff sign-in, including Google auth feedback. */
export function AuthPage() {
  const { user, setupRequired, loading, error: serviceError, refresh, login, setupAccount } = useAuth()
  const [formError, setFormError] = useState("")
  const [searchParams, setSearchParams] = useSearchParams()
  const [googleError, setGoogleError] = useState(() => {
    const code = searchParams.get("auth_error")
    return code ? googleAuthErrors[code] ?? "Google sign-in could not be completed. Please try again." : ""
  })
  const [busy, setBusy] = useState(false)
  const isSetup = setupRequired === true

  useEffect(() => {
    if (!searchParams.has("auth_error")) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete("auth_error")
    setSearchParams(nextParams, { replace: true })
  }, [searchParams, setSearchParams])

  /** Validates the setup confirmation and submits credentials to AuthContext. */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setFormError("")
    setGoogleError("")
    const form = new FormData(event.currentTarget)
    const email = String(form.get("email") ?? "")
    const password = String(form.get("password") ?? "")
    try {
      if (isSetup) {
        const displayName = String(form.get("display_name") ?? "")
        const confirmation = String(form.get("password_confirmation") ?? "")
        if (password !== confirmation) {
          setFormError("The passwords do not match.")
          return
        }
        await setupAccount({ display_name: displayName, email, password })
      } else {
        await login({ email, password })
      }
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not authenticate. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <div className="py-20 text-center text-sm text-slate-500" role="status">Checking sign-in status...</div>
  }
  if (user) return <Navigate to="/" replace />

  return (
    <div className="auth-page mx-auto grid min-h-[70vh] max-w-5xl items-center gap-10 py-6 lg:grid-cols-[1fr_0.9fr] lg:gap-16">
      <section className="hidden lg:block">
        <Link to="/" className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900">
          <span aria-hidden="true" className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-sm text-white">P</span>
          PtManage
        </Link>
        <div className="mt-12 max-w-lg">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-100 text-teal-800"><ClipboardCheck aria-hidden="true" size={26} /></span>
          <p className="mt-7 text-xs font-bold uppercase tracking-[0.18em] text-teal-700">A calmer way to coordinate care</p>
          <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-tight text-slate-950">Welcome to your client care workspace.</h1>
          <p className="mt-4 text-base leading-7 text-slate-600">Sign in to manage client records and follow each care journey from reception through completion.</p>
          <div className="mt-8 flex items-center gap-3 text-sm font-medium text-slate-600"><LockKeyhole aria-hidden="true" className="text-teal-700" size={17} /> Secure sign-in for your practice</div>
        </div>
      </section>

      <section className="auth-card rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-7 lg:hidden">
          <Link to="/" className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900">
            <span aria-hidden="true" className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-sm text-white">P</span>
            PtManage
          </Link>
        </div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">{isSetup ? "Practice setup" : "Admin workspace"}</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">{isSetup ? "Create your admin account" : "Sign in to continue"}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {isSetup
            ? "Create the first administrator account with the form or continue with Google."
            : "Sign in with your practice account or the Google account linked to this workspace."}
        </p>

        {googleError && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm leading-5 text-red-800">{googleError}</p>}

        {serviceError ? (
          <div className="mt-6 space-y-4">
            <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{serviceError}</p>
            <button type="button" className="auth-primary w-full rounded-xl px-4 py-3 text-sm font-semibold" onClick={() => void refresh()}>Retry connection</button>
          </div>
        ) : (
          <>
            <form onSubmit={submit} className="mt-6 space-y-4">
              {isSetup && <label className="block text-sm font-medium text-slate-700">Your name<input className={inputClass} name="display_name" autoComplete="name" maxLength={100} required /></label>}
              <label className="block text-sm font-medium text-slate-700">Email address<input className={inputClass} name="email" type="email" autoComplete="username" maxLength={254} required /></label>
              <label className="block text-sm font-medium text-slate-700">Password<input className={inputClass} name="password" type="password" autoComplete={isSetup ? "new-password" : "current-password"} minLength={isSetup ? 12 : 1} maxLength={128} required /></label>
              {isSetup && <label className="block text-sm font-medium text-slate-700">Confirm password<input className={inputClass} name="password_confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>}
              {formError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{formError}</p>}
              <button disabled={busy} className="auth-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:cursor-wait disabled:opacity-60">
                {busy ? (isSetup ? "Creating account..." : "Signing in...") : (isSetup ? "Create admin account" : "Sign in")}
                {!busy && <ArrowRight aria-hidden="true" size={17} />}
              </button>
            </form>
            <div className="my-4 flex items-center gap-3 text-xs font-medium uppercase tracking-wider text-slate-400">
              <span className="h-px flex-1 bg-slate-200" />
              <span>or</span>
              <span className="h-px flex-1 bg-slate-200" />
            </div>
            <button
              type="button"
              disabled={busy}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
              onClick={api.startGoogleSignIn}
            >
              Continue with Google
            </button>
          </>
        )}
        <p className="mt-6 border-t border-slate-100 pt-5 text-xs leading-5 text-slate-500">The first account becomes this workspace's administrator. Additional account management is not available yet.</p>
      </section>
    </div>
  )
}
