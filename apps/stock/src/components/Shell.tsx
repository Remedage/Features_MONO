import type { ReactNode } from "react"
import { FeatureNav } from "../../../../packages/ui-kit/src/components/feature-nav.tsx"
import { PLATFORM_API } from "../api/stock"
import type { PlatformSession } from "../types"

interface ShellProps {
  session: PlatformSession
  children: ReactNode
}

export function Shell({ session, children }: ShellProps) {
  const hospitalName = session.active_hospital?.name ?? "No hospital selected"
  return (
    <div className="page-shell">
      <FeatureNav platformApiUrl={PLATFORM_API} current="stock" />
      <header className="topbar">
        <a className="brand" href="/" aria-label="StockManager home">StockManager</a>
        <span className="topbar-label">StockManager</span>
        <span className="topbar-hospital">{hospitalName}</span>
        <nav className="topbar-nav">
          <a href={session.portal_url ?? "#"}>Staff portal</a>
          <span className="topbar-user">{session.user.display_name}</span>
        </nav>
      </header>
      <main className="main-content">{children}</main>
      <footer className="footer">
        <span>Hospital inventory · products, drugs, and equipment</span>
        <span>Powered by Remedage</span>
      </footer>
    </div>
  )
}
