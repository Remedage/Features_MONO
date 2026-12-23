import { platformApi } from "../../api/platform"
import type { PortalMessage } from "../../types/platform"
import { StatusMessage } from "../../components/StatusMessage"

interface LoginPageProps {
  message: PortalMessage | null
  allowLocalDevLogin: boolean
  onLocalDevLogin: () => void
}

export function LoginPage({ message, allowLocalDevLogin, onLocalDevLogin }: LoginPageProps) {
  return (
    <section className="card login-card">
      <div className="login-mark" aria-hidden="true">R</div>
      <p className="eyebrow">Secure project access</p>
      <h1>Welcome to Remedage</h1>
      <p className="lead">Sign in through the project portal to open services assigned to your hospital.</p>
      <StatusMessage message={message} />
      <a className="button login-button" href={platformApi.loginUrl()}>Sign in</a>
      {allowLocalDevLogin && <button className="button secondary dev-login-button" type="button" onClick={onLocalDevLogin}>Use local development session</button>}
    </section>
  )
}
