import { useCallback, useEffect, useState } from "react"
import { useAlert } from "../../../packages/ui-kit/src/components/alert-toast"
import { stockApi, StockApiError } from "./api/stock"
import { Shell } from "./components/Shell"
import { Equipment } from "./features/Equipment"
import { Inventory } from "./features/Inventory"
import { Ledger } from "./features/Ledger"
import { LoginPage } from "./features/LoginPage"
import { Drugs } from "./features/Drugs"
import type { PlatformSession } from "./types"

type Tab = "inventory" | "drugs" | "equipment" | "ledger"

const tabs: { id: Tab; label: string }[] = [
  { id: "inventory", label: "Inventory" },
  { id: "drugs", label: "Drug batches" },
  { id: "equipment", label: "Equipment" },
  { id: "ledger", label: "Movement ledger" },
]

function errorText(error: unknown): string {
  return error instanceof StockApiError ? error.message : "The request could not be completed. Try again."
}

export function App() {
  const alert = useAlert()
  const [session, setSession] = useState<PlatformSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("inventory")
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const current = await stockApi.session()
        if (active) {
          if (current) setSession(current)
          setUnavailable(null)
        }
      } catch (error) {
        if (active) setUnavailable(errorText(error))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [])

  const runAction = useCallback(async (action: () => Promise<unknown>, successMessage: string): Promise<boolean> => {
    try {
      await action()
      setRefreshKey((key) => key + 1)
      alert.success(successMessage)
      return true
    } catch (error) {
      alert.error(errorText(error))
      return false
    }
  }, [alert])

  const activeHospital = session?.hospitals.find((hospital) => hospital.id === session.active_hospital?.id)
  const stockGrant = activeHospital?.services.find((service) => service.service_code === "stock" && service.is_enabled)
  const canWrite = Boolean(
    session &&
    (session.user.global_role === "platform_superadmin" ||
      (stockGrant?.role_code === "doctor_nurse")),
  )
  const hasAccess = Boolean(session?.active_hospital && stockGrant)

  let body
  if (loading) {
    body = <section className="card loading-card" role="status">Loading StockManager…</section>
  } else if (unavailable) {
    body = (
      <section className="card login-card">
        <h1>StockManager is unavailable</h1>
        <p className="lead">{unavailable}</p>
        <button className="button secondary" type="button" onClick={() => window.location.reload()}>Try again</button>
      </section>
    )
  } else if (!session || !session.active_hospital) {
    body = <LoginPage />
  } else if (!hasAccess) {
    body = (
      <section className="card login-card">
        <p className="eyebrow">Access</p>
        <h1>StockManager is not enabled</h1>
        <p className="lead">StockManager is not assigned to {session.active_hospital.name}. Contact your hospital administrator.</p>
      </section>
    )
  } else {
    body = (
      <>
        <nav className="tab-bar" aria-label="StockManager sections">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? "tab-button active" : "tab-button"}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        {tab === "inventory" && <Inventory canWrite={canWrite} refreshKey={refreshKey} runAction={runAction} />}
        {tab === "drugs" && <Drugs canWrite={canWrite} refreshKey={refreshKey} runAction={runAction} />}
        {tab === "equipment" && <Equipment canWrite={canWrite} refreshKey={refreshKey} runAction={runAction} />}
        {tab === "ledger" && <Ledger refreshKey={refreshKey} />}
      </>
    )
  }

  return session ? <Shell session={session}>{body}</Shell> : <div className="page-shell"><main className="main-content">{body}</main></div>
}
