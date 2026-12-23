import { useEffect } from 'react'
import { portalLoginUrl } from '../api/client.ts'
import '../App.css'

function Login() {
  const redirectCandidate = new URLSearchParams(window.location.search).get('redirect') ?? '/'
  const redirectTo = redirectCandidate.startsWith('/') && !redirectCandidate.startsWith('//') ? redirectCandidate : '/'
  const returnTo = `${window.location.origin}${redirectTo}`
  const loginUrl = portalLoginUrl(returnTo)

  useEffect(() => {
    window.location.replace(loginUrl)
  }, [loginUrl])

  return (
    <main className="auth-state">
      <span className="brand-mark" aria-hidden="true"><span /></span>
      <h1>Opening the project portal</h1>
      <p>Use your Remedage account to access Scheduler.</p>
      <a className="primary-button" href={loginUrl}>Continue to sign in</a>
    </main>
  )
}

export default Login
