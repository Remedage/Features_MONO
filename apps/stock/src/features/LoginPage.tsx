import { stockApi } from "../api/stock"
import { StatusMessage } from "../components/StatusMessage"
import type { StockMessage } from "../types"

export function LoginPage({ message }: { message: StockMessage | null }) {
  return (
    <section className="card login-card">
      <div className="login-mark" aria-hidden="true">S</div>
      <p className="eyebrow">Secure staff access</p>
      <h1>Remedage StockManager</h1>
      <p className="lead">Sign in through the staff portal to manage your hospital's inventory.</p>
      <StatusMessage message={message} />
      <a className="button login-button" href={stockApi.loginUrl()}>Sign in</a>
      <div className="login-links">
        {import.meta.env.VITE_STAFF_PORTAL_URL && (
          <a href={import.meta.env.VITE_STAFF_PORTAL_URL as string}>Staff portal →</a>
        )}
      </div>
    </section>
  )
}
