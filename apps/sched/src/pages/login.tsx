import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { api, googleAuthLoginUrl } from '../api/client.ts'
import '../App.css'

type GoogleButtonOptions = {
  theme: 'outline'
  size: 'large'
  text: 'continue_with'
  shape: 'rectangular'
  width: number
}

type GoogleIdentityApi = {
  accounts: {
    id: {
      initialize: (options: { client_id: string; ux_mode: 'redirect'; login_uri: string }) => void
      renderButton: (container: HTMLElement, options: GoogleButtonOptions) => void
    }
  }
}

declare global {
  interface Window {
    google?: GoogleIdentityApi
  }
}

let googleScriptPromise: Promise<void> | null = null

function loadGoogleIdentityScript() {
  if (window.google?.accounts.id) return Promise.resolve()
  if (!googleScriptPromise) {
    googleScriptPromise = new Promise<void>((resolve, reject) => {
      const existingScript = document.getElementById('google-identity-services') as HTMLScriptElement | null
      const script = existingScript ?? document.createElement('script')
      script.addEventListener('load', () => resolve(), { once: true })
      script.addEventListener('error', () => reject(new Error('Google sign-in could not load.')), { once: true })
      if (!existingScript) {
        script.id = 'google-identity-services'
        script.src = 'https://accounts.google.com/gsi/client'
        script.async = true
        script.defer = true
        document.head.appendChild(script)
      }
    }).catch((error: unknown) => {
      googleScriptPromise = null
      throw error
    })
  }
  return googleScriptPromise
}

const GOOGLE_AUTH_ERRORS: Record<string, string> = {
  not_configured: 'Google sign-in is not configured for this workspace yet.',
  csrf_failed: 'Google sign-in could not be verified. Please reload and try again.',
  failed: 'Google sign-in failed. Please try again or use email and password.',
  account_not_authorized: 'This Google account does not have an active scheduler account. Contact your administrator.',
}

function Login() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(true)
  const [googleReady, setGoogleReady] = useState(false)
  const [googleError, setGoogleError] = useState('')
  const googleButtonRef = useRef<HTMLDivElement>(null)
  const redirectCandidate = new URLSearchParams(window.location.search).get('redirect') ?? '/'
  const redirectTo = redirectCandidate.startsWith('/') && !redirectCandidate.startsWith('//') ? redirectCandidate : '/'
  const googleErrorCode = new URLSearchParams(window.location.search).get('google_error')
  const googleRedirectError = googleErrorCode
    ? GOOGLE_AUTH_ERRORS[googleErrorCode] ?? 'Google sign-in could not be completed. Please try again.'
    : ''

  useEffect(() => {
    let active = true
    api.googleAuthConfig()
      .then(async ({ clientId }) => {
        if (!clientId) throw new Error('not_configured')
        await loadGoogleIdentityScript()
        if (!active || !googleButtonRef.current) return
        if (!window.google) throw new Error('Google sign-in could not load.')
        window.google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: 'redirect',
          login_uri: googleAuthLoginUrl(redirectTo),
        })
        const width = Math.min(400, Math.max(220, Math.floor(googleButtonRef.current.clientWidth)))
        window.google.accounts.id.renderButton(googleButtonRef.current, {
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          width,
        })
        setGoogleReady(true)
      })
      .catch((reason: unknown) => {
        if (!active) return
        setGoogleError(reason instanceof Error && reason.message === 'not_configured'
          ? GOOGLE_AUTH_ERRORS.not_configured
          : 'Google sign-in could not load. Try email and password instead.')
      })
      .finally(() => { if (active) setGoogleLoading(false) })
    return () => { active = false }
  }, [redirectTo])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setIsSubmitting(true)
    try {
      await api.login(email, password)
      navigate(redirectTo, { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign-in failed. Check your details and try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true"><span /></span>
          <span className="brand-name">remedage<span>care schedule</span></span>
        </div>
        <div className="login-heading">
          <span className="eyebrow"><span className="live-dot" />PROTECTED WORKSPACE</span>
          <h1>Welcome back</h1>
          <p>Sign in to access your care schedule.</p>
        </div>
        <div className={`google-button-host${googleReady ? ' google-ready' : ''}`}>
          <div className="google-button-placeholder" aria-hidden="true">
            <span className="google-mark">G</span>
            <span>{googleLoading ? 'Loading Google sign-in…' : googleError ? 'Google sign-in unavailable' : 'Continue with Google'}</span>
          </div>
          <div className="google-button" ref={googleButtonRef} />
        </div>
        {(googleError || googleRedirectError) && <p className="form-error google-error" role="alert">{googleRedirectError || googleError}</p>}
        <div className="login-divider"><span>or sign in with email</span></div>
        <form className="login-form" onSubmit={submit}>
          <label className="form-field"><span>Email</span><input required autoComplete="username" type="email" maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label className="form-field"><span>Password</span><input required autoComplete="current-password" type="password" maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button login-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}</button>
        </form>
        <p className="login-help">Accounts are created by your administrator. Public registration is disabled.</p>
      </section>
    </main>
  )
}

export default Login
