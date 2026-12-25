import { platformApi } from "../../api/platform"

export function LoginPage() {
  return (
    <section className="card login-card">
      <div className="login-mark" aria-hidden="true">R</div>
      <p className="eyebrow">Secure staff access</p>
      <h1>Remedage staff portal</h1>
      <p className="lead">Sign in through the staff portal to open services assigned to your hospital.</p>
      <a className="button login-button" href={platformApi.loginUrl()}>Sign in</a>
      <div className="login-links">
        {import.meta.env.VITE_HOSPITAL_CONSOLE_URL && (
          <a href={import.meta.env.VITE_HOSPITAL_CONSOLE_URL as string}>Hospital administrator? Hospital console →</a>
        )}
      </div>
    </section>
  )
}
