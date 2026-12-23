import type { ReactNode } from "react"

interface PortalShellProps {
  children: ReactNode
}

export function PortalShell({ children }: PortalShellProps) {
  return (
    <div className="page-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Remedage portal home">Remedage<span>.</span></a>
        <span className="topbar-label">Project portal</span>
      </header>
      <main className="main-content">{children}</main>
      <footer className="footer">One sign-in for your permitted Remedage services</footer>
    </div>
  )
}
