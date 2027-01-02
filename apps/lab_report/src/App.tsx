import { useCallback, useEffect, useState } from "react"
import { useAlert } from "../../../packages/ui-kit/src/components/alert-toast"
import { labApi, LabApiError } from "./api/lab"
import { Shell } from "./components/Shell"
import { Orders } from "./features/Orders"
import { Reports } from "./features/Reports"
import { Tests } from "./features/Tests"
import { Patients } from "./features/Patients"
import { LoginPage } from "./features/LoginPage"
import type { PlatformSession } from "./types"

type Tab = "orders" | "reports" | "tests" | "patients"

const tabs: { id: Tab; label: string }[] = [
  { id: "orders", label: "Orders" },
  { id: "reports", label: "Reports" },
  { id: "tests", label: "Test catalog" },
  { id: "patients", label: "Patients" },
]

function errorText(error: unknown): string {
  return error instanceof LabApiError ? error.message : "The request could not be completed. Try again."
}

export function App() {
  const alert = useAlert()
  const [session, setSession] = useState<PlatformSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("orders")
  const [refreshKey, setRefreshKey] = useState(0)
  const [reportOrderId, setReportOrderId] = useState<string | null>(null)

  const openReportsForOrder = useCallback((orderId: string) => {
    setReportOrderId(orderId)
    setTab("reports")
  }, [])

  const clearReportOrder = useCallback(() => setReportOrderId(null), [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const current = await labApi.session()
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
  const labGrant = activeHospital?.services.find((service) => service.service_code === "lab_report" && service.is_enabled)
  const canWrite = Boolean(
    session &&
    (session.user.global_role === "platform_superadmin" ||
      (labGrant?.role_code === "doctor_nurse")),
  )
  const hasAccess = Boolean(session?.active_hospital && labGrant)

  let body
  if (loading) {
    body = <section className="card loading-card" role="status">Loading LabReport…</section>
  } else if (unavailable) {
    body = (
      <section className="card login-card">
        <h1>LabReport is unavailable</h1>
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
        <h1>LabReport is not enabled</h1>
        <p className="lead">LabReport is not assigned to {session.active_hospital.name}. Contact your hospital administrator.</p>
      </section>
    )
  } else {
    body = (
      <>
        <nav className="tab-bar" aria-label="LabReport sections">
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
        {tab === "orders" && <Orders canWrite={canWrite} refreshKey={refreshKey} runAction={runAction} onCreateReport={openReportsForOrder} />}
        {tab === "reports" && <Reports canWrite={canWrite} refreshKey={refreshKey} runAction={runAction} initialOrderId={reportOrderId} onInitialOrderHandled={clearReportOrder} />}
        {tab === "tests" && <Tests canWrite={canWrite} refreshKey={refreshKey} runAction={runAction} />}
        {tab === "patients" && <Patients canWrite={canWrite} refreshKey={refreshKey} />}
      </>
    )
  }

  return session ? <Shell session={session}>{body}</Shell> : <div className="page-shell"><main className="main-content">{body}</main></div>
}
