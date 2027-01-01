import { labApi } from "../api/lab"

export function LoginPage() {
  return (
    <section className="card login-card">
      <div className="login-mark" aria-hidden="true">L</div>
      <p className="eyebrow">Secure staff access</p>
      <h1>LabReport</h1>
      <p className="lead">Sign in through the staff portal to manage your hospital's laboratory orders and results.</p>
      <a className="button login-button" href={labApi.loginUrl()}>Sign in</a>
      <div className="login-links">
        {import.meta.env.VITE_STAFF_PORTAL_URL && (
          <a href={import.meta.env.VITE_STAFF_PORTAL_URL as string}>Staff portal →</a>
        )}
      </div>
    </section>
  )
}
