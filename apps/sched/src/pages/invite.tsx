import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, ApiError } from '../api/client.ts'
import '../App.css'

function Invite() {
  const navigate = useNavigate()
  const token = new URLSearchParams(window.location.search).get('token') ?? ''
  const [isChecking, setIsChecking] = useState(Boolean(token))
  const [isSignedIn, setIsSignedIn] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    if (!token) return
    api.session()
      .then(() => { if (active) setIsSignedIn(true) })
      .catch((reason: unknown) => {
        if (!active) return
        if (reason instanceof ApiError && reason.status === 401) setIsSignedIn(false)
        else setError(reason instanceof Error ? reason.message : 'The invitation could not be checked.')
      })
      .finally(() => { if (active) setIsChecking(false) })
    return () => { active = false }
  }, [token])

  async function acceptExisting() {
    setError('')
    setIsSubmitting(true)
    try {
      const workspace = await api.acceptExistingWorkspaceInvitation(token)
      await api.switchWorkspace(workspace.id)
      navigate('/', { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The invitation could not be accepted.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function acceptAsNewUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setIsSubmitting(true)
    try {
      await api.acceptWorkspaceInvitation(token, password)
      navigate('/', { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The invitation could not be accepted.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const signInLink = `/login?redirect=${encodeURIComponent(`/invite?token=${token}`)}`

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true"><span /></span>
          <span className="brand-name">remedage<span>care schedule</span></span>
        </div>
        <div className="login-heading">
          <span className="eyebrow"><span className="live-dot" />SHARED WORKSPACE</span>
          <h1>Join the calendar</h1>
          <p>Accept this invitation to view and schedule with the workspace team.</p>
        </div>
        {!token ? <p className="form-error" role="alert">This workspace invitation link is missing its token.</p> : isChecking ? <p className="invite-progress">Checking invitation access…</p> : isSignedIn ? (
          <div className="invite-action-panel">
            <p>You are signed in. Accept the invitation to add this calendar to your workspaces.</p>
            <button className="primary-button login-submit" type="button" disabled={isSubmitting || !token} onClick={acceptExisting}>{isSubmitting ? 'Joining…' : 'Join workspace'}</button>
          </div>
        ) : (
          <form className="login-form" onSubmit={acceptAsNewUser}>
            <p className="invite-progress">Create an account for the email address this invitation was sent to.</p>
            <label className="form-field"><span>Create password</span><input required minLength={14} autoComplete="new-password" type="password" maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <label className="form-field"><span>Confirm password</span><input required minLength={14} autoComplete="new-password" type="password" maxLength={1024} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
            <p className="invite-progress">Use at least 14 characters. Your password is stored only as a secure hash.</p>
            <button className="primary-button login-submit" type="submit" disabled={isSubmitting || !token}>{isSubmitting ? 'Joining…' : 'Create account and join'}</button>
            <p className="login-help">Already have an account? <Link to={signInLink}>Sign in to join</Link>.</p>
          </form>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </main>
  )
}

export default Invite
